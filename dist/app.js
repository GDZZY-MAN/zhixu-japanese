import { emptyState, eligibleWords, statsFor, startSession, gradeWord, recordPractice, dayKey, isExam, validDailyNew, setDailyNew, reconcileSession } from './lib/scheduler.js';
import { readView, updateState, switchProfile, syncSnapshot } from './lib/storage.js';
import { accountRequest, syncAccount } from './lib/accounts.js';
import { createBackup, validateBackup, applyBackup } from './lib/backup.js';
import { buildPractice, PRACTICE_MODES } from './lib/practice.js';
import { loadWords, loadPackManifest, offlineStatus, downloadPack } from './lib/content.js';
import { renderShell, wordRows, offlinePanel, e, bytes } from './lib/ui.js';
import { renderDialog } from './lib/dialogs.js';

const app = document.getElementById('app');
const overlay = document.getElementById('overlay');
let state = emptyState();
let words = [], byId = new Map(), dataVersion = '1';
let route = ['today', 'words', 'practice', 'mine'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'today';
let query = '', wordFilter = 'all', wordLimit = 40;
let modal = null, practice = null, storageError = '', packManifest = null, packStatus = { ready: false };
let download = null, installPrompt = null, registration = null;
let actionLock = false, mutationQueue = Promise.resolve(), returnFocus = null, toastTimer, reloadForUpdate = false;
let hasReadableState = false;
let profile = null, accountBusy = false, accountAvailable = null, accountPreview = false, accountStatus = '', lastSyncAt = null;
let accountSyncPromise = null, accountSyncTimer;
const player = new Audio();
player.preload = 'none';

const context = () => ({ state, words, byId, route, dataVersion, query, wordFilter, wordLimit, stats: statsFor(state, words), storageError, packManifest, packStatus, download, practice, installPrompt, account: { profile, preview: accountPreview, available: accountAvailable, busy: accountBusy || Boolean(accountSyncPromise), status: accountStatus, lastSyncAt } });

function toast(message) {
  const element = document.getElementById('toast');
  element.textContent = message;
  element.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => element.classList.remove('visible'), 4200);
}

function readableError(error) {
  if (error?.name === 'QuotaExceededError') return '设备可用空间不足。已下载的内容会保留，请释放空间后继续。';
  if (error?.name === 'AbortError') return '下载已暂停，点“准备离线学习”可以继续。';
  if (error instanceof TypeError && /fetch|network|load/i.test(error.message)) return '连接暂时中断，请联网后继续。已完成的文件会保留。';
  return error?.message ?? '操作没有完成，请重试。';
}

function render({ preserveFocus = true } = {}) {
  const focused = document.activeElement;
  const focusId = preserveFocus && app.contains(focused) ? focused.id : null;
  const inputDraft = focusId && focused.dataset.inputDraft === 'true' ? focused.value : null;
  const selection = focused?.tagName === 'INPUT' && ['text','search'].includes(focused.type) ? [focused.selectionStart, focused.selectionEnd] : null;
  app.innerHTML = renderShell(context());
  if (focusId) {
    const replacement = document.getElementById(focusId);
    if (inputDraft !== null && replacement) {
      replacement.value = inputDraft;
      replacement.dataset.inputDraft = 'true';
    }
    replacement?.focus({ preventScroll: true });
    if (selection && replacement?.setSelectionRange) replacement.setSelectionRange(...selection);
  }
  if (modal) renderOverlay(false);
}

