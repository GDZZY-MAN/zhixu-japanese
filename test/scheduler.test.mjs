import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, gradeWord, DAY_MS, buildQueue, dayKey, statsFor, recordPractice, startSession, setDailyNew, reconcileSession } from '../dist/lib/scheduler.js';

const now = new Date(2026, 10, 28, 10).getTime();
const words = Array.from({ length: 30 }, (_, index) => ({ id: `word-${index}`, jlpt: index < 25 ? 'n5' : 'n1', levels: index===0 ? ['n5','n1'] : [index < 25 ? 'n5' : 'n1'] }));

test('zero target keeps due reviews and changing targets rebuilds unfinished sessions without losing completed work', () => {
  const state = emptyState(now);
  gradeWord(state, 'word-9', 'remember', now - 4 * DAY_MS);
  gradeWord(state, 'word-1', 'remember', now);
  startSession(state, words, now);
  setDailyNew(state, 0);
  assert.equal(state.session, null);
  assert.deepEqual(startSession(state, words, now).ids, ['word-9']);
  assert.equal(statsFor(state, words, now).newToday, 1);
  setDailyNew(state, 1);
  assert.deepEqual(startSession(state, words, now).ids, ['word-9']);
  setDailyNew(state, 1000);
  assert.equal(startSession(state, words, now).ids.length, 24);
  const many = Array.from({ length: 1100 }, (_, i) => ({ id: `large-${i}`, jlpt: 'n5' }));
  const fresh = emptyState(now); setDailyNew(fresh, 1000);
  assert.equal(buildQueue(fresh, many, now).length, 1000);
  for (const value of [-1, 1001, 0.5, NaN, '0']) assert.throws(() => setDailyNew(fresh, value));
});

test('resuming a stale session respects a zero target and retains due reviews', () => {
  const state = emptyState(now);
  gradeWord(state, 'word-9', 'remember', now - 4 * DAY_MS);
  startSession(state, words, now);
  // A synchronized setting or old persisted session can bypass setDailyNew.
  state.settings.dailyNew = 0;
  assert.deepEqual(startSession(state, words, now).ids, ['word-9']);
  const fresh = emptyState(now);
  startSession(fresh, words, now);
  fresh.settings.dailyNew = 0;
  assert.equal(startSession(fresh, words, now), null);
});

test('a reduced target trims only pending new words and keeps completed progress', () => {
  const state = emptyState(now);
  const session = startSession(state, words, now);
  for (let i = 0; i < 3; i++) gradeWord(state, session.ids[session.cursor++], 'remember', now);
  session.revealed = true;
  state.settings.dailyNew = 5;
  const resumed = startSession(state, words, now);
  assert.equal(resumed.cursor, 3);
  assert.equal(resumed.ids.length - resumed.cursor, 2);
  assert.equal(resumed.revealed, true, 'keep the revealed answer when the current card remains');
  assert.equal(statsFor(state, words, now).newToday, 3);
  assert.equal(Object.keys(state.progress).length, 3);
});

test('new words learned on another device also reduce the allowance of an existing session', () => {
  const state = emptyState(now);
  const session = startSession(state, words, now);
  gradeWord(state, 'word-24', 'remember', now);
  const resumed = startSession(state, words, now);
  assert.strictEqual(resumed, session);
  assert.equal(resumed.ids.length, 19);
  assert.equal(statsFor(state, words, now).newToday, 1);
});

test('removing the revealed new card resets its answer while retaining a pending review', () => {
  const state = emptyState(now);
  gradeWord(state, 'word-9', 'remember', now - 4 * DAY_MS);
  state.session = { exam: 'n5', ids: ['word-0', 'word-9'], cursor: 0, revealed: true, startedAt: now };
  state.settings.dailyNew = 0;
  const session = reconcileSession(state, words, now);
  assert.deepEqual(session.ids, ['word-9']);
  assert.equal(session.revealed, false);
});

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
