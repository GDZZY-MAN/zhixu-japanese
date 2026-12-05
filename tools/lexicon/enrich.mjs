import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openZip, inspectPartialZip } from './zip.mjs';
import { normalizeKana, normalizeWritten, wordKeys, extractRecord, selectStudyEntry } from './extract.mjs';
import { parseCsv } from './csv.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const partial = process.argv.includes('--partial');
const sourcePath = resolve(ROOT, 'dist/data/words-source.json');
const archivePath = resolve(ROOT, 'lexicon-source/jitendex-zh.zip');
const expectedHash = '9872fc32d05e3f7ea9b5b70a253610e49d99b6eef7db519b96faad1bbec2b678';
const release = 'https://github.com/greyindex/jitendex-yomitan-zh/releases/tag/v2026.08.11-zh.4';
const sourceWords = JSON.parse(readFileSync(sourcePath, 'utf8'));
const sourceById = new Map(sourceWords.map(word => [word.id, word]));
if (!partial) {
  const hash = createHash('sha256').update(readFileSync(archivePath)).digest('hex');
  if (hash !== expectedHash) throw new Error(`Pinned dictionary checksum mismatch: ${hash}`);
}
const entries = partial ? inspectPartialZip(archivePath) : openZip(archivePath);
const targets = new Map();
const requiredReadings = new Set();
for (const word of sourceWords) {
  for (const key of wordKeys(word)) {
    if (!targets.has(key)) targets.set(key, []);
    targets.get(key).push(word.id);
  }
  for (const reading of word.readings ?? [word.kana]) requiredReadings.add(normalizeKana(reading));
}
const matches = new Map();
const requestedEntryIds = new Map();
const entryReadings = new Map();
const fullByReading = new Map();
const byReading = new Map();
let scanned = 0;
const banks = entries.filter(entry => /^term_bank_\d+\.json$/.test(entry.name)).sort((a, b) => Number(a.name.match(/\d+/)[0]) - Number(b.name.match(/\d+/)[0]));
for (const bank of banks) {
  const rows = JSON.parse(bank.read().toString('utf8'));
  for (const row of rows) {
    scanned++;
    const reading = normalizeKana(row[1] || row[0]);
    if (!requiredReadings.has(reading)) continue;
    const key = `${normalizeWritten(row[0])}\0${reading}`;
    const ids = targets.get(key) ?? [];
    for (const id of ids) {
      if (!requestedEntryIds.has(id)) requestedEntryIds.set(id, new Map());
      const source = sourceById.get(id);
      const score = normalizeWritten(source.written) === normalizeWritten(row[0]) ? 100 : 90;
      requestedEntryIds.get(id).set(`${row[6]}\0${reading}`, Math.max(score, requestedEntryIds.get(id).get(`${row[6]}\0${reading}`) ?? 0));
    }
    const extracted = extractRecord(row);
    if (!extracted.meanings.length) continue;
    const entryKey = `${row[6]}\0${reading}`;
    if (!entryReadings.has(entryKey) || extracted.score > entryReadings.get(entryKey).score) entryReadings.set(entryKey, extracted);
    if (!fullByReading.has(reading)) fullByReading.set(reading, new Map());
    const previousReading = fullByReading.get(reading).get(extracted.sequence);
    if (!previousReading || extracted.score > previousReading.score) fullByReading.get(reading).set(extracted.sequence, extracted);
    if (!byReading.has(reading)) byReading.set(reading, new Map());
    byReading.get(reading).set(`${row[0]}\0${row[6]}`, { written: row[0], kana: row[1] || row[0], entryId: String(row[6]), meanings: extracted.meanings.slice(0, 2) });
    for (const id of ids) {
      const source = sourceById.get(id);
      const matchScore = normalizeWritten(source.written) === normalizeWritten(row[0]) ? 100 : 90;
      if (!matches.has(id)) matches.set(id, new Map());
      const group = matches.get(id);
      const previous = group.get(extracted.sequence);
      if (!previous || matchScore > previous.matchScore) group.set(extracted.sequence, { ...extracted, matchScore });
    }
  }
}
// Yomitan often stores kana forms as redirect-only records. Follow the shared
// JMdict ID to the definition-bearing record with the SAME reading; never
// guess by reading alone across unrelated homophones.
for (const [id, requests] of requestedEntryIds) {
  if (!matches.has(id)) matches.set(id, new Map());
  for (const [key, matchScore] of requests) {
    const record = entryReadings.get(key);
    if (!record) continue;
    const group = matches.get(id);
    const source = sourceById.get(id);
    const preferKana = /^[ぁ-ゖー]+$/.test(source.written) && record.usuallyKana ? 1 : 0;
    const previous = group.get(record.sequence);
    if (!previous || matchScore + preferKana > previous.matchScore) group.set(record.sequence, { ...record, matchScore: matchScore + preferKana });
  }
}
// A syllabus headword written entirely in kana explicitly leaves orthography
// unspecified. Resolve its reading to JMdict's canonical headword; prefer
// common, usually-kana entries over rare sound-alike words. Kanji headwords
// continue to require exact spelling and reading.
for (const source of sourceWords.filter(word => !/\p{Script=Han}/u.test(word.written))) {
  if (!matches.has(source.id)) matches.set(source.id, new Map());
  const group = matches.get(source.id);
  for (const reading of source.readings ?? [source.kana]) {
    for (const record of fullByReading.get(normalizeKana(reading))?.values() ?? []) {
      const matchScore = 100 + (/^[ぁ-ゖー]+$/.test(source.written) && record.usuallyKana ? 1 : 0);
      const previous = group.get(record.sequence);
      if (!previous || matchScore > previous.matchScore || matchScore === previous.matchScore && record.score > previous.score) group.set(record.sequence, { ...record, matchScore });
    }
  }
}

