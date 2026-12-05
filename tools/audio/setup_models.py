"""Download pinned local inference assets; no model files are shipped to users."""

import hashlib
from pathlib import Path
import sys
from urllib.request import Request, urlopen

sys.path.insert(0, str(Path(__file__).resolve().parent))
from neural import ASSETS, MODEL_ROOT

BASE = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/"


def main():
    MODEL_ROOT.mkdir(parents=True, exist_ok=True)
    for name, expected in ASSETS.items():
        target = MODEL_ROOT / name
        if target.is_file() and hashlib.sha256(target.read_bytes()).hexdigest() == expected:
            print(f"Verified {name}", flush=True)
            continue
        url = "https://www.apache.org/licenses/LICENSE-2.0.txt" if name == "LICENSE" else BASE + name
        temporary = target.with_suffix(target.suffix + ".download")
        digest = hashlib.sha256()
        with urlopen(Request(url, headers={"User-Agent": "kotoba-audio-build/1"}), timeout=120) as source, temporary.open("wb") as output:
            while chunk := source.read(1024 * 1024):
                output.write(chunk)
                digest.update(chunk)
        if digest.hexdigest() != expected:
            raise RuntimeError(f"Checksum mismatch: {name}. Download was not installed.")
        temporary.replace(target)
        print(f"Installed {name}", flush=True)


if __name__ == "__main__":
    main()
