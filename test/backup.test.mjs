import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, gradeWord, recordPractice } from '../dist/lib/scheduler.js';
import { createBackup, validateBackup } from '../dist/lib/backup.js';

test('backup round-trip preserves progress, favorites, settings, weak words, session', () => {
  const state = emptyState(1700000000000);
  gradeWord(state, 'w-1234', 'remember', 1700000000000);
  recordPractice(state, 'w-1234', 'meaning', false, { now: 1700000000000 });
  state.favorites = ['w-1234'];
  state.session = { exam: 'n5', ids: ['w-1234'], cursor: 0, revealed: true, startedAt: 1700000000000 };
  const backup = createBackup(state, '1');
  assert.deepEqual(validateBackup(JSON.parse(JSON.stringify(backup))).state, state);
});

test('rejects corrupt, incompatible and prototype-pollution data before restore', () => {
  const baseline = createBackup(emptyState(), '1');
  assert.throws(() => validateBackup({ ...baseline, schemaVersion: 2 }));
  const corrupt = structuredClone(baseline);
  corrupt.state.settings.dailyNew = -1;
  assert.throws(() => validateBackup(corrupt));
  const polluted = JSON.parse(JSON.stringify(baseline));
  polluted.state.mistakes = JSON.parse('{"__proto__":{"reading":{"count":1,"lastAt":1}}}');
  assert.throws(() => validateBackup(polluted));
  assert.deepEqual(validateBackup(baseline).state.progress, {});
});
