# mall 固定评测与后续迭代

目前只用这个项目判断改动是否值得保留。复用同一套问题会让结果逐渐依赖这套评测集，因此后续称为回归，不据此声称在新产品上也会提升。生产代码不得使用题号、问题、参照、评分、仓库名称、领域词表或样本专用规则。

## 同库对照 MCP 检索

[第 12 轮](runs/mall-12/README.md)对固定入库的完整题逐一核对。先用上版实际返回检查入库支持票引用的原句，再调整通用检索。全部检索逻辑在真实模型判读前冻结。真实模型重评全部 160 题的新版 MCP 材料，其他阶段保留原票。每题只传原有检索词和本次检索得到的 ID。参考答案、诊断、票据均留在实验目录。

- 这次是补充验证。原批次第一票有 20 题在三次修复后仍未返回题序，原流程未取得全量成绩。仅对该批次的第一票按原序每 5 题一组补评，保留其他有效票和全部回执，查看[补评登记](runs/mall-12/supplement.json)和[分组结果](runs/mall-12/sensitivity.json)。
- `pnpm bench mall-recall` 离线重放对照组、原稿、入库、两版 MCP 的逐事实判读。加 `--json` 输出指标。加 `--export=新目录` 可导出逐题、逐事实、变化和 Token 表。
- `--full` 还需要本地 `out/comparison/` 下的 `mall-08/detail.json`、`mall-09/papers.json`、`mall-11/papers.json`、`mall-12/paper.json` 和 `mall-12/previews/builds/`。两版检索均在同一入库快照的临时副本上运行，核验每题调用数、字符和字节、匿名正文及模型提示指纹。与 `--export=新目录` 合用还可导出原句对照和含原文的交互报告。复算不调用模型，不切换用户库版本。
- 全题覆盖和深度分别用 160 题、80 道深度题等权平均。整题保留率以入库已全部命中的题为分母，只计同一题在检索后仍然全部命中。整句位置仅用于诊断。新旧 MCP 均最多 13 次调用，整轮结构化回复和匿名评审材料上限分别为上版的 103% 和 105%。

## 旧引用、重新绑定与知识保留

`pnpm bench mall-lineage` 复算[第 11 轮结果](runs/mall-11/README.md)。延续下节的评审规则。共用同一份原稿和前 24 次相同转换调用，按完整生产计费并另列新增用量。归属材料只有原句、解析后位置和陈述完全相同时才沿用上版判定，变化材料重新双评。新版入库全文与 MCP 均按全部题目独立评审。

- 默认只使用仓库内的回执与摘要。加 `--json` 可导出判读和指标，`--export=新目录` 可导出 CSV。
- `--full` 使用下列历史版本的本地归档和 `out/comparison/mall-11/{papers,production,ownership-papers}.json`，临时构建两版预览并重新读取本版 MCP，不切换当前发布版本。加 `--export=新目录` 可生成带原文的本地交互报告。

## 同稿入库与归属评审

使用 `pnpm bench mall-ownership` 复算[同稿入库对照](runs/mall-10/README.md)。复用上一轮原稿和最初十批转换回复，生产只改变结构转换。沿用原有 160 题、531 项事实、检索词、调用上限、读出和逐事实双评。独立的[归属盲评](lib/ownership-panel.ts)只看原句、实际挂载位置及入库陈述，混排两版，相同材料只评一次，分歧再裁决。未决不给分。逐条陈述的分母会随产出变化，同时报告两版相同的 246 个可用原稿行。归属结果不参与生产或八维评分。

- `--json` 导出指标、用量及归属逐票结果。`--export=新目录` 另存逐题、逐事实、原句、归属、用量 CSV。
- `--full` 需要下节的三仓与本地归档，另需 `out/comparison/mall-10/{papers,production,ownership-papers}.json`。复核回执与提示，重建两版预览并通过 MCP 再次读取本版。加 `--export=新目录` 可生成带逐项原文的离线报告，请仅在授权环境读取。
- 默认复算仅使用封存票、材料摘要、编号和长度，无需源码和模型。该路径可以检查组卷和分数，无法核验原文或实际查询。旧版 MCP 可用下节命令重建。

