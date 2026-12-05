import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../',import.meta.url));
process.env.PLAYWRIGHT_BROWSERS_PATH ??= path.join(root,'.cache','playwright');
const { chromium, webkit, devices } = await import('playwright');
const source = JSON.parse(await fs.readFile(path.join(root,'dist/data/words.json'),'utf8'));
const words = Array.isArray(source) ? source : source.words;
const byId = new Map(words.map(word=>[word.id,word]));
const manifest = JSON.parse(await fs.readFile(path.join(root,'dist/data/packs.json'),'utf8'));
const baseURL = (process.env.KOTOBA_TEST_URL ?? 'http://127.0.0.1:4173').replace(/\/$/, '');
let chromePath = process.env.KOTOBA_CHROME;
if (!chromePath && process.platform === 'win32') {
  const installed = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
  if (await fs.access(installed).then(() => true, () => false)) chromePath = installed;
}
await fs.mkdir(path.join(root,'test-results'),{recursive:true});
const reports = [];
const engines = process.env.KOTOBA_ENGINE ? [process.env.KOTOBA_ENGINE] : ['chromium','webkit'];

async function until(fn, timeout=15000) {
  const deadline=Date.now()+timeout;
  while(Date.now()<deadline) {
    const result=await fn();
    if(result) return result;
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  throw new Error('Timed out waiting for the expected application state');
}

async function saved(page) {
  return page.evaluate(async()=>{
    const database=await new Promise((resolve,reject)=>{const r=indexedDB.open('kotoba-cjt',1);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
    const state=await new Promise((resolve,reject)=>{const r=database.transaction('state').objectStore('state').get('main');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
    database.close();
    return state;
  });
}

async function nav(page, route) { await page.locator(`[data-route="${route}"]:visible`).first().click(); }
async function close(page) { await page.locator('.close-button').click(); }
async function boot(page) {
  await page.goto(baseURL,{waitUntil:'networkidle'});
  await page.waitForSelector('.hero');
  await page.evaluate(async()=>{await navigator.serviceWorker.ready;});
  await until(()=>page.evaluate(()=>!!navigator.serviceWorker.controller));
}

for(const engine of engines) {
  const started=Date.now();
  const checks=[];
  const mediaFailures=[];
  const browser=engine==='chromium' ? await chromium.launch({...(chromePath ? {executablePath:chromePath} : {}),headless:true}) : await webkit.launch({headless:true});
  const context=await browser.newContext({...(engine==='webkit'?devices['iPhone 13']:devices['Pixel 5']),deviceScaleFactor:1,timezoneId:'Asia/Shanghai',acceptDownloads:true});
  let page=await context.newPage();
  const errors=[];
  context.on('page', p=>p.on('pageerror',error=>errors.push(error.message)));
  page.on('pageerror',error=>errors.push(error.message));
  try {
    await boot(page);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await page.screenshot({path:path.join(root,'test-results',`${engine}-today.png`),fullPage:true});
    checks.push('mobile layout without horizontal overflow; app shell controlled');

    await page.locator('[data-action="study"]').first().click();
    const first=await page.locator('.study-word').innerText();
    await page.locator('[data-action="reveal"]').click();
    await page.locator('[data-rating="remember"]').click();
    await until(async()=>Object.keys((await saved(page)).progress).length===1);
    const second=await page.locator('.study-word').innerText();
    assert.notEqual(first,second);
    await page.getByRole('button',{name:'收藏单词',exact:true}).click();
    await close(page);
    await page.reload();
    await page.locator('[data-action="study"]').first().click();
    assert.equal(await page.locator('.study-word').innerText(),second);
    await page.goBack();
    await page.locator('.dialog').waitFor({state:'detached'});
    await page.locator('.hero').waitFor();
    await page.goForward();
    assert.equal(await page.locator('.study-word').innerText(),second);
    await close(page);
    await page.locator('.dialog').waitFor({state:'detached'});
    checks.push('study saves and resumes; browser back closes the card and forward reopens it');

    await nav(page,'mine');
    await page.locator('#daily-new').fill('5');
    await page.locator('#daily-new').press('Tab');
    await until(async()=>(await saved(page)).settings.dailyNew===5);
    await page.locator('[data-setting="showKana"]').uncheck();
    await until(async()=>(await saved(page)).settings.showKana===false);
    await page.reload();
    assert.equal(await page.locator('#daily-new').inputValue(),'5');
    assert.equal(await page.locator('[data-setting="showKana"]').isChecked(),false);
    checks.push('daily target and kana preference survive reload');

    const otherPage=await context.newPage();
    await otherPage.goto(baseURL+'/#mine');
    await otherPage.locator('#daily-new').waitFor();
    await otherPage.locator('#daily-new').fill('6');
    await page.locator('[data-setting="autoAudio"]').check();
    await until(async()=>(await saved(page)).settings.autoAudio);
    await until(async()=>await otherPage.locator('[data-setting="autoAudio"]').isChecked());
    assert.equal(await otherPage.locator('#daily-new').inputValue(),'6','cross-tab refresh preserves an unsubmitted setting');
    await otherPage.locator('#daily-new').press('Tab');
    await until(async()=>(await saved(page)).settings.dailyNew===6);
    await until(async()=>await page.locator('#daily-new').inputValue()==='6');
    assert.equal(await page.locator('[data-setting="autoAudio"]').isChecked(),true);
    assert.equal((await saved(page)).settings.autoAudio,true);
    await otherPage.close();
    checks.push('settings written from two open tabs are both retained');

    await nav(page,'words');
    const school=words.find(word=>word.written==='学校');
    assert.ok(school);
    await page.locator('#word-search').fill('学校');
    await page.locator(`[data-action="detail"][data-id="${school.id}"]`).click();
    await page.locator('.dialog .kana').waitFor();
    assert.equal(await page.locator('.dialog .kana').innerText(),school.kana);
    await page.locator('.example .zh').waitFor();
    await page.locator('.dialog [data-action="audio"]').click();
    try {
      await page.locator('.dialog [data-action="audio"].playing').waitFor({timeout:10000});
      checks.push('word audio plays from the detail screen');
    } catch(error) {
      if(error.name!=='TimeoutError') throw error;
      mediaFailures.push('Online playback: '+await page.locator('#toast').innerText());
    }
    await page.locator('.dialog [data-action="favorite"]').click();
    await close(page);
    await page.locator('[data-filter="favorites"]').click();
    assert.ok(await page.locator(`[data-action="detail"][data-id="${school.id}"]`).count());
    checks.push('Chinese/Japanese search, word details, bilingual example and favorites');

    await nav(page,'practice');
    await page.locator('[data-action="practice"][data-mode="meaning"]').click();
    const prompt=await page.locator('[data-testid="question-word"]').innerText();
    const options=await page.locator('[data-action="answer"]').evaluateAll(buttons=>buttons.map(button=>({id:button.dataset.id,text:button.innerText})));
    const wrong=options.find(option=>byId.get(option.id).written!==prompt);
    await page.locator(`[data-action="answer"][data-id="${wrong.id}"]`).click();
    await page.locator('.quiz-option.incorrect').waitFor();
    assert.equal(Object.keys((await saved(page)).progress).length,1);
    assert.equal(Object.keys((await saved(page)).mistakes).length,1);
    await close(page);
    await page.locator('[data-action="show-weak"][data-dimension="meaning"]').click();
    await page.locator('[data-action="weak-practice"]').click();
    const weakPrompt=await page.locator('[data-testid="question-word"]').innerText();
    const weakOptions=await page.locator('[data-action="answer"]').evaluateAll(buttons=>buttons.map(button=>button.dataset.id));
    const correct=weakOptions.find(id=>byId.get(id).written===weakPrompt);
    await page.locator(`[data-action="answer"][data-id="${correct}"]`).click();
    await until(async()=>Object.keys((await saved(page)).mistakes).length===0);
    await close(page);
    checks.push('wrong answers populate weak words; targeted correct answer removes dimension without changing SRS');

    for(const mode of ['reading','spelling','listening']) {
      await nav(page,'practice');
      await page.locator(`[data-action="practice"][data-mode="${mode}"]`).click();
      assert.equal(await page.locator('.quiz-option').count(),4);
      await close(page);
    }
    checks.push('all four practice modes render valid four-option questions');

    await nav(page,'mine');
    const downloadEvent=page.waitForEvent('download');
    await page.locator('[data-action="export"]').click();
    const exported=await downloadEvent;
    const backupPath=path.join(root,'test-results',`${engine}-backup.json`);
    await exported.saveAs(backupPath);
    const backup=JSON.parse(await fs.readFile(backupPath,'utf8'));
    assert.equal(backup.app,'kotoba-jlpt');
    const progressBefore=(await saved(page)).progress;
    await page.locator('#backup-file').setInputFiles({name:'corrupt.json',mimeType:'application/json',buffer:Buffer.from('{invalid')});
    await until(async()=>(await page.locator('#toast').innerText()).includes('不是有效的 JSON'));
    assert.deepEqual((await saved(page)).progress,progressBefore);
    await nav(page,'today');
    await page.locator('[data-action="study"]').first().click();
    await page.locator('[data-action="reveal"]').click();
    await page.locator('[data-rating="fuzzy"]').click();
    await until(async()=>Object.keys((await saved(page)).progress).length===2);
    await close(page);
    await nav(page,'mine');
    await page.locator('#backup-file').setInputFiles(backupPath);
    await page.locator('[data-action="confirm-restore"]').click();
    await until(async()=>Object.keys((await saved(page)).progress).length===1);
    assert.deepEqual((await saved(page)).progress,progressBefore);
    await page.locator('.dialog').waitFor({state:'detached'});
    checks.push('backup download, corrupt-file rejection, preview and full restore through UI');

    await nav(page,'today');
    await page.locator('[data-action="study"]').first().click();
    await page.locator('[data-action="reveal"]').click();
    const ungradedWord=await page.locator('.study-word').innerText();
    await page.locator('[data-rating="remember"]').waitFor();
    await page.evaluate(()=>{
      window.__originalKotobaPut=IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put=function(...args) {
        if(this.name==='state') throw new DOMException('Simulated full storage','QuotaExceededError');
        return window.__originalKotobaPut.apply(this,args);
      };
    });
    await page.locator('[data-rating="remember"]').click();
    await page.locator('.dialog .storage-banner').waitFor();
    assert.equal(await page.locator('.study-word').innerText(),ungradedWord);
    assert.equal(Object.keys((await saved(page)).progress).length,1);
    const recoveryDownload=page.waitForEvent('download');
    await page.locator('.dialog [data-action="export"]').click();
    const recoveryPath=path.join(root,'test-results',`${engine}-recovery-backup.json`);
    await (await recoveryDownload).saveAs(recoveryPath);
    assert.equal(Object.keys(JSON.parse(await fs.readFile(recoveryPath,'utf8')).state.progress).length,1);
    await page.evaluate(()=>{IDBObjectStore.prototype.put=window.__originalKotobaPut;delete window.__originalKotobaPut;});
    await page.locator('.dialog [data-action="retry-storage"]').click();
    await page.locator('.dialog .storage-banner').waitFor({state:'detached'});
    await page.locator('[data-rating="remember"]').click();
    await until(async()=>Object.keys((await saved(page)).progress).length===2);
    await close(page);
    await nav(page,'mine');
    await page.locator('#backup-file').setInputFiles(backupPath);
    await page.locator('[data-action="confirm-restore"]').click();
    await until(async()=>Object.keys((await saved(page)).progress).length===1);
    await page.locator('.dialog').waitFor({state:'detached'});
    checks.push('failed storage write keeps the current card and visible error; backup remains downloadable; retry saves successfully');

    await page.locator('#exam-settings').selectOption('n1');
    await until(async()=>(await saved(page)).settings.exam==='n1');
    assert.equal(Object.keys((await saved(page)).progress).length,1);
    await nav(page,'today');
    assert.ok((await page.locator('.hero-count').innerText()).includes(words.filter(word=>word.levels.includes('n1')).length.toLocaleString('zh-CN')));
    checks.push('JLPT N5/N1 switch preserves learned-word records');

    // A real UI download interrupted partway must remain unready and retain reusable files.
    await page.locator('[data-action="download"]').click();
    await until(()=>page.locator('.download-bar').getAttribute('aria-valuenow').then(value=>Number(value)>=2),60000);
    await page.locator('[data-action="cancel-download"]').click();
    await page.locator('[data-action="download"]').waitFor({timeout:30000});
    assert.ok(!(await page.locator('.status-pill').getAttribute('aria-label')).includes('已就绪'));
    const partial=await page.evaluate(async(version)=>{
      const cache=await caches.open(`kotoba-content-${version}`);
      const keys=await cache.keys();
      const selected=keys.find(request=>request.url.endsWith('.mp3'));
      if(selected) await cache.put(selected,new Response('intentionally damaged test audio',{headers:{'Content-Type':'audio/mpeg'}}));
      return {count:keys.length,corrupt:selected?.url};
    },manifest.version);
    assert.ok(partial.count>0&&partial.corrupt);
    const repaired=page.waitForResponse(response=>response.url()===partial.corrupt && response.request().headers()['x-kotoba-download']==='1',{timeout:120000});
    await page.locator('[data-action="download"]').click();
    await repaired;
    await until(async()=>(await page.locator('.status-pill').getAttribute('aria-label')).includes('离线已就绪'),180000);
    checks.push('interrupted download resumes; deliberately corrupted cached MP3 is detected and repaired');

    // A staged update that fails cannot replace the ready package or active manifest.
    const failure=await page.evaluate(async()=>{
      const module=await import('./lib/content.js');
      const current=await module.loadPackManifest();
      const exam='n1';
      const staged=structuredClone(current);
      staged.version+='-failure-test';
      staged.packs[exam].files=[{path:'data/missing-update-file.json',bytes:3,sha256:'a'.repeat(64),type:'application/json'}];
      staged.packs[exam].bytes=3;
      let failed=false;
      try { await module.downloadPack(exam,staged); } catch { failed=true; }
      const local=await (await caches.open('kotoba-meta')).match(new URL('./__kotoba_manifest__',location.href));
      return {failed,ready:(await module.offlineStatus(exam,current)).ready,active:(await local.json()).version,expected:current.version};
    });
    assert.deepEqual(failure,{failed:true,ready:true,active:manifest.version,expected:manifest.version});
    checks.push('failed staged update leaves old package and active manifest intact');

    await context.setOffline(true);
    await page.close();
    page=await context.newPage();
    await page.goto(baseURL,{waitUntil:'load'});
    await page.waitForSelector('.hero');
    await until(async()=>(await page.locator('.status-pill').getAttribute('aria-label')).includes('离线已就绪'));
    assert.equal(Object.keys((await saved(page)).progress).length,1);
    const attribution=await context.newPage();
    const attributionURL=new URL('data/attribution.json',page.url()).href;
    const attributionResponse=await attribution.goto(attributionURL);
    assert.match(attributionResponse.headers()['content-type'],/application\/json/);
    await attribution.close();
    checks.push('offline navigation opens the attribution file');
    const media=await page.evaluate(async id=>{
      const response=await fetch(`audio/${id}.mp3`,{headers:{Range:'bytes=0-1'}});
      const length=(await response.arrayBuffer()).byteLength;
      const audio=new Audio(`audio/${id}.mp3`);
      const decode=await new Promise(resolve=>{
        const timer=setTimeout(()=>resolve({error:'metadata timeout'}),15000);
        audio.onloadedmetadata=()=>{clearTimeout(timer);resolve({duration:audio.duration});};
        audio.onerror=()=>{clearTimeout(timer);resolve({error:'MediaError '+audio.error?.code});};
        audio.load();
      });
      return {status:response.status,range:response.headers.get('Content-Range'),length,decode};
    },words.find(word=>word.levels.includes('n1')).id);
    assert.equal(media.status,206);
    assert.ok(media.range.startsWith('bytes 0-1/'));
    assert.equal(media.length,2);
    if(media.decode.duration>0) checks.push('offline MP3 decodes');
    else mediaFailures.push('Offline playback: '+(media.decode.error ?? 'invalid duration'));
    await page.locator('[data-action="study"]').first().click();
    await page.locator('[data-action="reveal"]').click();
    await page.locator('[data-rating="remember"]').click();
    await until(async()=>Object.keys((await saved(page)).progress).length===2);
    await close(page);
    await nav(page,'practice');
    await page.locator('[data-mode="listening"]').click();
    assert.equal(await page.locator('.quiz-option').count(),4);
    await close(page);
    await page.screenshot({path:path.join(root,'test-results',`${engine}-offline-practice.png`),fullPage:true});
    checks.push('offline cold reopen, persistent progress, audio byte ranges, studying and listening practice');

    await page.setViewportSize({width:640,height:320});
    await nav(page,'today');
    await page.locator('[data-action="study"]').first().tap();
    await page.locator('[data-action="reveal"]').tap();
    await page.locator('[data-rating="remember"]').waitFor({state:'visible'});
    for(const selector of ['.close-button','[data-rating="remember"]']) {
      const bounds=await page.locator(selector).boundingBox();
      assert.ok(bounds.y>=0 && bounds.y+bounds.height<=321,engine+' landscape '+selector);
      assert.ok(bounds.height>=44);
    }
    await page.locator('[data-rating="remember"]').tap();
    await page.locator('[data-action="reveal"]').waitFor();
    await close(page);
    checks.push('short landscape screen keeps study ratings and close reachable by touch');

    await context.setOffline(false);
    for(const width of [320,390,768,1440]) {
      await page.setViewportSize({width,height:900});
      for(const route of ['today','words','practice','mine']) {
        await nav(page,route);
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,`${engine} overflow ${route} at ${width}`);
      }
    }
    checks.push('four screens at 320/390/768/1440px without horizontal overflow');
    assert.deepEqual(errors,[]);
    if(mediaFailures.length) process.exitCode=1;
    reports.push({engine,status:mediaFailures.length?'failed':'passed',checks,mediaFailures,elapsedSeconds:Math.round((Date.now()-started)/1000)});
    console.log(JSON.stringify(reports.at(-1)));
  } catch(error) {
    await page.screenshot({path:path.join(root,'test-results',`${engine}-failure.png`),fullPage:true}).catch(()=>{});
    reports.push({engine,status:'failed',checks,mediaFailures,error:error.stack,pageErrors:errors,diagnostics:await page.evaluate(()=>({url:location.href,dialog:document.querySelector('.dialog')?.innerText,app:document.querySelector('#app')?.innerText,buttons:[...document.querySelectorAll('.dialog button')].map(button=>({action:button.dataset.action,rating:button.dataset.rating,text:button.innerText}))})).catch(()=>null)});
    await fs.writeFile(path.join(root,'test-results','browser-report.json'),JSON.stringify(reports,null,2));
    throw error;
  } finally { await context.close(); await browser.close(); }
}
await fs.writeFile(path.join(root,'test-results','browser-report.json'),JSON.stringify(reports,null,2));
