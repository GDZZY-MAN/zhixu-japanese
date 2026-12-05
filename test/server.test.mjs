import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test, { after, before } from 'node:test';
import { listenStaticServer, parseByteRange } from '../tools/server.mjs';

let root;
let outsideRoot;
let server;
let port;

function rawRequest(requestPath, { method = 'GET', headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const request = http.request({ host: '127.0.0.1', port, method, path: requestPath, headers }, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('error', reject);
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks) }));
    });
    request.on('error', reject);
    request.end();
  });
}

before(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'kotoba-static-'));
  outsideRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'kotoba-outside-'));
  await fs.mkdir(path.join(root, 'audio'));
  await fs.writeFile(path.join(root, 'index.html'), '<!doctype html><title>Kotoba</title>');
  await fs.writeFile(path.join(root, 'app.js'), 'export const answer = 42;');
  await fs.writeFile(path.join(root, 'sw.js'), 'self.addEventListener("install", () => {});');
  await fs.writeFile(path.join(root, '.env'), 'DO_NOT_SERVE');
  await fs.writeFile(path.join(root, 'audio', 'cjt-0123456789abcdef.mp3'), Buffer.from([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]));
  await fs.writeFile(path.join(root, 'audio', 'voice.mp3'), Buffer.from([10, 11, 12]));
  await fs.writeFile(path.join(outsideRoot, 'private.txt'), 'outside root');
  server = await listenStaticServer({ root, host: '127.0.0.1', port: 0, logger: { error() {} } });
  port = server.address().port;
});

after(async () => {
  if (server?.listening) await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  await Promise.all([root, outsideRoot].filter(Boolean).map(directory => fs.rm(directory, { recursive: true, force: true })));
});

