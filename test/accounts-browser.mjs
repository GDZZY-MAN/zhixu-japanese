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
  assert.equal(await page.locator('#account-form a[href="./privacy.html"]').count(), 1);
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
    // Restore through the actual file picker and confirmation UI, then sync a stale device.
    await login(first, 'recovery', true);
    await login(second, 'recovery');
    for (const target of [0, 1000]) {
      await first.locator('#daily-new').fill(String(target));
      await first.locator('#daily-new').press('Tab');
      await wait(async () => (await saved(first)).state.settings.dailyNew === target);
      await sync(first); await sync(second);
      assert.equal((await saved(second)).state.settings.dailyNew, target);
    }
    const blankBackup = await first.evaluate(async () => {
      const { emptyState } = await import('./lib/scheduler.js');
      const { createBackup } = await import('./lib/backup.js');
      return JSON.stringify(createBackup(emptyState(), 'test'));
    });
    await first.evaluate(async () => {
      const { updateState, readView } = await import('./lib/storage.js');
      const { gradeWord, emptyState } = await import('./lib/scheduler.js');
      const response = await fetch('./data/words.json'), data = await response.json();
      const words = (Array.isArray(data) ? data : data.words).filter(word => word.levels.includes('n5')).slice(0, 20);
      await updateState(state => {
        Object.assign(state, emptyState());
        for (const word of words) gradeWord(state, word.id, 'remember');
      }, (await readView()).profile.id);
    });
    await sync(first); await sync(second);
    assert.equal(Object.keys((await saved(second)).state.progress).length, 20);
    await b.setOffline(true);
    await first.locator('#backup-file').setInputFiles({ name: 'blank.json', mimeType: 'application/json', buffer: Buffer.from(blankBackup) });
    await first.locator('[data-action="confirm-restore"]').click();
    await wait(async () => Object.keys((await saved(first)).state.progress).length === 0);
    await sync(first);
    await b.setOffline(false);
    await wait(() => second.locator('[data-action="account-sync"]').isEnabled());
    await sync(second); await sync(first);
    for (const page of [first, second]) {
      const check = await page.evaluate(async () => {
        const { readView } = await import('./lib/storage.js');
        const { buildQueue, statsFor } = await import('./lib/scheduler.js');
        const { words } = await import('./lib/content.js').then(m => m.loadWords());
        const { state } = await readView();
        return { learned: Object.keys(state.progress).length, today: statsFor(state, words).newToday, queue: buildQueue(state, words).length };
      });
      assert.deepEqual(check, { learned: 0, today: 0, queue: 20 });
    }
    await first.locator('[data-route="today"]:visible').first().click();
    await first.locator('[data-action="study"]').click();
    await first.locator('[data-action="reveal"]').click();
    await first.locator('[data-rating="remember"]').click();
    await first.locator('.close-button').click();
    assert.equal(Object.keys((await saved(first)).state.progress).length, 1);
    await first.locator('[data-route="mine"]:visible').first().click();
    await first.locator('#daily-new').fill('0'); await first.locator('#daily-new').press('Tab');
    await wait(async () => (await saved(first)).state.settings.dailyNew === 0);
    await first.locator('[data-route="today"]:visible').first().click();
    assert.match(await first.locator('.daily-target').textContent(), /今日不安排新词/);
    assert.equal(await first.locator('.daily-target .course-progress span').evaluate(el => el.style.width), '0%');
    await first.locator('[data-route="mine"]:visible').first().click();
    const policy = await a.newPage();
    await policy.goto(`${url}privacy.html`);
    assert.match(await policy.locator('main').textContent(), /自助账号删除/);
    await a.setOffline(true); await policy.reload();
    assert.match(await policy.locator('h1').textContent(), /账号与数据说明/);
    await policy.close(); await a.setOffline(false);
    await first.locator('.about-actions [data-action="sources"]').click();
    const notice = first.locator('.dialog a[href="./audio/NOTICE.txt"]');
    assert.equal(await notice.count(), 1);
    const noticeResponse = await first.request.get(new URL(await notice.getAttribute('href'), url).href);
    assert.equal(noticeResponse.status(), 200);
    await first.locator('.close-button').click();
    // Keep a task local while a different device changes the daily target.
    await login(first, 'targets', true);
    await login(second, 'targets');
    for (const target of [0, 5]) {
      await second.locator('#daily-new').fill('20'); await second.locator('#daily-new').press('Tab');
      await wait(async () => (await saved(second)).state.settings.dailyNew === 20);
      await sync(second); await sync(first);
      const before = Object.keys((await saved(first)).state.progress).length;
      await a.route('**/api/sync', request => request.abort());
      await first.locator('[data-route="today"]:visible').first().click();
      await first.locator('[data-action="study"]').click();
      for (let i = 0; i < 2; i++) {
        await first.locator('[data-action="reveal"]').click();
        await first.locator('[data-rating="remember"]').click();
      }
      await first.locator('.close-button').click();
      await first.locator('[data-route="mine"]:visible').first().click();
      await second.locator('#daily-new').fill(String(target)); await second.locator('#daily-new').press('Tab');
      await wait(async () => (await saved(second)).state.settings.dailyNew === target);
      await sync(second);
      await a.unroute('**/api/sync');
      await sync(first); await sync(second);
      const merged = (await saved(first)).state;
      assert.equal(merged.settings.dailyNew, target);
      assert.equal(merged.session, null, 'a stale task must not survive a conflicting target change');
      assert.equal(Object.keys(merged.progress).length, before + 2, 'completed words must be retained');
      await first.locator('[data-route="today"]:visible').first().click();
      await first.locator('[data-action="study"]').click();
      if (target === 0) {
        assert.equal(await first.locator('.study-word').count(), 0);
        await first.locator('.close-button').click();
      } else {
        const state = (await saved(first)).state;
        assert.equal(state.session.ids.length - state.session.cursor, target - before - 2);
        // A settings write can reach storage just before the UI receives its notification.
        await first.locator('[data-action="reveal"]').click();
        await first.evaluate(async () => {
          const { updateState } = await import('./lib/storage.js');
          await updateState(state => { state.settings.dailyNew = 0; });
        });
        await first.locator('[data-rating="remember"]').click();
        assert.equal(Object.keys((await saved(first)).state.progress).length, before + 2, 'an already revealed stale card must not be graded');
        await first.locator('.close-button').click();
      }
      await first.locator('[data-route="mine"]:visible').first().click();
    }
    // A second tab must switch identity and discard its old study context.
    const tab = await a.newPage(); await tab.goto(`${url}#mine`); await tab.locator('.account-panel').waitFor();
    await first.locator('[data-action="account-logout"]').click();
    await wait(async () => !(await saved(tab)).profile && !(await tab.locator('.profile-card').textContent()).includes('alice'));
    assert.deepEqual((await saved(tab)).state.favorites, [ids[0]]);
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ engine, passed: ['guest migration', 'account isolation', 'cross-browser sync', 'offline cold reopen', 'independent changes and removal merge', 'lost acknowledgement replay', 'restore and stale-device sync', 'zero and 1000 targets', 'continued study after restore', 'offline data policy', 'license link', 'cross-device target reductions to zero and five', 'stale revealed card blocked before grading', 'cross-tab logout', 'mobile layout'] }));
  } catch (error) {
    await first.screenshot({ path: path.join(root, 'test-results', `${engine}-accounts-failure.png`), fullPage: true }).catch(() => {});
    console.error('Account status:', await first.locator('.account-status').textContent().catch(() => ''), 'Form:', await first.locator('#account-form-error').textContent().catch(() => ''));
    throw error;
  } finally { await browser.close(); await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }); }
}
