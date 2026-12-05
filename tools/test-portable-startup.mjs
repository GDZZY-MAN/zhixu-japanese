import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import path from 'node:path';
import fs from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const { version } = JSON.parse(await fs.readFile(new URL('../package.json', import.meta.url), 'utf8'));
const folder = fileURLToPath(new URL(`../../知序日语-Windows离线使用包-v${version}/`, import.meta.url));
const port = process.env.KOTOBA_PORT ?? '4175';
const baseURL = `http://localhost:${port}`;
const runtime = path.join(folder, 'runtime', 'node.exe');
const launcher = path.join(folder, 'tools', 'serve.mjs');
const started = performance.now();
// Inherited output avoids Windows sandbox named-pipe restrictions.
const server = spawn(runtime, [launcher], { env: { ...process.env, KOTOBA_PORT: port, KOTOBA_NO_BROWSER: '1' }, stdio: 'inherit' });
let startupError;
server.once('error', error => { startupError = error; });
let browser;
try {
  let ready = false;
  while (performance.now() - started < 10_000) {
    if (startupError) throw startupError;
    if (server.exitCode !== null) throw new Error('Portable server exited ' + server.exitCode);
    try {
      const response = await fetch(baseURL + '/__kotoba_portable__.json', { signal: AbortSignal.timeout(1000) });
      if (response.ok && (await response.json()).app === 'kotoba-portable-v1') { ready = true; break; }
    } catch { /* Server has not finished binding. */ }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(ready, 'portable server startup timeout');
  const serverMs = Math.round(performance.now() - started);
  let chromePath = process.env.KOTOBA_CHROME;
  if (!chromePath && await fs.access('C:/Program Files/Google/Chrome/Application/chrome.exe').then(() => true, () => false)) chromePath = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
  browser = await chromium.launch({ ...(chromePath ? { executablePath: chromePath } : {}), headless: true });
  const page = await browser.newPage();
  const requests = [];
  const errors = [];
  page.on('request', request => requests.push(request.url()));
  page.on('pageerror', error => errors.push(error.message));
  const load = performance.now();
  await page.goto(baseURL);
  await page.locator('.hero').waitFor();
  assert.equal(requests.filter(url => new URL(url).origin !== baseURL).length, 0);
  assert.equal(requests.filter(url => url.endsWith('.mp3')).length, 0);
  assert.deepEqual(errors, []);
  const result = { status: 'passed', serverMs, firstPageMs: Math.round(performance.now() - load), audioFilesLoadedAtStartup: 0, externalRequests: 0 };
  await fs.mkdir(new URL('../test-results/', import.meta.url), { recursive: true });
  await fs.writeFile(new URL('../test-results/portable-report.json', import.meta.url), JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result));
} finally {
  await browser?.close();
  if (server.exitCode === null && !startupError) {
    const stopped = once(server, 'exit');
    server.kill();
    await stopped;
  }
}
