"""Project-local Kokoro inference; never imported by the installed application."""

from pathlib import Path
import hashlib

MODEL_ROOT = Path(__file__).resolve().parent / "vendor/kokoro"
VOICE = "jf_alpha"
SPEED = 0.95
ASSETS = {
    "kokoro-v1.0.int8.onnx": "6e742170d309016e5891a994e1ce1559c702a2ccd0075e67ef7157974f6406cb",
    "voices-v1.0.bin": "bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d",
    "LICENSE": "cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30",
}
_engine = None
_phonemizer = None


def phonemizer():
    global _phonemizer
    if _phonemizer is None:
        from misaki.ja import JAG2P
        _phonemizer = JAG2P(version="cutlet")
    return _phonemizer


def dictionary_reading(text):
    return "".join(word.feature.kana or word.surface for word in phonemizer().cutlet.tagger(text))


def check_assets():
    for name, expected in ASSETS.items():
        path = MODEL_ROOT / name
        if not path.is_file() or hashlib.sha256(path.read_bytes()).hexdigest() != expected:
            raise RuntimeError(f"Missing or damaged Kokoro asset: {path}. Run tools/audio/setup.ps1.")


def synthesize(text):
    global _engine, _phonemizer
    if _engine is None:
        import onnxruntime as ort
        from kokoro_onnx import Kokoro

        # Four workers each get two threads, instead of each taking every CPU.
        options = ort.SessionOptions()
        options.intra_op_num_threads = 2
        options.inter_op_num_threads = 1
        session = ort.InferenceSession(
            str(MODEL_ROOT / "kokoro-v1.0.int8.onnx"), options,
            providers=["CPUExecutionProvider"],
        )
        _engine = Kokoro.from_session(session, str(MODEL_ROOT / "voices-v1.0.bin"))
        # Kokoro v1.0's Japanese voices use the cutlet phoneme inventory.
        phonemizer()
    phonemes, _ = phonemizer()(text)
    if not phonemes or "❓" in phonemes:
        raise ValueError(f"Unrecognized Japanese pronunciation: {text!r}")
    return _engine.create(phonemes, voice=VOICE, speed=SPEED, is_phonemes=True)