## 上一轮逐事实评审

上一轮入口为 `pnpm bench mall-atomic`。用 `--json` 导出指标与用量。加 `--full` 需要三仓固定检出、上版的 `out/comparison/mall-08/detail.json` 和本版的 `out/comparison/mall-09/{papers,production}.json`，会用已有模型回执从源码重建原稿并重放转换和真实 MCP。重建使用临时目录，不调用模型。缺少完整材料时，默认入口只重放判读回执、可引用行号、同题比较和计量。

以[校准分支](runs/mall-08-atomic/PROTOCOL.md)为准。保留问题与源码范围、题内原子事实、题目等权平均、乱序种子、分批方式、双评和争议再评。复用未变化材料的回执。新版原稿与三份参照及上版原稿对照，入库与 MCP 分别对比各自紧邻上版。比较时单列产品行为，另列协作契约和环境依赖。整题留存以全部事实均命中为准。完整记录见[原稿实验报告](runs/mall-09/README.md)。

## 每轮必报

| 比较 | 材料 | 读数 |
| --- | --- | --- |
| 相对通用 Agent、CodeWiki、codebase-reverse | 对照组最后交付的匿名全文，分别对比本项目原稿和实际入库陈述全文 | 八维广度、深度、完整题数、同题新增与退化、净差和百分点 |
| 相对本项目紧邻上版 | 原稿对原稿、入库对入库、MCP 对 MCP | 同样的逐题差异，另报两版入库共同完整题上的检索差异 |
| 本版本的传递损失 | 原稿、入库和真实 MCP 可见内容 | 按题号交集计算各环节保留，反向新命中单列 |
| 成本及可信度 | 提取和转换 Token、评审用量、实际查询次数、匿名材料长度及分歧 | 计量复用的上游成本，区分本轮新增费用。产品事实准确性另行回源抽核 |

下方历史协议对应 `pnpm bench mall`，独立于逐事实评审。[原版本索引](runs/mall-series.json)固定[对照组及判分协议](runs/mall-06/anchor.json)和紧邻版本。每题只认 H 完整，P 部分、M 未述、X 冲突都不得分。每维 10 道广度、10 道深度，共 160 题。总分每增加一题相当于 0.625 个百分点，单维一题为 5 个百分点。完整命中率与入库保留率、检索保留率有不同分母。入库保留率的分母是原稿完整题数。检索保留率的分母是入库完整题数，分子是其中 MCP 也答全的题数，目标为 85%。入库未答全而 MCP 答全的题另列。按整数题数向上取整判断达标，分母为零时不判定。

三份对照来自 mall-02 同一宿主上的公开方法复现。通用 Agent 是 Codex CLI 承载的规划、三批写作、复查工作流。另两份按原项目公开实践适配，不能外推到它们的原装服务。mall-06 沿用 mall-05 的评审器统一重判了这三份原稿并锁定逐题结果。旧报告只作为历史记录。没有原生 MCP 的组不编造 MCP 成绩。

## 固定项和执行边界

