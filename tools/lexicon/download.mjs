import { createWriteStream, existsSync, readFileSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const directory = resolve(root, 'lexicon-source');
mkdirSync(directory, { recursive: true });
const tag = 'v2026.08.11-zh.4';
const raw = `https://raw.githubusercontent.com/greyindex/jitendex-yomitan-zh/${tag}`;
const resources = [
  { name: 'jitendex-zh.zip', url: `https://github.com/greyindex/jitendex-yomitan-zh/releases/download/${tag}/jitendex-yomitan-zh-full-review-dedup-20260927.zip`, sha256: '9872fc32d05e3f7ea9b5b70a253610e49d99b6eef7db519b96faad1bbec2b678' },
  { name: 'jitendex-license.txt', url: `${raw}/LICENSE` },
  { name: 'jitendex-notice.md', url: `${raw}/NOTICE.md` },
  { name: 'jitendex-readme.md', url: `${raw}/README.md` },
  { name: 'jitendex-uncertain.csv', url: `${raw}/reports/2026-09-27/uncertain.csv` },
];
for (const resource of resources) {
  const target = resolve(directory, resource.name);
  if (existsSync(target)) {
    if (resource.sha256 && createHash('sha256').update(readFileSync(target)).digest('hex') !== resource.sha256) throw new Error(`Existing ${resource.name} has a wrong checksum; inspect it before replacing.`);
    console.log(`Present: ${resource.name}`);
    continue;
  }
  const temporary = `${target}.download`;
  try {
    const response = await fetch(resource.url, { signal: AbortSignal.timeout(900000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}: ${resource.url}`);
    await pipeline(Readable.fromWeb(response.body), createWriteStream(temporary));
    if (resource.sha256 && createHash('sha256').update(readFileSync(temporary)).digest('hex') !== resource.sha256) throw new Error(`Checksum mismatch: ${resource.name}`);
    renameSync(temporary, target);
    console.log(`Downloaded: ${resource.name}`);
  } catch (error) {
    if (existsSync(temporary)) rmSync(temporary);
    throw error;
  }
}
