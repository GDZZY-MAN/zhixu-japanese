import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, gradeWord, DAY_MS, buildQueue, dayKey, statsFor, recordPractice, startSession } from '../dist/lib/scheduler.js';

const now = new Date(2026, 10, 28, 10).getTime();
const words = Array.from({ length: 30 }, (_, index) => ({ id: `word-${index}`, jlpt: index < 25 ? 'n5' : 'n1', levels: index===0 ? ['n5','n1'] : [index < 25 ? 'n5' : 'n1'] }));

test('new word progresses through 1,3,7,14,30,60 days; highest stage repeats', () => {
  const state = emptyState(now);
  for (const days of [1, 3, 7, 14, 30, 60, 60]) assert.equal(gradeWord(state, 'word-0', 'remember', now).dueAt - now, days * DAY_MS);
  assert.equal(state.activity[dayKey(now)].newIds.length, 1);
  assert.equal(state.activity[dayKey(now)].reviewIds.length, 1);
});

test('forget resets stage; fuzzy retains stage and schedules 24 hours later', () => {
  const state = emptyState(now);
  gradeWord(state, 'word-0', 'remember', now);
  const fuzzy = gradeWord(state, 'word-0', 'fuzzy', now);
  assert.equal(fuzzy.stage, 0);
  assert.equal(fuzzy.dueAt, now + DAY_MS);
  const forgotten = gradeWord(state, 'word-0', 'forget', now);
  assert.equal(forgotten.dueAt, now + 600000);
  assert.equal(forgotten.stage, -1);
  assert.equal(gradeWord(state, 'word-0', 'remember', now).dueAt, now + DAY_MS);
});

test('due reviews precede unseen words and daily limits do not recount repeats', () => {
  const state = emptyState(now);
  state.settings.dailyNew = 5;
  gradeWord(state, 'word-9', 'remember', now - 4 * DAY_MS);
  gradeWord(state, 'word-1', 'remember', now);
  const queue = buildQueue(state, words, now);
  assert.equal(queue[0], 'word-9');
  assert.equal(queue.length, 5);
  gradeWord(state, 'word-1', 'forget', now);
  assert.equal(statsFor(state, words, now).newToday, 1);
  assert.equal(buildQueue(state, words, now + DAY_MS).length, 7);
});

test('JLPT levels share progress; unfinished sessions resume', () => {
  const state = emptyState(now);
  gradeWord(state, 'word-0', 'remember', now);
  assert.equal(statsFor(state, words, now).learned, 1);
  state.settings.exam = 'n1';
  assert.equal(statsFor(state, words, now).learned, 1);
  const session = startSession(state, words, now);
  session.cursor = 2;
  assert.equal(startSession(state, words, now).cursor, 2);
});

test('practice logs weak dimensions without silently changing spaced-review schedule', () => {
  const state = emptyState(now);
  recordPractice(state, 'word-0', 'spelling', false, { now });
  recordPractice(state, 'word-0', 'listening', false, { now });
  assert.equal(state.mistakes['word-0'].reading.count, 1);
  assert.equal(Object.keys(state.progress).length, 0);
  recordPractice(state, 'word-0', 'reading', true, { weakOnly: true, now });
  assert.equal(state.mistakes['word-0'].reading, undefined);
  assert.equal(state.mistakes['word-0'].listening.count, 1);
});
