import {LEVELS,eligibleWords} from '../dist/lib/scheduler.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { shellVersion } from './shell-version.mjs';
const project = fileURLToPath(new URL('../',import.meta.url));
const root = path.join(project,'dist');
const fail = message => { throw new Error(message); };
const sha = buffer => createHash('sha256').update(buffer).digest('hex');
async function walk(directory) {
  const result=[];
  for(const entry of await fs.readdir(directory,{withFileTypes:true})) {
    const item=path.join(directory,entry.name);
    if(entry.isDirectory()) result.push(...await walk(item)); else result.push(item);
  }
  return result;
}
const scripts=(await walk(root)).filter(file=>file.endsWith('.js'));
for(const file of scripts) {
  const result=spawnSync(process.execPath,['--check',file],{stdio:'inherit'});
  if(result.error) throw result.error;
  if(result.status!==0) fail(`JavaScript syntax check failed: ${path.relative(project,file)}`);
}
const source=JSON.parse(await fs.readFile(path.join(root,'data/words.json'),'utf8'));
const words=Array.isArray(source)?source:source.words;
const ids=new Set();
for(const word of words) {
  if(ids.has(word.id)) fail(`Duplicate ID: ${word.id}`);
  ids.add(word.id);
  for(const key of ['id','kana','written','pos']) if(typeof word[key]!=='string'||!word[key].trim()) fail(`Missing ${key}: ${word.id}`);
  if(!LEVELS.includes(word.jlpt)||!word.levels?.every(level=>LEVELS.includes(level))) fail(`Missing exam scope: ${word.id}`);
  if(!Array.isArray(word.meanings)||!word.meanings.length||word.meanings.some(value=>typeof value!=='string'||!value.trim())) fail(`Missing gloss: ${word.id}`);
  if(!word.example?.ja?.trim()||!word.example?.zh?.trim()) fail(`Missing bilingual example: ${word.id}`);
  if(!word.source?.url||!word.source?.jmdictId) fail(`Missing official provenance: ${word.id}`);
  if(!word.lexicalSource||!word.example?.source) fail(`Missing lexical attribution: ${word.id}`);
  if(/[<][a-z!/]/i.test(word.example.ja+word.example.zh)) fail(`Unparsed markup in example: ${word.id}`);
}
if(words.length!==JSON.parse(await fs.readFile(path.join(project,'tools/jlpt/coverage.json'),'utf8')).total) fail(`Unexpected JLPT vocabulary count: ${words.length}`);
const manifest=JSON.parse(await fs.readFile(path.join(root,'data/packs.json'),'utf8'));
if (LEVELS.some(level => !manifest.packs[level])) fail('Missing JLPT offline pack');
for(const [name,pack] of Object.entries(manifest.packs)) {
  if(pack.words!==(eligibleWords(words,name).length)) fail(`Wrong pack scope: ${name}`);
  let total=0;
  for(const file of pack.files) {
    if(file.path.includes('..')||path.isAbsolute(file.path)) fail(`Unsafe pack path: ${file.path}`);
    const buffer=await fs.readFile(path.join(root,file.path));
    if(buffer.byteLength!==file.bytes||sha(buffer)!==file.sha256) fail(`Pack checksum mismatch: ${file.path}`);
    total+=buffer.byteLength;
  }
  if(total!==pack.bytes) fail(`Wrong pack size: ${name}`);
}
const sw=await fs.readFile(path.join(root,'sw.js'),'utf8');
const { version, files: shell } = await shellVersion(root, sw);
const build = JSON.parse(await fs.readFile(path.join(root,'data/build-info.json'),'utf8'));
if (!sw.includes(`const SHELL_VERSION = '${version}';`) || build.shellVersion !== version || build.version !== manifest.version) {
  fail('Stale offline release metadata. Run npm run prepare:packs before publishing.');
}
for(const file of scripts.filter(file=>!file.endsWith('sw.js'))) {
  const text=await fs.readFile(file,'utf8');
  for(const match of text.matchAll(/^\s*import\s+(?:.+?\sfrom\s+)?['"]([^'"]+)['"]/gm)) {
    if(!match[1].startsWith('.')) fail(`Runtime external module: ${file}`);
    await fs.access(path.resolve(path.dirname(file),match[1]));
  }
}
console.log(JSON.stringify({syntaxFiles:scripts.length,words:words.length,levels:Object.fromEntries(LEVELS.map(level=>[level,eligibleWords(words,level).length])),glosses:'complete',examples:'complete',offlinePacks:'all hashes verified',shellFiles:shell.length}));
