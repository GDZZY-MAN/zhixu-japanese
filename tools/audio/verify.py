"""Verify manifest/file integrity and decode representative MP3 recordings."""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
import random
import subprocess


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    root = Path(__file__).resolve().parents[2]
    parser.add_argument("--manifest", type=Path, default=root / "dist/audio/index.json")
    parser.add_argument("--decode-all", action="store_true")
    args = parser.parse_args()
    manifest = json.loads(args.manifest.read_text(encoding="utf-8"))
    entries = manifest["entries"]
    # Entries use site-relative audio/ paths, including for staged packs.
    audio_root = args.manifest.resolve().parent
    assert entries, "No audio entries."
    assert len({entry["id"] for entry in entries}) == len(entries), "Duplicate IDs."
    if manifest["complete"]:
        assert len(entries) == manifest["expectedWords"], "Complete manifest has missing recordings."
    for entry in entries:
        path = audio_root / Path(entry["path"]).name
        content = path.read_bytes()
        assert len(content) == entry["bytes"], f"Incorrect size: {path}"
        assert hashlib.sha256(content).hexdigest() == entry["sha256"], f"Incorrect hash: {path}"
    import imageio_ffmpeg
    selected = entries if args.decode_all else list({
        entry["id"]: entry
        for entry in entries[:8] + random.Random(42).sample(entries, min(16, len(entries)))
    }.values())
    for entry in selected:
        command = [
            imageio_ffmpeg.get_ffmpeg_exe(), "-hide_banner", "-loglevel", "error",
            "-i", str(audio_root / Path(entry["path"]).name), "-f", "null", "-",
        ]
        result = subprocess.run(command, capture_output=True)
        assert result.returncode == 0, f"Cannot decode {entry['id']}: {result.stderr!r}"
    print(json.dumps({
        "manifestComplete": manifest["complete"], "hashedFiles": len(entries),
        "decodedFiles": len(selected), "bytes": sum(entry["bytes"] for entry in entries),
    }))


if __name__ == "__main__":
    main()
