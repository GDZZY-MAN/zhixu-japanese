import test from 'node:test';
import assert from 'node:assert/strict';
import { downloadPack, fetchWithTimeout, pruneObsoleteContent } from '../dist/lib/content.js';

test('old caches are removed only after every installed level has a complete replacement', async () => {
  const names = ['caches', 'location'];
  const descriptors = Object.getOwnPropertyDescriptors(globalThis);
  const root = 'https://kotoba.test/app/';
  const entries = new Map();
  const put = (name, paths) => entries.set(name, new Set(paths.map(path => root + path)));
  const marker = (version, exam) => `__offline__/${version}/${exam}`;
  put('kotoba-content-test-v1', [marker('test-v1', 'n5'), 'data/n5.json']);
  put('kotoba-content-old-n5', [marker('old-n5', 'n5'), 'audio/old.mp3']);
  put('kotoba-content-old-mixed', [marker('old-mixed', 'n5'), marker('old-mixed', 'n4'), 'audio/shared.mp3']);
  put('kotoba-content-partial', ['audio/partial.mp3']);
  put('kotoba-content-other-app', ['../other/__offline__/other-app/n5', '../other/audio/a.mp3']);
  put('unrelated', ['anything']);
  Object.defineProperty(globalThis, 'location', { configurable: true, value: { href: root } });
  Object.defineProperty(globalThis, 'caches', { configurable: true, value: {
    keys: async () => [...entries.keys()],
    open: async name => ({ keys: async () => [...entries.get(name)].map(url => new Request(url)) }),
    delete: async name => entries.delete(name),
  } });
  try {
    const manifest = usableManifest();
    await pruneObsoleteContent(manifest);
    assert.equal(entries.has('kotoba-content-old-n5'), false);
    assert.equal(entries.has('kotoba-content-old-mixed'), true);
    entries.get('kotoba-content-test-v1').add(root + marker('test-v1', 'n4'));
    await pruneObsoleteContent(manifest);
    assert.equal(entries.has('kotoba-content-old-mixed'), true, 'marker without files is not ready');
    entries.get('kotoba-content-test-v1').add(root + 'data/n4.json');
    await pruneObsoleteContent(manifest);
    assert.equal(entries.has('kotoba-content-old-mixed'), false);
    assert.deepEqual([...entries.keys()].sort(), ['kotoba-content-test-v1', 'kotoba-content-partial', 'kotoba-content-other-app', 'unrelated'].sort());
  } finally { restoreGlobals(descriptors, names); }
});

function restoreGlobals(descriptors, names) {
  for (const name of names) {
    if (descriptors[name]) Object.defineProperty(globalThis, name, descriptors[name]);
    else delete globalThis[name];
  }
}

function usableManifest() {
  const exams = ['n5', 'n4', 'n3', 'n2', 'n1'];
  return {
    version: 'test-v1',
    packs: Object.fromEntries(exams.map(exam => [exam, {
      bytes: 1,
      files: [{ path: `data/${exam}.json`, bytes: 1, sha256: 'a'.repeat(64), type: 'application/json' }],
    }])),
  };
}

test('pause settles a download even while the service worker has no controller', async () => {
  const service = new EventTarget();
  service.controller = null;
  service.ready = new Promise(() => {});
  const environment = { isSecureContext: true, caches: {}, navigator: { serviceWorker: service }, location: { href: 'https://kotoba.test/' } };
  const descriptors = Object.getOwnPropertyDescriptors(globalThis);
  try {
    for (const [key, value] of Object.entries(environment)) {
      Object.defineProperty(globalThis, key, { configurable: true, value });
    }
    const controller = new AbortController();
    const pending = downloadPack('n5', usableManifest(), { signal: controller.signal });
    controller.abort();
    await assert.rejects(pending, { name: 'AbortError' });
    await assert.rejects(downloadPack('n5', {}, { signal: controller.signal }), { name: 'AbortError' });
  } finally {
    restoreGlobals(descriptors, Object.keys(environment));
  }
});

test('a corrupted cached pack manifest falls back to a valid network manifest', async () => {
  const names = ['caches', 'location', 'fetch'];
  const descriptors = Object.getOwnPropertyDescriptors(globalThis);
  let fetched = false;
  Object.defineProperty(globalThis, 'caches', {
    configurable: true,
    value: { open: async () => ({ match: async () => new Response('{broken json') }) },
  });
  Object.defineProperty(globalThis, 'location', { configurable: true, value: { href: 'https://kotoba.test/' } });
  Object.defineProperty(globalThis, 'fetch', {
    configurable: true,
    value: async () => { fetched = true; return new Response(JSON.stringify(usableManifest())); },
  });
  try {
    const { loadPackManifest } = await import('../dist/lib/content.js?corrupt-manifest-fallback');
    assert.deepEqual(await loadPackManifest(), usableManifest());
    assert.equal(fetched, true);
  } finally {
    restoreGlobals(descriptors, names);
  }
});