function renderOverlay(focus = true) {
  const previous = overlay.querySelector('.dialog');
  const form = previous?.querySelector('#account-form');
  const formDraft = form ? [...form.elements].filter(input => input.name && input.name !== 'mode').map(input => ({ name: input.name, value: input.value, checked: input.checked })) : null;
  const formError = form?.querySelector('#account-form-error')?.textContent ?? '';
  const formFocus = form?.contains(document.activeElement) ? document.activeElement.id : null;
  const formSelection = formFocus && ['text', 'password'].includes(document.activeElement.type) ? [document.activeElement.selectionStart, document.activeElement.selectionEnd] : null;
  overlay.classList.toggle('updating-dialog', Boolean(previous));
  const bodyScroll = previous?.querySelector('.dialog-content')?.scrollTop ?? 0;
  const scrollTop = previous?.scrollTop ?? 0;
  const focusedAction = previous?.contains(document.activeElement) && document.activeElement.dataset.action;
  overlay.innerHTML = renderDialog(modal, context());
  document.body.classList.toggle('modal-open', Boolean(modal));
  app.inert = Boolean(modal);
  const dialog = overlay.querySelector('.dialog');
  if (!dialog) return;
  if (formDraft && modal?.type === 'account') {
    for (const draft of formDraft) {
      const input = dialog.querySelector('form')?.elements.namedItem(draft.name);
      if (input) { input.value = draft.value; if (input.type === 'checkbox') input.checked = draft.checked; }
    }
    dialog.querySelector('[type="submit"]').disabled = accountBusy || accountAvailable !== true;
    dialog.querySelector('#account-form-error').textContent = formError;
    const input = formFocus && document.getElementById(formFocus);
    if (input) { input.focus(); if (formSelection) input.setSelectionRange(...formSelection); return; }
  }
  if (!focus) {
    dialog.scrollTop = scrollTop;
    dialog.querySelector('.dialog-content').scrollTop = bodyScroll;
  }
  const target = !focus && focusedAction && dialog.querySelector(`[data-action="${CSS.escape(focusedAction)}"]`);
  (target || (focus && modal?.type === 'account' ? dialog.querySelector('#account-username') : null) || dialog).focus({ preventScroll: true });
}

function openModal(next) {
  if (!modal) {
    returnFocus = document.activeElement;
    history.pushState({ kotobaDialog: next.type, id: next.id }, '');
  } else {
    history.replaceState({ kotobaDialog: next.type, id: next.id }, '');
  }
  modal = next;
  renderOverlay();
}

function closeModal() {
  if (closingModal) return;
  if (modal && history.state?.kotobaDialog) {
    closingModal = true;
    history.replaceState(null, '');
    history.back();
    return;
  }
  dismissModal();
}

let closingModal = false;
function dismissModal() {
  stopAudio();
  modal = null;
  closingModal = false;
  app.inert = false;
  overlay.innerHTML = '';
  document.body.classList.remove('modal-open');
  if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
  else app.querySelector('[aria-current="page"]')?.focus({ preventScroll: true });
  activateWaitingUpdate();
}

function activateWaitingUpdate() {
  if (registration?.waiting && registration.active && navigator.serviceWorker.controller && words.length && !modal && !actionLock && !download?.running) {
    reloadForUpdate = true;
    registration.waiting.postMessage({ type: 'ACTIVATE_UPDATE' });
  }
}

function changeRoute(next) {
  if (!['today', 'words', 'practice', 'mine'].includes(next)) return;
  if (modal && next === route) return closeModal();
  if (modal && history.state?.kotobaDialog) history.replaceState(null, '', `#${next}`);
  dismissModal();
  route = next;
  if (location.hash !== `#${next}`) history.pushState(null, '', `#${next}`);
  render({ preserveFocus: false });
  scrollTo({ top: 0, behavior: 'instant' });
}

function savingError(error) {
  const reason = error?.name === 'QuotaExceededError' ? '设备空间不足或浏览器拒绝写入，请释放空间或改用普通浏览模式。' : readableError(error);
  storageError = `本次操作没有保存，请重试。${reason}${hasReadableState ? ' 可先导出已读取的记录。' : ''}`;
  render();
}

function commit(mutate, { redraw = true } = {}) {
  const expectedProfile = profile?.id ?? null;
  const pending = mutationQueue.catch(() => {}).then(async () => {
    const saved = await updateState(next => {
      reconcileSession(next, words);
      mutate(next);
      reconcileSession(next, words);
    }, expectedProfile);
    if (state.settings.exam !== saved.settings.exam) packStatus = { ready: false };
    state = saved;
    hasReadableState = true;
    storageError = '';
    if (redraw) render();
    try { stateChannel?.postMessage('saved'); } catch { /* Visibility refresh remains available. */ }
    scheduleAccountSync();
  }).catch(error => {
    savingError(error);
    throw error;
  });
  mutationQueue = pending;
  return pending;
}

function syncState() {
  const pending = mutationQueue.catch(() => {}).then(async () => {
    const view = await readView(), saved = view.state;
    const identityChanged = (profile?.id ?? null) !== (view.profile?.id ?? null);
    profile = view.profile;
    if (identityChanged) {
      dismissModal(); practice = null; query = ''; wordFilter = 'all'; lastSyncAt = null;
      accountStatus = profile ? '记录已切换，等待同步。' : '当前为游客记录。';
    }
    const changed = JSON.stringify(saved) !== JSON.stringify(state) || Boolean(storageError);
    if (state.settings.exam !== saved.settings.exam) packStatus = { ready: false };
    state = saved;
    reconcileSession(state, words);
    hasReadableState = true;
    storageError = '';
    if (changed || identityChanged) render();
    await refreshStatus();
  }).catch(error => { savingError(error); throw error; });
  mutationQueue = pending;
  return pending;
}