const overrideFiles = readdirSync(resolve(ROOT, 'tools/lexicon')).filter(name => /^overrides(?:-[a-z]+)?\.json$/.test(name)).sort();
const overrides = {};
for (const file of overrideFiles) {
  for (const [key, value] of Object.entries(JSON.parse(readFileSync(resolve(ROOT, 'tools/lexicon', file), 'utf8')))) overrides[key] = { ...overrides[key], ...value };
}
const editorialExamples = resolve(ROOT, 'tools/lexicon/editorial-examples.tsv');
if (existsSync(editorialExamples)) {
  for (const line of readFileSync(editorialExamples, 'utf8').trim().split(/\r?\n/).slice(1)) {
    const [key, ja, zh] = line.split('\t');
    if (!key || !ja || !zh) throw new Error(`Malformed editorial example: ${line}`);
    overrides[key] = { ...overrides[key], example: { ja, zh } };
  }
}
const report = { partial, banks: banks.length, scanned, total: sourceWords.length, matched: 0, missingDefinitions: [], missingExamples: [], overridesApplied: 0 };
const reviewPath = resolve(ROOT, 'lexicon-source/jitendex-uncertain.csv');
const upstreamReviews = existsSync(reviewPath) ? parseCsv(readFileSync(reviewPath, 'utf8')) : [];
const reviewsByEntry = new Map();
for (const review of upstreamReviews) {
  if (!reviewsByEntry.has(review.jmdict_id)) reviewsByEntry.set(review.jmdict_id, []);
  reviewsByEntry.get(review.jmdict_id).push(review);
}
const selectedReviews = [];
const words = sourceWords.map(source => {
  const candidates = [...(matches.get(source.id)?.values() ?? [])];
  const selected = selectStudyEntry(candidates);
  const override = overrides[source.id] ?? overrides[`${source.written}|${source.kana}`];
  const lexical = selected ? {
    dictionary: 'Jitendex 日中辞典（社区中文版）', version: 'v2026.08.11-zh.4', url: release,
    entryIds: selected.dictionaryEntryIds, matchedWritten: selected.matchedWritten, license: 'CC-BY-SA-4.0',
  } : null;
  const word = {
    ...source,
    meanings: selected?.meanings ?? [], pos: selected?.pos ?? '', posCodes: selected?.posCodes ?? [],
    example: selected?.example ?? null,
    lexicalSource: lexical,
  };
  if (override) {
    if (override.meanings) word.meanings = override.meanings;
    if (override.pos) { word.pos = override.pos; word.posCodes = []; }
    if (override.posCodes) word.posCodes = override.posCodes;
    if (override.example) word.example = { ...override.example, source: '本项目编写', license: 'CC-BY-SA-4.0' };
    word.editorial = override.note ?? '项目补充并核对';
    if (override.meanings || !lexical) word.lexicalSource = { dictionary: '本项目编写或校订', license: 'CC-BY-SA-4.0', ...(lexical ? { upstreamMatch: lexical } : {}) };
    report.overridesApplied++;
  }
  if (word.lexicalSource?.entryIds?.length) {
    const relevant = word.lexicalSource.entryIds.flatMap(id => reviewsByEntry.get(id) ?? []).filter(review => {
      if (review.kind === 'gloss') return word.meanings.some(meaning => meaning === review.reviewed_zh_before_dedup);
      return review.source_ja === word.example?.ja;
    });
    if (relevant.length) {
      word.reviewNotes = [...new Set(relevant.map(review => review.reviewer_note_unverified))];
      selectedReviews.push({ id: word.id, written: word.written, kana: word.kana, meanings: word.meanings, example: word.example, notes: word.reviewNotes });
    }
  }
  if (!word.meanings.length) report.missingDefinitions.push({
    id: source.id, written: source.written, kana: source.kana, variants: source.variants, readings: source.readings,
    page: source.source.page, raw: source.source.raw,
    candidates: [...new Map((source.readings ?? [source.kana]).flatMap(reading => [...(byReading.get(normalizeKana(reading))?.values() ?? [])]).map(item => [item.entryId, item])).values()].slice(0, 15),
  });
  else report.matched++;
  if (!word.example?.ja || !word.example?.zh) report.missingExamples.push({ id: word.id, written: word.written, kana: word.kana, meanings: word.meanings, pos: word.pos, lexicalSource: word.lexicalSource });
  return word;
});
mkdirSync(resolve(ROOT, 'tools/lexicon/reports'), { recursive: true });
writeFileSync(resolve(ROOT, `tools/lexicon/reports/${partial ? 'partial-' : ''}coverage.json`), JSON.stringify(report, null, 2) + '\n');
writeFileSync(resolve(ROOT, 'tools/lexicon/reports/upstream-review.json'), JSON.stringify(selectedReviews, null, 2) + '\n');
if (!partial) {
  writeFileSync(resolve(ROOT, 'dist/data/words.json'), JSON.stringify(words) + '\n');
  const attribution = {
    version: 1,
    license: 'CC-BY-SA-4.0',
    copyright: '© CC BY-SA 4.0 Stephen Kraus 2023–2026; greyindex community Chinese localization; CJT PWA editorial additions.',
    sources: [
      { title: 'Jitendex / JMdict 中文本地化', url: release, license: 'CC-BY-SA-4.0', note: '中文释义和译文经社区模型翻译、复校；结构检查不等于人工语义核验。' },
      { title: 'JMdict — Electronic Dictionary Research and Development Group', url: 'https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project', license: 'CC-BY-SA-4.0' },
      { title: 'Tatoeba Project contributors', url: 'https://tatoeba.org/', license: 'CC-BY-2.0-FR', note: '每条例句保留 Tatoeba 句子 ID 和原链接；中文译文来自上述社区本地化。' },
    ],
    pinnedArchive: { sha256: expectedHash, release },
    generatedAt: new Date().toISOString(),
    coverage: { total: report.total, definitions: report.matched, examples: report.total - report.missingExamples.length },
    editorialExamples: words.filter(word => word.example?.source === '本项目编写').length,
    editorialMeanings: words.filter(word => word.lexicalSource?.dictionary === '本项目编写或校订').length,
    upstreamReviewNotes: { words: selectedReviews.length, url: 'https://github.com/greyindex/jitendex-yomitan-zh/blob/v2026.08.11-zh.4/reports/2026-09-27/uncertain.csv' },
    notices: [
      '词汇范围来自教育部教育考试院公布的大纲；本项目不是考试官方产品。',
      '中文释义与大部分例句译文来自开放词典社区的模型本地化，并非逐条人工核验。项目补充与校订在词条中单独标记。',
      'Tatoeba 例句保留原句链接与 CC BY 2.0 FR 许可；本项目编写的例句与衍生词库按 CC BY-SA 4.0 提供。',
    ],
    licenseFiles: ['data/licenses/jitendex-LICENSE.txt', 'data/licenses/jitendex-NOTICE.md', 'data/licenses/upstream-index.json'],
  };
  writeFileSync(resolve(ROOT, 'dist/data/lexicon-attribution.json'), JSON.stringify(attribution, null, 2) + '\n');
  writeFileSync(resolve(ROOT, 'dist/data/attribution.json'), JSON.stringify(attribution, null, 2) + '\n');
  mkdirSync(resolve(ROOT, 'dist/data/licenses'), { recursive: true });
  for (const [input, output] of [['jitendex-license.txt', 'jitendex-LICENSE.txt'], ['jitendex-notice.md', 'jitendex-NOTICE.md']]) {
    writeFileSync(resolve(ROOT, 'dist/data/licenses', output), readFileSync(resolve(ROOT, 'lexicon-source', input)));
  }
  writeFileSync(resolve(ROOT, 'dist/data/licenses/upstream-index.json'), entries.find(entry => entry.name === 'index.json').read());
}
console.log(JSON.stringify({ partial, banks: banks.length, scanned, total: report.total, definitions: report.matched, examples: report.total - report.missingExamples.length, overrides: report.overridesApplied }));
