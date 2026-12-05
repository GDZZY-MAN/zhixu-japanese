<p align="center">
  <img src="dist/icons/icon-192.png" width="88" height="88" alt="知序日语图标">
</p>

<h1 align="center">知序日语</h1>

<p align="center">按等级学词，用复习巩固，让日语学习成为日常。</p>
<p align="center">JLPT N5～N1 · 7,104 个词条 · 间隔复习 · 离线学习</p>

<p align="center">
  <a href="https://8.148.214.232/">在线使用</a> ·
  <a href="#开始学习">使用指南</a> ·
  <a href="#本地运行">本地运行</a> ·
  <a href="docs/DEPLOYMENT.md">部署文档</a> ·
  <a href="https://github.com/GDZZY-MAN/zhixu-japanese/issues">问题反馈</a>
</p>

知序日语是一款面向中文学习者的日语背词应用。围绕“学新词、复习、专项练习”安排每天的学习，提供中文释义、假名、双语例句与单词发音。

打开浏览器即可使用，无需注册也能学习。登录后可在手机与电脑之间同步进度、收藏、易错词和设置；也可以安装到手机主屏幕，下载词库与发音后离线学习，联网后继续同步。

## 功能亮点

- **按等级学习**：自由选择 JLPT N5～N1，切换等级时，同一单词共享学习进度。
- **每日计划与间隔复习**：每天设置 5～100 个新词，优先复习到期词汇；根据“忘记了 / 有点模糊 / 记住了”的反馈安排下次复习，支持继续未完成的学习。
- **完整词卡**：查看汉字、假名、词性、中文释义和日中双语例句，播放预生成的单词 MP3；可调整假名显示与揭晓后自动发音。
- **四种专项练习**：词义识记、汉字读音、读音选词、听音辨词；答错的词按词义、读音、听音分类，方便集中练习。
- **词库检索与收藏**：通过日语或中文查词，收藏需要反复记忆的单词，查看累计已学、待复习与连续学习天数。
- **按需离线**：五个等级分别下载，支持下载进度、暂停续传、SHA-256 校验与损坏修复。
- **账号同步与本机保存**：可选注册登录，多设备合并进度、收藏、易错词和设置；离线先保存到本机，联网后补传，游客与各账号分别保存。
- **备份与恢复**：通过 JSON 导出、恢复学习记录；保存失败时保留当前词卡并提示处理。

## 开始学习

