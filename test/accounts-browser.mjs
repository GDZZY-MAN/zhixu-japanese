import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startAccountPreview } from '../tools/serve-accounts.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
process.env.PLAYWRIGHT_BROWSERS_PATH ??= path.join(root, '.cache/playwright');
const { chromium, webkit } = await import('playwright');
await fs.mkdir(path.join(root, 'test-results'), { recursive: true });
const source = JSON.parse(await fs.readFile(path.join(root, 'dist/data/words.json'), 'utf8'));
const ids = (Array.isArray(source) ? source : source.words).filter(word => word.levels.includes('n5')).slice(0, 4).map(word => word.id);
let chromePath = process.env.KOTOBA_CHROME;
if (!chromePath && process.platform === 'win32' && await fs.access('C:/Program Files/Google/Chrome/Application/chrome.exe').then(() => true, () => false)) chromePath = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const password = 'local-test-password-1234';
const wait = async fn => {
  const end = Date.now() + 30_000;
  while (Date.now() < end) { if (await fn()) return; await new Promise(resolve => setTimeout(resolve, 100)); }
  throw new Error('Account browser condition timed out');
};
async function saved(page) { return page.evaluate(async () => (await import('./lib/storage.js')).readView()); }
async function edit(page, command, id) {
  await page.evaluate(async ({ command, id }) => {
    const storage = await import('./lib/storage.js');
    const scheduler = await import('./lib/scheduler.js');
    const { profile } = await storage.readView();
    await storage.updateState(state => {
      if (command === 'favorite') { if (!state.favorites.includes(id)) state.favorites.push(id); }
      if (command === 'unfavorite') state.favorites = state.favorites.filter(value => value !== id);
      if (command === 'grade') scheduler.gradeWord(state, id, 'remember');
      if (command === 'practice') scheduler.recordPractice(state, id, 'meaning', true);
    }, profile?.id ?? null);
  }, { command, id });
}
async function login(page, username, register = false, includeGuest = false) {
  await page.locator('.account-panel [data-action="account-login"]').click();
  await page.getByRole('tab', { name: register ? '注册' : '登录', exact: true }).click();
  await page.locator('#account-username').fill(username);
  await page.locator('#account-password').fill(password);
  if (register) await page.locator('#account-confirm-password').fill(password);
  await page.locator('[name="includeGuest"]').setChecked(includeGuest);
  await page.locator('#account-form [type="submit"]').click();
  await wait(async () => (await saved(page)).profile?.username === username && (await page.locator('.account-status').textContent()).includes('已同步'));
}
async function sync(page) {
  await page.locator('[data-action="account-sync"]').click();
  await wait(async () => (await page.locator('.account-status').textContent()).includes('已同步') && await page.locator('[data-action="account-sync"]').isEnabled());
}
for (const engine of (process.env.KOTOBA_ENGINE ? [process.env.KOTOBA_ENGINE] : ['chromium', 'webkit'])) {
  const server = await startAccountPreview({ port: 0, dbPath: ':memory:' });
  const url = `http://127.0.0.1:${server.address().port}/`;
  const browser = await (engine === 'chromium' ? chromium.launch({ headless: true, ...(chromePath ? { executablePath: chromePath } : {}) }) : webkit.launch({ headless: true }));
  const a = await browser.newContext({ viewport: { width: 393, height: 851 } });
  const b = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const errors = []; a.on('page', page => page.on('pageerror', error => errors.push(error.message))); b.on('page', page => page.on('pageerror', error => errors.push(error.message)));
  const first = await a.newPage(), second = await b.newPage();
  try {
    await first.goto(`${url}#mine`); await first.locator('.account-panel [data-action="account-login"]').waitFor();
    await first.evaluate(async () => { await navigator.serviceWorker.ready; });
    await wait(() => first.evaluate(() => Boolean(navigator.serviceWorker.controller)));
    await edit(first, 'favorite', ids[0]);
    await edit(first, 'practice', ids[0]);
    await login(first, 'alice', true, true);
    assert.deepEqual((await saved(first)).state.favorites, [ids[0]]);
    await first.locator('[data-action="account-logout"]').click();
    await wait(async () => !(await saved(first)).profile);
    assert.deepEqual((await saved(first)).state.favorites, [ids[0]]);
    await login(first, 'bob', true);
    assert.deepEqual((await saved(first)).state.favorites, []);
    await login(first, 'alice');
    assert.deepEqual((await saved(first)).state.favorites, [ids[0]]);
    await login(first, 'alice', false, true);
    assert.equal(Object.values((await saved(first)).state.activity).reduce((sum, day) => sum + day.practiceCount, 0), 1, 're-importing the same guest records must not double-count practice');
    await second.goto(`${url}#mine`); await second.locator('.account-panel [data-action="account-login"]').waitFor();
    await login(second, 'alice');
    assert.deepEqual((await saved(second)).state.favorites, [ids[0]]);
    await first.locator('[data-action="download"]').click();
    await first.waitForFunction(() => document.querySelector('.status-pill')?.textContent.includes('离线已就绪'), { timeout: 120_000 });
    await first.screenshot({ path: path.join(root, 'test-results', `${engine}-accounts-mobile.png`), fullPage: true });
    assert.equal(await first.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await a.setOffline(true);
    await edit(first, 'unfavorite', ids[0]); await edit(first, 'grade', ids[1]);
    await edit(second, 'favorite', ids[2]); await edit(second, 'grade', ids[2]); await sync(second);
    await first.reload(); await first.locator('.account-panel').waitFor();
    assert.equal((await saved(first)).profile.username, 'alice');
    assert.ok((await saved(first)).state.progress[ids[1]]);
    await a.setOffline(false);
    await wait(() => first.locator('[data-action="account-sync"]').isEnabled());
    await sync(first); await sync(second);
    const combined = (await saved(second)).state;
    assert.deepEqual(combined.favorites, [ids[2]]);
    assert.ok(combined.progress[ids[1]] && combined.progress[ids[2]]);
    // Simulate the server committing an upload but its acknowledgement being lost.
    await edit(first, 'practice', ids[3]);
    await first.evaluate(() => {
      const original = window.fetch;
      window.fetch = async (...args) => {
        const response = await original(...args);
        if (args[0] === '/api/sync' && args[1]?.method === 'PUT' && response.ok) throw new TypeError('simulated lost acknowledgement until reload');
        return response;
      };
    });
    await first.locator('[data-action="account-sync"]').click();
    await wait(async () => (await first.locator('.account-status').textContent()).includes('暂时无法连接'));
    await first.reload(); await first.locator('.account-panel').waitFor();
    await wait(async () => (await first.locator('.account-status').textContent()).includes('已同步'));
    await sync(second);
    assert.equal(Object.values((await saved(second)).state.activity).reduce((sum, day) => sum + day.practiceCount, 0), 2);
    // A second tab must switch identity and discard its old study context.
    const tab = await a.newPage(); await tab.goto(`${url}#mine`); await tab.locator('.account-panel').waitFor();
    await first.locator('[data-action="account-logout"]').click();
    await wait(async () => !(await saved(tab)).profile && !(await tab.locator('.profile-card').textContent()).includes('alice'));
    assert.deepEqual((await saved(tab)).state.favorites, [ids[0]]);
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ engine, passed: ['guest migration', 'account isolation', 'cross-browser sync', 'offline cold reopen', 'independent changes and removal merge', 'lost acknowledgement replay', 'cross-tab logout', 'mobile layout'] }));
  } catch (error) {
    await first.screenshot({ path: path.join(root, 'test-results', `${engine}-accounts-failure.png`), fullPage: true }).catch(() => {});
    console.error('Account status:', await first.locator('.account-status').textContent().catch(() => ''), 'Form:', await first.locator('#account-form-error').textContent().catch(() => ''));
    throw error;
  } finally { await browser.close(); await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }); }
}
