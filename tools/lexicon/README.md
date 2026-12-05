# CJT 中文释义与双语例句构建

从项目根目录执行：

```powershell
node tools/lexicon/download.mjs
node tools/lexicon/enrich.mjs
node --test tools/lexicon/extract.test.mjs tools/lexicon/data.test.mjs
```

下载只发生在开发阶段，浏览器运行时不会访问上游词典或翻译服务。
输入官方词表为 `dist/data/words-source.json`，由 `tools/content/` 的独立流程生成。
下载的数据放在 `lexicon-source/`，不需要放入部署包或源码仓库；部署只需要生成的 `dist/data/`。

## 固定来源与许可

- Jitendex 日中辞典社区版 `v2026.08.11-zh.4`，上游 Jitendex 2026-08-11，中文复校版发布于 2026-09-27。
- 36,703,585 字节 ZIP 的 SHA-256 为 `9872fc32d05e3f7ea9b5b70a253610e49d99b6eef7db519b96faad1bbec2b678`，构建前必须通过校验。
- Jitendex © Stephen Kraus 2023–2026，中文本地化 greyindex，数据采用 CC BY-SA 4.0；包含 EDRDG 的 JMdict。
- 日本语例句来自 Tatoeba，CC BY 2.0 FR；每句保留句子 ID 与原链接。中文译文由上述社区本地化提供。
- `overrides-root.json`、`overrides.json` 与 `editorial-examples.tsv` 是本项目补充、编写或校订，随衍生词库采用 CC BY-SA 4.0。单词的 `editorial`、`lexicalSource`、`example.source` 明确区分项目编写和上游内容。
- 必须随部署保留 `dist/data/attribution.json` 与 `dist/data/licenses/` 中完整署名、NOTICE 和上游 index。

上游中文本地化经过模型翻译和复校，并非全部由人工逐条核验。本项目进行了结构、来源、读音／写法匹配检查，并校订了常见同音词与常用义。覆盖率表示内容字段齐全，不表示已测得语义准确率。

## 匹配与内容规则

1. 含汉字的官方词条必须匹配写法与读音，同音不同字不合并。官方允许的异写由 source 的 variants 显式提供。
2. 仅假名的官方词条可以按读音解析到 JMdict 的规范写法；优先常用分数、通常用假名的词条。对あら／いい／あのう／ね／ほら等歧义另外做了项目校订。
3. 不混合不同 JMdict ID 的释义。优先选择普通、简短的同义项例句，并将例句涉及的义项纳入释义。部分常见的一般义也保留，不默认加入后列的专业或古语义。
4. 去除注音的 `rt` 节点，保留真正的日文句子；去除已失去上下文的数字脚注。所有输出都是纯文本。
5. 补充例句必须自然、含具体使用语境，不用“查这个词的意思”等占位句。动词按语法正常活用，不要求机械出现辞书形字符串。
6. 上游公开待核清单会与实际选用字段比对；匹配到的备注保存在 `reviewNotes` 和构建审计中。对主／近代／管，项目只采用已核对的常见义，不复制待核的专业角色、年代分期或机械术语。

## 输出与检查

- `dist/data/words.json`：供页面使用的完整词条数组。
- `dist/data/attribution.json`：版本、覆盖率、署名、许可证和内容边界。
- `dist/data/lexicon-attribution.json`：同一份词典元数据，保留为明确的数据子系统入口。
- `dist/data/licenses/`：上游完整许可证、NOTICE、index。
- `tools/lexicon/reports/coverage.json`：定义／例句缺口，完整构建要求两个缺口均为零。
- `tools/lexicon/reports/upstream-review.json`：实际选用字段命中的上游待核信息。

测试包括：全量词表与稳定 ID 覆盖、每词中文释义／日中例句／来源齐全、同音异义独立、假名歧义回归、注音与脚注去除、例句义项一致、完整上游许可证保留。
