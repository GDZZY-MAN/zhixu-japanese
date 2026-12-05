# 知序日语 · JLPT N5～N1

手机优先的离线日语背词 PWA，支持浏览器在线学习和安装到主屏幕。

## 词库

7,104 个独立词条，按 JLPT N5～N1 分级：

| 等级 | 本级词数 |
|---|---:|
| N5 | 670 |
| N4 | 634 |
| N3 | 1,695 |
| N2 | 1,693 |
| N1 | 2,800 |

社区资料可能把同词标入多个等级，因此分级数量之和大于去重总量。各等级展示本级词汇，同词共享学习进度。默认 N5。

采用 Jonathan Waller / stephenmk 社区分级资料，按 JMdict ID 和假名匹配中文内容。JLPT 官方不公布固定词汇考纲，不能把此词库当作官方必考清单。本版收录中文释义、双语例句齐备的词条；参考资料中 745 个缺少匹配内容的组合暂未纳入，详见 tools/jlpt/coverage.json。

## 功能

- 汉字、假名、中文释义、词性、日中例句和离线单词 MP3。
- 每日新词、间隔复习、未完成学习恢复、生词本与中日检索。
- 词义、汉字读音、读音选词、听音四种练习，以及薄弱项专项。
- 五级独立离线包；下载进度、暂停续传、SHA-256 校验与损坏修复。
- 本机保存，JSON 备份与恢复；保存失败会保留当前词卡，提供持续提示、重新读取和已读取记录导出。多个窗口之间即时刷新保存结果。
- 旧四六级备份可导入，保留进度与收藏，目标等级重置为 N5；不作考试等级等价换算。

## 本地打开

需要 Node.js 22.15 或更新版本，无运行时 npm 依赖。建议首次执行 `npm.cmd ci` 安装锁定版本的开发测试工具。

    npm.cmd start

默认仅在本机监听，打开 http://localhost:4173 。请通过本地服务打开，不能双击 HTML 运行。可用 `KOTOBA_HOST` 与 `KOTOBA_PORT` 显式配置监听地址和端口。普通局域网 HTTP 无法提供完整 PWA 离线安装；手机初次安装需要 HTTPS 来源。线上地址：https://8.148.214.232/ 。GitHub 仓库：https://github.com/GDZZY-MAN/zhixu-japanese （私有仓库，仅授权账号可见）。

## 离线使用

通过 HTTPS 打开后添加到主屏幕，从桌面图标重新打开，选择等级并点击“准备离线学习”，直到显示“离线已就绪”。iPhone 用 Safari，安卓建议使用 Chrome。每台设备分别下载。

更换词库后需重新准备所选 JLPT 等级的离线包。进度保存在原来的 IndexedDB 中，仍收录的旧词复用原 ID；不在新库中的旧记录仍保留在备份中。清理网站数据或移除应用前，请导出备份。

## 发布到 HTTPS 静态站点

1. 修改页面、脚本或词库后，运行 `npm.cmd run build`，重新生成资源校验清单与离线应用版本并校验。运行 `npm.cmd test` 和 `npm.cmd run test:browser` 验证。
2. 把 `dist` 目录内的文件作为同一个版本原子发布到 HTTPS 静态托管。入口为 `index.html`，保留 `sw.js`、`lib/`、`data/`、`audio/`、`icons/` 的相对位置。托管在子目录时，入口地址以斜杠结尾。
3. 为 JSON、JS、CSS 启用 gzip 或 Brotli 压缩。页面、脚本、音频和清单均使用可重新验证的缓存策略，如 `Cache-Control: no-cache`；音频名为稳定词条 ID，不能按不可变内容散列长缓存。服务器应以 JavaScript MIME 类型提供模块和 `sw.js`，以 `audio/mpeg` 提供 MP3，并支持字节范围请求。
4. 用正式地址在手机上打开词卡并评分，返回后重新打开，核对下一张词卡。添加到主屏幕后，在桌面应用里下载一个等级，等到“离线已就绪”，再断网重开并播放发音。更换域名或从本地版迁移时，通过“我的”导出并恢复备份。

## 检查与重建

    npm.cmd test
    npm.cmd run check

浏览器测试会自动启动随机端口的独立本地服务，默认运行 Chromium 与 WebKit。先执行 `npm.cmd ci`，再将 `PLAYWRIGHT_BROWSERS_PATH` 设为 `.cache/playwright` 并运行 `npx playwright install chromium webkit`，最后执行 `npm.cmd run test:browser`。截图和结果写入 `test-results/`，浏览器测试不会读取日常浏览器记录。桌面浏览器模拟不能替代真机验收。

Windows x64 离线包：在 Windows x64 下执行 `npm.cmd run build:portable`，输出到项目旁的“知序日语-Windows离线使用包-v1.1.2”；执行 `npm.cmd run test:portable` 可验证启动、无外部请求和按需音频加载。双击包内“启动知序日语.cmd”，地址保持 http://localhost:4175 ，原地址的记录需先导出再导入。

完整的 HTTPS 部署、安全头、Docker、更新回滚、持续集成与真机验收步骤见 [部署与发布手册](docs/DEPLOYMENT.md)。

词库、音频及离线清单重建步骤见 tools/jlpt/README.md。旧 tools/content 与 tools/lexicon/enrich.mjs 属于原四六级流程，不应覆盖当前 JLPT 输出。

## 来源与许可

JLPT 分级：Jonathan Waller / stephenmk，CC BY-SA 4.0 衍生资料。中文释义与例句：Jitendex 社区中文本地化、JMdict、Tatoeba 及项目校订；保留逐词来源、许可和模型翻译说明。数据使用 CC BY-SA 4.0，Tatoeba 日文例句保留 CC BY 2.0 FR。

离线发音由 Open JTalk / Mei 预生成，Mei 属于名古屋工业大学 MMDAgent Project Team，CC BY 3.0。音频目录保留署名。应用自编代码 MIT；数据和声音分别遵守各自许可。

完整来源见 dist/data/attribution.json、dist/data/licenses/ 和 dist/audio/NOTICE.txt。
