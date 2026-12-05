import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const source = JSON.parse(readFileSync(resolve(root, 'dist/data/words-source.json'), 'utf8'));
const words = JSON.parse(readFileSync(resolve(root, 'dist/data/words.json'), 'utf8'));
const byKey = new Map(words.map(word => [`${word.written}|${word.kana}`, word]));
const attribution = JSON.parse(readFileSync(resolve(root, 'dist/data/attribution.json'), 'utf8'));

test('every official normalized entry keeps its ID, core flag and source', () => {
  assert.equal(words.length, source.length);
  assert.equal(new Set(words.map(word => word.id)).size, source.length);
  const sourceById = new Map(source.map(word => [word.id, word]));
  for (const word of words) {
    const original = sourceById.get(word.id);
    assert.ok(original, word.id);
    assert.equal(word.core, original.core, word.id);
    assert.deepEqual(word.source, original.source, word.id);
  }
});

test('all words have actual Chinese definitions, usable Japanese/Chinese examples and provenance', () => {
  for (const word of words) {
    const label = `${word.written}|${word.kana}`;
    assert.ok(word.meanings.length && word.meanings.every(meaning => typeof meaning === 'string' && meaning.trim()), label);
    assert.ok(/\p{Script=Han}/u.test(word.meanings.join('')), label);
    assert.ok(word.pos.trim(), label);
    assert.ok(word.example.ja.trim() && /[ぁ-んァ-ヶ]/.test(word.example.ja), label);
    assert.ok(word.example.zh.trim() && /\p{Script=Han}/u.test(word.example.zh), label);
    assert.ok(word.example.source && word.example.license, label);
    assert.ok(word.lexicalSource.dictionary && word.lexicalSource.license, label);
    assert.doesNotMatch(word.example.zh, /\[\d+\]/, label);
    assert.doesNotMatch(word.example.ja, /(?:という言葉を覚え|の意味を辞書で調べ)/, label);
    if (word.example.source === 'tatoeba') assert.match(word.example.url, /^https:\/\/tatoeba\.org\/en\/sentences\/show\/\d+$/);
  }
});

test('homophonic kanji remain separate and keep their actual everyday meanings', () => {
  assert.notEqual(byKey.get('橋|はし').id, byKey.get('箸|はし').id);
  assert.match(byKey.get('橋|はし').meanings.join(''), /桥/);
  assert.match(byKey.get('箸|はし').meanings.join(''), /筷/);
  assert.notEqual(byKey.get('会う|あう').id, byKey.get('合う|あう').id);
});

test('kana-only matching does not expose the rare fish, plant root, roe, or hardware bus meanings', () => {
  assert.match(byKey.get('あら|あら').meanings.join(''), /哎呀|咦/);
  assert.match(byKey.get('いい|いい').meanings.join(''), /好/);
  assert.equal(byKey.get('あのう|あのう').pos, '感叹词');
  assert.match(byKey.get('ね|ね').pos, /助词|感叹词/);
  assert.doesNotMatch(byKey.get('ね|ね').meanings.join(''), /植物/);
  assert.match(byKey.get('いくら|いくら').meanings.join(''), /多少/);
  assert.doesNotMatch(byKey.get('いくら|いくら').meanings.join(''), /鱼卵/);
  assert.match(byKey.get('バス|バス').meanings.join(''), /公共汽车/);
  assert.doesNotMatch(byKey.get('バス|バス').meanings.join(''), /总线/);
  assert.match(byKey.get('グランド|グランド').meanings.join(''), /操场|运动场/);
});

test('source/license coverage agrees with the generated data and preserves full notices', () => {
  assert.equal(attribution.coverage.total, words.length);
  assert.equal(attribution.coverage.definitions, words.length);
  assert.equal(attribution.coverage.examples, words.length);
  assert.equal(attribution.editorialExamples, words.filter(word => word.example.source === '本项目编写').length);
  assert.equal(attribution.editorialMeanings, words.filter(word => word.lexicalSource.dictionary === '本项目编写或校订').length);
  assert.match(readFileSync(resolve(root, 'dist/data/licenses/jitendex-NOTICE.md'), 'utf8'), /Stephen Kraus/);
  assert.match(readFileSync(resolve(root, 'dist/data/licenses/jitendex-NOTICE.md'), 'utf8'), /Tatoeba/);
  assert.match(readFileSync(resolve(root, 'dist/data/licenses/jitendex-LICENSE.txt'), 'utf8'), /CC BY-SA 4.0/);
});