- 复用 [项目配置](runs/mall-03/project.json)的三次提交、551 个输入文件和脱敏后正文摘要。固定[问题与检索词](runs/mall-03/items.json)，模型为 `gpt-5.6-luna`，强度为 `medium`。作者、转换器均看不到评测材料。若只改检索，直接使用上版预览目录。
- [固定读法](lib/delivery.ts)在一次性工作区发布指定构建，使用真实 stdio MCP。每题只带预封存的词，两次搜索各最多 6 条结果，独立陈述按相同分页规则另计。最多展开 3 条目录记录、4 条明细，再从首条读关联、条件、规则、接口。每题最多 13 次工具调用，另有整次运行共用的选版和浏览操作。阅读不查询裁决依据。
- [双次判读](lib/delivery-panel.ts)使用同样的匿名化、题目乱序、判定规则和分歧裁决。段落中的直接关系可合用。MCP 只允许引用本题可见内容。格式失败仅重发缺失项。已经冻结的相同材料复用原票。评审输出、外部文档和题目仅用于评测，不写回 Wiki。
- [定位诊断](lib/access.ts)先取候选再对照完整判读的引用，至少一份 H 判读的所有引用都找到才计入。统一文本检索同用正文，最多 12 行、1,600 字符。实际 MCP 首屏定位只认两次搜索中的主记录 ID。命中父功能不替代命中动作。按字符限额读回复时只保留连续完整行。这些检查只解释损失，不代替原文判分。
- [联合召回审计](lib/reader-audit.ts)在读取完成后另算两次搜索中显式带回的操作 ID、关系端点和相邻记录 ID，核对摘录和关联依据。读取顺序、题号与判分不参与候选生成。引用定位和实际答全分开统计，两版都保留只看主记录 ID 的原指标。
- 仅改摘要与相邻摘录时，[正文核对](lib/content-audit.ts)要求两版逐题的请求、主记录顺序、状态、翻页提示和搜索后的可读内容相同。对每份入库完整判读，检查其引用的操作结果、规则效果或其他陈述是否出现在匿名材料的单个字符串字段中。至少一份完整判读的所有引用均能取回才算原文齐全。此项用于诊断，最终保留率仍按入库与 MCP 同题均获 H 计算。
- 自 mall-07 起，检索优化还要同时核查两项总量。对逐题的真实 MCP 结构化回复各序列化一次，含元数据和阅读链接，不重复计算协议文本镜像，不计共用选版和浏览。匿名评审材料也独立序列化一次。均使用 JS 字符串长度，另报完整回复 UTF-8 字节数、单题中位数、P95、最大值和实际调用数。两项总长度均以上版为上限，不能用截短评审材料代替减少实际返回量。

## 运行与添加一轮

```sh
pnpm bench mall
pnpm bench mall --json
pnpm bench mall path/to/candidate.json
```

无参数时只读本地分数和指纹，不需要模型和产品仓库。第三条命令检查候选，强制其父版本为系列末项，不修改系列。新增一轮时，从索引读取固定 anchor 与最后的 edition，调用 [evaluateRound](lib/round.ts)，传入同一快照配置、题目路径、预览目录、构建 ID、模型元信息和实际费用。仅在复用原稿时省略 `lines`。回调 `review(stage, job, message)` 必须使用同一隔离宿主和 [policy](lib/runner.ts)，保存调用回执。函数核验输入，实际运行 MCP，只对变过的材料发起判读，返回候选版本、原始读取结果和配对报告。

先核查 `report`、回执及逐题退化，再将 `edition` 单独存到 `runs/<轮次>/edition.json`。在索引的 `editions` 末尾追加相对路径与 [sha](lib/core.ts) 对解析后 JSON 计算的摘要，复跑第一条命令。保留历史文件。模型、题集、判分规则或阅读预算改变时，重新校准各对照组，不能沿用旧分差。

## 本轮离线复核

完整重放还需要同版本的本地三仓、上版预览、原稿评分和本轮脱敏回执。命令不发起模型请求，不操作用户的发布指针。

```sh
node --experimental-strip-types experiments/knowledge-bench/scripts/replay-access.ts \
  experiments/knowledge-bench/runs/mall-03/project.json \
  out/comparison/mall-05 out/comparison/mall-06/recording.json

node --experimental-strip-types experiments/knowledge-bench/scripts/replay-joint.ts \
  experiments/knowledge-bench/runs/mall-03/project.json \
  out/comparison/mall-05/product out/comparison/mall-07/recording.json

node --experimental-strip-types experiments/knowledge-bench/scripts/replay-joint.ts \
  experiments/knowledge-bench/runs/mall-03/project.json \
  out/comparison/mall-05/product out/comparison/mall-08/recording.json
```

两次联合召回回放分别使用 mall-06 与 mall-07、mall-07 与 mall-08 的读取实现。第二次还核验两版支持原文和调用路径。

[本轮报告](runs/mall-08/README.md) · [逐题对照](runs/mall-08/facts.csv) · [上版报告](runs/mall-07/README.md) · [历史入库回放](runs/mall-05/README.md)
