"""Build the application's offline Japanese word recordings.

All synthesis happens on the developer's computer. Nothing in the installed
PWA needs Python, a speech service, or a device's Japanese speech voice.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import hashlib
import importlib.metadata
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import time
import unicodedata

ROOT = Path(__file__).resolve().parents[2]
TOOL_ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(TOOL_ROOT))
ENGINE_VERSION = "kokoro-v1.0-int8-jf_alpha-speed095-mp3-24000-48k-v2"


def spoken_form(kana: str) -> str:
    """Read the primary listed form, including optional kana in parentheses."""
    value = str(kana).strip()
    value = re.split(r"[・/／、]", value, maxsplit=1)[0]
    value = re.sub(r"[（()）［\[\]］〈〉《》「」『』～〜~…⋯]", "", value)
    value = re.sub(r"\s+", "", value).strip("-－—")
    if not value or not re.search(r"[\u3040-\u30ff]", value):
        raise ValueError(f"Missing Japanese reading: {kana!r}")
    return value


def katakana(value: str) -> str:
    value = unicodedata.normalize("NFKC", value)
    return "".join(chr(ord(char) + 0x60) if "\u3041" <= char <= "\u3096" else char for char in value)


def synthesis_text(word: dict) -> tuple[str, str]:
    """Use spelling only when both Japanese dictionaries agree with source kana."""
    import pyopenjtalk
    from neural import dictionary_reading

    kana = spoken_form(word["kana"])
    written = str(word.get("written") or kana).strip()
    if written == kana:
        return kana, "kana"
    features = pyopenjtalk.run_frontend(written)
    reading = "".join(feature.get("read", "") for feature in features)
    if katakana(reading) == katakana(kana) and katakana(dictionary_reading(written)) == katakana(kana):
        return written, "dictionary"
    return kana, "kana"


def file_digest(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def valid_mp3(path: Path) -> bool:
    if not path.is_file() or path.stat().st_size < 500:
        return False
    with path.open("rb") as stream:
        header = stream.read(3)
    return header == b"ID3" or (len(header) >= 2 and header[0] == 0xFF and header[1] & 0xE0 == 0xE0)


def synthesize_job(job: tuple[str, str]) -> tuple[str, str, float]:
    import imageio_ffmpeg
    import numpy as np
    from neural import synthesize

    spoken, destination_string = job
    destination = Path(destination_string)
    if valid_mp3(destination):
        return spoken, str(destination), 0.0
    samples, sample_rate = synthesize(spoken)
    samples = np.asarray(samples)
    if samples.size == 0 or not np.all(np.isfinite(samples)):
        raise RuntimeError(f"Synthesis returned invalid samples for {spoken!r}")
    peak = float(np.max(np.abs(samples)))
    if peak < 0.001:
        raise RuntimeError(f"Synthesis returned silent audio for {spoken!r}")
    # Gentle level consistency, without clipping or altering the speaker's pitch.
    samples = samples * min(2.0, 0.85 / peak)
    # Leave a small margin so short initial/final consonants are not cut off.
    samples = np.pad(samples, (int(sample_rate * 0.06), int(sample_rate * 0.10)))
    pcm = np.clip(samples * 32767, -32768, 32767).astype("<i2").tobytes()
    temporary = destination.with_suffix(".tmp.mp3")
    command = [
        imageio_ffmpeg.get_ffmpeg_exe(),
        "-hide_banner", "-loglevel", "error",
        "-f", "s16le", "-ar", str(sample_rate), "-ac", "1", "-i", "pipe:0",
        "-map_metadata", "-1", "-ar", "24000", "-ac", "1",
        "-c:a", "libmp3lame", "-b:a", "48k", "-write_xing", "1",
        "-id3v2_version", "3", "-y", str(temporary),
    ]
    result = subprocess.run(command, input=pcm, capture_output=True, check=False)
    if result.returncode != 0:
        raise RuntimeError(f"MP3 encoding failed: {result.stderr.decode('utf-8', errors='replace')}")
    if not valid_mp3(temporary):
        raise RuntimeError(f"MP3 encoder did not produce a recording for {spoken!r}")
    temporary.replace(destination)
    return spoken, str(destination), samples.size / sample_rate


def write_json_atomic(path: Path, value: object) -> None:
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(json.dumps(value, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    temporary.replace(path)


def write_credits(output: Path) -> None:
    from neural import MODEL_ROOT
    shutil.copyfile(MODEL_ROOT / "LICENSE", output / "LICENSE-Kokoro.txt")
    notice = """离线日语单词发音 / Offline Japanese word recordings

这些单词音频由 Kokoro-82M v1.0 日语神经语音在开发阶段本地合成。
They are synthesized recordings, not human-recorded pronunciations.

Model: hexgrad / Kokoro-82M v1.0 (INT8 ONNX export by thewh1teagle).
Japanese voice: jf_alpha. Synthesis speed: 0.95; original pitch retained.
Model license: Apache License 2.0 (see LICENSE-Kokoro.txt).
https://huggingface.co/hexgrad/Kokoro-82M
https://github.com/thewh1teagle/kokoro-onnx
Japanese phonemes: Misaki / cutlet; reading checks: Open JTalk.

