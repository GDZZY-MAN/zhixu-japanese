import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

export async function shellVersion(root, worker) {
  const match = /const SHELL_FILES = (\[[\s\S]*?\]);/.exec(worker);
  if (!match) throw new Error('Service worker shell file list missing');
  const files = [...match[1].matchAll(/'([^']+)'/g)].map(entry => entry[1]);
  const hash = createHash('sha256');
  for (const file of files) {
    hash.update(await readFile(path.join(root, file === './' ? 'index.html' : file)));
  }
  hash.update(worker.replace(/const SHELL_VERSION = '[^']+';/, "const SHELL_VERSION = '';"));
  return { version: `shell-${hash.digest('hex').slice(0,16)}`, files };
}