const stateChannel = (() => {
  try { return typeof BroadcastChannel === 'function' ? new BroadcastChannel('kotoba-state') : null; }
  catch { return null; }
})();
stateChannel?.addEventListener('message', () => {
  if (words.length) syncState().catch(error => toast(readableError(error)));
});

async function refreshStatus() {
  if (!packManifest) return;
  const exam = state.settings.exam;
  try {
    const status = await offlineStatus(exam, packManifest);
    if (exam === state.settings.exam && JSON.stringify(packStatus) !== JSON.stringify(status)) { packStatus = status; render(); }
  } catch { /* The download panel stays unready until storage is usable. */ }
}

function refreshDownloadPanels() {
  for (const panel of document.querySelectorAll('[data-offline-panel]')) {
    const bar = panel.querySelector('.download-bar');
    if (download?.running && bar) {
      const progress = download.progress;
      const percent = Math.floor(progress.bytes / Math.max(1, progress.totalBytes) * 100);
      bar.setAttribute('aria-valuenow', String(percent));
      bar.querySelector('span').style.width = `${percent}%`;
      const label = bar.nextElementSibling?.querySelector('span');
      if (label) label.textContent = `${percent}% · ${bytes(progress.bytes)} / ${bytes(progress.totalBytes)}`;
    } else panel.innerHTML = offlinePanel(context());
  }
}

async function beginStudy() {
  if (!words.length) return toast('词库还没有加载完成，请稍后重试。');
  stopAudio();
  await commit(next => startSession(next, words), { redraw: false });
  render();
  openModal({ type: state.session ? 'study' : 'daily-finished' });
}

async function reveal() {
  if (modal?.type !== 'study' || !state.session || state.session.revealed || actionLock) return;
  actionLock = true;
  try {
    const word = byId.get(state.session.ids[state.session.cursor]);
    await commit(next => {
      if (word && next.session?.ids[next.session.cursor] === word.id) next.session.revealed = true;
    }, { redraw: false });
    renderOverlay();
    if (modal?.type === 'study' && state.session?.revealed && state.settings.autoAudio && word) playWord(word.id, 1, true);
  } finally { actionLock = false; }
}

async function grade(rating) {
  if (modal?.type !== 'study' || !state.session?.revealed || actionLock) return;
  actionLock = true;
  stopAudio();
  try {
    const session = state.session;
    const id = session.ids[session.cursor];
    if (!byId.has(id)) return;
    await commit(next => {
      if (!next.session || next.session.ids[next.session.cursor] !== id || !next.session.revealed) return;
      gradeWord(next, id, rating);
      next.session.cursor += 1;
      next.session.revealed = false;
    });
    renderOverlay();
  } finally { actionLock = false; }
}

function beginPractice(mode, weakOnly = false) {
  stopAudio();
  const pool = eligibleWords(words, state.settings.exam);
  const dimension = PRACTICE_MODES[mode]?.dimension;
  const targetIds = weakOnly ? new Set(Object.entries(state.mistakes).filter(([, dimensions]) => dimensions[dimension]).map(([id]) => id)) : null;
  let questions = buildPractice(pool, mode, { targetIds });
  if (!questions.length && weakOnly && mode === 'reading') {
    mode = 'spelling';
    questions = buildPractice(pool, mode, { targetIds });
  }
  if (!questions.length) return toast(weakOnly ? '当前分类没有易错词。' : '当前词库中可用于此类练习的单词不足，请切换等级。');
  practice = { mode, weakOnly, questions, index: 0, answers: [] };
  openModal({ type: 'practice' });
}

async function answer(id) {
  if (modal?.type !== 'practice' || !practice || practice.answers[practice.index] || actionLock) return;
  const current = practice;
  const index = current.index;
  const question = current.questions[index];
  if (!question?.choices.some(choice => choice.id === id)) return;
  actionLock = true;
  try {
    const correct = id === question.correctId;
    await commit(next => recordPractice(next, question.wordId, current.mode, correct, { weakOnly: current.weakOnly }), { redraw: false });
    current.answers[index] = { id, correct };
    render();
    if (practice === current && modal?.type === 'practice') renderOverlay();
  } finally { actionLock = false; }
}

