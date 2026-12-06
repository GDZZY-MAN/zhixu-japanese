import { INTERVAL_DAYS, statsFor } from './scheduler.js';
import { PRACTICE_MODES } from './practice.js';
import { accountForm } from './account-ui.js';
import { e, icon, number, posLabel, examName, storageNotice } from './ui.js';

const safeURL = value => /^https?:\/\//i.test(String(value ?? '')) || value === './audio/NOTICE.txt' || /^\.\/data\/[a-z0-9_.-]+\.json$/i.test(String(value ?? '')) ? e(value) : '';
const link = (url, label) => safeURL(url) ? `<a href="${safeURL(url)}" target="_blank" rel="noopener noreferrer">${e(label)}</a>` : e(label);
const audio = (word, label = '播放单词发音') => `<button class="icon-button" data-action="audio" data-id="${e(word.id)}" aria-label="${label}">${icon('audio')}</button>`;
const favorite = (word, state) => `<button class="icon-button ${state.favorites.includes(word.id) ? 'favorited' : ''}" data-action="favorite" data-id="${e(word.id)}" aria-label="${state.favorites.includes(word.id) ? '取消收藏' : '收藏单词'}" aria-pressed="${state.favorites.includes(word.id)}">${icon('star')}</button>`;

export function exampleHTML(word) {
  if (!word.example?.ja) return '';
  return `<div class="example"><div class="example-label">例句</div><div class="ja" lang="ja">${e(word.example.ja)}</div><div class="zh">${e(word.example.zh)}</div></div>`;
}

function dialogFrame(title, body, { wide = false, closeLabel = '关闭', actions = '', className = '' } = {}) {
  return `<div class="modal-backdrop" data-backdrop><section class="dialog ${wide ? 'wide' : ''} ${className}" role="dialog" aria-modal="true" aria-labelledby="dialog-title" tabindex="-1"><header class="dialog-header"><h2 id="dialog-title">${title}</h2><button class="close-button" data-action="close-modal" aria-label="${closeLabel}">${icon('close')}</button></header><div class="dialog-content">${body}</div>${actions ? `<div class="dialog-actions">${actions}</div>` : ''}</section></div>`;
}

export function renderDialog(modal, ctx) {
  if (!modal) return '';
  const renderers = {
    account: () => dialogFrame('知序日语账号', accountForm(ctx, modal), { className: 'account-dialog' }),
    study: () => studyDialog(ctx), detail: () => detailDialog(ctx.byId.get(modal.id), ctx),
    practice: () => practiceDialog(ctx), install: () => installDialog(ctx), sources: () => sourcesDialog(ctx),
    restore: () => restoreDialog(modal.backup, ctx), 'daily-finished': () => finishedDialog(ctx),
  };
  const html = Object.hasOwn(renderers, modal.type) ? renderers[modal.type]() : '';
  return html.replace('<div class="dialog-content">', `<div class="dialog-content">${storageNotice(ctx.storageError)}`);
}

function studyDialog(ctx) {
  const session = ctx.state.session;
  if (!session || session.cursor >= session.ids.length) return finishedDialog(ctx);
  const word = ctx.byId.get(session.ids[session.cursor]);
  if (!word) return dialogFrame('这次学习已保存', '<div class="completion"><p>词库已更新，请重新开始今日学习。你的进度会保留。</p><button class="button" data-action="reset-session">重新安排学习</button></div>');
  const progress = ctx.state.progress[word.id];
  const nextDays = INTERVAL_DAYS[Math.min((progress?.stage ?? -1) + 1, 5)];
  const percent = session.cursor / session.ids.length * 100;
  const actions = session.revealed
    ? `<div class="ratings"><button class="rating forget" data-action="grade" data-rating="forget">忘记了<span>10 分钟后复习</span></button><button class="rating fuzzy" data-action="grade" data-rating="fuzzy">有点模糊<span>明天复习</span></button><button class="rating remember" data-action="grade" data-rating="remember">记住了<span>${nextDays} 天后复习</span></button></div><div class="keyboard-tip">键盘 1 忘记 · 2 模糊 · 3 记住</div>`
    : `<button class="button reveal-button" data-action="reveal">揭晓答案 ${icon('arrow')}</button><div class="keyboard-tip">按空格键揭晓答案</div>`;
  return dialogFrame(`${examName(session.exam)} <span class="muted">/</span> ${session.cursor + 1} / ${session.ids.length}`, `
    <div class="study-progress" aria-label="本轮学习进度"><span style="width:${percent}%"></span></div>
    <div class="study-context"><span class="tag">${progress ? '复习' : '新词'}</span><span>${session.revealed ? '按回忆情况选择，下次复习时间随之调整' : '回忆词义后查看答案'}</span></div>
    <div class="study-card"><div class="study-word serif" lang="ja">${e(word.written)}</div>
      ${session.revealed || ctx.state.settings.showKana ? `<div class="kana" lang="ja">${e(word.kana)}</div>` : '<div class="hidden-kana">揭晓后显示读音</div>'}
      ${session.revealed ? `<span class="study-pos">${e(posLabel(word.pos))}</span><div class="study-meaning">${word.meanings.map(e).join('；')}</div>` : ''}
    </div>
    ${session.revealed ? `<div class="audio-row">${audio(word)}<span class="audio-label">单词发音</span></div>${exampleHTML(word)}` : ''}
    <div class="study-footer"><span><span class="sync-indicator"></span>进度自动保存在本机</span>${favorite(word, ctx.state)}</div>`,
    { closeLabel: '保存进度并关闭学习', actions });
}

