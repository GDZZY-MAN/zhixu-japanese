"""Source-extraction regression checks: python tools/content/test_wordlist.py."""
import json
import unittest

from extract_wordlist import ROOT, parse, split_row


class WordListExtractionTests(unittest.TestCase):
    def test_multiple_entries_in_same_printed_cell_stay_separate(self):
        self.assertEqual(split_row("＊ いき【息】 いぎ【意義】"), ["* いき【息】", "いぎ【意義】"])

    def test_etymology_spaces_do_not_create_extra_entries(self):
        self.assertEqual(split_row("* アイスクリーム【ice cream】"), ["* アイスクリーム【ice cream】"])
        word = parse("* アイスクリーム【ice cream】")
        self.assertEqual(word["written"], "アイスクリーム")
        self.assertTrue(word["core"])

    def test_shared_okurigana_is_restored(self):
        word = parse("* あげる【上・揚・挙げる】")
        self.assertEqual(word["variants"][:3], ["上げる", "揚げる", "挙げる"])

    def test_optional_loanword_prefix_and_long_vowel(self):
        self.assertEqual(parse("* (アル)バイト【徳 Arbeit】")["kana"], "アルバイト")
        self.assertEqual(parse("* コンピュータ(ー)【computer】")["readings"], ["コンピュータ", "コンピューター"])

    def test_filler_is_not_collapsed_into_demonstrative(self):
        self.assertEqual(parse("* あの(う)")["kana"], "あのう")
        self.assertEqual(parse("* あの")["kana"], "あの")

    def test_etymology_language_and_part_of_speech_are_not_kanji_spellings(self):
        self.assertEqual(parse("* パン【葡 pão】")["written"], "パン")
        self.assertEqual(parse("ヨーロッパ【葡 Europa】")["written"], "ヨーロッパ")
        self.assertEqual(parse("テンポ【意 tempo】")["written"], "テンポ")
        word = parse("* はい[感]")
        self.assertEqual(word["written"], "はい")
        self.assertEqual(word["sourcePos"], "感")

    def test_audited_full_source_coverage_and_identity(self):
        words = json.loads((ROOT / "dist/data/words-source.json").read_text(encoding="utf-8"))
        report = json.loads((ROOT / "content-source/extraction-report.json").read_text(encoding="utf-8"))
        self.assertEqual(len(words), report["uniqueRows"])
        self.assertEqual(len({w["id"] for w in words}), len(words))
        self.assertEqual(report["rawRows"], report["uniqueRows"] + report["duplicatesRemoved"])
        self.assertEqual(sum(w["core"] for w in words), report["coreRows"])
        self.assertGreater(len(words), 4600)
        self.assertTrue(all(14 <= w["source"]["page"] <= 126 for w in words))
        self.assertTrue(all(w["kana"] and w["written"] and w["variants"] for w in words))
        self.assertTrue(all(not set(w["sourceFlags"]) - {"source-erratum-corrected"} for w in words))
        by_pair = {(w["kana"], w["written"]): w for w in words}
        self.assertIn(("あく", "開く"), by_pair)
        self.assertIn(("あく", "空く"), by_pair)
        self.assertNotEqual(by_pair[("あく", "開く")]["id"], by_pair[("あく", "空く")]["id"])
        self.assertIn(("あのう", "あのう"), by_pair)
        self.assertIn(("あの", "あの"), by_pair)
        self.assertIn(("あまい", "甘い"), by_pair)
        self.assertIn(("ピアノ", "ピアノ"), by_pair)


if __name__ == "__main__":
    unittest.main()
