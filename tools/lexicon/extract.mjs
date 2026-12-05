/** Yomitan structured content → plain, attributed study data. No HTML injection. */
export function textOf(value) {
  if (value == null) return '';
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  if (Array.isArray(value)) return value.map(textOf).join('');
  if (value.tag === 'rt' || value.tag === 'rp') return '';
  if (value.tag === 'br') return '\n';
  return textOf(value.content);
}

export function findNodes(value, kind, found = []) {
  if (!value || typeof value !== 'object') return found;
  if (Array.isArray(value)) value.forEach(item => findNodes(item, kind, found));
  else {
    if (value.data?.content === kind) found.push(value);
    findNodes(value.content, kind, found);
  }
  return found;
}

export function normalizeKana(value) {
  return String(value).normalize('NFKC').replace(/[ァ-ヶ]/g, char => String.fromCharCode(char.charCodeAt(0) - 0x60)).replace(/[\s・･]/g, '');
}

export function normalizeWritten(value) {
  return String(value).normalize('NFKC').replace(/\s/g, '').replace(/[（(]([^）)]+)[）)]/g, '$1');
}

export function wordKeys(word) {
  const spellings = [...new Set([word.written, ...(word.variants ?? [])])];
  const hasKanji = /\p{Script=Han}/u.test(word.written);
  const validSpellings = hasKanji ? spellings.filter(value => /\p{Script=Han}/u.test(value)) : spellings;
  return validSpellings.flatMap(written => (word.readings ?? [word.kana]).map(kana => `${normalizeWritten(written)}\0${normalizeKana(kana)}`));
}

const exactPos = {
  n: '名词', 'n-pr': '专有名词', 'n-t': '时间名词', 'n-adv': '副词性名词', 'n-pref': '前缀', 'n-suf': '后缀',
  pn: '代词', num: '数词', ctr: '量词', adv: '副词', 'adv-to': '副词', prt: '助词', int: '感叹词', conj: '接续词',
  'adj-i': 'い形容词', 'adj-ix': 'い形容词', 'adj-na': 'な形容词', 'adj-no': 'の形容词', 'adj-pn': '连体词',
  'adj-t': 'たる形容词', 'adj-f': '连体词', 'adj-shiku': '古语形容词', 'adj-ku': '古语形容词',
  v1: '一段动词', 'v1-s': '一段动词', vs: 'する动词', 'vs-i': 'する动词', 'vs-s': 'する动词', 'vs-c': 'する动词',
  vk: '来る动词', vz: 'ずる动词', vi: '自动词', vt: '他动词', 'aux-v': '助动词', 'aux-adj': '形容词性助动词',
  aux: '助动词', exp: '表达', pref: '前缀', suf: '后缀', unc: '词语', cop: '判断词',
};

export function posLabel(codes) {
  return [...new Set(codes.map(code => exactPos[code] ?? (/^v5/.test(code) ? '五段动词' : /^v[24]/.test(code) ? '古语动词' : null)).filter(Boolean))].join('·') || '词语';
}

function cleanText(value) { return textOf(value).replace(/\[\d+(?:,\s*\d+)*\]/g, '').replace(/[ \t]+/g, ' ').replace(/\n+/g, '；').trim(); }

function examplesFrom(sense) {
  return findNodes(sense, 'example-sentence').map(node => {
    const ja = cleanText(findNodes(node, 'example-sentence-a')[0]);
    const zh = cleanText(findNodes(node, 'example-sentence-b')[0]);
    return {
      ja, zh,
      keyword: node.data?.['sentence-key'] ?? '',
      source: node.data?.['source-type'] === 'tat' ? 'tatoeba' : (node.data?.['source-type'] ?? 'Jitendex'),
      sourceId: node.data?.source ?? '',
      url: node.data?.['source-type'] === 'tat' ? `https://tatoeba.org/en/sentences/show/${node.data.source}` : '',
      license: node.data?.['source-type'] === 'tat' ? 'CC-BY-2.0-FR' : 'CC-BY-SA-4.0',
      translationSource: 'Jitendex 日中辞典社区本地化（模型翻译与复校）',
    };
  }).filter(example => example.ja && example.zh && /[ぁ-んァ-ヶ]/.test(example.ja) && /\p{Script=Han}/u.test(example.zh));
}

export function extractRecord(row) {
  const content = row[5];
  const codes = findNodes(content, 'part-of-speech-info').map(node => node.data.code);
  const senses = findNodes(content, 'sense').map(sense => {
    const meanings = findNodes(sense, 'glossary').flatMap(node => {
      const items = Array.isArray(node.content) ? node.content : [node.content];
      return items.map(cleanText).filter(Boolean);
    });
    const specialized = findNodes(sense, 'field-info').length > 0;
    const archaic = findNodes(sense, 'misc-info').some(node => ['arch', 'obs', 'obsc', 'rare'].includes(node.data?.code));
    return { meanings: [...new Set(meanings)], examples: examplesFrom(sense), specialized, archaic };
  }).filter(sense => sense.meanings.length);
  const uniqueSenses = [...new Map(senses.map(sense => [sense.meanings.join('\0'), sense])).values()];
  return {
    written: row[0], kana: row[1] || row[0], sequence: String(row[6]),
    score: Number(row[4]) || 0, codes, pos: posLabel(codes), senses: uniqueSenses,
    usuallyKana: findNodes(content, 'misc-info').some(node => node.data?.code === 'uk'),
    meanings: [...new Set(uniqueSenses.flatMap(sense => sense.meanings))],
  };
}

/** Prefer ordinary, short examples and avoid selecting another sense silently. */
export function selectStudyEntry(candidates) {
  const ordered = [...candidates].filter(item => item.meanings.length).sort((a, b) => b.matchScore - a.matchScore || b.score - a.score || a.sequence.localeCompare(b.sequence));
  if (!ordered.length) return null;
  const strongest = ordered[0].matchScore;
  // Identical written/readings can belong to distinct homographic entries.
  // Do not mix, for example, the pronoun 幾ら with the fish-roe word イクラ.
  const usable = ordered.filter(item => item.matchScore === strongest && item.sequence === ordered[0].sequence).slice(0, 4);
  const best = usable[0];
  const examples = usable.flatMap(record => record.senses.flatMap((sense, index) => sense.examples.map(example => ({
    record, sense, example,
    rank: (record.score / 100) + (index === 0 ? 8 : 0) + (example.ja.length >= 8 && example.ja.length <= 50 ? 3 : 0) - Math.max(0, example.ja.length - 60) / 20,
  }))));
  examples.sort((a, b) => b.rank - a.rank || a.example.ja.length - b.example.ja.length);
  const selectedExample = examples[0];
  const generalSenses = best.senses.filter((sense, index) => index === 0 || !sense.specialized && !sense.archaic).slice(0, 3);
  const meanings = [...new Set([
    ...best.senses[0].meanings.slice(0, 3),
    ...(selectedExample && selectedExample.sense !== best.senses[0] ? selectedExample.sense.meanings.slice(0, 2) : []),
    ...generalSenses.slice(1).flatMap(sense => sense.meanings.slice(0, 2)),
  ])].slice(0, 6);
  const posCodes = [...new Set(usable.flatMap(record => record.codes))];
  return {
    meanings, pos: posLabel(posCodes), posCodes,
    example: selectedExample?.example ?? null,
    dictionaryEntryIds: [...new Set(usable.map(record => record.sequence))],
    matchedWritten: best.written,
  };
}
