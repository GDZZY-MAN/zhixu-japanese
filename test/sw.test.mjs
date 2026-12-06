import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';

class TestCache {
  entries = new Map();
  async match(key) {
    const value = this.entries.get(typeof key === 'string' ? key : key.url ?? String(key));
    return value?.clone();
  }
  put(key, value) { this.entries.set(typeof key === 'string' ? key : key.url ?? String(key), value); }
}

test('service worker serves shell navigation and notices offline and prefers active content with fallback', async () => {
  const source = (await fs.readFile(new URL('../dist/sw.js', import.meta.url), 'utf8'))
    .replace("import { rangedResponse } from './lib/range.js';", 'const rangedResponse = async response => response;');
  const root = new URL('https://kotoba.test/app/');
  const asset = new URL('audio/shared.mp3', root).href;
  const fallbackAsset = new URL('audio/new-only.mp3', root).href;
  const oldMarker = new URL('./__offline__/old/n5', root).href;
  const newMarker = new URL('./__offline__/new/n1', root).href;
  const manifestUrl = new URL('./__kotoba_manifest__', root).href;
  const active = new TestCache();
  active.put(asset, new Response('active-old-bytes'));
  active.put(oldMarker, new Response(JSON.stringify({ version: 'old' })));
  const newer = new TestCache();
  newer.put(asset, new Response('newer-cache-bytes'));
  newer.put(fallbackAsset, new Response('fallback-new-bytes'));
  newer.put(newMarker, new Response(JSON.stringify({ version: 'new' })));
  const metadata = new TestCache();
  metadata.put(manifestUrl, new Response(JSON.stringify({ version: 'old' })));
  const shell = new TestCache();
  shell.put(new URL('./index.html', root).href, new Response('offline-app'));
  shell.put(new URL('./privacy.html', root).href, new Response('offline-policy'));
  shell.put(new URL('./audio/NOTICE.txt', root).href, new Response('offline-license'));
  const shellVersion = /const SHELL_VERSION = '([^']+)'/.exec(source)[1];
  const cacheMap = new Map([
    [`kotoba-shell:/app/:${shellVersion}`, shell],
    ['kotoba-content-old', active],
    ['kotoba-content-new', newer],
    ['kotoba-meta', metadata],
  ]);
  const listeners = new Map();
  const self = {
    location: new URL('sw.js', root),
    addEventListener(type, listener) { listeners.set(type, listener); },
    clients: { matchAll: async () => [], claim: async () => {} },
    skipWaiting: async () => {},
  };
  const caches = {
    async keys() { return [...cacheMap.keys()]; },
    async open(name) {
      const cache = cacheMap.get(name);
      if (!cache) throw new Error(`unexpected cache ${name}`);
      return cache;
    },
  };
  let networkCalls = 0;
  vm.runInNewContext(source, {
    self, caches, URL, Request, Response,
    fetch: async () => { networkCalls += 1; return new Response('network'); },
  });
  const fetchHandler = listeners.get('fetch');
  async function request(url, mode = 'cors') {
    let result;
    fetchHandler({ request: { url: String(url), method: 'GET', cache: 'default', mode, headers: new Headers() }, respondWith(value) { result = Promise.resolve(value); } });
    return result;
  }

  assert.equal(await (await request(asset)).text(), 'active-old-bytes');
  assert.equal(await (await request(fallbackAsset)).text(), 'fallback-new-bytes');
  assert.equal(await (await request(root, 'navigate')).text(), 'offline-app');
  assert.equal(await (await request(new URL('index.html', root), 'navigate')).text(), 'offline-app');
  assert.equal(await (await request(new URL('privacy.html', root), 'navigate')).text(), 'offline-policy');
  assert.equal(await (await request(new URL('audio/NOTICE.txt', root), 'navigate')).text(), 'offline-license');
  assert.equal(networkCalls, 0);
});
