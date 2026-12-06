# 知序日语部署与发布手册

## 1. 版本与边界

本项目支持纯静态游客模式和可选的账号同步服务。游客记录写入当前来源（协议、域名、端口）的 IndexedDB；登录后同步到账号数据库。当前线上使用 Nginx 提供静态文件，将 `/api/` 反向代理至仅监听 `127.0.0.1:4181` 的 Node.js 服务。数据库保存在 `/var/lib/kotoba/accounts.sqlite`，独立于版本发布目录。更换来源时通过备份或同账号同步迁移，复制发布目录不会复制浏览器记录。

应用代码、词库与音频的许可不同，分发时必须保留 `dist/data/` 中的逐词来源、许可，以及 `dist/audio/NOTICE.txt`。JLPT 分级为社区资料，不是官方固定考纲。

## 2. 可复现发布

在项目根目录使用 Node.js 22.15+：

```sh
npm ci
npm test
npm run check
npm run build
npm run test:browser
```

`check` 会核对语法、词库字段、词条数量、五级离线文件 SHA-256、应用外壳版本与相对模块依赖。先运行 `check` 可发现上次改动后忘记重建的发布元数据；`build` 重新生成清单并再次校验。测试结果会写入 `test-results/`，不属于公开发布目录。

首次浏览器验收先安装测试浏览器，Windows PowerShell：

```powershell
$env:PLAYWRIGHT_BROWSERS_PATH = ".cache/playwright"
npx playwright install chromium webkit
npm.cmd run test:browser
```

Linux CI 用 `npx playwright install --with-deps chromium webkit`。Windows 上若安装了系统 Chrome 会优先使用，也可通过 `KOTOBA_CHROME` 指定路径。`KOTOBA_ENGINE=chromium` 可只运行一个引擎；默认两者。`KOTOBA_TEST_URL` 可验收已部署的预发布地址，否则测试器自动使用独立随机本地端口，结束后释放服务。Windows 沙箱可能禁止浏览器调试管道，需授权该条测试命令后重跑，不是应用权限要求。

## 3. HTTPS 静态托管（首选）

将 **`dist` 内的文件** 作为一个不可分割版本发布。入口 `index.html`，不要把整个项目根目录公开。保留脚本、数据、许可、图标和音频的相对路径。子目录托管必须使用带尾斜杠的入口，并在更新时保持同一来源和路径。

必需策略：

- HTTPS；本机 localhost/127.0.0.1 是开发例外。普通局域网 HTTP 不能提供完整 Service Worker/PWA 安装。
- HTML、JS、CSS、JSON、manifest、SW、音频均用 `Cache-Control: no-cache` 允许重新验证；音频名是稳定词条 ID，不是内容散列，不能 `immutable` 一年。
- `sw.js` 和模块使用 JavaScript MIME；MP3 使用 `audio/mpeg` 并支持 `Range`、`206`、`Content-Range`、`416`。
- 文本资源开启 gzip/Brotli，MP3 不需要重复压缩。不要把缺失的 `.js` / JSON / MP3 路径重写成 HTML 成功页。
- 安全头与内置服务器一致：`X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY`、`Referrer-Policy: strict-origin-when-cross-origin`、限制相机/定位/麦克风的 `Permissions-Policy`，以及 CSP：

```text
default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' blob:; connect-src 'self'; worker-src 'self'; manifest-src 'self'
```

内联 style 是当前词卡布局与进度条所需，脚本不允许内联。只有确认整个域名长期使用 HTTPS 后，才在 TLS 入口配置 HSTS；不要盲目启用 `includeSubDomains` 或 preload。

## 4. 自托管与容器

本地：`npm start`，默认仅监听 `127.0.0.1:4173`，不会自动暴露到局域网。

PowerShell 配置示例：

```powershell
$env:KOTOBA_HOST = "127.0.0.1"
$env:KOTOBA_PORT = "4173"
npm.cmd start
```

显式设为 `0.0.0.0` 可对外监听，公网仍需可信的 HTTPS 反向代理、限流与进程监护。HTTP 服务只提供静态文件，不承担 TLS。

