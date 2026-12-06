import { eligibleWords, getActivity, streakDays, dayKey, LEVELS } from './scheduler.js';
import { PRACTICE_MODES } from './practice.js';
import { accountPanel, accountEntry } from './account-ui.js';

export const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
export const e = escapeHTML;
export const number = value => Number(value || 0).toLocaleString('zh-CN');
export const bytes = value => value >= 1048576 ? `${(value / 1048576).toFixed(1)} MB` : `${Math.round(value / 1024)} KB`;
export const examName = exam => `JLPT ${String(exam).toUpperCase()}`;
export const dimensionName = dimension => ({ meaning: '词义', reading: '读音', listening: '听音' })[dimension] ?? dimension;
export const posLabel = pos => {
  const labels = { n: '名词', noun: '名词', adj: '形容词', 'adj-i': 'い形容词', 'adj-na': 'な形容词', adv: '副词', v1: '一段动词', verb: '动词', pn: '代词', prt: '助词', conj: '接续词', int: '感叹词', exp: '表达', 'vs': 'サ变动词', num: '数词' };
  return String(pos ?? '').split(/[,;，、·]/).map(part => labels[part.trim()] ?? (/^v5/.test(part.trim()) ? '五段动词' : part.trim())).filter(Boolean).slice(0, 2).join(' · ') || '词语';
};

