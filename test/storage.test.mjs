import test from 'node:test';
import assert from 'node:assert/strict';

function database() {
  return { closed: false, close() { this.closed = true; } };
}

test('a synchronous IndexedDB open failure can recover on retry', async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  const request = {};
  let attempts = 0;
  Object.defineProperty(globalThis, 'indexedDB', {
    configurable: true,
    value: { open() { if (++attempts === 1) throw new DOMException('blocked', 'SecurityError'); return request; } },
  });
  try {
    const { openDatabase } = await import('../dist/lib/storage.js?synchronous-open-retry');
    await assert.rejects(openDatabase(), { name: 'SecurityError' });
    const pending = openDatabase();
    const current = database();
    request.result = current;
    request.onsuccess();
    assert.strictEqual(await pending, current);
    assert.equal(attempts, 2);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'indexedDB', descriptor);
    else delete globalThis.indexedDB;
  }
});

test('late IndexedDB success after a blocked open is closed without clobbering a retry', async () => {
  const requests = [];
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  Object.defineProperty(globalThis, 'indexedDB', {
    configurable: true,
    value: { open() { const request = {}; requests.push(request); return request; } },
  });

  try {
    const { openDatabase } = await import('../dist/lib/storage.js?blocked-open-regression');
    const blockedOpen = openDatabase();
    requests[0].onblocked();
    await assert.rejects(blockedOpen, /关闭其他旧版学习窗口/);

    const retry = openDatabase();
    const currentDatabase = database();
    requests[1].result = currentDatabase;
    requests[1].onsuccess();
    assert.strictEqual(await retry, currentDatabase);

    const orphanedDatabase = database();
    requests[0].result = orphanedDatabase;
    requests[0].onsuccess();
    assert.equal(orphanedDatabase.closed, true);

    // A late error from the old request must not clear the newer connection.
    requests[0].error = new Error('stale open failed');
    requests[0].onerror();
    assert.strictEqual(openDatabase(), retry);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'indexedDB', descriptor);
    else delete globalThis.indexedDB;
  }
});
