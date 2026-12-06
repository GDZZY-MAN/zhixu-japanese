import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs/promises';
import { startAccountPreview } from '../tools/serve-accounts.mjs';
import { startAccountAPI } from '../tools/serve-account-api.mjs';
import { emptyState, gradeWord, recordPractice, buildQueue, statsFor, startSession, setDailyNew } from '../dist/lib/scheduler.js';
import { applyBackup, createBackup, validateBackup } from '../dist/lib/backup.js';
import { mergeStates, mergeGuestState } from '../dist/lib/sync-merge.js';

async function fixture(run, dbPath = ':memory:') {
  const server = await startAccountPreview({ port: 0, dbPath });
  const base = `http://127.0.0.1:${server.address().port}`;
  function client() {
    let cookie = '';
    return async (route, body, method = body === undefined ? 'GET' : 'POST', extra = {}) => {
      const response = await fetch(`${base}/api/${route}`, { method, headers: { ...(cookie ? { Cookie: cookie } : {}), ...(body ? { 'Content-Type': 'application/json', 'X-Zhixu-Client': '1' } : {}), ...extra }, ...(body ? { body: JSON.stringify(body) } : {}) });
      if (response.headers.has('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0];
      return { status: response.status, data: await response.json(), headers: response.headers };
    };
  }
  try { await run({ base, client }); }
  finally { await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }); }
}
const credentials = { username: 'alice', password: 'test-password-1234' };
const payload = (user, state, revision = 0) => ({ userId: user.id, state, revision, operationId: randomUUID() });

test('sync drops stale sessions when another device changes the daily target in either merge direction', () => {
  const now = Date.now(), base = emptyState(now);
  const words = Array.from({ length: 30 }, (_, i) => ({ id: `target-${i}`, jlpt: 'n5' }));
  for (const target of [0, 5]) {
    const studying = structuredClone(base), settings = structuredClone(base);
    const session = startSession(studying, words, now);
    for (let i = 0; i < 2; i++) gradeWord(studying, session.ids[session.cursor++], 'remember', now);
    setDailyNew(settings, target);
    for (const [local, remote] of [[studying, settings], [settings, studying]]) {
      const merged = mergeStates(base, local, remote);
      assert.equal(merged.settings.dailyNew, target);
      assert.equal(merged.session, null);
      assert.equal(statsFor(merged, words, now).newToday, 2);
      const fresh = startSession(merged, words, now);
      assert.equal(fresh?.ids.length ?? 0, Math.max(0, target - 2));
    }
  }
});

test('explicit guest import adds records across different restore histories without replacing the account', () => {
  for (const restoredAccount of [false, true]) {
    const account = emptyState(), guest = emptyState();
    if (restoredAccount) applyBackup(account, emptyState());
    applyBackup(guest, emptyState());
    gradeWord(account, 'account-word', 'remember');
    gradeWord(guest, 'guest-word', 'remember');
    recordPractice(guest, 'guest-word', 'meaning', true);
    const merged = mergeGuestState(emptyState(), account, guest);
    assert.deepEqual(Object.keys(merged.progress).sort(), ['account-word', 'guest-word']);
    assert.deepEqual(merged.meta.restore, account.meta.restore);
    const again = mergeGuestState(guest, merged, guest);
    assert.equal(Object.values(again.activity)[0].practiceCount, 1);
  }
});

test('restoring an empty backup replaces daily totals across sync and stale devices', async () => fixture(async ({ client }) => {
  const api = client(), user = (await api('register', credentials)).data.user;
  const now = Date.now();
  const words = Array.from({ length: 25 }, (_, i) => ({ id: `word-${i}`, jlpt: 'n5' }));
  const original = emptyState(now);
  for (const word of words.slice(0, 20)) gradeWord(original, word.id, 'remember', now);
  recordPractice(original, words[0].id, 'meaning', false, { now });
  assert.equal((await api('sync', payload(user, original), 'PUT')).status, 200);
  const restored = structuredClone(original);
  applyBackup(restored, validateBackup(createBackup(emptyState(now), 'test')).state, now);
  const merged = mergeStates(original, restored, original);
  assert.equal((await api('sync', payload(user, merged, 1), 'PUT')).status, 200);
  const remote = (await api('sync')).data.state;
  assert.deepEqual(remote, restored);
  const staleDevice = structuredClone(original);
  gradeWord(staleDevice, words[20].id, 'remember', now + 1);
  // Even a stale client submitting with the latest server revision cannot undo a restore.
  assert.equal((await api('sync', payload(user, staleDevice, 2), 'PUT')).status, 409);
  const second = mergeStates(original, staleDevice, remote);
  assert.deepEqual(second, restored);
  assert.equal(statsFor(second, words, now).newToday, 0);
  assert.equal(buildQueue(second, words, now).length, 20);
  gradeWord(second, words[0].id, 'remember', now + 2);
  const next = mergeStates(restored, restored, second);
  assert.equal(statsFor(next, words, now).newToday, 1);
  assert.equal(buildQueue(next, words, now).length, 19);
  assert.deepEqual(mergeStates(original, restored, original), restored, 'in-flight old acknowledgements must not undo restore');
}));