The original authors do not endorse this application.
"""
    (output / "NOTICE.txt").write_text(notice, encoding="utf-8")


def main() -> int:
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, default=ROOT / "dist/data/words-source.json")
    parser.add_argument("--output", type=Path, default=ROOT / "dist/audio")
    parser.add_argument("--workers", type=int, default=min(4, os.cpu_count() or 1))
    parser.add_argument("--limit", type=int, default=0, help="Generate only a small sample; manifest.complete remains false.")
    args = parser.parse_args()
    from neural import check_assets
    check_assets()
    source = args.input.resolve()
    output = args.output.resolve()
    if args.limit and output == (ROOT / "dist/audio").resolve():
        parser.error("Samples need a separate --output directory; dist/audio must remain a complete pack.")
    output.mkdir(parents=True, exist_ok=True)
    cache = TOOL_ROOT / "cache" / ENGINE_VERSION
    cache.mkdir(parents=True, exist_ok=True)
    source_bytes = source.read_bytes()
    source_hash = hashlib.sha256(source_bytes).hexdigest()
    data = json.loads(source_bytes.decode("utf-8-sig"))
    words = data if isinstance(data, list) else data["words"]
    expected_words = len(words)
    if args.limit:
        words = words[:args.limit]
    if len({word["id"] for word in words}) != len(words):
        raise ValueError("Input contains duplicate word IDs.")
    import pyopenjtalk
    # Prepare dictionary resources before worker startup.
    pyopenjtalk.run_frontend("テスト")
    groups: dict[str, list[dict]] = {}
    pronunciation_audit: list[dict] = []
    for word in words:
        if not re.fullmatch(r"[a-zA-Z0-9_-]+", word["id"]):
            raise ValueError(f"Unsafe word ID: {word['id']!r}")
        selected_text, basis = synthesis_text(word)
        groups.setdefault(selected_text, []).append(word)
        pronunciation_audit.append({
            "id": word["id"], "kana": word["kana"], "written": word.get("written"),
            "synthesisText": selected_text, "basis": basis,
        })
    write_credits(output)
    jobs = [
        (spoken, str(cache / (hashlib.sha256(spoken.encode("utf-8")).hexdigest() + ".mp3")))
        for spoken in groups
    ]
    entries: dict[str, dict] = {}
    errors: list[dict] = []
    started = time.monotonic()
    completed = 0

    def record_result(result: tuple[str, str, float]) -> None:
        nonlocal completed
        spoken, cached_name, duration = result
        cached = Path(cached_name)
        digest = file_digest(cached)
        for word in groups[spoken]:
            target = output / f"{word['id']}.mp3"
            if not target.exists() or file_digest(target) != digest:
                shutil.copyfile(cached, target)
            entries[word["id"]] = {
                "id": word["id"],
                "path": f"audio/{word['id']}.mp3",
                "bytes": target.stat().st_size,
                "sha256": digest,
            }
        completed += 1
        if completed % 50 == 0 or completed == len(jobs):
            print(json.dumps({
                "readings": completed, "totalReadings": len(jobs),
                "words": len(entries), "totalWords": len(words),
                "elapsedSeconds": round(time.monotonic() - started, 1),
            }), flush=True)

    with concurrent.futures.ProcessPoolExecutor(max_workers=max(1, args.workers)) as pool:
        futures = {pool.submit(synthesize_job, job): job[0] for job in jobs}
        for future in concurrent.futures.as_completed(futures):
            try:
                record_result(future.result())
            except Exception as error:
                spoken = futures[future]
                errors.append({"reading": spoken, "error": str(error), "ids": [word["id"] for word in groups[spoken]]})
                print(json.dumps({"error": errors[-1]}, ensure_ascii=False), file=sys.stderr, flush=True)
    ordered_entries = [entries[word["id"]] for word in words if word["id"] in entries]
    manifest = {
        "version": "1",
        "engine": "Kokoro-82M v1.0 / jf_alpha",
        "engineVersion": ENGINE_VERSION,
        "license": "Apache-2.0 (voice model)",
        "attribution": "hexgrad / Kokoro-82M; ONNX export by thewh1teagle; Japanese voice jf_alpha.",
        "synthesis": {"voice": "jf_alpha", "speed": 0.95, "pitch": "original"},
        "format": {"codec": "mp3", "sampleRate": 24000, "channels": 1, "bitrate": 48000},
        "complete": not errors and len(ordered_entries) == expected_words and file_digest(source) == source_hash,
        "sourceSha256": source_hash,
        "expectedWords": expected_words,
        "packages": {
            name: importlib.metadata.version(name)
            for name in ["pyopenjtalk-plus", "imageio-ffmpeg", "kokoro-onnx", "misaki", "onnxruntime", "unidic-lite"]
        },
        "pronunciation": {
            "dictionaryMatches": sum(row["basis"] == "dictionary" for row in pronunciation_audit),
            "kanaFallbacks": sum(row["basis"] == "kana" for row in pronunciation_audit),
            "policy": "Use spelling only when Open JTalk and UniDic readings match supplied kana; otherwise synthesize explicit kana. Pitch accent is model-predicted, not certified.",
        },
        "entries": ordered_entries,
    }
    write_json_atomic(TOOL_ROOT / "pronunciation-audit.json", pronunciation_audit)
    write_json_atomic(output / "index.json", manifest)
    if manifest["complete"]:
        current_ids = set(entries)
        for stale in output.glob("cjt-*.mp3"):
            if re.fullmatch(r"cjt-[0-9a-f]{16}", stale.stem) and stale.stem not in current_ids:
                stale.unlink()
    if errors:
        write_json_atomic(TOOL_ROOT / "errors.json", errors)
    elif (TOOL_ROOT / "errors.json").exists():
        (TOOL_ROOT / "errors.json").unlink()
    print(json.dumps({
        "complete": manifest["complete"], "files": len(ordered_entries),
        "bytes": sum(entry["bytes"] for entry in ordered_entries),
        "errors": len(errors), "elapsedSeconds": round(time.monotonic() - started, 1),
        "manifest": str(output / "index.json"),
    }), flush=True)
    return 1 if errors or (not args.limit and not manifest["complete"]) else 0


if __name__ == "__main__":
    raise SystemExit(main())
