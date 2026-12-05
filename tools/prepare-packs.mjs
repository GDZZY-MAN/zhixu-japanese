import {LEVELS,eligibleWords} from '../dist/lib/scheduler.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { shellVersion as calculateShellVersion } from './shell-version.mjs';

const root = fileURLToPath(new URL('../dist/', import.meta.url));
const source = JSON.parse(await fs.readFile(path.join(root,'data/words.json'),'utf8'));
const words = Array.isArray(source) ? source : source.words;
const audioIndex = JSON.parse(await fs.readFile(path.join(root,'audio/index.json'),'utf8'));
if (audioIndex.complete !== true) throw new Error('Offline audio is incomplete. Finish generating the full word pack before building.');
const audioEntries = new Map(audioIndex.entries.map(entry => [entry.id,entry]));
const digest = buffer => createHash('sha256').update(buffer).digest('hex');
const sharedPaths = ['data/words.json','data/attribution.json'];
const types = { '.json':'application/json; charset=utf-8', '.mp3':'audio/mpeg' };
const files = new Map();
async function describe(relative) {
  if (files.has(relative)) return files.get(relative);
  const buffer = await fs.readFile(path.join(root,relative));
  const file = { path: relative, bytes: buffer.byteLength, sha256: digest(buffer), type: types[path.extname(relative)] ?? 'application/octet-stream' };
  files.set(relative,file);
  return file;
}
const shared = await Promise.all(sharedPaths.map(describe));
for (const word of words) {
  const audio = audioEntries.get(word.id);
  if (!audio) throw new Error(`Missing offline audio: ${word.id} ${word.written}`);
  const relative = audio.path || `audio/${word.id}.mp3`;
  const file = await describe(relative);
  if (audio.sha256 !== file.sha256 || audio.bytes !== file.bytes) throw new Error(`Audio checksum mismatch: ${relative}`);
}
const version = `1-${digest(Buffer.from(JSON.stringify([...files.values()].map(file=>[file.path,file.sha256])))).slice(0,16)}`;
const packs = {};
for (const exam of LEVELS) {
  const selection = eligibleWords(words,exam);
  const entries = [...shared, ...selection.map(word=>files.get(audioEntries.get(word.id).path || `audio/${word.id}.mp3`))];
  packs[exam] = { title: `JLPT ${exam.toUpperCase()}`, words: selection.length, bytes: entries.reduce((total,file)=>total+file.bytes,0), files: entries };
}
const manifest = { version, schemaVersion: 1, packs };
await fs.writeFile(path.join(root,'data/packs.json'),JSON.stringify(manifest));
const swPath = path.join(root,'sw.js');
let sw = await fs.readFile(swPath,'utf8');
const { version: shellVersion } = await calculateShellVersion(root, sw);
sw = sw.replace(/const SHELL_VERSION = '[^']+';/,`const SHELL_VERSION = '${shellVersion}';`);
await fs.writeFile(swPath,sw);
const summary = { version, shellVersion, words: words.length, levels:Object.fromEntries(LEVELS.map(level=>[level,{words:packs[level].words,bytes:packs[level].bytes}])), audioFiles:audioEntries.size };
await fs.writeFile(path.join(root,'data/build-info.json'),JSON.stringify(summary,null,2)+'\n');
console.log(JSON.stringify(summary));
