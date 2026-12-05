"""Download and verify the exact official syllabus used by the source audit."""
import hashlib
from pathlib import Path
import urllib.request

ROOT = Path(__file__).resolve().parents[2]
DEST = ROOT / "content-source/cjt-syllabus-2023.pdf"
URL = "https://cet.neea.edu.cn/res/Home/2304/c9be2343532610fa7c6700e7b1074ae9.pdf"
SHA256 = "a8d0c363dc0cf579ba4a5801ed7f97f47959f99c13d846a2fe0b0073cb99f7d1"


def verified(data: bytes) -> bool:
    return data.startswith(b"%PDF-") and hashlib.sha256(data).hexdigest() == SHA256


if __name__ == "__main__":
    if DEST.exists() and verified(DEST.read_bytes()):
        print("Official PDF already cached and verified.")
    else:
        request = urllib.request.Request(URL, headers={"User-Agent": "KotobaCJT/1.0 (vocabulary-source-rebuild)"})
        with urllib.request.urlopen(request, timeout=90) as response:
            data = response.read()
        if not verified(data):
            raise RuntimeError("The downloaded PDF differs from the audited 2023 edition. Review it before changing the expected hash.")
        DEST.parent.mkdir(parents=True, exist_ok=True)
        temporary = DEST.with_suffix(".pdf.part")
        temporary.write_bytes(data)
        temporary.replace(DEST)
        print(f"Official PDF downloaded and verified ({len(data):,} bytes).")
