let content;
let manifest;
const EXAMS = ['n5', 'n4', 'n3', 'n2', 'n1'];

export async function fetchWithTimeout(url, init = {}, {
  timeoutMs = 20_000,
  timeoutMessage = '请求超时，请检查网络后重试。',
  consume = response => response,
} = {}) {
  const controller = new AbortController();
  const externalSignal = init.signal;
  const forwardAbort = () => controller.abort(externalSignal.reason);
  if (externalSignal?.aborted) forwardAbort();
  else externalSignal?.addEventListener('abort', forwardAbort, { once: true });
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    return await consume(response);
  } catch (error) {
    if (timedOut) {
      const timeout = new Error(timeoutMessage);
      timeout.name = 'TimeoutError';
      throw timeout;
    }
    throw error;
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener('abort', forwardAbort);
  }
}

function safePackPath(path) {
  if (typeof path !== 'string' || !path || path.startsWith('/') || path.includes('\\') || /[%?#]/.test(path)) return false;
  try {
    const decoded = decodeURIComponent(path);
    if (decoded.startsWith('/') || decoded.includes('\\') || decoded.split('/').some(part => !part || part === '.' || part === '..')) return false;
    const root = new URL('./', location.href);
    const resolved = new URL(path, root);
    return resolved.origin === root.origin && resolved.pathname.startsWith(root.pathname);
  } catch { return false; }
}

function usablePack(exam, value) {
  if (!EXAMS.includes(exam) || !value || typeof value !== 'object' || typeof value.version !== 'string' || !/^[\w.-]{1,100}$/.test(value.version) || !value.packs || typeof value.packs !== 'object') return false;
  const pack = value.packs[exam];
  if (!pack || !Number.isSafeInteger(pack.bytes) || pack.bytes < 0 || !Array.isArray(pack.files) || !pack.files.length) return false;
  let total = 0;
  for (const file of pack.files) {
    if (!file || !safePackPath(file.path) || !Number.isSafeInteger(file.bytes) || file.bytes < 0 || !/^[a-f\d]{64}$/i.test(file.sha256) || typeof file.type !== 'string') return false;
    total += file.bytes;
    if (!Number.isSafeInteger(total)) return false;
  }
  return total === pack.bytes;
}

function usableManifest(value) {
  return EXAMS.every(exam => usablePack(exam, value));
}

export async function loadWords({ refresh = false } = {}) {
  if (content && !refresh) return content;
  const load = cache => fetchWithTimeout('./data/words.json', { cache }, {
    consume: async response => {
      if (!response.ok) throw new Error('词库暂时无法加载，请联网后重试。');
      return response.json();
    },
  });
  let data;
  try { data = await load('default'); }
  catch (error) {
    // A damaged cached JSON response can be recovered from the network copy.
    if (!(error instanceof SyntaxError)) throw error;
    data = await load('reload');
  }
  if (Array.isArray(data) && data.length && !data[0].jlpt) {
    data = await load('reload');
  }
  const words = Array.isArray(data) ? data : data && typeof data === 'object' ? data.words : null;
  if (!Array.isArray(words) || !words.length) throw new Error('词库文件不完整，请重新下载。');
  content = { words, version: data.version ?? '1.0.0', metadata: Array.isArray(data) ? {} : data.metadata ?? {} };
  return content;
}

export async function loadPackManifest({ refresh = false } = {}) {
  if (manifest && !refresh) return manifest;
  if (!refresh && 'caches' in globalThis) {
    try {
      const local = await (await caches.open('kotoba-meta')).match(new URL('./__kotoba_manifest__', location.href));
      if (local) {
        const saved = await local.json();
        if (usableManifest(saved)) return manifest = saved;
      }
    } catch { /* Damaged or unavailable local metadata must not block online recovery. */ }
  }
  const load = cache => fetchWithTimeout('./data/packs.json', { cache }, {
    consume: async response => {
      if (!response.ok) throw new Error('离线清单无法加载，请联网后重试。');
      return response.json();
    },
  });
  let candidate = await load(refresh ? 'reload' : 'default');
  if (!usableManifest(candidate)) {
    candidate = await load('reload');
    if (!usableManifest(candidate)) throw new Error('离线包信息不完整，请联网刷新后重试。');
  }
  manifest = candidate;
  return manifest;
}

const hex = buffer => [...new Uint8Array(buffer)].map(byte => byte.toString(16).padStart(2, '0')).join('');
export const cacheName = version => `kotoba-content-${version}`;
const markerUrl = (exam, version) => new URL(`./__offline__/${version}/${exam}`, location.href).href;

// Retain an old version until every completed level in it has a ready replacement.
// Partial downloads without completion markers remain available for resuming.
export async function pruneObsoleteContent(packManifest) {
  const activeName = cacheName(packManifest.version);
  const active = await caches.open(activeName);
  const activeKeys = new Set((await active.keys()).map(request => request.url));
  const ready = new Set();
  for (const exam of EXAMS) {
    if (activeKeys.has(markerUrl(exam, packManifest.version)) && packManifest.packs[exam].files.every(file => activeKeys.has(new URL(file.path, location.href).href))) ready.add(exam);
  }
  if (!ready.size) return;
  const root = new URL('./', location.href).href;
  for (const name of await caches.keys()) {
    if (!name.startsWith('kotoba-content-') || name === activeName) continue;
    const version = name.slice('kotoba-content-'.length);
    const old = await caches.open(name);
    const keys = (await old.keys()).map(request => request.url);
    const markers = new Map(EXAMS.map(exam => [markerUrl(exam, version), exam]));
    const levels = keys.filter(url => markers.has(url)).map(url => markers.get(url));
    // Caches are origin-wide. Do not delete resources owned by another app path.
    const owned = keys.every(url => markers.has(url) || (url.startsWith(root) && /^(?:audio\/|data\/)/.test(url.slice(root.length))));
    if (owned && levels.length && levels.every(exam => ready.has(exam))) await caches.delete(name);
  }
}

export async function offlineStatus(exam, packManifest) {
  if (!('caches' in globalThis) || !packManifest) return { ready: false, cached: 0, total: 0 };
  const pack = packManifest.packs[exam];
  const cache = await caches.open(cacheName(packManifest.version));
  const marker = await cache.match(markerUrl(exam, packManifest.version));
  // Readiness is checked against current storage, not a stale local flag.
  const keys = new Set((await cache.keys()).map(request => request.url));
  const cached = pack.files.filter(file => keys.has(new URL(file.path, location.href).href)).length;
  const ready = Boolean(marker && cached === pack.files.length && navigator.serviceWorker?.controller);
  return { ready, cached, total: pack.files.length, bytes: pack.bytes, version: packManifest.version };
}

async function waitForController(signal) {
  const service = navigator.serviceWorker;
  signal?.throwIfAborted();
  if (service.controller) return;
  await new Promise((resolve, reject) => {
    function cleanup() {
      clearTimeout(timer);
      service.removeEventListener('controllerchange', changed);
      signal?.removeEventListener('abort', cancelled);
    }
    function changed() {
      if (service.controller) { cleanup(); resolve(); }
    }
    function cancelled() { cleanup(); reject(signal.reason); }
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('离线组件尚未就绪，请确认网络连接后重新加载页面。'));
    }, 20000);
    service.addEventListener('controllerchange', changed);
    signal?.addEventListener('abort', cancelled, { once: true });
    changed();
  });
}

