import { emptyState, migrateState } from './scheduler.js';
import { mergeStates, mergeGuestState } from './sync-merge.js';

let connection;
export function openDatabase() {
  if (connection) return connection;
  let settled = false;
  let pending;
  pending = new Promise((resolve, reject) => {
    const request = indexedDB.open('kotoba-cjt', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('state');
    request.onerror = () => {
      if (connection === pending) connection = null;
      if (!settled) { settled = true; reject(request.error); }
    };
    request.onblocked = () => {
      if (connection === pending) connection = null;
      if (!settled) { settled = true; reject(new Error('请关闭其他旧版学习窗口后重试')); }
    };
    request.onsuccess = () => {
      const database = request.result;
      // A blocked open can later succeed after the user closes the old window.
      // Its promise has already been rejected, so release this unowned connection.
      if (settled) { database.close(); return; }
      settled = true;
      database.onversionchange = () => {
        database.close();
        if (connection === pending) connection = null;
      };
      resolve(database);
    };
  });
  connection = pending;
  // indexedDB.open may throw SecurityError before it can dispatch any events.
  pending.catch(() => { if (connection === pending) connection = null; });
  return pending;
}

// Active identity and its state are always read in the same serialized transaction.
const stateKey = profile => profile ? `account:${profile.id}` : 'main';
async function accessProfile(work, mode = 'readonly') {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction('state', mode);
    const store = transaction.objectStore('state');
    let result;
    const fail = error => {
      reject(error);
      try { transaction.abort(); } catch { /* Already aborted/completed. */ }
    };
    const read = (key, next) => {
      const request = store.get(key);
      request.onsuccess = () => { try { next(request.result); } catch (error) { fail(error); } };
    };
    read('active-profile', profile => work(store, profile ?? null, value => { result = value; }, read));
    transaction.oncomplete = () => resolve(result);
    transaction.onabort = () => reject(transaction.error ?? new Error('保存中断，请重试'));
  });
}

export const readProfile = () => accessProfile((_store, profile, done) => done(profile));
export const readView = () => accessProfile((store, profile, done, read) => {
  read(stateKey(profile), saved => done({ profile, state: migrateState(saved ?? emptyState()) }));
});
export const readState = async () => (await readView()).state;

export function updateState(mutate, expectedProfile) {
  return accessProfile((store, profile, done, read) => {
    if (expectedProfile !== undefined && (profile?.id ?? null) !== expectedProfile) throw new Error('账号已在其他窗口切换，请重新打开当前操作。');
    const key = stateKey(profile);
    read(key, saved => {
      const next = migrateState(saved ?? emptyState());
      mutate(next); store.put(next, key); done(next);
    });
  }, 'readwrite');
}

export function switchProfile(profile, { includeGuest = false, expectedProfile } = {}) {
  return accessProfile((store, previous, done, read) => {
    if (expectedProfile !== undefined && (previous?.id ?? null) !== expectedProfile) throw new Error('账号已在其他窗口切换，请重试。');
    if (profile && (!/^[a-f0-9-]{36}$/.test(profile.id) || typeof profile.username !== 'string')) throw new Error('账号信息有误。');
    const key = stateKey(profile);
    read(key, saved => {
      const next = migrateState(saved ?? emptyState());
      if (profile && includeGuest) {
        read(`guest-import:${profile.id}`, imported => {
          read('main', guest => {
            const source = guest ?? emptyState();
            store.put(mergeGuestState(imported ?? emptyState(), next, source), key);
            store.put(source, `guest-import:${profile.id}`);
            store.put(profile, 'active-profile'); done(profile);
          });
        });
      } else { store.put(next, key); store.put(profile, 'active-profile'); done(profile); }
    });
  }, 'readwrite');
}

export function syncSnapshot(expectedId) {
  return accessProfile((store, profile, done, read) => {
    if (!profile || profile.id !== expectedId) throw new Error('账号已切换，请重试。');
    read(stateKey(profile), saved => {
      const state = migrateState(saved ?? emptyState());
      read(`sync:${profile.id}`, meta => done({ profile, state, base: meta?.base ?? emptyState(), revision: meta?.revision ?? 0, lastSyncAt: meta?.lastSyncAt ?? null }));
    });
  });
}

export function saveSyncedState(snapshot, uploaded, revision, operationId) {
  return accessProfile((store, profile, done, read) => {
    if (profile?.id !== snapshot.profile.id) throw new Error('账号已切换，同步结果未写入当前记录。');
    const key = stateKey(profile);
    read(key, saved => {
      // Retain edits made while the network request was in flight.
      const next = mergeStates(snapshot.state, saved ?? emptyState(), uploaded);
      read(`sync:${profile.id}`, meta => {
        read(`outbox:${profile.id}`, pending => {
          if (pending?.operationId === operationId) store.delete(`outbox:${profile.id}`);
        });
        if (meta && meta.revision >= revision) { done(false); return; }
        store.put(next, key);
        store.put({ base: uploaded, revision, lastSyncAt: Date.now() }, `sync:${profile.id}`); done(true);
      });
    });
  }, 'readwrite');
}

export function syncOutbox(profileId, candidate, clearId) {
  return accessProfile((store, profile, done, read) => {
    if (profile?.id !== profileId) throw new Error('账号已切换，请重试。');
    const key = `outbox:${profileId}`;
    read(key, saved => {
      if (clearId && saved?.operationId === clearId) { store.delete(key); done(null); }
      else if (saved) done(saved);
      else if (candidate) { store.put(candidate, key); done(candidate); }
      else done(null);
    });
  }, 'readwrite');
}