function finishedDialog(ctx) {
  const stats = statsFor(ctx.state, ctx.words);
  const remaining = Math.max(0, Math.min(stats.total - stats.learned, ctx.state.settings.dailyNew - stats.newToday));
  return dialogFrame('本轮学习完成', `<div class="completion"><div class="completion-symbol serif" aria-hidden="true">好</div><h2>本轮完成</h2><p>今日已学 ${stats.newToday} 个新词，复习 ${stats.reviewToday} 个词。<br>${stats.due ? `还有 ${stats.due} 个到期词，可以继续复习。` : remaining ? '本轮已完成，今日仍有新词待学习。' : '今日计划已完成，下次复习会按词卡反馈安排。'}</p><button class="button" data-action="${stats.due || remaining ? 'study' : 'finish-to-today'}">${stats.due || remaining ? '继续今日学习' : '回到今日'} ${icon('arrow')}</button><button class="text-link" data-action="finish-to-practice" style="display:flex;margin:14px auto 0">前往专项练习</button></div>`);
}

function detailDialog(word, ctx) {
  if (!word) return dialogFrame('词条暂不可用', '<p class="muted">请重新加载词库。</p>');
  const progress = ctx.state.progress[word.id];
  const source = word.source ?? {};
  const lexical = word.lexicalSource;
  const sourceURL = typeof lexical === 'string' ? lexical : lexical?.url;
  const exampleSource = typeof word.example?.source === 'string' ? word.example.source : word.example?.source?.name;
  return dialogFrame(`${(word.levels ?? [word.jlpt]).map(level=>level.toUpperCase()).join(' / ')} <span class="muted">/</span> ${e(posLabel(word.pos))}`, `<div class="study-card" style="min-height:150px;padding-top:0"><div class="study-word serif" lang="ja">${e(word.written)}</div><div class="kana" lang="ja">${e(word.kana)}</div>${word.variants?.length > 1 ? `<div class="tiny muted" style="margin-top:8px">其他写法：${word.variants.filter(item => item !== word.written).map(e).join('、')}</div>` : ''}</div><div class="audio-row">${audio(word)}<button class="text-link" data-action="audio-slow" data-id="${e(word.id)}">慢速听</button>${favorite(word, ctx.state)}</div><div class="detail-meaning">${word.meanings.map((meaning,index) => `<div>${word.meanings.length > 1 ? `${index + 1}. ` : ''}${e(meaning)}</div>`).join('')}</div>${exampleHTML(word)}<div class="row between tiny muted"><span>${progress ? `已学 · 累计回忆 ${progress.reviews} 次` : '未学习'}</span>${progress ? `<span>下次：${e(new Date(progress.dueAt).toLocaleDateString('zh-CN', { month:'numeric',day:'numeric' }))}</span>` : ''}</div><details class="detail-source"><summary>词条来源与例句出处</summary><p>${link(source.url, 'JLPT 社区分级词表')}${source.page ? `，第 ${e(source.page)} 页` : ''}。${word.sourceFlags?.length ? `校订记录：${word.sourceFlags.map(e).join('；')}。` : ''}</p><p>释义：${sourceURL ? link(sourceURL, '开放词典原条目') : '开放词典与项目补充校订'}。${typeof lexical === 'object' && lexical?.note ? e(lexical.note) : ''}</p><p>例句：${link(word.example?.url, exampleSource || '开放语料与项目补充例句')}${word.example?.license ? ` · ${e(word.example.license)}` : ''}。</p><p>发音为 Kokoro 日语神经合成语音。${link('./audio/NOTICE.txt', '音源与许可说明')}。</p></details>`);
}

