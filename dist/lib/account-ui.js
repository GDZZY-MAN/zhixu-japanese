import { e, icon } from './ui.js';

export function accountEntry(ctx) {
  const profile = ctx.account?.profile;
  return profile
    ? `<button class="account-entry signed-in" data-route="mine" aria-label="账号 ${e(profile.username)}，打开学习设置">${icon('mine')}<span>${e(profile.username)}</span></button>`
    : '<button class="account-entry" data-action="account-login" data-account-entry>登录 / 注册</button>';
}

export function accountPanel(ctx) {
  const account = ctx.account ?? {}, profile = account.profile;
  const last = account.lastSyncAt ? new Date(account.lastSyncAt).toLocaleString('zh-CN') : '';
  const ready = account.available === true;
  return `<section class="panel account-panel" aria-label="账号与同步"><div class="settings-title">${icon('cloud')}<h2>账号与同步</h2><span class="account-preview">${account.preview ? '本地预览' : '跨设备同步'}</span></div>
    <p>${profile ? `当前账号 <strong>${e(profile.username)}</strong>。学习先保存在本机，联网后自动同步。` : '游客可直接学习。登录后，可在使用同一账号的浏览器之间同步学习记录。'}</p>
    <p class="account-status" role="status">${e(account.status || (ready ? '账号服务已就绪' : account.available === false ? '当前站点未启用账号服务，游客学习不受影响。' : '正在检查账号服务…'))}</p>
    ${last && profile ? `<p class="tiny muted">最近同步：${e(last)}</p>` : ''}
    <p class="tiny muted"><a href="./privacy.html" target="_blank" rel="noopener noreferrer">账号与数据说明</a></p>
    <div class="account-actions">${profile ? `<button class="button secondary" data-action="account-sync" ${account.busy || !ready ? 'disabled' : ''}>立即同步</button><button class="text-link" data-action="account-login" ${account.busy ? 'disabled' : ''}>切换账号</button><button class="text-link" data-action="account-logout" ${account.busy ? 'disabled' : ''}>退出到游客</button>` : `<button class="button" data-action="account-login">登录 / 注册</button>`}</div>
    <p class="tiny muted">${profile ? '退出后保留此账号在本机的记录，游客记录另行保存。共用设备时请及时退出，并保管好备份。' : account.preview ? '预览账号仅保存在当前测试服务器。' : '登录后，学习记录会保存到账号服务器；游客记录仅保存在本机。'}</p></section>`;
}

export function accountForm(ctx, { mode = 'login', showPassword = false } = {}) {
  const account = ctx.account ?? {}, ready = account.available === true, register = mode === 'register';
  const passwordType = showPassword ? 'text' : 'password';
  return `<form id="account-form" class="account-form" aria-busy="${Boolean(account.busy)}">
    <div class="account-welcome"><span class="brand-mark" aria-hidden="true">知</span><h3>${register ? '创建你的学习账号' : '欢迎回到知序日语'}</h3><p>同步学习记录，接着上次的进度学。</p></div>
    <div class="account-tabs" role="tablist" aria-label="账号操作">${['login', 'register'].map(value => `<button type="button" role="tab" id="account-tab-${value}" aria-controls="account-fields" aria-selected="${mode === value}" tabindex="${mode === value ? 0 : -1}" data-action="account-mode" data-mode="${value}" ${account.busy ? 'disabled' : ''}>${value === 'login' ? '登录' : '注册'}</button>`).join('')}</div>
    <input id="account-mode" name="mode" type="hidden" value="${register ? 'register' : 'login'}">
    ${ready ? '' : `<div class="account-connection" role="status"><p>${account.available === null ? '正在连接账号服务，请稍候…' : '暂时无法连接账号服务，请稍后重试。游客学习和本机记录不受影响。'}</p><button class="text-link" type="button" data-action="account-retry">重新连接</button></div>`}
    <div id="account-fields" class="account-fields" role="tabpanel" aria-labelledby="account-tab-${register ? 'register' : 'login'}">
      <div class="account-field"><label for="account-username">用户名</label><input id="account-username" name="username" type="text" autocomplete="username" required minlength="3" maxlength="24" pattern="[A-Za-z0-9_]{3,24}" placeholder="${register ? '设置你的用户名' : '请输入用户名'}" aria-describedby="account-username-help" autocapitalize="none" spellcheck="false"><p id="account-username-help" class="account-field-help">3～24 位字母、数字或下划线</p></div>
      <div class="account-field"><label for="account-password">密码</label><div class="account-password-wrap"><input id="account-password" name="password" type="${passwordType}" autocomplete="${register ? 'new-password' : 'current-password'}" required minlength="10" maxlength="128" placeholder="${register ? '设置密码，至少 10 个字符' : '请输入密码'}" ${register ? 'aria-describedby="account-password-help"' : ''}><button type="button" class="account-password-toggle" data-action="account-password-toggle" aria-controls="account-password${register ? ' account-confirm-password' : ''}" aria-pressed="${showPassword}" aria-label="${showPassword ? '隐藏密码' : '显示密码'}" ${account.busy ? 'disabled' : ''}>${showPassword ? '隐藏' : '显示'}</button></div>${register ? '<p id="account-password-help" class="account-field-help">10～128 个字符，建议使用字母、数字和符号组合</p>' : ''}</div>
      ${register ? `<div class="account-field"><label for="account-confirm-password">确认密码</label><input id="account-confirm-password" name="confirmPassword" type="${passwordType}" autocomplete="new-password" required minlength="10" maxlength="128" placeholder="请再次输入密码"></div>` : ''}
      <div class="account-import-option"><label class="account-consent"><input id="account-include-guest" name="includeGuest" type="checkbox" aria-describedby="account-import-help"><span>将本机游客记录带入此账号</span></label><p id="account-import-help" class="account-field-help">仅在这些记录属于你时勾选，原游客记录会保留。</p></div>
      <p id="account-form-error" class="account-error" role="alert"></p>
      <button class="button account-submit" type="submit" ${!ready || account.busy ? 'disabled' : ''}>${account.busy ? (register ? '正在创建…' : '正在登录…') : register ? '创建账号' : '登录'}</button>
    </div>
    <p class="tiny muted">${register ? "创建账号前，请阅读" : "查看"}<a href="./privacy.html" target="_blank" rel="noopener noreferrer">账号与数据说明</a>，了解数据保存、备份与删除限制。</p>
    <p class="account-form-footer"><span class="account-preview-dot" aria-hidden="true"></span>${account.preview ? '本地预览 · 请使用测试密码' : '请妥善保管密码'}，暂不支持找回密码</p>
  </form>`;
}
