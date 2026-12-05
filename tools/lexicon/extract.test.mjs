import test from 'node:test';
import assert from 'node:assert/strict';
import { textOf, normalizeKana, wordKeys, extractRecord, selectStudyEntry } from './extract.mjs';

test('ruby annotations never duplicate readings into the Japanese sentence', () => {
  assert.equal(textOf(['この', { tag: 'ruby', content: ['学校', { tag: 'rt', content: 'がっこう' }] }, 'は大きい。']), 'この学校は大きい。');
});

test('hiragana/katakana normalization preserves long vowels and voiced kana', () => {
  assert.equal(normalizeKana('ｶﾞｯｺｳ'), 'がっこう');
  assert.notEqual(normalizeKana('コート'), normalizeKana('こと'));
});

test('kanji homophones never fall back to an unrelated kana-only dictionary record', () => {
  const keys = wordKeys({ written: '橋', kana: 'はし', readings: ['はし'], variants: ['橋', 'はし'] });
  assert.deepEqual(keys, ['橋\0はし']);
  assert.ok(!keys.includes('箸\0はし'));
});

test('the example sense is included with definitions instead of silently changing meaning', () => {
  const choice = selectStudyEntry([{
    written: '走る', kana: 'はしる', sequence: '1', score: 200, matchScore: 100, codes: ['v5r', 'vi'], meanings: ['奔跑', '行驶'],
    senses: [ { meanings: ['奔跑'], examples: [] }, { meanings: ['行驶'], examples: [{ ja: 'この電車は速く走る。', zh: '这辆电车行驶得很快。' }] } ],
  }]);
  assert.deepEqual(choice.meanings, ['奔跑', '行驶']);
  assert.equal(choice.pos, '五段动词·自动词');
});

test('structured glossary extraction excludes reference glosses and keeps original sentence provenance', () => {
  const row = ['学校', 'がっこう', '', '', 200, [{ type: 'structured-content', content: [
    { tag: 'div', data: { content: 'part-of-speech-info', code: 'n' }, content: 'noun' },
    { tag: 'div', data: { content: 'sense' }, content: [
      { tag: 'ul', data: { content: 'glossary' }, content: [{ tag: 'li', content: '学校' }] },
      { tag: 'div', data: { content: 'xref-glossary' }, content: '不该混入的释义' },
      { tag: 'div', data: { content: 'example-sentence', 'source-type': 'tat', source: '123' }, content: [
        { tag: 'div', data: { content: 'example-sentence-a' }, content: '学校に行きます。' },
        { tag: 'div', data: { content: 'example-sentence-b' }, content: '我去学校。' },
      ] },
    ] },
  ] }], 1206730, ''];
  const record = extractRecord(row);
  assert.deepEqual(record.meanings, ['学校']);
  assert.equal(record.senses[0].examples[0].url, 'https://tatoeba.org/en/sentences/show/123');
  assert.equal(record.senses[0].examples[0].license, 'CC-BY-2.0-FR');
});
