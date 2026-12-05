"""Extract the university Japanese word list without mixing its two columns.

Run with Python 3.12 and pdfplumber, from the project root:
    python tools/content/extract_wordlist.py
The downloaded syllabus is retained for a repeatable, page-auditable build.
"""
from __future__ import annotations

import hashlib
import json
import re
import unicodedata
from collections import Counter
from pathlib import Path

import pdfplumber

ROOT = Path(__file__).resolve().parents[2]
PDF = ROOT / "content-source/cjt-syllabus-2023.pdf"
SOURCE_URL = "https://cet.neea.edu.cn/res/Home/2304/c9be2343532610fa7c6700e7b1074ae9.pdf"
OUT = ROOT / "dist/data/words-source.json"
CORRECTIONS = ROOT / "tools/content/wordlist-corrections.json"
KANA = r"\u3041-\u3096\u30a1-\u30fa\u30fc"


def norm(text: str) -> str:
    return unicodedata.normalize("NFKC", text).replace("\u3000", " ").strip()


def optional_forms(text: str) -> list[str]:
    """Preserve both forms of a parenthesized optional word fragment."""
    if not re.search(r"\([^()]*\)", text):
        return [text]
    return list(dict.fromkeys([
        re.sub(r"\(([^()]*)\)", "", text),
        text.replace("(", "").replace(")", ""),
    ]))


def parse(raw: str) -> dict:
    normalized = norm(raw)
    core = normalized.startswith("*")
    body = normalized.lstrip("* ").replace(" ", "")
    source_pos = None
    pos_match = re.search(r"\[([^\]]+)\]$", body)
    if pos_match and pos_match.group(1) in {"感", "副", "接", "名", "代", "連", "助"}:
        source_pos = pos_match.group(1)
        body = body[:pos_match.start()]
    body = body.replace("[", "【").replace("]", "】")
    match = re.fullmatch(r"([^【]+?)(?:【([^】]*)】)?", body)
    if not match:
        raise ValueError(f"Unparsed row: {raw!r}")
    reading, spelling = match.groups()
    readings = []
    for piece in re.split(r"[・/／]", reading):
        readings.extend(optional_forms(piece))
    readings = list(dict.fromkeys(x for x in readings if x))
    # When the optional fragment is the first half of a loanword, the complete
    # form is canonical: (アル)バイト -> アルバイト, with バイト retained.
    if (reading.startswith("(") or reading == "あの(う)") and len(readings) > 1:
        readings.reverse()
    canonical_reading = readings[0]
    variants: list[str] = []
    origin = None
    if spelling and re.search(r"[\u3400-\u9fff]", spelling) and not re.match(r"[法独徳荷露伊西英米葡意]?[A-Za-zÀ-ÿ]", spelling):
        parts = re.split(r"[・/／]", spelling)
        suffix = re.search(r"[ぁ-ゖー]+$", parts[-1])
        common_suffix = suffix.group() if suffix else ""
        for piece in parts:
            if common_suffix and re.fullmatch(r"[\u3400-\u9fff々]+", piece):
                piece += common_suffix
            variants.extend(optional_forms(piece))
        variants = list(dict.fromkeys(x for x in variants if x))
        written = variants[0]
    else:
        written = canonical_reading
        variants = list(readings)
        if spelling:
            origin = spelling
    flags = []
    if not re.fullmatch(f"[{KANA}]+", canonical_reading):
        flags.append("reading-has-nonkana")
    if not written:
        flags.append("empty-written-form")
    return {
        "kana": canonical_reading,
        "written": written,
        "variants": list(dict.fromkeys([written, *variants, *readings])),
        "readings": readings,
        "core": core,
        "sourceFlags": flags,
        **({"loanOrigin": origin} if origin else {}),
        **({"sourcePos": source_pos} if source_pos else {}),
    }


