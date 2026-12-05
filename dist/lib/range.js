export function parseRange(header, length) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header ?? '');
  if (!match || (!match[1] && !match[2]) || !Number.isSafeInteger(length) || length < 1) return null;
  let start, end;
  if (!match[1]) {
    const suffix = Number(match[2]);
    if (!Number.isSafeInteger(suffix) || suffix < 1) return null;
    start = Math.max(0, length - suffix);
    end = length - 1;
  } else {
    start = Number(match[1]);
    end = match[2] ? Math.min(Number(match[2]), length - 1) : length - 1;
  }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start >= length || end < start) return null;
  return { start, end };
}

export async function rangedResponse(response, header) {
  const buffer = await response.arrayBuffer();
  const range = parseRange(header, buffer.byteLength);
  if (!range) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${buffer.byteLength}`, 'Accept-Ranges': 'bytes' } });
  const headers = new Headers(response.headers);
  headers.set('Content-Range', `bytes ${range.start}-${range.end}/${buffer.byteLength}`);
  headers.set('Content-Length', String(range.end - range.start + 1));
  headers.set('Accept-Ranges', 'bytes');
  headers.delete('Content-Encoding');
  return new Response(buffer.slice(range.start, range.end + 1), { status: 206, headers });
}
