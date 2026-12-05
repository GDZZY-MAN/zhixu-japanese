# Offline word recordings

This build tool generates the PWA's Japanese word audio ahead of time with Open
JTalk and HTS Voice Mei. It never calls an online speech API. The installed PWA
plays ordinary MP3 files and needs neither Python nor a Japanese device voice.

## Rebuild

Use Python 3.12 with the pinned requirements.txt installed in an isolated
environment. On this checkout a project-local portable runtime is available.
On a fresh Windows checkout, run tools/audio/setup.ps1 to install the same
project-local runtime and dependencies; no system Python installation is needed.

    .\tools\audio\vendor\python\python.exe -m pip install -r .\tools\audio\requirements.txt
    .\tools\audio\vendor\python\python.exe .\tools\audio\generate.py --workers 4
    .\tools\audio\vendor\python\python.exe .\tools\audio\verify.py
    .\tools\audio\vendor\python\python.exe .\tools\audio\test_pronunciation.py

The input defaults to dist/data/words-source.json. Every entry needs a stable id
and its Japanese kana reading. --input and --output override paths. --limit 8
produces a small sample; its manifest is explicitly marked incomplete. Do not
publish an incomplete manifest as a complete offline word pack.

The generator:

- Checks the written word's dictionary reading against the source kana.
- Uses the written word when those readings match, preserving dictionary pitch
  distinctions such as 雨 versus 飴. Otherwise it synthesizes the explicit kana,
  preventing a multi-reading kanji word from silently using another reading.
- Uses the first alternative when the source lists multiple readings.
- Includes optional kana in parentheses, such as (アル)バイト.
- Caches recordings by selected synthesis text and synthesis-version
  fingerprint, so a rerun resumes completed work.
- Encodes mono MP3 at 24 kHz / 48 kbit/s.
- Writes dist/audio/<word-id>.mp3, index.json, NOTICE.txt, and LICENSE-Mei.txt.
  The manifest records every file's byte count and SHA-256.
- Exits unsuccessfully if any reading failed. The complete flag becomes true
  only when all input word IDs have recordings.

verify.py hashes every output file and asks FFmpeg to decode the first eight
and up to sixteen deterministically selected additional recordings. Pass
--decode-all for a full decode pass.

## License and distribution

Mei is credited to the MMDAgent Project Team / Nagoya Institute of Technology,
Department of Computer Science (2009–2013), under CC BY 3.0. Retain the generated
notice and license with the distributed recordings. The original authors do not
endorse this app. These are synthesized pronunciations, not human recordings.

The portable runtime, downloaded packages, FFmpeg binary, intermediate cache,
and sample input are build tooling and must not be included in Site archives.
Only dist/audio/ is needed at runtime.

On Windows, the native HTS engine cannot open a UTF-8 voice filename containing
CJK characters. The generator stages only the Mei voice file in an ASCII
temporary directory before worker startup. Generated MP3 files and all
persistent build dependencies remain in this project. The optional ONNX
"Nani prediction" component is unnecessary because the source provides explicit
kana readings; its import warning does not indicate a synthesis failure.
