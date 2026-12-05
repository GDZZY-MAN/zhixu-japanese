import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';

/** Small, read-only ZIP reader for pinned public dictionary releases. */
export function openZip(path) {
  const bytes = readFileSync(path);
  let end = bytes.length - 22;
  while (end >= Math.max(0, bytes.length - 65558) && bytes.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < Math.max(0, bytes.length - 65558)) throw new Error('ZIP end record missing; download must finish first.');
  const count = bytes.readUInt16LE(end + 10);
  let offset = bytes.readUInt32LE(end + 16);
  const entries = [];
  for (let i = 0; i < count; i++) {
    if (bytes.readUInt32LE(offset) !== 0x02014b50) throw new Error('Invalid ZIP central directory.');
    const method = bytes.readUInt16LE(offset + 10);
    const compressedSize = bytes.readUInt32LE(offset + 20);
    const size = bytes.readUInt32LE(offset + 24);
    const nameLength = bytes.readUInt16LE(offset + 28);
    const extraLength = bytes.readUInt16LE(offset + 30);
    const commentLength = bytes.readUInt16LE(offset + 32);
    const localOffset = bytes.readUInt32LE(offset + 42);
    const name = bytes.toString('utf8', offset + 46, offset + 46 + nameLength);
    entries.push({ name, size, read() {
      if (bytes.readUInt32LE(localOffset) !== 0x04034b50) throw new Error('Invalid ZIP local record.');
      const start = localOffset + 30 + bytes.readUInt16LE(localOffset + 26) + bytes.readUInt16LE(localOffset + 28);
      const compressed = bytes.subarray(start, start + compressedSize);
      const data = method === 0 ? compressed : method === 8 ? inflateRawSync(compressed) : null;
      if (!data || data.length !== size) throw new Error(`Unsupported/corrupt ZIP member: ${name}`);
      return data;
    }});
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

/** Used only to inspect a fully downloaded member during a long download. */
export function inspectPartialZip(path) {
  const bytes = readFileSync(path);
  let offset = 0;
  const entries = [];
  while (offset + 30 <= bytes.length && bytes.readUInt32LE(offset) === 0x04034b50) {
    const flags = bytes.readUInt16LE(offset + 6);
    const method = bytes.readUInt16LE(offset + 8);
    const compressedSize = bytes.readUInt32LE(offset + 18);
    const size = bytes.readUInt32LE(offset + 22);
    const nameLength = bytes.readUInt16LE(offset + 26);
    const extraLength = bytes.readUInt16LE(offset + 28);
    const name = bytes.toString('utf8', offset + 30, offset + 30 + nameLength);
    const start = offset + 30 + nameLength + extraLength;
    if (flags & 8 || start + compressedSize > bytes.length) break;
    entries.push({ name, size, read() {
      const data = bytes.subarray(start, start + compressedSize);
      return method === 0 ? data : inflateRawSync(data);
    }});
    offset = start + compressedSize;
  }
  return entries;
}