容器构建前先运行 `npm run build`，镜像只复制运行所需静态文件与服务脚本，以非 root 用户运行，无生产 npm 依赖：

```sh
docker build -t kotoba:1.2.0 .
docker run --name kotoba --restart unless-stopped --read-only --cap-drop=ALL --security-opt=no-new-privileges -p 127.0.0.1:4173:4173 kotoba:1.2.0
```

在反向代理终止 TLS 并启用文本压缩。存活检查可请求 `/index.html` 并检查 HTTP 200；上线监测同时检查 `/sw.js`、`/data/packs.json` 和一条 MP3 范围请求。镜像未内置用户数据卷，因为用户数据保存在浏览器。

## 5. 更新与回滚

1. 归档当前完整发布产物与 `data/build-info.json`，构建新版本并全部验证。
2. 将新版本上传到独立 release 目录，原子切换托管目标；不要逐文件覆盖正在服务的目录。内置 Node 服务会在启动时固定解析真实根目录，切换软链接后需重启进程；容器部署则替换镜像并重启容器。
3. 应用将新外壳安装到独立缓存，等无学习弹窗和下载活动时切换。进行中的学习以已提交的 IndexedDB 记录为准。
4. 下载新词库后，只有全部文件校验成功才切换活动离线清单。失败的下载可以继续；原先完整的版本仍能使用。
5. 回滚时原子切回归档的整个发布目录。应用外壳版本由内容计算，Service Worker 会识别回滚；已经下载的词库不强制降级，必要时由用户点击“检查更新”重新准备。
6. 不删除或改名 IndexedDB，不要求用户清空站点数据修复版本问题；清空数据会丢失未备份进度。重大 schema 改动应先新增向前/向后迁移测试。

## 6. 放量前真机验收（必须人工完成）

- iPhone Safari 和安卓 Chrome：学习揭晓/评分、退出重开后继续下一词、词库检索、四种练习、收藏与设置。
- 从正式 HTTPS 网址安装到桌面；在桌面应用下载一个完整等级，看到“离线已就绪”后断网，冷启动并实际听到音频。
- 下载暂停/重试、容量不足提示、误选损坏备份、导出到系统文件、恢复预览/覆盖确认。
- 同时打开两个页面，修改设置/学习记录，确认不会被旧页面回写覆盖。
- 320px 小屏、横屏、放大字体、键盘 Tab/Shift+Tab/Escape，关闭和评分可达。
- 更新和回滚各演练一次，确认用户记录与收藏仍在。

桌面模拟通过不等于真机音频、存储回收和系统分享已通过。Windows Playwright WebKit 若缺少 MP3 解码能力应记录为环境限制，不能据此宣称 iPhone 音频通过。

## 7. 日常运维

监测静态站点及账号服务可用性、错误率、流量和证书有效期；不要将密码、会话令牌、用户备份或完整学习内容写入访问日志。站点访问日志设合理保留期限。页面保存失败会保持词卡并显示持续错误，可重读记录后重试；导出已读取记录不依赖新的写入。用户仍应定期备份，浏览器持久化申请不保证数据永久保留。

## 8. 账号服务

配置与操作详见 [账号与同步说明](ACCOUNTS-PREVIEW.md)。生产单元使用 `ops/kotoba-accounts.service`，由独立的 `kotoba` 用户运行，数据库目录权限为 0700，会话 Cookie 强制 Secure/HttpOnly/SameSite。必须设置固定的 `KOTOBA_ACCOUNT_ORIGIN=https://8.148.214.232`，不能直接信任客户端的转发头。

每日 `kotoba-account-backup.timer` 调用 SQLite 在线备份 API，快照在 `/var/backups/kotoba/`，保留最近 14 份，不对外托管。上线与回滚均保留数据库及旧版本目录；切换后重启账号服务，再检查 `/api/session`、登录和跨设备同步。静态 Docker 镜像只提供游客模式；启用账号需要单独运行账号服务及持久化数据库。