function nextQuestion() {
  if (!practice?.answers[practice.index]) return;
  stopAudio();
  practice.index += 1;
  renderOverlay();
}

function stopAudio() {
  player.pause();
  document.querySelectorAll('.icon-button.playing').forEach(button => button.classList.remove('playing'));
}

async function playWord(id, speed = 1, automatic = false) {
  const word = byId.get(id);
  if (!word) return;
  stopAudio();
  const path = typeof word.audio === 'string' ? word.audio : word.audio?.path ?? `audio/${word.id}.mp3`;
  player.src = new URL(path, location.href).href;
  player.preservesPitch = true;
  player.playbackRate = speed;
  player.dataset.wordId = id;
  try {
    await player.play();
    document.querySelectorAll(`[data-action="audio"][data-id="${CSS.escape(id)}"]`).forEach(button => button.classList.add('playing'));
  } catch (error) {
    if (error.name === 'NotAllowedError') { if (!automatic) toast('请再点一下声音按钮播放。'); }
    else if (error.name !== 'AbortError') toast(navigator.onLine ? '发音暂时没有加载成功，请重试或重新下载离线包。' : '这条发音尚未下载，请联网后完成离线准备。');
  }
}
player.addEventListener('ended', () => document.querySelectorAll('.icon-button.playing').forEach(button => button.classList.remove('playing')));

async function toggleFavorite(id) {
  if (!byId.has(id)) return;
  const adding = !state.favorites.includes(id);
  await commit(next => {
    const index = next.favorites.indexOf(id);
    if (adding && index < 0) next.favorites.push(id);
    if (!adding && index >= 0) next.favorites.splice(index, 1);
  });
}