1. 打开 **[知序日语在线版](https://8.148.214.232/)**。
2. 选择目标等级，首次使用默认为 N5；在“我的”中设置每天的新词数量。
3. 从“今日学习”进入词卡，回想词义后揭晓答案，查看例句、听发音，再按实际记忆情况评分。
4. 完成当天计划后，进入“专项练习”巩固词义、读音与听音，或集中练习易错词。

### 安装到手机，离线使用

1. 用手机浏览器打开在线版：iPhone 使用 **Safari**，安卓建议使用 **Chrome**。
2. 在浏览器菜单中选择“添加到主屏幕”或“安装应用”；iPhone 通过“分享”菜单添加。
3. 从桌面的“知序日语”图标重新打开，选择目标等级，点击“准备离线学习”。
4. 等待显示 **“离线已就绪”** 后，即可断网学习和播放该等级的单词发音。

首次下载和检查更新需要联网。每台设备分别准备离线内容；切换到尚未下载的等级时，也需要下载对应的离线包。

### 备份与换机

在“我的 → 导出备份”保存 JSON 文件，再到新设备或新浏览器中选择“导入恢复”。恢复前会显示备份信息，确认后替换当前设备的记录。

游客记录保存在当前浏览器的 IndexedDB 中；登录后会同步到账号服务器。**清理网站数据前，请确认账号已同步，并导出备份。** 游客换设备、浏览器或网站地址时，通过备份迁移。

## 词库与分级

当前收录 **7,104 个独立词条**，均包含中文释义与日中双语例句。

| 等级 | 本级词数 |
| --- | ---: |
| N5 | 670 |
| N4 | 634 |
| N3 | 1,695 |
| N2 | 1,693 |
| N1 | 2,800 |

各级展示本级词汇。社区资料可能将同一词条归入多个等级，因此各级词数相加大于去重总量；重复收录的单词共用进度。

分级参考 Jonathan Waller / stephenmk 社区资料，按 JMdict ID 与假名匹配中文内容。JLPT 官方不公布固定词汇考纲，以上分级用于安排学习，不代表官方必考清单。参考资料中有 745 个组合因缺少匹配的中文释义或双语例句暂未纳入，详见[词库覆盖报告](tools/jlpt/coverage.json)。

## 本地运行

需要 **Node.js 22.15 或更新版本**。应用没有运行时 npm 依赖，仓库已包含词库、音频和静态页面，无需先重建词库。

```sh
git clone https://github.com/GDZZY-MAN/zhixu-japanese.git
cd zhixu-japanese
npm start
```

启动后访问 **[http://localhost:4173](http://localhost:4173)**。服务默认仅监听本机，请通过服务访问页面。

Windows PowerShell 中可使用 `npm.cmd start`。参与开发或运行浏览器测试时，先执行 `npm ci` 安装锁定版本的开发依赖。可通过 `KOTOBA_HOST`、`KOTOBA_PORT` 调整监听地址和端口。

### Windows 离线使用包

在 Windows x64 环境中运行：

```sh
npm run build:portable
npm run test:portable
```

生成的使用包位于项目旁的 `知序日语-Windows离线使用包-v<版本号>` 文件夹，包含 Node.js 运行时、词库与发音。完整解压后，双击 `启动知序日语.cmd`，即可在本机浏览器中使用，使用者无需另装 Node.js。

使用包的固定地址为 [http://localhost:4175](http://localhost:4175)。从在线版或开发地址迁移时，先导出、再导入备份。

## 开发与部署

线上已启用可选账号与同步服务。本地运行 `npm run preview:accounts` 后访问 `http://localhost:4180/#mine`；生产服务使用独立的 Node.js 进程和 SQLite，具体操作见[账号与同步说明](docs/ACCOUNTS-PREVIEW.md)。`npm start` 和静态托管模式仍可使用游客记录与 JSON 备份。

项目采用 **原生 JavaScript ES Modules、HTML、CSS、Service Worker 与 IndexedDB**，以静态文件提供学习功能；Node.js 用于本地服务、构建与检查，Playwright 用于浏览器测试。

```text
dist/                   应用页面与可部署的静态文件
  lib/                  词卡、练习、复习调度与存储模块
  data/                 词库、离线包清单与来源许可
  audio/                预生成的单词 MP3 与音源说明
  icons/                应用图标
test/                   自动化测试
tools/                  本地服务、构建与校验工具
  jlpt/                 当前 JLPT 词库构建流程
  audio/                发音生成与校验工具
docs/DEPLOYMENT.md      部署、更新、回滚与真机验收
ops/                    Nginx 与 HTTPS 运维配置示例
```

### 常用命令

| 命令 | 用途 |
| --- | --- |
| `npm start` | 启动本地静态服务 |
| `npm test` | 运行自动化测试 |
| `npm run check` | 检查脚本语法、词库、离线包哈希与发布元数据 |
| `npm run build` | 重新生成离线资源清单与应用版本，并执行检查 |
| `npm run test:browser` | 运行 Chromium 与 WebKit 浏览器测试 |
| `npm run build:portable` | 构建 Windows x64 离线使用包 |
| `npm run test:portable` | 检查使用包启动、外部请求与音频加载 |

浏览器测试首次运行前，在 Windows PowerShell 中执行：

```powershell
npm.cmd ci
$env:PLAYWRIGHT_BROWSERS_PATH = ".cache/playwright"
npx.cmd playwright install chromium webkit
npm.cmd run test:browser
```

测试会启动独立的随机端口服务，结果写入 `test-results/`。手机安装、离线冷启动与音频播放仍需真机验收。

### 发布到静态站点

1. 修改页面、脚本或词库后，执行 `npm run build`，再运行 `npm test` 和 `npm run test:browser`。
2. 将 **`dist/` 内的全部文件** 作为同一版本发布到 HTTPS 静态站点，保留各目录的相对位置；子目录托管时，入口地址以 `/` 结尾。
3. 使用允许重新验证的缓存策略，如 `Cache-Control: no-cache`；正确提供 JavaScript 和 MP3 的 MIME 类型，并支持音频字节范围请求。

手机安装与完整离线能力需要 HTTPS；本机 `localhost` 是开发例外。详细配置、Docker 部署、更新回滚与验收步骤见[部署与发布手册](docs/DEPLOYMENT.md)。

重建数据请参考 [JLPT 词库说明](tools/jlpt/README.md)与[音频工具说明](tools/audio/README.md)。`tools/content/` 和 `tools/lexicon/enrich.mjs` 属于历史四六级流程，不应用于覆盖当前 JLPT 词库。

## 常见问题

**记录会在手机和电脑之间自动同步吗？** 在同一网站登录同一账号后会自动同步。游客记录仅保存在当前设备，可在登录时明确选择带入账号，或使用 JSON 备份迁移。

**忘记密码怎么办？** 当前暂不提供密码找回，请妥善保管密码并定期导出学习备份。

**离线后可以听发音吗？** 可以。所选等级显示“离线已就绪”后，词库和单词 MP3 均已缓存到本机。音频是构建时预生成的合成语音，学习时无需在线语音服务。

**如何更新已安装的应用？** 联网打开应用，在“我的 → 检查更新”中检查，并等待所选等级的离线包准备完成。

**旧版本备份还能使用吗？** 支持导入历史四六级版本的备份，保留进度与收藏，目标等级重置为 N5。仍在当前词库中的词条按原 ID 关联，其余旧记录保留在备份中。

发现词义、例句、读音或应用问题，可以[提交 Issue](https://github.com/GDZZY-MAN/zhixu-japanese/issues)。请附上词条或操作步骤、设备与浏览器信息，方便核对。

## 数据来源与许可

- **应用代码**：采用 [MIT License](LICENSE)。
- **JLPT 分级**：来自 [Jonathan Waller / stephenmk 社区词表](https://github.com/stephenmk/yomitan-jlpt-vocab)，采用 CC BY-SA 4.0。
- **中文释义与译文**：主要来自 [Jitendex 简体中文社区版](https://github.com/greyindex/jitendex-yomitan-zh)、[JMdict](https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project)及项目校订，衍生词库采用 CC BY-SA 4.0。内容含机器辅助翻译，并非逐条人工核验。
- **日文例句**：开放例句主要来自 [Tatoeba](https://tatoeba.org/)，保留句子来源与 CC BY 2.0 FR 许可；项目补充例句随衍生词库提供。
- **单词发音**：由本地语音工具预生成，音源、模型和对应许可随音频保留，详见[音频来源说明](dist/audio/NOTICE.txt)。合成发音供学习参考。

再分发时，请分别遵守代码、词库与声音资源的许可，并保留署名。完整信息见[来源清单](dist/data/attribution.json)、[数据许可目录](dist/data/licenses/)与[音频来源说明](dist/audio/NOTICE.txt)。
