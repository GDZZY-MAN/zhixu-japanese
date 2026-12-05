"""Regression checks for explicit readings and dictionary spelling selection."""

import unittest
from pathlib import Path
import sys
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
from generate import spoken_form, synthesis_text
from neural import phonemizer


class PronunciationTests(unittest.TestCase):
    def test_same_kana_keeps_distinct_dictionary_spelling(self):
        rain = synthesis_text({"written": "雨", "kana": "あめ"})
        candy = synthesis_text({"written": "飴", "kana": "あめ"})
        self.assertEqual(rain, ("雨", "dictionary"))
        self.assertEqual(candy, ("飴", "dictionary"))

    def test_polyphonic_kanji_uses_supplied_reading(self):
        self.assertEqual(
            synthesis_text({"written": "今日", "kana": "こんにち"}),
            ("こんにち", "kana"),
        )

    def test_disagreement_between_dictionaries_uses_explicit_reading(self):
        with patch("neural.dictionary_reading", return_value="ベツノヨミ"):
            self.assertEqual(synthesis_text({"written": "学校", "kana": "がっこう"}), ("がっこう", "kana"))

    def test_evening_greeting_and_particles_keep_natural_reading(self):
        # The final は in this greeting and the isolated particle are /wa/.
        self.assertTrue(phonemizer()("こんばんは")[0].endswith("βa"))
        self.assertEqual(phonemizer()("は")[0], "βa")
        self.assertEqual(phonemizer()("へ")[0], "e")
        self.assertIn("ː", phonemizer()("学校")[0])

    def test_source_optional_and_alternative_notation(self):
        self.assertEqual(spoken_form("（アル）バイト"), "アルバイト")
        self.assertEqual(spoken_form("インク・インキ"), "インク")

    def test_missing_reading_is_rejected(self):
        with self.assertRaises(ValueError):
            spoken_form("")


if __name__ == "__main__":
    unittest.main()