function practiceDialog(ctx) {
  const practice = ctx.practice;
  if (!practice) return '';
  const mode = PRACTICE_MODES[practice.mode];
  if (practice.index >= practice.questions.length) {
    const correct = practice.answers.filter(answer => answer.correct).length;
    return dialogFrame(`${mode.title} · 本轮完成`, `<div class="completion"><div class="completion-symbol serif" aria-hidden="true">進</div><h2>练习结果</h2><div class="result-numbers">${correct}<small>/ ${practice.questions.length} 题答对</small></div><p>${correct === practice.questions.length ? '本轮全部答对。' : `本轮答错 ${practice.questions.length - correct} 题，对应单词已标记为易错词。`}</p><button class="button" data-action="practice-again">再练一组 ${icon('arrow')}</button><button class="text-link" data-action="finish-to-practice" style="display:flex;margin:14px auto 0">回到专项练习</button></div>`);
  }
  const question = practice.questions[practice.index];
  const word = ctx.byId.get(question.wordId);
  const answer = practice.answers[practice.index];
  const isAudio = practice.mode === 'listening';
  return dialogFrame(`${practice.weakOnly ? '易错词 · ' : ''}${mode.title} <span class="muted">/</span> ${practice.index + 1} / ${practice.questions.length}`, `<div class="study-progress"><span style="width:${practice.index / practice.questions.length * 100}%"></span></div><div class="question-head">${practice.mode === 'meaning' ? '这个词的常用意思是？' : practice.mode === 'reading' ? '选择这个词的读音' : practice.mode === 'spelling' ? '根据读音和词义，选出对应单词' : '听发音，选择对应单词'}</div><div class="study-card" style="min-height:${isAudio ? 135 : 110}px;padding:4px 0">${isAudio ? `<button class="icon-button" style="width:72px;height:72px;background:#eef0ff;border:0;color:#6675d1" data-action="audio" data-id="${e(word.id)}" aria-label="播放题目发音">${icon('audio')}</button><p class="tiny muted" style="margin-top:13px">点击播放发音</p>` : `<div class="study-word serif" data-testid="question-word" lang="ja" style="font-size:39px">${e(practice.mode === 'spelling' ? word.kana : word.written)}</div>${practice.mode === 'spelling' ? `<div class="tiny muted" style="margin-top:8px">${e(word.meanings[0])}</div>` : ''}`}</div><div class="quiz-options">${question.choices.map((choice,index) => `<button class="quiz-option ${answer ? choice.id === question.correctId ? 'correct' : choice.id === answer.id ? 'incorrect' : '' : ''}" data-action="answer" data-id="${e(choice.id)}" ${answer ? 'disabled' : ''}><span class="option-letter">${String.fromCharCode(65 + index)}</span><span ${practice.mode === 'meaning' ? '' : 'lang="ja"'}>${e(choice.label)}</span>${answer && choice.id === question.correctId ? icon('check') : answer && choice.id === answer.id ? icon('close') : ''}</button>`).join('')}</div>${answer ? `<div class="quiz-result ${answer.correct ? '' : 'wrong'}">${answer.correct ? practice.weakOnly ? '答对了，对应易错项已移出清单。' : '回答正确。' : '回答错误，已标记为易错词。'}<br><strong lang="ja">${e(word.written)}（${e(word.kana)}）</strong> · ${e(word.meanings[0])}</div><button class="button reveal-button" data-action="next-question">${practice.index === practice.questions.length - 1 ? '查看结果' : '下一题'} ${icon('arrow')}</button>` : '<div class="keyboard-tip">也可以按 1～4 选择答案</div>'}`);
}

