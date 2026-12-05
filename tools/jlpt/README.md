# JLPT 分级词库

当前词库使用 Jonathan Waller 社区分级（stephenmk/yomitan-jlpt-vocab 整理版），按 JMdict ID 和读音匹配 Jitendex 中文内容；优先复用已经校订的旧词条、ID 和发音缓存。

本版 7,104 个独立词条：N5 670、N4 634、N3 1,695、N2 1,693、N1 2,800。同词可以被社区资料标入多个等级，因此分级数量相加大于去重总数。各等级展示本级词汇，共享词条进度。

JLPT 不发布固定词汇表。分级为社区推定，不能称作官方完整考纲。参考数据有 7,849 个“词典 ID＋读音”组合，本版暂不收录缺少中文释义或日中双语例句的 745 项，详见 coverage.json。不会用占位例句或凭空猜测的词义补数。

重建（从项目根目录运行）：

```powershell
node tools/jlpt/download.mjs
node tools/jlpt/build.mjs
.\tools\audio\vendor\python\python.exe tools/audio/generate.py --workers 4
node tools/prepare-packs.mjs
npm.cmd test
npm.cmd run check
```

`source-lock.json` 固定来源提交与 SHA-256，`jlpt-source/` 是下载缓存。`legacy-words.json` 保留原词库供重复构建时复用校订，不用于当前页面。应用继续使用既有 IndexedDB 名称，避免丢失本机记录；旧四六级设置迁为 N5，不声称两种考试等级等价。旧进度、收藏和薄弱项全部保留，仍收录的同词直接关联原 ID。

本次仅修改本地应用，没有公开部署。旧版 tools/content 与 tools/lexicon/enrich.mjs 属于原四六级构建流程，不能用来覆盖当前 JLPT 输出；新词库使用本目录构建命令。