async function exportBackup() {
  await mutationQueue.catch(() => {});
  if (!hasReadableState) throw new Error('还未能读取本机学习记录，请先重新读取记录，避免导出不完整的备份。');
  const now = Date.now();
  if (!storageError) {
    try { await commit(next => { next.meta.lastBackupAt = now; }, { redraw: false }); }
    catch { /* The last readable state can still be exported when writes fail. */ }
  }
  const file = new Blob([JSON.stringify(createBackup(state, dataVersion, now), null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(file);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `kotoba-backup-${dayKey(now)}.json`;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  render();
  toast('备份已生成，请在下载列表或“文件”中确认保存。');
}

async function importBackup(file) {
  if (!file) return;
  if (file.size > 20 * 1024 * 1024) throw new Error('备份文件过大，请选择 20 MB 以内的知序日语 JSON 备份。');
  let json;
  try { json = JSON.parse(await file.text()); }
  catch { throw new Error('文件不是有效的 JSON 备份，当前记录未改变。'); }
  const backup = validateBackup(json);
  openModal({ type: 'restore', backup });
}

async function confirmRestore() {
  if (modal?.type !== 'restore' || actionLock) return;
  actionLock = true;
  try {
    const restored = modal.backup.state;
    await commit(next => applyBackup(next, restored), { redraw: false });
    closeModal();
    render();
    await refreshStatus();
    toast('学习记录已恢复。');
  } finally { actionLock = false; }
}

async function runDownload(candidate = packManifest) {
  if (download?.running) return toast('离线内容正在下载中。');
  if (!navigator.onLine) return toast('准备离线包时需要联网，完成后日常学习就能离线。');
  if (!candidate) candidate = await loadPackManifest();
  const exam = state.settings.exam;
  const controller = new AbortController();
  download = { running: true, exam, controller, progress: { completed: 0, total: candidate.packs[exam].files.length, bytes: 0, totalBytes: candidate.packs[exam].bytes }, error: '' };
  refreshDownloadPanels();
  try {
    await downloadPack(exam, candidate, { signal: controller.signal, onProgress: progress => { download.progress = progress; refreshDownloadPanels(); } });
    packManifest = candidate;
    const content = await loadWords({ refresh: true });
    applyContent(content);
    download.running = false;
    download.error = '';
    await refreshStatus();
    refreshDownloadPanels();
    toast('离线包下载完成，当前等级可断网学习。');
  } catch (error) {
    download.running = false;
    download.error = readableError(error);
    await refreshStatus();
    refreshDownloadPanels();
    toast(download.error);
    throw error;
  }
}

async function checkUpdates() {
  if (download?.running) return toast('请等当前下载完成后，再检查更新。');
  if (!navigator.onLine) return toast('检查更新需要联网，当前离线内容仍可继续使用。');
  toast('正在检查词库与应用更新…');
  const latest = await loadPackManifest({ refresh: true });
  if (latest.version !== packManifest?.version) await runDownload(latest);
  if (registration) {
    await registration.update();
    if (registration.waiting) {
      reloadForUpdate = true;
      registration.waiting.postMessage({ type: 'ACTIVATE_UPDATE' });
      return;
    }
  }
  await refreshStatus();
  toast('已完成更新检查。');
}

function applyContent(content) {
  words = content.words;
  byId = new Map(words.map(word => [word.id, word]));
  dataVersion = packManifest?.version ?? content.version;
}

function scheduleAccountSync() {
  clearTimeout(accountSyncTimer);
  if (!profile) return;
  accountStatus = navigator.onLine ? '本机已保存，等待同步。' : '当前离线，记录已保存到本机，联网后同步。';
  accountSyncTimer = setTimeout(() => flushAccountSync(), 1200);
}

async function flushAccountSync() {
  clearTimeout(accountSyncTimer);
  if (!profile || accountBusy || accountSyncPromise) return accountSyncPromise;
  if (!navigator.onLine) { accountStatus = '当前离线，记录已保存到本机，联网后同步。'; render(); return; }
  const id = profile.id;
  accountStatus = '正在同步…';
  accountSyncPromise = (async () => {
    try {
      await mutationQueue.catch(() => {});
      const result = await syncAccount(id);
      if (profile?.id !== id) return;
      accountAvailable = true;
      lastSyncAt = result.lastSyncAt;
      accountStatus = result.pending ? '本机有新记录，正在继续同步。' : '学习记录已同步。';
      await syncState();
      try { stateChannel?.postMessage('saved'); } catch { /* Refresh on visibility remains available. */ }
      if (result.pending) accountSyncTimer = setTimeout(() => flushAccountSync(), 1200);
    } catch (error) {
      if (profile?.id === id) accountStatus = readableError(error);
    } finally { accountSyncPromise = null; if (words.length) render(); }
  })();
  render();
  return accountSyncPromise;
}

async function checkAccountService() {
  try {
    const result = await accountRequest('session');
    accountAvailable = result.accountsEnabled === true || result.accountPreview === true;
    accountPreview = result.accountPreview === true;
    if (profile) {
      const snapshot = await syncSnapshot(profile.id); lastSyncAt = snapshot.lastSyncAt;
      if (result.user?.id === profile.id) scheduleAccountSync();
      else accountStatus = '请重新登录以继续同步，本机记录仍然保留。';
    }
  } catch (error) {
    accountAvailable = navigator.onLine ? false : null;
    accountStatus = profile ? '暂时无法连接账号服务，本机记录仍可继续使用。' : '当前未连接账号服务，可继续游客学习。';
  }
  render();
}

async function authenticate(form) {
  if (accountBusy) return;
  const values = new FormData(form), errorBox = form.querySelector('[role="alert"]');
  const register = values.get('mode') === 'register';
  const confirmation = form.querySelector('#account-confirm-password');
  if (register && values.get('password') !== values.get('confirmPassword')) {
    confirmation.setCustomValidity('两次输入的密码不一致，请重新确认。');
    confirmation.reportValidity();
    return;
  }
  const expectedProfile = profile?.id ?? null;
  accountBusy = true;
  form.setAttribute('aria-busy', 'true');
  form.querySelector('button[type="submit"]').disabled = true;
  form.querySelector('button[type="submit"]').textContent = register ? '正在创建…' : '正在登录…';
  for (const button of form.querySelectorAll('[role="tab"], .account-password-toggle')) button.disabled = true;
  errorBox.textContent = '';
  try {
    await mutationQueue.catch(() => {});
    await accountSyncPromise;
    const result = await accountRequest(register ? 'register' : 'login', { username: values.get('username'), password: values.get('password') });
    await switchProfile(result.user, { includeGuest: values.get('includeGuest') === 'on', expectedProfile });
    dismissModal(); history.replaceState(null, '');
    await syncState();
    accountBusy = false; accountAvailable = true;
    await flushAccountSync();
    toast('已登录，游客记录与账号记录分别保存。');
  } catch (error) {
    const currentError = overlay.querySelector('#account-form-error');
    if (currentError) currentError.textContent = readableError(error);
    else toast(readableError(error));
  } finally {
    accountBusy = false;
    const current = overlay.querySelector('#account-form');
    if (current) {
      current.setAttribute('aria-busy', 'false');
      current.querySelector('[type="submit"]').disabled = accountAvailable !== true;
      current.querySelector('[type="submit"]').textContent = current.elements.namedItem('mode').value === 'register' ? '创建账号' : '登录';
      for (const button of current.querySelectorAll('[role="tab"], .account-password-toggle')) button.disabled = false;
    } else render();
  }
}

async function logoutAccount() {
  if (accountBusy || !profile) return;
  if (!navigator.onLine) return toast('退出登录需要联网。本机记录仍会保留。');
  accountBusy = true; const id = profile.id;
  try {
    await mutationQueue.catch(() => {}); await accountSyncPromise;
    // An expired session is already logged out. Do not delete another tab's session.
    try { await accountRequest('logout', { userId: id }); }
    catch (error) { if (error.status !== 401) throw error; }
    await switchProfile(null, { expectedProfile: id });
    await syncState();
    toast('已退出，回到原来的游客记录。');
    try { stateChannel?.postMessage('saved'); } catch { /* Optional cross-tab channel. */ }
  } finally { accountBusy = false; render(); }
}

document.addEventListener('submit', event => {
  if (event.target.id === 'account-form') { event.preventDefault(); authenticate(event.target); }
});

async function action(name, button) {
  if (name === 'account-mode') {
    if (modal?.type !== 'account' || accountBusy || !['login', 'register'].includes(button.dataset.mode)) return;
    modal.mode = button.dataset.mode; modal.showPassword = false;
    const error = overlay.querySelector('#account-form-error');
    if (error) error.textContent = '';
    renderOverlay(false);
    document.getElementById(`account-tab-${modal.mode}`)?.focus({ preventScroll: true });
    return;
  }
  if (name === 'account-password-toggle') {
    if (modal?.type !== 'account' || accountBusy) return;
    modal.showPassword = !modal.showPassword;
    for (const input of overlay.querySelectorAll('#account-password, #account-confirm-password')) input.type = modal.showPassword ? 'text' : 'password';
    button.textContent = modal.showPassword ? '隐藏' : '显示';
    button.setAttribute('aria-label', modal.showPassword ? '隐藏密码' : '显示密码');
    button.setAttribute('aria-pressed', String(modal.showPassword));
    return;
  }
  if (name === 'account-login') {
    openModal({ type: 'account', mode: 'login', showPassword: false });
    if (accountAvailable !== true) await checkAccountService();
    return;
  }
  if (name === 'account-retry') return checkAccountService();
  if (name === 'account-sync') return flushAccountSync();
  if (name === 'account-logout') return logoutAccount();
  if (name === 'focus-search') {
    changeRoute('words');
    const input = document.getElementById('word-search');
    input?.focus();
    input?.select();
    return;
  }
  if (name === 'browse-filter') {
    const filter = button.dataset.filterValue;
    if (!['learned','due','favorites','weak'].includes(filter)) return;
    wordFilter = filter;
    query = '';
    wordLimit = 40;
    return changeRoute('words');
  }
  if (name === 'study') return beginStudy();
  if (name === 'reveal') return reveal();
  if (name === 'grade') return grade(button.dataset.rating);
  if (name === 'close-modal') return closeModal();
  if (name === 'detail') return openModal({ type: 'detail', id: button.dataset.id });
  if (name === 'favorite') return toggleFavorite(button.dataset.id);
  if (name === 'audio' || name === 'audio-slow') return playWord(button.dataset.id, name === 'audio-slow' ? 0.75 : 1);
  if (name === 'practice') return beginPractice(button.dataset.mode);
  if (name === 'weak-practice') return beginPractice(button.dataset.mode, true);
  if (name === 'answer') return answer(button.dataset.id);
  if (name === 'next-question') return nextQuestion();
  if (name === 'practice-again') return beginPractice(practice.mode, practice.weakOnly);
  if (name === 'finish-to-today') return changeRoute('today');
  if (name === 'finish-to-practice') return changeRoute('practice');
  if (name === 'show-weak') {
    wordFilter = button.dataset.dimension ? `weak:${button.dataset.dimension}` : 'weak';
    query = ''; wordLimit = 40;
    return changeRoute('words');
  }
  if (name === 'more-words') {
    wordLimit += 40;
    document.getElementById('word-results').innerHTML = wordRows(context());
    return;
  }
  if (name === 'clear-search') {
    query = ''; wordLimit = 40;
    render();
    document.getElementById('word-search')?.focus();
    return;
  }
  if (name === 'export' || name === 'export-before-restore') return exportBackup();
  if (name === 'retry-storage') {
    await syncState();
    return toast('已重新读取本机记录，可以再次执行刚才的操作。');
  }
  if (name === 'import') return document.getElementById('backup-file')?.click();
  if (name === 'confirm-restore') return confirmRestore();
  if (name === 'download') return runDownload();
  if (name === 'cancel-download') return download?.controller.abort();
  if (name === 'update') return checkUpdates();
  if (name === 'sources') return openModal({ type: 'sources' });
  if (name === 'install') return openModal({ type: 'install' });
  if (name === 'native-install' && installPrompt) {
    await installPrompt.prompt();
    await installPrompt.userChoice;
    installPrompt = null;
    return renderOverlay();
  }
  if (name === 'reset-session') { await commit(next => { next.session = null; }); return beginStudy(); }
}

document.addEventListener('click', event => {
  const routeButton = event.target.closest('[data-route]');
  if (routeButton) return changeRoute(routeButton.dataset.route);
  const filterButton = event.target.closest('[data-filter]');
  if (filterButton) { wordFilter = filterButton.dataset.filter; wordLimit = 40; render(); return; }
  if (event.target.matches('[data-backdrop]')) return closeModal();
  const button = event.target.closest('[data-action]');
  if (!button || button.disabled) return;
  Promise.resolve(action(button.dataset.action, button)).catch(error => toast(readableError(error)));
});

document.addEventListener('input', event => {
  if (['account-password', 'account-confirm-password'].includes(event.target.id)) {
    const confirmation = overlay.querySelector('#account-confirm-password');
    if (confirmation) confirmation.setCustomValidity('');
  }
  if (event.target.matches('input[data-setting]:not([type="checkbox"])')) event.target.dataset.inputDraft = 'true';
  if (event.target.id === 'word-search') {
    query = event.target.value;
    wordLimit = 40;
    document.getElementById('word-results').innerHTML = wordRows(context());
  }
});

document.addEventListener('focusout', event => {
  const input = event.target;
  if (input.dataset?.inputDraft !== 'true') return;
  // WebKit may reset native change tracking when a focused input is recreated.
  // Ignore inputs removed by a render; submit only a draft the user actually left.
  queueMicrotask(() => {
    if (input.isConnected && document.activeElement !== input && input.dataset.inputDraft === 'true') {
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });
});

document.addEventListener('change', event => {
  const input = event.target;
  if (input.id === 'backup-file') {
    importBackup(input.files[0]).catch(error => toast(readableError(error)));
    input.value = '';
    return;
  }
  const key = input.dataset.setting;
  if (!key) return;
  delete input.dataset.inputDraft;
  let value = input.type === 'checkbox' ? input.checked : input.value;
  if (key === 'dailyNew') {
    value = String(value).trim() === '' ? NaN : Number(value);
    if (!validDailyNew(value)) { toast('每天的新词数量请设置为 0～1000 的整数。'); render(); return; }
  }
  if (key === 'exam' && !isExam(value)) return;
  commit(next => { if (key === 'dailyNew') setDailyNew(next, value); else next.settings[key] = value; }).then(() => key === 'exam' ? refreshStatus() : null).catch(error => toast(readableError(error)));
});

document.addEventListener('keydown', event => {
  if (event.target.matches('[data-action="account-mode"]') && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
    event.preventDefault();
    const mode = event.key === 'Home' ? 'login' : event.key === 'End' ? 'register' : event.target.dataset.mode === 'login' ? 'register' : 'login';
    const button = document.getElementById(`account-tab-${mode}`);
    if (button) action('account-mode', button).catch(error => toast(readableError(error)));
    return;
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && !modal) {
    event.preventDefault();
    action('focus-search').catch(error => toast(readableError(error)));
    return;
  }
  if (!modal) return;
  if (event.key === 'Escape') { event.preventDefault(); closeModal(); return; }
  if (event.key === 'Tab') {
    const focusable = [...overlay.querySelectorAll('button:not(:disabled),a[href],input,select,summary,[tabindex="0"]')].filter(element => element.getClientRects().length);
    const first = focusable[0], last = focusable.at(-1);
    if (!first) return event.preventDefault();
    if (event.shiftKey && (document.activeElement === first || document.activeElement.classList.contains('dialog'))) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && (document.activeElement === last || document.activeElement.classList.contains('dialog'))) { event.preventDefault(); first.focus(); }
    return;
  }
  if (/INPUT|TEXTAREA|SELECT/.test(event.target.tagName) || event.target.isContentEditable || event.ctrlKey || event.metaKey || event.altKey) return;
  let pending;
  if (modal.type === 'study' && event.key === ' ' && !state.session?.revealed) { event.preventDefault(); pending = reveal(); }
  else if (modal.type === 'study' && state.session?.revealed && ['1','2','3'].includes(event.key)) pending = grade(['forget','fuzzy','remember'][Number(event.key)-1]);
  else if (modal.type === 'practice' && practice && !practice.answers[practice.index] && ['1','2','3','4'].includes(event.key)) {
    const choice = practice.questions[practice.index]?.choices[Number(event.key)-1];
    if (choice) pending = answer(choice.id);
  } else if (modal.type === 'practice' && practice?.answers[practice.index] && event.key === 'Enter') pending = nextQuestion();
  Promise.resolve(pending).catch(error => toast(readableError(error)));
});

function restoreDialogFromHistory() {
  const entry = history.state;
  if (!entry?.kotobaDialog) return;
  const type = entry.kotobaDialog;
  if (['install','sources','daily-finished','study'].includes(type) || (type === 'detail' && byId.has(entry.id)) || (type === 'practice' && practice)) {
    modal = { type, id: entry.id };
    renderOverlay();
  } else history.replaceState(null, '');
}

addEventListener('popstate', () => {
  const next = location.hash.slice(1) || 'today';
  const routeChanged = ['today','words','practice','mine'].includes(next) && next !== route;
  dismissModal();
  if (routeChanged) { route = next; render(); }
  restoreDialogFromHistory();
});
addEventListener('hashchange', () => { const next = location.hash.slice(1); if (['today','words','practice','mine'].includes(next) && route !== next) { route = next; closeModal(); render(); } });
addEventListener('online', () => { refreshStatus(); checkAccountService(); toast('已连接网络。需要时可以继续准备离线内容。'); });
addEventListener('offline', () => { render(); toast(packStatus.ready ? '已经离线，已下载的内容仍可继续学习。' : '当前离线，部分发音可能需要先下载。'); });
addEventListener('beforeinstallprompt', event => { event.preventDefault(); installPrompt = event; });
addEventListener('appinstalled', () => { installPrompt = null; toast('已添加到桌面，请从桌面图标打开并完成离线准备。'); });
navigator.serviceWorker?.addEventListener('controllerchange', () => { if (reloadForUpdate) location.reload(); else refreshStatus(); });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && words.length) syncState().catch(error => toast(readableError(error)));
});
setInterval(() => { if (words.length && !modal && route === 'today' && !download?.running) render(); }, 60000);