test('independent work after the same restore merges, and later restores win deterministically', () => {
  const base = emptyState();
  const restored = applyBackup(structuredClone(base), emptyState());
  const a = structuredClone(restored), b = structuredClone(restored);
  gradeWord(a, 'a', 'remember'); gradeWord(b, 'b', 'remember');
  const combined = mergeStates(base, a, b);
  assert.deepEqual(Object.keys(combined.progress).sort(), ['a', 'b']);
  const later = applyBackup(structuredClone(combined), emptyState(), restored.meta.restore.at - 10);
  assert.ok(later.meta.restore.at > restored.meta.restore.at);
  assert.deepEqual(mergeStates(restored, combined, later), later);
  assert.deepEqual(mergeStates(restored, later, combined), later);
});

test('account API accepts the complete daily target range and rejects invalid targets', async () => fixture(async ({ client }) => {
  const api = client(), user = (await api('register', credentials)).data.user;
  let revision = 0;
  for (const dailyNew of [0, 1, 100, 101, 1000]) {
    const state = emptyState(); state.settings.dailyNew = dailyNew;
    const response = await api('sync', payload(user, state, revision), 'PUT');
    assert.equal(response.status, 200); revision = response.data.revision;
  }
  for (const dailyNew of [-1, 1001, 1.5, '20', null]) {
    const state = emptyState(); state.settings.dailyNew = dailyNew;
    assert.equal((await api('sync', payload(user, state, revision), 'PUT')).status, 400);
  }
}));

