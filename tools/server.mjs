import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';

const MIME_TYPES = new Map([
  ['.avif', 'image/avif'],
  ['.css', 'text/css; charset=utf-8'],
  ['.gif', 'image/gif'],
  ['.html', 'text/html; charset=utf-8'],
  ['.ico', 'image/vnd.microsoft.icon'],
  ['.jpeg', 'image/jpeg'],
  ['.jpg', 'image/jpeg'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.map', 'application/json; charset=utf-8'],
  ['.md', 'text/plain; charset=utf-8'],
  ['.mp3', 'audio/mpeg'],
  ['.ogg', 'audio/ogg'],
  ['.png', 'image/png'],
  ['.svg', 'image/svg+xml'],
  ['.txt', 'text/plain; charset=utf-8'],
  ['.wasm', 'application/wasm'],
  ['.webmanifest', 'application/manifest+json'],
  ['.webp', 'image/webp'],
  ['.woff', 'font/woff'],
  ['.woff2', 'font/woff2'],
  ['.xml', 'application/xml; charset=utf-8'],
]);

const SECURITY_HEADERS = Object.freeze({
  'Content-Security-Policy': "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' blob:; connect-src 'self'; worker-src 'self'; manifest-src 'self'",
  'Permissions-Policy': 'camera=(), geolocation=(), microphone=()',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
});

function isWithin(root, target) {
  const relative = path.relative(root, target);
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

function decodePathname(rawPath) {
  if (typeof rawPath !== 'string' || !rawPath.startsWith('/') || rawPath.startsWith('//')) return null;
  const trailingSlash = rawPath.endsWith('/');
  const rawSegments = rawPath.slice(1).split('/');
  if (rawSegments.length === 1 && rawSegments[0] === '') rawSegments.length = 0;
  if (rawSegments.some((segment, index) => segment === '' && !(trailingSlash && index === rawSegments.length - 1))) return null;

  const segments = [];
  for (const rawSegment of rawSegments) {
    if (rawSegment === '' && trailingSlash) continue;
    let segment;
    try {
      segment = decodeURIComponent(rawSegment);
    } catch {
      return null;
    }
    if (!segment || segment === '.' || segment === '..' || /[\\/\0]/.test(segment) || segment.startsWith('.')) return null;
    // Windows accepts drive/ADS syntax and normalizes trailing dots/spaces.
    if (process.platform === 'win32' && (/[<>:"|?*]/.test(segment) || /[. ]$/.test(segment) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(segment))) return null;
    segments.push(segment);
  }

  if (trailingSlash || segments.length === 0) segments.push('index.html');
  return segments;
}

export function parseByteRange(header, size) {
  if (typeof header !== 'string' || !Number.isSafeInteger(size) || size < 1) return null;
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header.trim());
  if (!match || (!match[1] && !match[2])) return null;
  let start;
  let end;
  if (!match[1]) {
    const suffixLength = Number(match[2]);
    if (!Number.isSafeInteger(suffixLength) || suffixLength < 1) return null;
    start = Math.max(0, size - suffixLength);
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start >= size || end < start) return null;
  return { start, end };
}

function baseHeaders() {
  return { ...SECURITY_HEADERS };
}

function sendText(response, request, status, message, extraHeaders = {}) {
  const body = Buffer.from(message, 'utf8');
  response.writeHead(status, {
    ...baseHeaders(),
    'Cache-Control': 'no-store',
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': body.length,
    ...extraHeaders,
  });
  response.end(request.method === 'HEAD' ? undefined : body);
}

function etagFor(stat) {
  // A weak validator is honest: it describes the file metadata, not a content hash.
  return `W/"${stat.size.toString(16)}-${stat.mtimeNs.toString(16)}"`;
}

function ifNoneMatchMatches(header, etag) {
  if (!header) return false;
  const current = etag.replace(/^W\//, '');
  return header.trim() === '*' || [...header.matchAll(/(?:W\/)?"[^"\r\n]*"/g)].some(([candidate]) => candidate.replace(/^W\//, '') === current);
}

function notModified(request, etag, mtimeMs) {
  const ifNoneMatch = request.headers['if-none-match'];
  if (ifNoneMatch !== undefined) return ifNoneMatchMatches(ifNoneMatch, etag);
  const ifModifiedSince = request.headers['if-modified-since'];
  if (typeof ifModifiedSince !== 'string') return false;
  const since = Date.parse(ifModifiedSince);
  return Number.isFinite(since) && Math.floor(mtimeMs / 1000) <= Math.floor(since / 1000);
}

function ifRangeMatches(value, etag, mtimeMs) {
  if (!value) return true;
  if (typeof value !== 'string') return false;
  const candidate = value.trim();
  // If-Range requires a strong entity tag; the server deliberately emits weak tags.
  if (candidate.startsWith('W/')) return false;
  if (candidate.startsWith('"')) return candidate === etag;
  const date = Date.parse(candidate);
  return Number.isFinite(date) && Math.floor(mtimeMs / 1000) <= Math.floor(date / 1000);
}

function logError(logger, error, request) {
  try {
    logger?.error?.(`[static] ${request.method} ${request.url}:`, error);
  } catch {
    // A broken custom logger must not create an unhandled server error.
  }
}

export function createStaticServer({ root, logger = console, apiHandler } = {}) {
  if (typeof root !== 'string' || !root) throw new TypeError('A static root directory is required');
  const requestedRoot = path.resolve(root);
  const rootPromise = fs.realpath(requestedRoot).then(async realRoot => {
    const stat = await fs.stat(realRoot);
    if (!stat.isDirectory()) throw new Error('Static root is not a directory');
    return realRoot;
  });
  // The server reports root initialization failures through requests/startup without
  // allowing an early rejected promise to become an unhandled rejection.
  rootPromise.catch(() => {});

  const server = http.createServer((request, response) => {
    void (async () => {
      if (apiHandler && request.url?.split('?')[0].startsWith('/api/')) await apiHandler(request, response);
      else await handleRequest(request, response);
    })().catch(error => {
      logError(logger, error, request);
      if (response.destroyed || response.writableEnded) return;
      if (response.headersSent) response.destroy(error);
      else sendText(response, request, 500, 'Server error');
    });
  });
  server.headersTimeout = 60_000;
  server.requestTimeout = 120_000;
  server.keepAliveTimeout = 5_000;
  server.maxRequestsPerSocket = 1_000;

  async function handleRequest(request, response) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      sendText(response, request, 405, 'Method not allowed', { Allow: 'GET, HEAD' });
      return;
    }
    if (typeof request.url !== 'string') {
      sendText(response, request, 400, 'Bad request');
      return;
    }

    let url;
    try {
      url = new URL(request.url, 'http://kotoba.invalid');
    } catch {
      sendText(response, request, 400, 'Bad request');
      return;
    }
    const rawPath = request.url.split(/[?#]/, 1)[0];
    const segments = decodePathname(rawPath);
    if (!segments) {
      sendText(response, request, 400, 'Bad path');
      return;
    }

    const rootPath = await rootPromise;
    const target = path.resolve(rootPath, ...segments);
    if (!isWithin(rootPath, target)) {
      sendText(response, request, 403, 'Forbidden');
      return;
    }

    let realTarget;
    try {
      realTarget = await fs.realpath(target);
    } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
        sendText(response, request, 404, 'Not found');
      } else if (error.code === 'EACCES' || error.code === 'EPERM') {
        sendText(response, request, 403, 'Forbidden');
      } else {
        throw error;
      }
      return;
    }
    if (!isWithin(rootPath, realTarget)) {
      sendText(response, request, 403, 'Forbidden');
      return;
    }

    let file;
    try {
      file = await fs.open(realTarget, 'r');
      const stat = await file.stat({ bigint: true });
      if (!stat.isFile()) {
        await file.close();
        sendText(response, request, 404, 'Not found');
        return;
      }
      const size = Number(stat.size);
      if (!Number.isSafeInteger(size)) throw new Error('Static file is too large to serve safely');
      const modifiedMs = Number(stat.mtimeNs) / 1_000_000;

      const etag = etagFor(stat);
      const modified = new Date(modifiedMs).toUTCString();
      const ext = path.extname(realTarget).toLowerCase();
      const pathname = url.pathname;
      const audio = ext === '.mp3';
      const headers = {
        ...baseHeaders(),
        'Cache-Control': 'no-cache',
        'Content-Type': MIME_TYPES.get(ext) ?? 'application/octet-stream',
        'Content-Length': size,
        ETag: etag,
        'Last-Modified': modified,
      };
      if (audio) headers['Accept-Ranges'] = 'bytes';
      if (pathname === '/sw.js') headers['Service-Worker-Allowed'] = '/';

      if (notModified(request, etag, modifiedMs)) {
        await file.close();
        delete headers['Content-Length'];
        response.writeHead(304, headers);
        response.end();
        return;
      }

      let start;
      let end;
      if (audio && request.headers.range && ifRangeMatches(request.headers['if-range'], etag, modifiedMs)) {
        const range = parseByteRange(request.headers.range, size);
        if (!range) {
          await file.close();
          response.writeHead(416, {
            ...headers,
            'Content-Length': 0,
            'Content-Range': `bytes */${size}`,
          });
          response.end();
          return;
        }
        ({ start, end } = range);
        headers['Content-Range'] = `bytes ${start}-${end}/${stat.size}`;
        headers['Content-Length'] = end - start + 1;
        response.writeHead(206, headers);
      } else {
        response.writeHead(200, headers);
      }

      if (request.method === 'HEAD' || stat.size === 0 || (start !== undefined && end < start)) {
        await file.close();
        response.end();
        return;
      }
      const stream = file.createReadStream({ autoClose: true, ...(start === undefined ? {} : { start, end }) });
      file = undefined;
      await pipeline(stream, response);
    } catch (error) {
      if (file) await file.close().catch(() => {});
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
        if (!response.headersSent) sendText(response, request, 404, 'Not found');
        return;
      }
      if (error.code === 'EACCES' || error.code === 'EPERM') {
        if (!response.headersSent) sendText(response, request, 403, 'Forbidden');
        return;
      }
      if (error.code === 'ERR_STREAM_PREMATURE_CLOSE' && (request.destroyed || response.destroyed)) return;
      throw error;
    }
  }

  return server;
}

export async function listenStaticServer({ root, host = '127.0.0.1', port = 4173, logger = console } = {}) {
  if (typeof root !== 'string' || !root) throw new TypeError('A static root directory is required');
  if (typeof host !== 'string' || !host.trim()) throw new TypeError('A listen host is required');
  if (!Number.isInteger(port) || port < 0 || port > 65_535) throw new RangeError('Port must be an integer from 0 to 65535');
  const realRoot = await fs.realpath(path.resolve(root));
  const rootStat = await fs.stat(realRoot);
  if (!rootStat.isDirectory()) throw new Error('Static root is not a directory');
  const server = createStaticServer({ root: realRoot, logger });
  try {
    await new Promise((resolve, reject) => {
      const onError = error => reject(error);
      server.once('error', onError);
      server.listen(port, host, () => {
        server.off('error', onError);
        resolve();
      });
    });
  } catch (error) {
    server.close();
    throw error;
  }
  return server;
}
