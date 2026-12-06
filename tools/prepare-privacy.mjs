import fs from 'node:fs/promises';

// Publish the repository policy with the app so it can also be read offline.
const source = await fs.readFile(new URL('../docs/PRIVACY.md', import.meta.url), 'utf8');
const escape = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const inline = text => escape(text)
  .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_all, label, target) => {
    const url = target.startsWith('ACCOUNTS-PREVIEW.md')
      ? `https://github.com/GDZZY-MAN/zhixu-japanese/blob/main/docs/${target}` : target;
    return /^https:\/\//.test(url) ? `<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>` : label;
  })
  .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
let list = false;
const body = [];
for (const line of source.split(/\r?\n/)) {
  if (!line.startsWith('- ') && list) { body.push('</ul>'); list = false; }
  if (!line.trim()) continue;
  if (line.startsWith('- ')) {
    if (!list) { body.push('<ul>'); list = true; }
    body.push(`<li>${inline(line.slice(2))}</li>`);
  } else {
    const heading = /^(#{1,3}) (.+)$/.exec(line);
    body.push(heading ? `<h${heading[1].length}>${inline(heading[2])}</h${heading[1].length}>` : `<p>${inline(line)}</p>`);
  }
}
if (list) body.push('</ul>');
await fs.writeFile(new URL('../dist/privacy.html', import.meta.url), `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>账号与数据说明 · 知序日语</title>
<style>body{margin:0;background:#fafaf8;color:#292d37;font:16px/1.85 system-ui,sans-serif}main{max-width:780px;margin:auto;padding:32px 22px 64px}h1{font-size:28px}h2{font-size:21px;margin-top:32px}li{margin:12px 0}a{color:#4258ad;overflow-wrap:anywhere}ul{padding-left:24px}</style></head>
<body><main><a href="./#mine">返回知序日语</a>${body.join('\n')}</main></body></html>\n`);
