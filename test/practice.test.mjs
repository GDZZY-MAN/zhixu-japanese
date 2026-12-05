import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPractice, PRACTICE_MODES } from '../dist/lib/practice.js';

const words = Array.from({ length: 15 }, (_, i) => ({ id: `w-${i}`, kana: `かな${i}`, written: `単語${i}`, meanings: [`含义${i}独立`] }));
test('each question has exactly one correct ID and four distinct choices in every mode', () => {
  for (const mode of Object.keys(PRACTICE_MODES)) {
    const questions = buildPractice(words, mode, { random: () => 0.3 });
    assert.equal(questions.length, 10);
    for (const question of questions) {
      assert.equal(new Set(question.choices.map(choice => choice.label)).size, 4);
      assert.equal(question.choices.filter(choice => choice.id === question.correctId).length, 1);
    }
  }
});

test('listening never places an identical reading in distractors', () => {
  const homophone = { ...words[0], id: 'homophone', written: '同音词', meanings: ['另一个意思'] };
  const pool = [...words, homophone];
  const questions = buildPractice(pool, 'listening', { targetIds: new Set(['w-0']), random: () => 0.2 });
  assert.ok(questions.length);
  assert.ok(!questions[0].choices.some(choice => choice.id === 'homophone'));
});