const paths = {
  play: '<path d="m9 5 11 7-11 7z"/>',
  flame: '<path d="M13 3c1 5-5 6-3 10 2-1 3-2 3-4 6 5 6 11 0 12C3 23 1 13 7 9c0 3 1 4 2 4-1-5 2-7 4-10z"/>',
  headphones: '<path d="M4 14v-3a8 8 0 0 1 16 0v3"/><rect x="2" y="12" width="5" height="9" rx="2"/><rect x="17" y="12" width="5" height="9" rx="2"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 11h18m-13 5h2m4 0h2"/>',
  today: '<path d="m3 10 9-7 9 7v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 21v-8h6v8"/>',
  words: '<path d="M12 5C8 2 3 4 3 4v15s5-2 9 1c4-3 9-1 9-1V4s-5-2-9 1z"/><path d="M12 5v15"/>',
  practice: '<path d="m13 2-9 12h7l-1 8 10-12h-7l1-8"/>',
  mine: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/>',
  arrow: '<path d="M5 12h14m-5-5 5 5-5 5"/>',
  chevron: '<path d="m9 5 7 7-7 7"/>',
  audio: '<path d="m11 5-6 4H2v6h3l6 4z"/><path d="M15 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/>',
  star: '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9z"/>',
  leaf: '<path d="M20 3C8 2 3 8 5 15c2 7 14 5 15-12z"/><path d="M4 21 16 9"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
  upload: '<path d="M12 16V4m-5 5 5-5 5 5M4 17v4h16v-4"/>',
  cloud: '<path d="M6 18a5 5 0 0 1-.7-10A7 7 0 0 1 19 9a4.5 4.5 0 0 1-1 9"/><path d="m8 17 3 3 5-6"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
  settings: '<path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="3" fill="currentColor" stroke="none"/><circle cx="15" cy="17" r="3" fill="currentColor" stroke="none"/>',
  shield: '<path d="m12 3 8 3v6c0 4-8 9-8 9s-8-5-8-9V6z"/><path d="m8 12 3 3 5-6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v.1"/>',
  circle: '<circle cx="12" cy="12" r="8"/><path d="m9 12 2 2 4-4"/>',
  refresh: '<path d="M20 7v5h-5M4 17v-5h5"/><path d="M6 7a7 7 0 0 1 12-2l2 3M4 16l2 3a7 7 0 0 0 12-2"/>',
};
export const icon = name => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${paths[name] ?? paths.circle}</svg>`;
const nav = [{ id: 'today', title: '今日学习', short: '今日' }, { id: 'words', title: '我的词库', short: '词库' }, { id: 'practice', title: '专项练习', short: '练习' }, { id: 'mine', title: '我的', short: '我的' }];

export function examSelector(state, suffix = '') {
  const names={n5:'入门',n4:'初级',n3:'中级',n2:'中高级',n1:'高级'};
  return '<label class="visually-hidden" for="exam'+suffix+'">目标等级</label><select id="exam'+suffix+'" class="exam-select" data-setting="exam">'+LEVELS.map(level=>'<option value="'+level+'" '+(state.settings.exam===level?'selected':'')+'>'+level.toUpperCase()+' · '+names[level]+'</option>').join('')+'</select>';
}

const levelNames = { n5: '入门', n4: '初级', n3: '中级', n2: '中高级', n1: '高级' };

export function offlinePanel(ctx) {
  const { packStatus: status, download, state, packManifest } = ctx;
  const running = download?.running, progress = download?.progress;
  const percent = progress ? Math.floor(progress.bytes / Math.max(progress.totalBytes, 1) * 100) : 0;
  const packBytes = packManifest?.packs?.[state.settings.exam]?.bytes;
  return `<div class="offline-symbol">${icon(status?.ready ? 'cloud' : 'download')}</div>
    <div class="offline-copy"><h3>${running ? '正在下载离线包' : status?.ready ? '离线包已下载' : '下载离线包'}</h3>
    <p>${running ? `正在保存 ${String(download.exam).toUpperCase()} 的词库与发音，请保持页面打开。` : status?.ready ? '当前等级的词库和发音已下载，可断网学习。' : `保存 ${state.settings.exam.toUpperCase()} 词库和发音，下载后可断网学习。`}</p></div>
    ${running ? `<div class="download-progress"><div class="download-bar" role="progressbar" aria-label="离线内容下载进度" aria-valuenow="${percent}" aria-valuemin="0" aria-valuemax="100"><span style="width:${percent}%"></span></div><div class="row between tiny muted"><span>${percent}% · ${bytes(progress?.bytes ?? 0)} / ${bytes(progress?.totalBytes ?? packBytes ?? 0)}</span><button class="text-link" data-action="cancel-download">暂停</button></div></div>` : `<button class="button secondary" data-action="${status?.ready ? 'install' : 'download'}">${icon(status?.ready ? 'check' : 'download')}${status?.ready ? '添加到手机桌面' : '准备离线学习'}</button>`}
    ${download?.error ? `<div class="inline-error" role="alert">${e(download.error)}</div>` : ''}
    <div class="offline-line">${status?.ready ? `${icon('shield')} 学习记录保存在你的设备` : `${packBytes ? `${bytes(packBytes)} · ` : ''}下载需要联网，暂停后可继续`}</div>`;
}

export function storageNotice(error) {
  return error ? `<div class="storage-banner" role="alert"><p>${e(error)}</p><div class="row"><button class="text-link" data-action="retry-storage">重新读取记录</button><button class="text-link" data-action="export">导出已读取记录</button></div></div>` : '';
}

export function renderShell(ctx) {
  const { route, stats, state, storageError } = ctx;
  const ready = ctx.packStatus?.ready, current = nav.find(item => item.id === route) ?? nav[0];
  const overall = stats.total ? Math.min(100, stats.learned / stats.total * 100) : 0;
  return `<a href="#main-content" class="skip-link">跳转到主要内容</a><div class="shell">
    <aside class="sidebar" aria-label="主导航">
      <a class="brand" href="#today" aria-label="知序日语，回到今日学习"><span class="brand-mark" aria-hidden="true">知</span><span><span class="brand-name">知序日语</span><span class="brand-sub">JLPT N5—N1 词汇学习</span></span></a>
      <div class="sidebar-label">学习导航</div><nav class="nav-list">${nav.map(item => `<button class="nav-item ${route === item.id ? 'active' : ''}" data-route="${item.id}" title="${item.title}" ${route === item.id ? 'aria-current="page"' : ''}>${icon(item.id)}<span>${item.title}</span>${item.id === 'today' && stats.due ? `<span class="nav-count">${stats.due}</span>` : ''}</button>`).join('')}</nav>
      <div class="sidebar-course"><div class="row between"><span class="level-pill">${state.settings.exam.toUpperCase()}</span><span class="tiny muted">当前词库</span></div><h3>${state.settings.exam.toUpperCase()} · ${levelNames[state.settings.exam]}词汇</h3><div class="course-progress"><span style="width:${overall}%"></span></div><p>已学 ${number(stats.learned)} / ${number(stats.total)} 词</p><button class="text-link" data-route="words">浏览词库 ${icon('chevron')}</button></div>
      <div class="sidebar-bottom"><div class="sidebar-note"><span>复习安排</span><p>根据词卡反馈，<br>安排下次复习。</p></div><button class="sidebar-footer" data-action="sources">${icon('shield')} 词库来源与数据说明</button></div>
    </aside><div class="workspace">
      <header class="topbar"><div class="breadcrumb"><span>知序日语</span>${icon('chevron')}<b>${current.title}</b></div><a class="mobile-brand brand" href="#today" aria-label="知序日语，回到今日学习"><span class="brand-mark" aria-hidden="true">知</span><strong>知序日语</strong></a><div class="top-right"><button class="global-search" data-action="focus-search" aria-label="搜索单词，快捷键 Ctrl K">${icon('search')}<span>搜索单词</span><kbd>Ctrl K</kbd></button><button class="status-pill ${ready ? '' : 'pending'}" data-route="mine" aria-label="${ready ? '离线已就绪' : navigator.onLine ? '离线包待准备' : '当前离线'}，打开学习设置">${icon(ready ? 'cloud' : 'download')}<span>${ready ? '离线已就绪' : navigator.onLine ? '离线包待准备' : '当前离线'}</span></button>${accountEntry(ctx)}</div></header>
      <main id="main-content" tabindex="-1">${storageNotice(storageError)}${route === 'today' ? todayView(ctx) : route === 'words' ? wordsView(ctx) : route === 'practice' ? practiceView(ctx) : mineView(ctx)}</main>
      <footer class="page-footer"><span>知序日语 · JLPT 词汇学习</span><button class="text-link" data-action="sources">词库来源与说明</button></footer></div>
    <nav class="bottom-nav" aria-label="手机主导航">${nav.map(item => `<button class="bottom-item ${route === item.id ? 'active' : ''}" data-route="${item.id}" ${route === item.id ? 'aria-current="page"' : ''}>${item.id === 'today' && stats.due ? '<span class="nav-dot"></span>' : ''}${icon(item.id)}<span>${item.short}</span></button>`).join('')}</nav></div>`;
}

function weeklyCalendar(state) {
  const today = new Date();
  const monday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (today.getDay() + 6) % 7, 12);
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(monday); date.setDate(monday.getDate() + index);
    const activity = getActivity(state, date.getTime());
    const active = activity.newIds.length || activity.reviewIds.length || activity.practiceCount;
    const current = dayKey(date) === dayKey(today);
    return `<div class="week-day ${active ? 'done' : ''} ${current ? 'current' : ''}" role="listitem" aria-label="${date.getMonth() + 1}月${date.getDate()}日，${active ? '已学习' : '暂无学习记录'}${current ? '，今天' : ''}"><span>${['一','二','三','四','五','六','日'][index]}</span><b>${active ? icon('check') : date.getDate()}</b><i>${current ? '今天' : ''}</i></div>`;
  }).join('');
}

function todayView(ctx) {
  const { state, stats, words } = ctx;
  const eligible = eligibleWords(words, state.settings.exam);
  const daily = eligible[Math.floor(Date.now() / 86400000) * 7 % Math.max(eligible.length, 1)];
  const activeSession = state.session && state.session.exam === state.settings.exam && state.session.cursor < state.session.ids.length;
  const remaining = Math.max(0, Math.min(stats.total - stats.learned, state.settings.dailyNew - stats.newToday)), finished = !remaining && !stats.due && !activeSession;
  const progress = state.settings.dailyNew > 0 ? Math.min(100, stats.newToday / state.settings.dailyNew * 100) : 0;
  const date = new Date().toLocaleDateString('zh-CN', { month:'long', day:'numeric', weekday:'long' });
  return `<div class="page-heading"><div><p class="heading-date">${e(date)}</p><h1>今日学习</h1></div><div class="level-selector"><span>目标等级</span>${examSelector(state)}</div></div>
    <div class="dashboard-grid"><section class="hero"><div class="hero-copy"><div class="hero-label"><span class="hero-level">${state.settings.exam.toUpperCase()}</span><span>今日学习计划</span></div><h2>${finished ? '今日计划<br>已完成' : '学习新词，<br>复习已学词汇'}</h2><p>${activeSession ? `从第 ${state.session.cursor + 1} 张词卡继续上次学习。` : finished ? '今日新词和到期复习已完成，可前往专项练习。' : `${remaining} 个新词${stats.due ? `，${stats.due} 个到期复习` : '，暂无到期复习'}。先复习，再学新词。`}</p><div class="hero-footer"><button class="button hero-button" data-action="study">${icon('play')}${activeSession ? '继续上次学习' : finished ? '查看今日统计' : stats.due ? '开始今日复习' : '开始今日学习'}</button><span class="hero-count">${examName(state.settings.exam)} · ${number(stats.total)} 词</span></div></div>
      ${daily ? `<div class="word-preview ${daily.written.length > 5 ? 'long-word' : ''}"><div class="preview-top"><span>单词预览</span><button class="icon-button" data-action="audio" data-id="${e(daily.id)}" aria-label="播放今日一词发音">${icon('audio')}</button></div><button class="preview-word" data-action="detail" data-id="${e(daily.id)}"><span class="serif" lang="ja">${e(daily.written)}</span>${state.settings.showKana ? `<small lang="ja">${e(daily.kana)}</small>` : ''}<strong>${e(daily.meanings[0])}</strong></button><div class="preview-bottom"><span>${state.settings.exam.toUpperCase()}</span><span>每日一词</span></div></div>` : ''}</section>
      <section class="panel rhythm-card"><div class="panel-top"><h2>本周学习</h2><span class="calendar-icon">${icon('calendar')}</span></div><div class="streak-display"><span class="streak-flame">${icon('flame')}</span><strong>${streakDays(state)}</strong><span>天连续学习</span></div><div class="week-calendar" role="list" aria-label="本周学习记录">${weeklyCalendar(state)}</div><div class="daily-target"><div class="row between"><span>${state.settings.dailyNew === 0 ? "今日不安排新词" : "今日新词"}</span><b>${stats.newToday}<small> / ${state.settings.dailyNew}</small></b></div><div class="course-progress"><span style="width:${progress}%"></span></div><button class="text-link" data-route="mine">调整每天的目标</button></div></section></div>
    <div class="section-header"><h2>学习统计</h2><span>${icon('shield')} ${ctx.account?.profile ? '本机保存 · 账号同步' : '仅保存在本机'}</span></div><div class="stats-grid">${[['words','累计已学',stats.learned,'learned','blue'],['clock','等待复习',stats.due,'due','orange'],['star','我的收藏',stats.favorites,'favorites','pink'],['practice','易错词',stats.weak,'weak','purple']].map(([symbol,label,value,filter,tone]) => `<button class="panel stat-card ${tone}" data-action="browse-filter" data-filter-value="${filter}"><span class="stat-icon">${icon(symbol)}</span><span class="stat-info"><span class="label">${label}</span><strong>${number(value)}<small>词</small></strong></span>${icon('chevron')}</button>`).join('')}</div>
    <div class="section-header"><h2>专项练习</h2><button class="text-link" data-route="practice">全部练习 ${icon('chevron')}</button></div><div class="quick-practice-grid">${[['meaning','words','词义识记','看日语，选词义'],['reading','leaf','汉字读音','看汉字，选假名'],['listening','headphones','听音辨词','听发音，选单词']].map(([mode,symbol,title,caption]) => `<button class="quick-practice ${mode}" data-action="practice" data-mode="${mode}"><span class="quick-symbol">${icon(symbol)}</span><span><strong>${title}</strong><small>${caption}</small></span>${icon('chevron')}</button>`).join('')}</div><section class="panel offline-panel home-offline" data-offline-panel>${offlinePanel(ctx)}</section>`;
}

export function filteredWords(ctx) {
  const { words, state, wordFilter, query } = ctx;
  const search = (query ?? '').normalize('NFKC').trim().toLocaleLowerCase('ja');
  return eligibleWords(words, state.settings.exam).filter(word => {
    const learned = state.progress[word.id];
    if (wordFilter === 'learned' && !learned) return false;
    if (wordFilter === 'due' && !(learned?.dueAt <= Date.now())) return false;
    if (wordFilter === 'favorites' && !state.favorites.includes(word.id)) return false;
    if (wordFilter === 'weak' && !Object.keys(state.mistakes[word.id] ?? {}).length) return false;
    if (wordFilter?.startsWith('weak:') && !state.mistakes[word.id]?.[wordFilter.split(':')[1]]) return false;
    return !search || [word.written, word.kana, ...(word.variants ?? []), ...word.meanings].some(value => String(value).normalize('NFKC').toLocaleLowerCase('ja').includes(search));
  });
}

export function wordRows(ctx) {
  const filtered = filteredWords(ctx), shown = filtered.slice(0, ctx.wordLimit ?? 40);
  if (!filtered.length) return `<div class="empty-state"><span class="empty-symbol">${icon(ctx.query ? 'search' : ctx.wordFilter === 'favorites' ? 'star' : 'words')}</span><h3>${ctx.query ? '未找到匹配单词' : ctx.wordFilter === 'favorites' ? '暂无收藏' : ctx.wordFilter === 'due' ? '暂无到期复习' : ctx.wordFilter?.startsWith('weak') ? '暂无易错词' : '暂无符合条件的单词'}</h3><p>${ctx.query ? '试试汉字、假名或中文释义，也可以换一个 JLPT 等级。' : ctx.wordFilter === 'favorites' ? '点击单词旁的星标即可收藏，收藏的单词会显示在这里。' : ctx.wordFilter === 'due' ? '已学单词到期后会显示在这里。' : ctx.wordFilter?.startsWith('weak') ? '练习中答错的单词会显示在这里。' : '可切换筛选条件，或返回今日学习。'}</p><button class="button secondary" data-action="${ctx.query ? 'clear-search' : 'study'}">${ctx.query ? '清空搜索' : '开始学习'}</button></div>`;
  const dimension = ctx.wordFilter?.split(':')[1];
  const weakModes = ctx.wordFilter?.startsWith('weak') ? (dimension ? [dimension] :
    ['meaning','reading','listening'].filter(mode => filtered.some(word => ctx.state.mistakes[word.id]?.[mode]))) : [];
  const practiceLinks = weakModes.map(mode => `<button class="text-link" data-action="weak-practice" data-mode="${mode}">重练${dimensionName(mode)} ${icon('practice')}</button>`).join('');
  return `<div class="row between results-summary"><span class="list-count">${number(filtered.length)} 个单词${ctx.wordFilter?.startsWith('weak:') ? ` · ${dimensionName(ctx.wordFilter.split(':')[1])}易错项` : ''}</span>${practiceLinks ? `<div class="weak-practice-links">${practiceLinks}</div>` : '<span class="tiny muted">点击单词查看释义、例句和学习记录</span>'}</div><div class="word-list"><div class="word-list-head"><span>日语单词</span><span>常用释义</span><span>学习状态</span><span>操作</span></div>${shown.map(word => `<div class="word-row"><button class="word-main" data-action="detail" data-id="${e(word.id)}"><span class="jp" lang="ja">${e(word.written)}${ctx.state.settings.showKana ? `<span class="word-reading" lang="ja">${e(word.kana)}</span>` : ''}</span><span class="word-meaning">${e(word.meanings[0])}</span></button><span class="word-status tag ${ctx.state.progress[word.id] ? 'learned' : 'new'}">${ctx.state.progress[word.id] ? '已学' : '未学习'}</span><span class="word-actions"><button class="icon-button" data-action="audio" data-id="${e(word.id)}" aria-label="播放${e(word.written)}发音">${icon('audio')}</button><button class="icon-button ${ctx.state.favorites.includes(word.id) ? 'favorited' : ''}" data-action="favorite" data-id="${e(word.id)}" aria-label="${ctx.state.favorites.includes(word.id) ? '取消收藏' : '收藏'}${e(word.written)}" aria-pressed="${ctx.state.favorites.includes(word.id)}">${icon('star')}</button></span></div>`).join('')}</div>${shown.length < filtered.length ? `<div class="list-footer"><button class="button secondary" data-action="more-words">再看 40 个单词</button><p class="tiny muted">已显示 ${shown.length} / ${number(filtered.length)}</p></div>` : ''}`;
}

function wordsView(ctx) {
  const { state, stats } = ctx;
  const chips = [['all','全部词汇'],['learned','已学'],['due','待复习'],['favorites','生词本'],['weak','易错项']];
  const progress = stats.total ? stats.learned / stats.total * 100 : 0;
  return `<div class="page-heading"><div><p class="heading-date">按等级浏览和搜索单词</p><h1>我的词库</h1></div><div class="level-selector"><span>切换学习等级</span>${examSelector(state)}</div></div><section class="vocabulary-banner"><div class="vocabulary-level">${state.settings.exam.toUpperCase()}</div><div><h2>${levelNames[state.settings.exam]}日语词库</h2><p>共 ${number(stats.total)} 个单词，已学 ${number(stats.learned)} 个。</p></div><div class="vocabulary-progress"><div class="row between"><span>学习进度</span><b>${stats.learned}<small> / ${number(stats.total)}</small></b></div><div class="course-progress"><span style="width:${progress}%"></span></div></div></section><div class="library-controls"><label class="search" for="word-search">${icon('search')}<input id="word-search" type="search" aria-label="搜索汉字、假名或中文释义" placeholder="搜索汉字、假名或中文释义" value="${e(ctx.query)}" autocomplete="off" spellcheck="false"><kbd>Ctrl K</kbd></label><div class="chips" aria-label="词库筛选">${chips.map(([value,label]) => { const active = ctx.wordFilter === value || value === 'weak' && ctx.wordFilter?.startsWith('weak:'); return `<button class="chip ${active ? 'active' : ''}" data-filter="${value}" aria-pressed="${active}">${label}</button>`; }).join('')}</div></div><div id="word-results">${wordRows(ctx)}</div>`;
}

function practiceView(ctx) {
  const { state, words } = ctx;
  const valid = new Set(eligibleWords(words, state.settings.exam).map(word => word.id));
  const count = dimension => Object.entries(state.mistakes).filter(([id, dimensions]) => valid.has(id) && dimensions[dimension]).length;
  const symbols = { meaning:'words', reading:'leaf', spelling:'practice', listening:'headphones' };
  return `<div class="page-heading"><div><p class="heading-date">词义、读音与听力训练</p><h1>专项练习</h1></div><div class="level-selector"><span>当前练习词库</span>${examSelector(state)}</div></div><div class="practice-grid">${Object.entries(PRACTICE_MODES).map(([mode, info]) => `<button class="practice-card ${mode}" data-action="practice" data-mode="${mode}"><span class="practice-card-top"><span class="practice-symbol">${icon(symbols[mode])}</span><span class="practice-length">每轮 10 题</span></span><span class="practice-kana" lang="ja" aria-hidden="true">${info.symbol}</span><h2>${info.title}</h2><p>${info.caption}</p><span class="practice-start">开始练习 ${icon('chevron')}</span></button>`).join('')}</div><section class="panel weak-panel"><div class="section-header"><div><h2>易错词练习</h2><p>答错的单词按词义、读音和听音分类。</p></div><button class="text-link" data-action="show-weak">全部易错词 ${icon('chevron')}</button></div><div class="weak-grid">${['meaning','reading','listening'].map(dimension => `<button class="weak-card ${dimension}" data-action="show-weak" data-dimension="${dimension}"><span class="weak-icon">${icon(dimension === 'meaning' ? 'words' : dimension === 'reading' ? 'leaf' : 'headphones')}</span><span><span>${dimensionName(dimension)}易错词</span><strong>${count(dimension)}<small>词</small></strong></span>${icon('chevron')}</button>`).join('')}</div><p class="practice-note">${icon('info')} 在易错词专项中答对后，对应标记会移出清单；词卡上的反馈用来安排下次复习。</p></section>`;
}

function mineView(ctx) {
  const { state } = ctx;
  const backup = state.meta.lastBackupAt ? new Date(state.meta.lastBackupAt).toLocaleString('zh-CN', { month:'long',day:'numeric',hour:'2-digit',minute:'2-digit' }) : '还没有导出过备份';
  const totalLearned = Object.keys(state.progress).filter(id => ctx.byId.has(id)).length;
  return `<div class="page-heading"><div><p class="heading-date">学习偏好、离线包与备份</p><h1>学习设置</h1></div><span class="local-badge">${icon('shield')} ${ctx.account?.profile ? '本机保存 · 账号同步' : '记录保存在本机'}</span></div><section class="profile-card"><span class="profile-avatar serif">知</span><div><h2>${ctx.account?.profile ? e(ctx.account.profile.username) : "本机学习记录"}</h2><p>${ctx.account?.profile ? "已登录账号，离线时继续本机保存，联网后同步。" : "游客记录保存在当前浏览器，可选择登录同步。"}</p></div><div class="profile-facts"><span><strong>${number(totalLearned)}</strong><small>累计已学</small></span><span><strong>${streakDays(state)}</strong><small>连续学习天数</small></span></div></section>
    ${accountPanel(ctx)}<div class="settings-grid"><div class="stack"><section class="panel settings-panel"><div class="settings-title">${icon('settings')}<h2>学习偏好</h2></div><div class="setting-row"><div><label for="exam-settings">目标等级</label><p class="help">切换等级，同一个词的进度会保留。</p></div>${examSelector(state, '-settings')}</div><div class="setting-row"><div><label for="daily-new">每天学几个新词</label><p class="help">可设置 0～1000 个，0 表示只复习。调整后重新安排未完成词卡。</p></div><span class="number-control"><input id="daily-new" type="number" min="0" max="1000" step="1" value="${state.settings.dailyNew}" data-setting="dailyNew" inputmode="numeric" aria-label="每天的新词数量"><span>个</span></span></div><div class="setting-row"><div><span class="setting-title" id="show-kana-label">显示假名</span><p class="help">在词库与词卡正面显示读音提示。</p></div><label class="switch"><input id="show-kana" type="checkbox" data-setting="showKana" aria-labelledby="show-kana-label" ${state.settings.showKana ? 'checked' : ''}><span class="switch-track"></span></label></div><div class="setting-row"><div><span class="setting-title" id="auto-audio-label">揭晓时自动发音</span><p class="help">显示答案后自动播放单词发音。</p></div><label class="switch"><input id="auto-audio" type="checkbox" data-setting="autoAudio" aria-labelledby="auto-audio-label" ${state.settings.autoAudio ? 'checked' : ''}><span class="switch-track"></span></label></div></section><section class="panel backup-panel"><div class="settings-title">${icon('shield')}<h2>备份与恢复</h2></div><p class="backup-description">导出学习进度、收藏和设置。更换设备或浏览器时，可导入备份恢复。</p><div class="backup-actions"><button class="button" data-action="export">${icon('download')}导出备份</button><button class="button secondary" data-action="import">${icon('upload')}导入恢复</button></div><input id="backup-file" type="file" accept=".json,application/json" class="visually-hidden" aria-label="选择知序日语备份文件"><div class="backup-date">${icon('clock')} ${e(backup)}</div><p class="backup-reminder">清理网站数据或移除应用前，请先导出备份。</p></section></div><div class="stack"><section class="panel offline-panel" data-offline-panel>${offlinePanel(ctx)}</section><section class="panel about-panel"><div class="settings-title">${icon('words')}<h2>词库说明</h2></div><div class="info-list"><p>JLPT N5～N1 社区分级词库，包含 ${number(ctx.words.length)} 个独立词条、中文释义与双语例句。</p><p>等级按社区词表划分，供学习参考，不是 JLPT 官方考纲。</p></div><div class="about-actions"><button class="text-link" data-action="sources">查看来源与说明 ${icon('chevron')}</button><button class="text-link" data-action="update">${icon('refresh')} 检查更新</button></div></section></div></div>`;
}