test('serves GET and HEAD with matching metadata and security headers', async () => {
  const get = await rawRequest('/?source=test');
  assert.equal(get.status, 200);
  assert.match(get.headers['content-type'], /^text\/html; charset=utf-8/);
  assert.equal(get.body.toString(), '<!doctype html><title>Kotoba</title>');
  assert.equal(Number(get.headers['content-length']), get.body.length);
  assert.equal(get.headers['x-content-type-options'], 'nosniff');
  assert.equal(get.headers['x-frame-options'], 'DENY');
  assert.equal(get.headers['referrer-policy'], 'strict-origin-when-cross-origin');
  assert.match(get.headers['content-security-policy'], /object-src 'none'/);
  assert.equal(get.headers['cache-control'], 'no-cache');

  const head = await rawRequest('/app.js', { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(head.body.length, 0);
  assert.equal(Number(head.headers['content-length']), Buffer.byteLength('export const answer = 42;'));
  assert.match(head.headers['content-type'], /^text\/javascript/);
});

test('rejects unsupported methods and returns consistent missing-file errors', async () => {
  const method = await rawRequest('/index.html', { method: 'POST' });
  assert.equal(method.status, 405);
  assert.equal(method.headers.allow, 'GET, HEAD');
  assert.equal(method.headers['cache-control'], 'no-store');

  const missing = await rawRequest('/missing.js');
  assert.equal(missing.status, 404);
  assert.equal(missing.body.toString(), 'Not found');
  assert.equal(missing.headers['x-content-type-options'], 'nosniff');
  const head = await rawRequest('/missing.js', { method: 'HEAD' });
  assert.equal(head.status, 404);
  assert.equal(head.body.length, 0);
});

test('blocks malformed, traversal, hidden, and symlink-escaped paths', async () => {
  for (const requestPath of ['/%2e%2e/outside.txt', '/%2fetc/passwd', '/%5c..%5cprivate', '/%E0%A4%A', '/.env']) {
    const response = await rawRequest(requestPath);
    assert.equal(response.status, 400, requestPath);
  }

  try {
    await fs.symlink(path.join(outsideRoot, 'private.txt'), path.join(root, 'private-link.txt'));
  } catch (error) {
    if (['EACCES', 'EPERM', 'ENOTSUP'].includes(error.code)) return;
    throw error;
  }
  const escaped = await rawRequest('/private-link.txt');
  assert.equal(escaped.status, 403);
});

test('supports weak ETag and date conditional requests', async () => {
  const first = await rawRequest('/app.js');
  const etag = first.headers.etag;
  assert.ok(etag.startsWith('W/'));
  assert.ok(first.headers['last-modified']);

  const byTag = await rawRequest('/app.js', { headers: { 'If-None-Match': etag } });
  assert.equal(byTag.status, 304);
  assert.equal(byTag.body.length, 0);
  assert.equal(byTag.headers.etag, etag);

  const byDate = await rawRequest('/app.js', { headers: { 'If-Modified-Since': first.headers['last-modified'] } });
  assert.equal(byDate.status, 304);

  const precedence = await rawRequest('/app.js', {
    headers: { 'If-None-Match': 'W/"not-the-current-file"', 'If-Modified-Since': new Date(Date.now() + 60_000).toUTCString() },
  });
  assert.equal(precedence.status, 200);
});

test('serves precise MP3 ranges, HEAD ranges, and unsatisfied-range responses', async () => {
  const ranged = await rawRequest('/audio/cjt-0123456789abcdef.mp3', { headers: { Range: 'bytes=2-5' } });
  assert.equal(ranged.status, 206);
  assert.equal(ranged.headers['content-type'], 'audio/mpeg');
  assert.equal(ranged.headers['content-range'], 'bytes 2-5/10');
  assert.equal(ranged.headers['accept-ranges'], 'bytes');
  assert.deepEqual([...ranged.body], [2, 3, 4, 5]);

  const suffix = await rawRequest('/audio/cjt-0123456789abcdef.mp3', { headers: { Range: 'bytes=-2' } });
  assert.equal(suffix.status, 206);
  assert.deepEqual([...suffix.body], [8, 9]);

  const head = await rawRequest('/audio/cjt-0123456789abcdef.mp3', { method: 'HEAD', headers: { Range: 'bytes=0-1' } });
  assert.equal(head.status, 206);
  assert.equal(head.headers['content-range'], 'bytes 0-1/10');
  assert.equal(head.headers['content-length'], '2');
  assert.equal(head.body.length, 0);

  const invalid = await rawRequest('/audio/cjt-0123456789abcdef.mp3', { headers: { Range: 'bytes=100-' } });
  assert.equal(invalid.status, 416);
  assert.equal(invalid.headers['content-range'], 'bytes */10');
  assert.equal(invalid.body.length, 0);

  const unsupportedType = await rawRequest('/app.js', { headers: { Range: 'bytes=0-1' } });
  assert.equal(unsupportedType.status, 200);
  assert.equal(unsupportedType.headers['content-range'], undefined);
});

test('honors If-Range and revalidates stable-ID audio rather than caching immutably', async () => {
  const pathName = '/audio/cjt-0123456789abcdef.mp3';
  const initial = await rawRequest(pathName);
  assert.equal(initial.headers['cache-control'], 'no-cache');

  const stale = await rawRequest(pathName, { headers: { Range: 'bytes=0-1', 'If-Range': 'W/"old-version"' } });
  assert.equal(stale.status, 200);
  assert.equal(stale.body.length, 10);

  const freshDate = new Date(Date.now() + 60_000).toUTCString();
  const fresh = await rawRequest(pathName, { headers: { Range: 'bytes=0-1', 'If-Range': freshDate } });
  assert.equal(fresh.status, 206);

  await fs.writeFile(path.join(root, 'audio', 'cjt-0123456789abcdef.mp3'), Buffer.from([9, 8, 7, 6, 5]));
  const updated = await rawRequest(pathName, { headers: { 'If-None-Match': initial.headers.etag } });
  assert.equal(updated.status, 200);
  assert.notEqual(updated.headers.etag, initial.headers.etag);
  assert.deepEqual([...updated.body], [9, 8, 7, 6, 5]);

  const ordinaryAudio = await rawRequest('/audio/voice.mp3');
  assert.equal(ordinaryAudio.headers['cache-control'], 'no-cache');
});

test('parses supported byte ranges without accepting overflow or multi-ranges', () => {
  assert.deepEqual(parseByteRange('bytes=0-1', 10), { start: 0, end: 1 });
  assert.deepEqual(parseByteRange('bytes=5-', 10), { start: 5, end: 9 });
  assert.deepEqual(parseByteRange('bytes=-3', 10), { start: 7, end: 9 });
  for (const header of ['bytes=10-', 'bytes=8-2', 'bytes=-0', 'bytes=0-1,3-4', 'bytes=9007199254740992-']) {
    assert.equal(parseByteRange(header, 10), null, header);
  }
});