def split_row(raw: str) -> list[str]:
    # A handful of rows in the official PDF repeat two entries inside one
    # column. Keep them separate. Spaces in English etymologies stay intact.
    text = re.sub(r"\(\s+", "(", norm(raw))
    text = re.sub(r"\s+\)", ")", text)
    text = re.sub(rf"\)\s+(?=[{KANA}])", ")", text)
    return re.findall(r"(?:\*\s*)?[^\s【]+(?:【[^】]*】)?", text)


def main() -> None:
    corrections = json.loads(CORRECTIONS.read_text(encoding="utf-8")) if CORRECTIONS.exists() else {}
    rows = []
    heading_lines = []
    with pdfplumber.open(PDF) as doc:
        # PDF pages 14..126 (1-based), delimited by 词汇表 and 语法项目表.
        for index in range(13, 126):
            page = doc.pages[index]
            top = 230 if index == 13 else 60
            for label, left, right in [("left", 90, 303), ("right", 303, 555)]:
                column = page.crop((left, top, right, 767))
                for line in (column.extract_text(x_tolerance=1) or "").splitlines():
                    raw = norm(line)
                    if not raw:
                        continue
                    # Section headings are single kana centred in their cell.
                    # Single-kana entries with a meaning remain bracketed.
                    if re.fullmatch(r"[あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわん]", raw):
                        heading_lines.append({"page": index + 1, "column": label, "raw": raw})
                        continue
                    for candidate in split_row(raw):
                        corrected = corrections.get(candidate, {}).get("corrected", candidate)
                        word = parse(corrected)
                        if corrected != candidate:
                            word["sourceFlags"].append("source-erratum-corrected")
                        key = f"{word['kana']}\x1f{word['written']}"
                        word["id"] = "cjt-" + hashlib.sha256(key.encode("utf-8")).hexdigest()[:16]
                        word["source"] = {"url": SOURCE_URL, "page": index + 1, "column": label, "raw": candidate}
                        rows.append(word)

    unique: dict[str, dict] = {}
    duplicates = []
    for word in rows:
        existing = unique.get(word["id"])
        if existing:
            duplicates.append({"id": word["id"], "kana": word["kana"], "written": word["written"], "firstPage": existing["source"]["page"], "duplicatePage": word["source"]["page"], "coreConflict": existing["core"] != word["core"]})
            existing["core"] = existing["core"] or word["core"]
            existing["variants"] = list(dict.fromkeys([*existing["variants"], *word["variants"]]))
            existing.setdefault("sourceDuplicates", []).append(word["source"])
        else:
            unique[word["id"]] = word
    words = list(unique.values())
    words.sort(key=lambda w: (unicodedata.normalize("NFKC", w["kana"]).translate(str.maketrans({chr(i): chr(i - 96) for i in range(0x30a1, 0x30f7)})), w["written"]))
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(words, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    report = {
        "sourceUrl": SOURCE_URL,
        "sourceEdition": "2023",
        "sourceFileSha256": hashlib.sha256(PDF.read_bytes()).hexdigest(),
        "pdfPages": 213,
        "vocabularyPageRange": [14, 126],
        "syllabusClaimedCount": 4700,
        "rawRows": len(rows),
        "uniqueRows": len(words),
        "coreRows": sum(w["core"] for w in words),
        "extensionRows": sum(not w["core"] for w in words),
        "duplicatesRemoved": len(duplicates),
        "duplicates": duplicates,
        "skippedSectionHeadings": heading_lines,
        "flags": dict(Counter(flag for w in words for flag in w["sourceFlags"])),
        "flaggedWords": [{"id": w["id"], "kana": w["kana"], "written": w["written"], "source": w["source"], "flags": w["sourceFlags"]} for w in words if w["sourceFlags"]],
        "coreMappingBasis": "CJT4 syllabus selection principle: vocabulary bearing *; CJT6: complete vocabulary table. The vocabulary preface uses legacy 1–4/6 wording, retained here as a source inconsistency.",
    }
    (ROOT / "content-source/extraction-report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    (ROOT / "tools/content/source-audit.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({k: report[k] for k in ["rawRows", "uniqueRows", "coreRows", "extensionRows", "duplicatesRemoved", "flags"]}, ensure_ascii=False))


if __name__ == "__main__":
    main()
