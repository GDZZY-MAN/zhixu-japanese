"""Regression checks for explicit readings and dictionary pitch distinctions."""

import unittest
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from generate import spoken_form, synthesis_text


class PronunciationTests(unittest.TestCase):
    def test_same_kana_keeps_distinct_dictionary_pitch(self):
        rain = synthesis_text({"written": "雨", "kana": "あめ"})
        candy = synthesis_text({"written": "飴", "kana": "あめ"})
        self.assertEqual(rain, ("雨", "dictionary"))
        self.assertEqual(candy, ("飴", "dictionary"))

    def test_polyphonic_kanji_uses_supplied_reading(self):
        self.assertEqual(
            synthesis_text({"written": "今日", "kana": "こんにち"}),
            ("こんにち", "kana"),
        )

    def test_source_optional_and_alternative_notation(self):
        self.assertEqual(spoken_form("（アル）バイト"), "アルバイト")
        self.assertEqual(spoken_form("インク・インキ"), "インク")

    def test_missing_reading_is_rejected(self):
        with self.assertRaises(ValueError):
            spoken_form("")


if __name__ == "__main__":
    unittest.main()