test('registration, login and logout isolate accounts and protect sync endpoints', async () => fixture(async ({ client }) => {
  const a = client(), b = client(), other = client();
  assert.equal((await a('sync')).status, 401);
  const registered = await a('register', credentials), alice = registered.data.user;
  assert.equal(registered.status, 200);
  assert.match(registered.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
  assert.equal(registered.headers.get('cache-control'), 'no-store');
  assert.equal((await b('login', { ...credentials, password: 'incorrect-password' })).status, 401);
  assert.equal((await b('login', credentials)).data.user.id, alice.id);
  assert.equal((await b('register', credentials)).status, 409);
  const bob = (await other('register', { ...credentials, username: 'bob' })).data.user;
  const state = emptyState(); state.favorites = ['word-1'];
  assert.equal((await a('sync', payload(alice, state), 'PUT')).status, 200);
  assert.deepEqual((await b('sync')).data.state.favorites, ['word-1']);
  assert.deepEqual((await other('sync')).data.state.favorites, []);
  assert.equal((await other('sync', payload(alice, state), 'PUT')).status, 409);
  assert.equal((await a('logout', { userId: bob.id })).status, 409);
  assert.equal((await a('logout', { userId: alice.id })).status, 200);
  assert.equal((await a('sync')).status, 401);
  assert.equal((await b('sync')).status, 200);
}));

test('revision conflicts reject stale uploads; lost acknowledgements replay exactly once', async () => fixture(async ({ client }) => {
  const api = client(), user = (await api('register', credentials)).data.user;
  const state = emptyState(); recordPractice(state, 'word-1', 'meaning', true);
  const request = payload(user, state);
  assert.equal((await api('sync', request, 'PUT')).data.revision, 1);
  assert.equal((await api('sync', request, 'PUT')).data.revision, 1);
  const remote = (await api('sync')).data;
  assert.equal(remote.revision, 1);
  assert.equal(Object.values(remote.state.activity)[0].practiceCount, 1);
  assert.equal((await api('sync', payload(user, state), 'PUT')).status, 409);
  assert.equal((await api('sync', { ...request, state: emptyState() }, 'PUT')).status, 400);
}));

test('rejects cross-origin requests, invalid records and weak credentials without changing data', async () => fixture(async ({ client }) => {
  const api = client();
  assert.equal((await api('register', { ...credentials, password: 'short' })).status, 400);
  assert.equal((await api('register', credentials, 'POST', { Origin: 'https://untrusted.example' })).status, 403);
  const user = (await api('register', credentials)).data.user;
  assert.equal((await api('sync', payload(user, { ...emptyState(), favorites: ['__proto__'] }), 'PUT')).status, 400);
  assert.equal((await api('sync')).data.revision, 0);
}));

test('credentials are hashed and account state survives a server restart', async () => {
  await fs.mkdir(new URL('../test-results/', import.meta.url), { recursive: true });
  const dbPath = new URL(`../test-results/accounts-${randomUUID()}.sqlite`, import.meta.url);
  const { fileURLToPath } = await import('node:url');
  try {
    await fixture(async ({ client }) => {
      const api = client(), user = (await api('register', credentials)).data.user;
      const state = emptyState(); state.favorites = ['saved-word'];
      await api('sync', payload(user, state), 'PUT');
    }, fileURLToPath(dbPath));
    const db = new DatabaseSync(fileURLToPath(dbPath));
    const user = db.prepare('SELECT * FROM users').get();
    assert.notEqual(user.password_hash, credentials.password);
    assert.equal(user.password_hash.length, 128);
    assert.equal(db.prepare('SELECT token_hash FROM sessions').get().token_hash.length, 64);
    db.close();
    await fixture(async ({ client }) => {
      const api = client(); assert.equal((await api('login', credentials)).status, 200);
      assert.deepEqual((await api('sync')).data.state.favorites, ['saved-word']);
    }, fileURLToPath(dbPath));
  } finally {
    for (const suffix of ['', '-wal', '-shm']) await fs.unlink(new URL(dbPath.href + suffix)).catch(error => { if (error.code !== 'ENOENT') throw error; });
  }
});

test('three-way merge retains independent progress and chooses the most recent review', () => {
  const base = emptyState(), local = structuredClone(base), remote = structuredClone(base);
  gradeWord(local, 'same', 'remember', 1000); gradeWord(remote, 'same', 'forget', 2000);
  gradeWord(local, 'local', 'remember', 3000); gradeWord(remote, 'remote', 'remember', 4000);
  const merged = mergeStates(base, local, remote);
  assert.deepEqual(Object.keys(merged.progress).sort(), ['local', 'remote', 'same']);
  assert.equal(merged.progress.same.lastRating, 'forget');
});

test('HTTPS proxy mode issues secure host-only sessions and checks the configured public origin', async () => {
  const publicOrigin = 'https://8.148.214.232';
  const server = await startAccountAPI({ port: 0, dbPath: ':memory:', publicOrigin });
  const base = `http://127.0.0.1:${server.address().port}`;
  const register = origin => fetch(`${base}/api/register`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Zhixu-Client': '1', Origin: origin, 'X-Forwarded-Proto': 'https' }, body: JSON.stringify(credentials) });
  try {
    assert.equal((await register('https://untrusted.example')).status, 403);
    const response = await register(publicOrigin);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('set-cookie'), /^__Host-zhixu_session=.+; Path=\/; HttpOnly; SameSite=Strict; Max-Age=\d+; Secure$/);
    const session = await (await fetch(`${base}/api/session`)).json();
    assert.equal(session.accountsEnabled, true); assert.equal(session.accountPreview, false);
  } finally { await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }); }
});

test('three-way merge preserves unfavorites and resolved mistakes while combining practice activity', () => {
  const base = emptyState(); base.favorites = ['old']; recordPractice(base, 'old', 'meaning', false, { now: 1000 });
  const local = structuredClone(base), remote = structuredClone(base);
  local.favorites = []; recordPractice(local, 'old', 'meaning', true, { weakOnly: true, now: 2000 });
  remote.favorites.push('new'); recordPractice(remote, 'other', 'listening', false, { now: 2000 });
  const merged = mergeStates(base, local, remote);
  assert.deepEqual(merged.favorites, ['new']);
  assert.equal(merged.mistakes.old, undefined);
  assert.equal(merged.mistakes.other.listening.count, 1);
  assert.equal(Object.values(merged.activity)[0].practiceCount, 3);
  assert.deepEqual(mergeStates(merged, merged, merged), merged);
});