function installDialog(ctx) {
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const isiOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  return dialogFrame('添加到主屏幕', `<div class="source-copy"><p>${standalone ? '当前已通过桌面图标打开。下载离线包后，可断网学习。' : '添加后可从桌面图标直接打开本站。'}</p></div><div class="install-steps"><div class="install-step"><div>${isiOS ? '用 iPhone 的 Safari 打开当前网址。' : '在手机浏览器中打开当前网址。'}<p>iPhone 使用 Safari；安卓建议使用 Chrome。</p></div></div><div class="install-step"><div>${isiOS ? '点“分享”，选择“添加到主屏幕”。' : '在浏览器菜单中选择“安装应用”或“添加到主屏幕”。'}<p>iPhone 若出现“作为网页 App 打开”，请保持开启。</p></div></div><div class="install-step"><div>从桌面的“知序日语”图标打开，准备离线学习。<p>等到“离线已就绪”后，再断网使用。请在桌面应用里完成下载。</p></div></div></div>${ctx.installPrompt ? '<button class="button reveal-button" data-action="native-install">安装到这台设备</button>' : ''}<div class="notice">初次下载和更新需要联网。之后，已下载的词库、发音与学习记录都留在本机。</div><button class="button secondary reveal-button" data-action="close-modal">知道了</button>`);
}

function sourcesDialog(ctx) {
  const core = ctx.words.filter(word => word.core).length;
  return dialogFrame('词库来源与数据说明', `<div class="source-copy"><h3>JLPT 分级来源</h3><p>使用 Jonathan Waller 社区词表，由 stephenmk 整理并关联 JMdict 词条。本版收录中文释义、双语例句和发音齐备的 ${number(ctx.words.length)} 个独立词条。</p><p>JLPT 官方不公布固定的词汇考纲。N5～N1 是社区推定分级，用于安排学习，不代表考试只会出现这些词。各级独立选择，重复收录的单词共用进度。</p><h3>中文释义与双语例句</h3><p>主要参考 ${link('https://github.com/greyindex/jitendex-yomitan-zh', 'Jitendex 简体中文社区版')}及其上游 JMdict，使用 ${link('https://creativecommons.org/licenses/by-sa/4.0/', 'CC BY-SA 4.0')}。所用词条数据和修改以相同许可提供。中文内容含机器辅助翻译与项目校订，词典多义词只选取与本词读音、写法一致的释义。</p><p>开放例句的日文主要来自 ${link('https://tatoeba.org/', 'Tatoeba')}，按 ${link('https://creativecommons.org/licenses/by/2.0/fr/', 'CC BY 2.0 FR')}署名；补充例句由本项目编写。具体语料出处见每个词条详情。</p><h3>离线发音</h3><p>使用 Kokoro 日语神经语音预先生成单词 MP3，下载后可离线播放。模型采用 Apache 2.0 许可，${link('./audio/NOTICE.txt', '查看音源与许可说明')}。发音为合成语音，不能代替真实语境中的语调练习。</p><h3>本地数据与备份</h3><p>游客学习记录保存在当前设备。启用账号服务并登录后，学习进度、收藏、易错词和设置会同步到账号服务器；退出后回到独立的游客记录。离线时先保存本机，联网后继续同步。首次安装、下载离线包和检查更新时会访问本站静态文件；打开外部来源链接时会访问对应网站。</p><p>浏览器可能因空间不足而清理本地数据。请在“我的”中定期导出备份，换机时手动导入。</p><p class="tiny muted">内容版本 ${e(ctx.dataVersion)} · ${link('./data/attribution.json', '完整来源与许可清单')}</p></div>`, { wide: true });
}

function restoreDialog(backup, ctx) {
  const data = backup.state;
  return dialogFrame('确认恢复备份', `<div class="source-copy"><p>备份时间：${e(new Date(backup.exportedAt).toLocaleString('zh-CN'))}</p><div class="panel" style="margin:20px 0;background:#f2f4ff"><p>已学单词 <strong>${number(Object.keys(data.progress).length)}</strong> 个</p><p>收藏单词 <strong>${number(data.favorites.length)}</strong> 个</p><p>每日目标 <strong>${data.settings.dailyNew}</strong> 词 · ${examName(data.settings.exam)}</p></div><p>恢复会替换当前设备的学习记录、生词本、错题、统计和设置。${ctx.account?.profile ? "同步后，同一账号的其他设备也会采用这份恢复记录，恢复前尚未同步的记录不会再合入。" : ""}当前记录有 ${number(Object.keys(ctx.state.progress).length)} 个已学词。</p>${backup.dataVersion !== ctx.dataVersion ? '<p class="notice">备份与当前词库版本不同。现有词条会按原 ID 关联，暂时未收录的词条进度也会保留。</p>' : ''}</div><div class="backup-actions"><button class="button" data-action="confirm-restore">恢复备份</button><button class="button secondary" data-action="export-before-restore">先导出当前记录</button></div><button class="text-link" data-action="close-modal">取消</button>`);
}