test('CacheStorage failure does not block online manifest loading', async () => {
  const names = ['caches', 'location', 'fetch'];
  const descriptors = Object.getOwnPropertyDescriptors(globalThis);
  const expected = usableManifest();
  let fetched = false;
  Object.defineProperty(globalThis, 'caches', { configurable: true, value: { open: async () => { throw new Error('storage unavailable'); } } });
  Object.defineProperty(globalThis, 'location', { configurable: true, value: { href: 'https://kotoba.test/' } });
  Object.defineProperty(globalThis, 'fetch', {
    configurable: true,
    value: async () => { fetched = true; return new Response(JSON.stringify(expected)); },
  });
  try {
    const { loadPackManifest } = await import('../dist/lib/content.js?unavailable-cache-fallback');
    assert.deepEqual(await loadPackManifest(), expected);
    assert.equal(fetched, true);
  } finally {
    restoreGlobals(descriptors, names);
  }
});

test('loadWords refresh bypasses module memory while preserving service-worker cache routing', async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'fetch');
  const cacheModes = [];
  let version = 1;
  Object.defineProperty(globalThis, 'fetch', {
    configurable: true,
    value: async (_url, options) => {
      cacheModes.push(options.cache);
      return new Response(JSON.stringify({ version: `active-v${version++}`, words: [{ id: 'fresh-word' }] }));
    },
  });
  try {
    const { loadWords } = await import('../dist/lib/content.js?force-word-refresh');
    assert.equal((await loadWords()).version, 'active-v1');
    assert.equal((await loadWords({ refresh: true })).version, 'active-v2');
    assert.deepEqual(cacheModes, ['default', 'default']);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'fetch', descriptor);
    else delete globalThis.fetch;
  }
});

test('downloadPack rejects traversal, encoded separators, foreign origins and inconsistent totals', async () => {
  const names = ['isSecureContext', 'caches', 'navigator', 'location'];
  const descriptors = Object.getOwnPropertyDescriptors(globalThis);
  let cacheOpens = 0;
  Object.defineProperty(globalThis, 'isSecureContext', { configurable: true, value: true });
  Object.defineProperty(globalThis, 'caches', { configurable: true, value: { open: async () => { cacheOpens += 1; throw new Error('unexpected cache access'); } } });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { serviceWorker: { controller: {} } } });
  Object.defineProperty(globalThis, 'location', { configurable: true, value: { href: 'https://kotoba.test/app/' } });
  try {
    const cases = [
      pack => { pack.packs.n5.files[0].path = '../outside.json'; },
      pack => { pack.packs.n5.files[0].path = 'data/%2e%2e/outside.json'; },
      pack => { pack.packs.n5.files[0].path = 'https://foreign.test/asset.mp3'; },
      pack => { pack.packs.n5.files[0].path = 'data/%2f..%2foutside.json'; },
      pack => { pack.packs.n5.bytes += 1; },
    ];
    for (const corrupt of cases) {
      const pack = usableManifest();
      corrupt(pack);
      await assert.rejects(downloadPack('n5', pack), /离线清单内容有误/);
    }
    assert.equal(cacheOpens, 0);
  } finally {
    restoreGlobals(descriptors, names);
  }
});

test('a stalled offline-pack file request is stopped by the per-file timeout', async () => {
  const names = ['isSecureContext', 'caches', 'navigator', 'location', 'fetch', 'setTimeout'];
  const descriptors = Object.getOwnPropertyDescriptors(globalThis);
  const realSetTimeout = globalThis.setTimeout;
  const calls = [];
  const cache = {
    async delete() { return true; },
    async match() { return null; },
    async put() { throw new Error('must not mark an incomplete pack'); },
  };
  Object.defineProperty(globalThis, 'isSecureContext', { configurable: true, value: true });
  Object.defineProperty(globalThis, 'caches', { configurable: true, value: { open: async () => cache } });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { serviceWorker: { controller: {} } } });
  Object.defineProperty(globalThis, 'location', { configurable: true, value: { href: 'https://kotoba.test/' } });
  Object.defineProperty(globalThis, 'fetch', {
    configurable: true,
    value: (_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('request aborted')), { once: true });
    }),
  });
  Object.defineProperty(globalThis, 'setTimeout', {
    configurable: true,
    value: (callback, delay, ...args) => {
      calls.push(delay);
      return realSetTimeout(callback, delay === 30_000 ? 5 : delay, ...args);
    },
  });
  try {
    const packManifest = usableManifest();
    packManifest.packs.n5.files[0].path = 'audio/slow.mp3';
    await assert.rejects(downloadPack('n5', packManifest), error => error.name === 'TimeoutError' && /超时/.test(error.message));
    assert.ok(calls.includes(30_000));
  } finally {
    restoreGlobals(descriptors, names);
  }
});

test('fetchWithTimeout aborts a stalled request and reports a bounded timeout', async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'fetch');
  let observedAbort = false;
  Object.defineProperty(globalThis, 'fetch', {
    configurable: true,
    value: (_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => { observedAbort = true; reject(new Error('aborted')); }, { once: true });
    }),
  });
  try {
    await assert.rejects(fetchWithTimeout('/slow', {}, { timeoutMs: 5, timeoutMessage: 'timed out' }), error => {
      assert.equal(error.name, 'TimeoutError');
      assert.equal(error.message, 'timed out');
      return true;
    });
    assert.equal(observedAbort, true);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'fetch', descriptor);
    else delete globalThis.fetch;
  }
});
