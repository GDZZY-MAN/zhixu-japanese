import { rangedResponse } from './lib/range.js';

const SHELL_VERSION = 'shell-307181f962c469e0';
const SHELL_FILES = ['./', './index.html', './privacy.html', './audio/NOTICE.txt', './boot.js', './styles.css', './app.js', './manifest.webmanifest', './icons/favicon.svg', './icons/icon-192.png', './icons/icon-512.png', './icons/maskable-512.png', './icons/apple-touch-icon.png', './lib/scheduler.js', './lib/storage.js', './lib/accounts.js', './lib/account-ui.js', './lib/sync-merge.js', './lib/backup.js', './lib/practice.js', './lib/content.js', './lib/range.js', './lib/ui.js', './lib/dialogs.js', './data/packs.json', './data/attribution.json'];
const ROOT = new URL('./', self.location.href);
const SHELL_PREFIX = `kotoba-shell:${ROOT.pathname}:`;
const SHELL_CACHE = SHELL_PREFIX + SHELL_VERSION;

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    await cache.addAll(SHELL_FILES.map(path => new Request(new URL(path, ROOT), { cache: 'reload' })));
    // Existing installations wait until the user accepts an update.
    if (!(await self.clients.matchAll({ includeUncontrolled: true })).length) await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    await self.clients.claim();
    for (const key of await caches.keys()) if (key.startsWith(SHELL_PREFIX) && key !== SHELL_CACHE) await caches.delete(key);
  })());
});

self.addEventListener('message', event => { if (event.data?.type === 'ACTIVATE_UPDATE') self.skipWaiting(); });

async function contentResponse(request) {
  const keys = (await caches.keys()).filter(key => key.startsWith('kotoba-content-'));
  const ordered = [];
  try {
    const metadata = await caches.open('kotoba-meta');
    const saved = await metadata.match(new URL('./__kotoba_manifest__', ROOT));
    const version = saved && (await saved.json()).version;
    const active = typeof version === 'string' ? `kotoba-content-${version}` : '';
    if (keys.includes(active)) ordered.push(active);
  } catch { /* A damaged active manifest must not hide other ready offline packages. */ }
  for (const key of keys.reverse()) if (!ordered.includes(key)) ordered.push(key);
  for (const key of ordered) {
    const cache = await caches.open(key);
    const response = await cache.match(request.url);
    if (!response) continue;
    const version = key.slice('kotoba-content-'.length);
    for (const level of ['n5','n4','n3','n2','n1']) {
      if (await cache.match(new URL(`./__offline__/${version}/${level}`, ROOT))) {
        return request.headers.has('Range') ? rangedResponse(response, request.headers.get('Range')) : response;
      }
    }
  }
  return fetch(request);
}

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== ROOT.origin) return;
  // Account responses must never enter the offline/shared resource caches.
  if (url.pathname.startsWith('/api/')) return;
  if (request.headers.has('X-Kotoba-Download') || request.cache === 'reload') return;
  if ((url.pathname.includes('/audio/') && url.pathname !== new URL('./audio/NOTICE.txt', ROOT).pathname) || url.pathname.endsWith('/data/words.json')) {
    event.respondWith(contentResponse(request));
    return;
  }
  if (request.mode === 'navigate' && (url.pathname === ROOT.pathname || url.pathname === new URL('index.html', ROOT).pathname)) {
    event.respondWith((async () => {
      const cache = await caches.open(SHELL_CACHE);
      return (await cache.match(new URL('./index.html', ROOT))) ?? fetch(request);
    })());
    return;
  }
  event.respondWith((async () => {
    const cache = await caches.open(SHELL_CACHE);
    return (await cache.match(request, { ignoreSearch: false })) ?? fetch(request);
  })());
});
