import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRange, rangedResponse } from '../dist/lib/range.js';

test('supports closed, open, suffix and Safari metadata audio byte ranges', () => {
  assert.deepEqual(parseRange('bytes=0-1', 100), { start: 0, end: 1 });
  assert.deepEqual(parseRange('bytes=10-', 100), { start: 10, end: 99 });
  assert.deepEqual(parseRange('bytes=-5', 100), { start: 95, end: 99 });
  assert.deepEqual(parseRange('bytes=90-200', 100), { start: 90, end: 99 });
  for (const range of ['bytes=100-', 'bytes=9-2', 'bytes=-0', 'bytes=0-1,3-4', 'invalid']) assert.equal(parseRange(range, 100), null);
});

test('cached audio yields precise 206 responses and 416 for out-of-range requests', async () => {
  const response = await rangedResponse(new Response(new Uint8Array([1,2,3,4]), { headers: { 'Content-Type': 'audio/mpeg' } }), 'bytes=0-1');
  assert.equal(response.status, 206);
  assert.equal(response.headers.get('Content-Range'), 'bytes 0-1/4');
  assert.equal(response.headers.get('Content-Length'), '2');
  assert.deepEqual([...new Uint8Array(await response.arrayBuffer())], [1,2]);
  assert.equal((await rangedResponse(new Response('abc'), 'bytes=9-')).status, 416);
});
