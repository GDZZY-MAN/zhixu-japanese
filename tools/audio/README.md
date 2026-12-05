# Offline Japanese neural recordings

The word pack uses Kokoro-82M v1.0 (INT8 ONNX) with Japanese voice `jf_alpha`.
Synthesis runs locally at build time, at 0.95 speed and the original pitch.
The installed PWA only plays MP3 files; it needs no Python, device voice,
online speech API, or model download.

## Setup and rebuild

From the project root on Windows, run `tools/audio/setup.ps1`. This installs
project-local Python 3.12, the pinned dependencies in requirements.txt, and the
model assets. `setup_models.py` verifies their pinned SHA-256 hashes, including
already downloaded files. Dependencies and model files stay under `vendor/`
and are excluded from Git and site archives.

    .\tools\audio\vendor\python\python.exe tools/audio/generate.py --workers 4 --output tools/audio/cache/neural-pack
    .\tools\audio\vendor\python\python.exe tools/audio/verify.py --manifest tools/audio/cache/neural-pack/index.json
    .\tools\audio\vendor\python\python.exe tools/audio/test_pronunciation.py

Generate and verify in the staging directory first. After successful checks,
back up the old `dist/audio/`, replace it with the complete staged directory,
then run `npm.cmd run build`, `npm.cmd test`, and `npm.cmd run test:browser`.
Publish the entire release together. Existing installations can select
“我的 → 检查更新” to download their selected level's new recordings.

The generator's default input is `dist/data/words-source.json`; `--input` and
`--output` override the paths. `--limit 12` produces a small sample with
`complete: false`; always use a separate output directory for samples.
Never publish an incomplete manifest as a complete offline word pack.

## Pronunciation and audio

- Preserve the listed kana reading. Use the written word only when both
  Open JTalk and UniDic readings agree with the supplied kana; otherwise use
  explicit kana. Optional kana are included; the first alternative is used.
- Use Misaki's cutlet phonemes, matching the Kokoro v1.0 Japanese voices.
  Keep normal Japanese text processing for greetings and particles.
- Pitch accent is predicted by the neural model, not individually certified.
  These are synthesized pronunciations, not recordings of a human teacher.
- Leave short margins at both ends and apply bounded peak normalization.
  Encode mono MP3 at 24 kHz / 48 kbit/s.
- Cache by selected synthesis text and a version fingerprint including model,
  voice, speed, processing, and encoding settings. Reruns resume completed work.
- Write each stable word-ID MP3 and an index with byte counts and SHA-256.
  Exit unsuccessfully on any missing/failed recording or changed input.

`verify.py` checks every file's hash and decodes 24 representative recordings;
`--decode-all` decodes all recordings. It also supports staged manifests.
Each of the four inference workers uses two CPU threads to avoid oversubscription.

## Sources and licensing

Model: [hexgrad / Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M),
Apache License 2.0. ONNX export and voice vectors:
[thewh1teagle / kokoro-onnx](https://github.com/thewh1teagle/kokoro-onnx).
Japanese text processing uses Misaki / cutlet and Open JTalk / UniDic.
Retain `dist/audio/NOTICE.txt` and `LICENSE-Kokoro.txt` with the recordings.
The original authors do not endorse this application.