async function boot() {
  const contentPromise = loadWords();
  const storagePromise = readView().then(view => { profile = view.profile; hasReadableState = true; return view.state; }).catch(error => { storageError = `当前浏览器无法读取学习记录：${readableError(error)} 请使用普通浏览模式或重新读取记录，原有数据未被覆盖。`; return emptyState(); });
  const manifestPromise = loadPackManifest().catch(() => null);
  if ('serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('./sw.js', { type: 'module', updateViaCache: 'none' }).then(value => {
    registration = value;
    registration.addEventListener('updatefound', () => {
      const worker = registration.installing;
      worker?.addEventListener('statechange', () => { if (worker.state === 'installed') activateWaitingUpdate(); });
    });
    refreshStatus();
    activateWaitingUpdate();
  }).catch(() => {});
  try {
    const [content, saved, manifest] = await Promise.all([contentPromise, storagePromise, manifestPromise]);
    packManifest = manifest;
    applyContent(content);
    state = saved;
    reconcileSession(state, words);
    render();
    restoreDialogFromHistory();
    await refreshStatus();
    activateWaitingUpdate();
    checkAccountService();
  } catch (error) {
    app.innerHTML = `<div class="fatal"><div class="brand-mark">知</div><h1 style="margin-top:20px">页面加载失败</h1><p>${e(readableError(error))}</p><button class="button" id="retry-boot">重新加载</button></div>`;
    document.getElementById('retry-boot').onclick = () => location.reload();
  }
}
boot();
setInterval(() => { if (profile && !modal && document.visibilityState === 'visible') flushAccountSync(); }, 30_000);
