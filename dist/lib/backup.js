import { emptyState, DEFAULT_SETTINGS, isExam, migrateState, validDailyNew } from './scheduler.js';

const dangerous = new Set(['__proto__', 'prototype', 'constructor']);
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const finite = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value < 1e14;
const idValid = id => typeof id === 'string' && id.length > 0 && id.length < 150 && /^[\p{L}\p{N}_:\-.]+$/u.test(id) && !dangerous.has(id);
const fail = () => { throw new Error('备份内容不完整或格式有误，当前记录未改变。'); };
const stringArray = value => Array.isArray(value) && value.length <= 100000 && value.every(idValid) && new Set(value).size === value.length;

export function createBackup(state, dataVersion, now = Date.now()) {
  return { app: 'kotoba-jlpt', schemaVersion: 1, dataVersion, exportedAt: new Date(now).toISOString(), state: structuredClone(state) };
}

// A restore replaces one complete learning history, including its daily totals.
export function applyBackup(state, restored, now = Date.now(), id = crypto.randomUUID()) {
  const at = Math.max(now, (state.meta.restore?.at ?? 0) + 1, (restored.meta.restore?.at ?? 0) + 1);
  Object.assign(state, structuredClone(restored));
  state.meta.restore = { at, id };
  return state;
}

export function validateBackup(input) {
  if (!record(input) || !['kotoba-jlpt','kotoba-cjt'].includes(input.app)) throw new Error('这不是知序日语学习备份文件。');
  if (input.schemaVersion !== 1) throw new Error('暂不支持这个备份版本，请使用对应版本的应用。');
  if (typeof input.exportedAt !== 'string' || !Number.isFinite(Date.parse(input.exportedAt))) fail();
  const source = input.state;
  if (!record(source) || !record(source.settings) || !record(source.progress) || !record(source.mistakes) || !record(source.activity)) fail();
  if (!stringArray(source.favorites)) fail();
  const result = emptyState();
  const settings = source.settings;
  if (!(isExam(settings.exam) || ['cjt4','cjt6'].includes(settings.exam)) || !validDailyNew(settings.dailyNew)) fail();
  for (const key of ['showKana', 'autoAudio']) if (typeof settings[key] !== 'boolean') fail();
  result.settings = Object.fromEntries(Object.keys(DEFAULT_SETTINGS).map(key => [key, settings[key]]));
  if (Object.keys(source.progress).length > 100000) fail();
  for (const [id, entry] of Object.entries(source.progress)) {
    if (!idValid(id) || !record(entry) || !Number.isInteger(entry.stage) || entry.stage < -1 || entry.stage > 5 || !finite(entry.dueAt) || !finite(entry.learnedAt) || !finite(entry.lastReviewedAt)) fail();
    if (!Number.isInteger(entry.reviews) || entry.reviews < 1 || !Number.isInteger(entry.lapses) || entry.lapses < 0 || entry.lapses > entry.reviews || !['forget', 'fuzzy', 'remember'].includes(entry.lastRating)) fail();
    result.progress[id] = Object.fromEntries(['stage', 'dueAt', 'learnedAt', 'lastReviewedAt', 'reviews', 'lapses', 'lastRating'].map(key => [key, entry[key]]));
  }
  result.favorites = [...source.favorites];
  for (const [id, dimensions] of Object.entries(source.mistakes)) {
    if (!idValid(id) || !record(dimensions)) fail();
    result.mistakes[id] = {};
    for (const [dimension, entry] of Object.entries(dimensions)) {
      if (!['meaning', 'reading', 'listening'].includes(dimension) || !record(entry) || !Number.isInteger(entry.count) || entry.count < 1 || !finite(entry.lastAt)) fail();
      result.mistakes[id][dimension] = { count: entry.count, lastAt: entry.lastAt };
    }
  }
  if (Object.keys(source.activity).length > 36600) fail();
  for (const [day, entry] of Object.entries(source.activity)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !record(entry) || !stringArray(entry.newIds) || !stringArray(entry.reviewIds) || !Number.isInteger(entry.practiceCount) || entry.practiceCount < 0 || !Number.isInteger(entry.correct) || entry.correct < 0 || entry.correct > entry.practiceCount) fail();
    result.activity[day] = { newIds: [...entry.newIds], reviewIds: [...entry.reviewIds], practiceCount: entry.practiceCount, correct: entry.correct };
  }
  if (!record(source.meta) || !finite(source.meta.createdAt) || !(source.meta.lastBackupAt === null || finite(source.meta.lastBackupAt))) fail();
  result.meta = { createdAt: source.meta.createdAt, lastBackupAt: source.meta.lastBackupAt };
  if (source.meta.restore !== undefined) {
    const restore = source.meta.restore;
    if (!record(restore) || !Number.isSafeInteger(restore.at) || !finite(restore.at) || restore.at < 1 || typeof restore.id !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(restore.id)) fail();
    result.meta.restore = { at: restore.at, id: restore.id };
  }
  if (source.session !== null && source.session !== undefined) {
    const session = source.session;
    if (!record(session) || !(isExam(session.exam) || ['cjt4','cjt6'].includes(session.exam)) || !stringArray(session.ids) || !Number.isInteger(session.cursor) || session.cursor < 0 || session.cursor > session.ids.length || typeof session.revealed !== 'boolean' || !finite(session.startedAt)) fail();
    result.session = { exam: session.exam, ids: [...session.ids], cursor: session.cursor, revealed: session.revealed, startedAt: session.startedAt };
  }
  return { state: migrateState(result), exportedAt: input.exportedAt, dataVersion: input.dataVersion ?? 'unknown' };
}