export async function downloadPack(exam, packManifest, { onProgress = () => {}, signal } = {}) {
  if (!globalThis.isSecureContext || !('caches' in globalThis) || !navigator.serviceWorker) throw new Error('离线安装需要通过 HTTPS 网址打开，或在本机 localhost 上使用。');
  signal?.throwIfAborted();
  if (!usableManifest(packManifest) || !usablePack(exam, packManifest)) throw new Error('离线清单内容有误，请联网刷新清单后重试。');
  const pack = packManifest.packs[exam];
  await waitForController(signal);
  const cache = await caches.open(cacheName(packManifest.version));
  signal?.throwIfAborted();
  await cache.delete(markerUrl(exam, packManifest.version));
  let cursor = 0, completed = 0, bytes = 0;
  const worker = async () => {
    while (cursor < pack.files.length) {
      if (controller.signal.aborted) throw new DOMException('下载已暂停', 'AbortError');
      const file = pack.files[cursor++];
      const url = new URL(file.path, location.href).href;
      const existing = await cache.match(url);
      let buffer = existing ? await existing.arrayBuffer() : null;
      if (buffer && (buffer.byteLength !== file.bytes || hex(await crypto.subtle.digest('SHA-256', buffer)) !== file.sha256)) buffer = null;
      if (!buffer) {
        buffer = await fetchWithTimeout(url, {
          cache: 'reload', signal: controller.signal, headers: { 'X-Kotoba-Download': '1' },
        }, {
          timeoutMs: 30_000,
          timeoutMessage: '离线文件下载超时，请重试。',
          consume: async response => {
            if (!response.ok) throw new Error(`下载中断（${response.status}），已完成的内容会保留。`);
            return response.arrayBuffer();
          },
        });
        if (buffer.byteLength !== file.bytes || hex(await crypto.subtle.digest('SHA-256', buffer)) !== file.sha256) throw new Error('文件校验未通过，重试时会重新下载该文件。');
        await cache.put(url, new Response(buffer, { headers: { 'Content-Type': file.type, 'Content-Length': String(buffer.byteLength), 'X-Kotoba-Verified': file.sha256 } }));
      }
      completed += 1;
      bytes += file.bytes;
      onProgress({ completed, total: pack.files.length, bytes, totalBytes: pack.bytes });
    }
  };
  // Wait for in-flight workers to settle before another attempt can start.
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) abort();
  let firstError;
  const tasks = Array.from({ length: 4 }, () => worker().catch(error => { firstError ??= error; cursor = pack.files.length; controller.abort(); }));
  await Promise.all(tasks);
  signal?.removeEventListener('abort', abort);
  if (firstError) throw firstError;
  if (signal?.aborted) throw new DOMException('下载已暂停', 'AbortError');
  await cache.put(markerUrl(exam, packManifest.version), new Response(JSON.stringify({ version: packManifest.version, completedAt: Date.now() }), { headers: { 'Content-Type': 'application/json' } }));
  const metadata = await caches.open('kotoba-meta');
  await metadata.put(new URL('./__kotoba_manifest__', location.href), new Response(JSON.stringify(packManifest), { headers: { 'Content-Type': 'application/json' } }));
  manifest = packManifest;
  try { await pruneObsoleteContent(packManifest); } catch { /* Cleanup can retry after the next successful download. */ }
  try { await navigator.storage?.persist?.(); } catch { /* Persistence is optional; backup remains available. */ }
  return offlineStatus(exam, packManifest);
}
