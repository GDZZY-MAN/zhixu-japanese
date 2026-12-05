import { emptyState, migrateState } from './scheduler.js';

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

export async function readState() {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = database.transaction('state').objectStore('state').get('main');
    request.onsuccess = () => {
      try { resolve(migrateState(request.result ?? emptyState())); }
      catch (error) { reject(error); }
    };
    request.onerror = () => reject(request.error);
  });
}

export async function updateState(mutate) {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    // IndexedDB serializes this read and write against every tab on this origin.
    const transaction = database.transaction('state', 'readwrite');
    const store = transaction.objectStore('state');
    const request = store.get('main');
    let next;
    request.onsuccess = () => {
      try {
        next = migrateState(request.result ?? emptyState());
        mutate(next);
        store.put(next, 'main');
      } catch (error) {
        transaction.abort();
        reject(error);
      }
    };
    transaction.oncomplete = () => resolve(next);
    transaction.onabort = () => reject(transaction.error ?? new Error('保存中断，请重试'));
  });
}
