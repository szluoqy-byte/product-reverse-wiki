# 产品知识逆向对照实验

**生产算法基线**　新建模型解析任务采用 [K 组 index.v17.bridge](../../docs/31-lightweight-production.md)。保留 [v9 历史基线](SOURCE-BLIND.md#v9-原稿基线)及 [v13 对照](../../docs/28-evidence-first.md)。独立源码盲评记录原稿覆盖率、深度、可核实率和跨计划稳定性。

**入库与 MCP 回归基准**　固定使用 [mall 三仓](MALL.md)。运行 `pnpm bench mall-recall` 离线复算[同一份入库知识的两版 MCP 检索对照](runs/mall-12/README.md)，核对 531 项业务事实、整题保留率、返回量和 Token 用量。历史结果包括[入库重绑](runs/mall-11/README.md)、[知识归属](runs/mall-10/README.md)、[原稿提取](runs/mall-09/README.md)和[旧版评分](runs/mall-08/README.md)。

[新版四组成绩及同首稿消融](runs/microblog-05/README.md) · [解读](runs/microblog-05/discussion.md) · [协议](PAIRED.md) · [校准](runs/microblog-05/calibration.md) · [离线报告](../../out/comparison/microblog-05/report.html) · [结果包与三份 Wiki 预览](../../out/comparison/microblog-05/microblog-05-results.zip) · [轻量提取使用说明](../../docs/23-lightweight-knowledge.md)

[独立源码题库与原稿盲评](SOURCE-BLIND.md)支持双版本、多组配对、反向抽查和离线复算。

本页以下内容描述最初的四组和全量语义提交流程。复测沿用源码和评委协议，新增轻量入口与同首稿对照，见新版协议。

[第一阶段的实测与八维明细](runs/microblog-02/README.md) ｜ [结果解读](runs/microblog-02/discussion.md) ｜ [参照回源](runs/microblog-02/spot-checks.md) ｜ [准确性分歧复核](runs/microblog-02/accuracy-checks.md) ｜ [构建诊断](runs/microblog-02/delivery.md) ｜ [离线逐题复核](../../out/comparison/microblog-02/report.html) ｜ [前置选型](../../docs/21-comparison-feasibility.md)

本目录把产品、提取工作流、评审和报告分开。评的是测试人员或测试 Agent 在开展新增需求测试设计前，能从一份静态代码快照了解多少**现有产品事实**。未引入历史用例、新需求、指定流程、运行环境或已生成 Wiki。没有衡量测试设计能力、白盒覆盖、单元测试、安全或 DFX 测试。

本次交付可直接打开 [离线结果包](../../out/comparison/microblog-02/microblog-02-results.zip)。另有供独立复核的[覆盖与深度空表](../../out/comparison/microblog-02/microblog-02-blind-coverage.zip)和[准确性空表](../../out/comparison/microblog-02/microblog-02-blind-accuracy.zip)。后两者不含已判分数。

## 1　比较的单位

一次运行使用同一模型、推理强度、宿主、生产源码全文、八类阅读问题、计划与自查机会及总上限。每个调用在独立临时目录和新会话中完成，不开放外部工具。工作流指令、上轮产物、推理和复查都计量。只执行本仓库的受控代码，不执行被分析产品或下载项目的程序。方法可以决定各批任务和文档表达，全部看到同一份编号源码。

| 工作流 | 输入与处理 | 边界 |
| --- | --- | --- |
| 通用 CodeAgent | 基本任务说明，自主规划、写作和自查 | 同一真实模型直接读完整源码，仍然拥有三批分工与修订机会 |
| [codebase-reverse](https://github.com/sharptoolbox/codebase-reverse/tree/2fc2a71d2d9a477a13b694849b7c4f70e3758636) | 固定版本的 reverse-new 全量模式 B 和相关规范 | 文本文件路径与文档内容，未执行其宿主脚本 |
| [ekuttan/codewiki](https://github.com/ekuttan/codewiki/tree/be3a4875d72e28d59c05f460f4f5228842433318) | 固定版本 Skill、模板和 code-first fallback | 禁用访谈、联网、Git 写入与发布 |
| 本项目 | 自主发现计划、三批语义输入、领域连接、原生校验、诊断和修订 | 仅在结构合法时运行后续分析，校验通过才可构建预览。记录实际执行到的步骤，候选与可发布 Wiki 分列 |

这是**同宿主工作流**比较。纯文本组在每次提交时检查引文范围，语义组还须满足自己的约束。输出是否便于阅读、证据是否可追溯和能否构建属于不同问题。原版运行器、自带多 Agent、原生脚本与宿主集成能力不在这一轮测量范围。各组固定版本、使用的具体文件及阶段见 [methods.json](methods.json)。

## 2　复核现有结果

公开仓库可直接查看[评分摘要](runs/microblog-02/results.json)和[逐题对照](runs/microblog-02/facts.csv)。完整执行 `verify` 或 `replay` 需要本地保留的 `runs/microblog-01/calls/` 和 `runs/microblog-02/calls/`。这些目录含私有会话标识，已由 Git 忽略，`setup` 只准备公开源码和工作流。

以下命令均在项目根目录运行。配置文件参数按 `experiments/knowledge-bench/` 解析。首次准备通过 Git 按完整提交号提取只读缓存。已有缓存时跳过 setup。查看离线 HTML 和 CSV 不需要工具、账号或模型。重放和校验使用 Node.js 22.12+、Git 和本仓库依赖，本次环境为 Node.js 24.24.0。

```sh
pnpm install --frozen-lockfile
pnpm bench setup microblog
pnpm test:bench
pnpm bench verify microblog-02
pnpm bench status microblog-02
pnpm bench replay microblog-02
```

- `verify` 在本地重建第一轮及校准轮的对应关系，复核快照、工作流版本、参照修改、原始正文、审阅差异、真实会话计量与成绩。缓存可用时会对照请求摘要与 CLI 事件日志中的会话、实际用量、原始回复，并统计作者输入逐字包含完整共同参照的次数。原句重合可能由源码本身导致，零次也无法证明语义独立。只读快照和记录即可重算分数。
- `replay` 从原始评委响应重走匿名化、分层抽取、双评、裁决和原引文评判。不存在的调用会触发错误，不会静默调用模型。新一轮真实模型结果不保证逐字相同。
- `report` 仅刷新派生读物、CSV、JSON 与离线报告。参照、正文、原始响应和判读文件只写一次。保留首轮 `microblog-01`，它是本次重放所需的共享检查点。
- 摘要和时间顺序检查用于发现误改和数据串线，没有外部签名或独立时间戳服务。对外研究需另行归档原始记录与版本，并在实验前提交协议摘要。

旧实验的 [实现与指南存档](versions/v1.1/README.md) 只作为核验材料。复核已有结论用 `pnpm verify:bench`。需要在副本里重新生成派生文件时运行 `pnpm bench report microblog-02`，此命令会更新报告和发布清单。

归档后的数值还能用第二套实现独立重算，无需 Node.js、Git、模型或已下载的仓库。[独立复核脚本](scripts/check_results.py)只依赖 Python 3.9+ 标准库。它校验 SHA-256 清单、抽样、双评与裁决、引用集合、八维分母、按题配对和计量。也可传入 `audit.json` 跳过打包检查。两套程序一致只能确认记录与聚合的一致性，不能证明评委对事实判断正确。

```sh
python3 experiments/knowledge-bench/scripts/check_results.py out/comparison/microblog-02/microblog-02-results.zip
```

## 3　新实验

`reference`、`extract`、`judge` 会请求真实模型。可选的 scope 也会发起两个独立的范围复核请求。请使用已获准处理目标生产代码的服务及其合规缓存。本实现通过已配置的 Codex CLI 投递文本，请求内容会发往配置的模型服务。被测仓库私有时先核实服务与代码边界。固定 CLI 版本、账号授权和模型可用性是复跑新实验的前提。作者会话不能使用本仓库的图形界面、脚本、外部资料或互相追问。

```sh
pnpm bench setup microblog
pnpm bench check microblog methods.json protocol-compact.json
pnpm bench init next-run microblog methods.json protocol-compact.json
pnpm bench reference next-run
pnpm bench extract next-run
pnpm bench judge next-run
pnpm bench report next-run
pnpm bench verify next-run
```

1. **选择产品**　在 `cases/` 放入与 [microblog.json](cases/microblog.json) 同结构的配置，写清仓库、40 位提交号、每仓独立缓存路径及 include 生产目录。支持多仓。`setup` 只读取固定公开 Git 提交。已有授权本地仓可先放好快照再直接 `check`。源码包由通用 source 适配器生成，不添加产品专用规则。测试、文档、生成目录、二进制等筛选情况记录在 `source.json`。先按语言及产品检查范围，防止遗漏模块。
2. **固定预算**　新实验建议显式使用 [protocol-compact.json](protocol-compact.json)。[protocol.json](protocol.json) 保留首轮校准前的目标值。`check` 离线检查方法标识、固定版本、文件、预算和粗估的基础长度，不产生评审或模型请求。必须保证源码、方法、累计产物和输出能放入同一上下文。本方案只适合可完整读入的规模。大项目应事先登记共同检索预算、分片规则与可见字节，分开发布。
3. **先锁参照**　`init` 把协议、工作流、手册哈希、生产快照和运行参数写入新目录。`reference` 在独立上下文中编制及回源复核共同参照，按维度分两组，再硬校验版本与行号。封存后任何方法都不能用参照查漏，不能按事后获得的高低分挑一次保留。
4. **交付与冻结**　一次计划、三次正文、一次自查。可指定末尾参数如 `extract next-run reverse` 单独恢复某组。相同提示和返回的既有调用按摘要复用。全部交付锁定后才开放判读。计划中的文件尾越界可以仅在内部调度时收窄，保留原始模型输入输出和变更表。正式引文不做此类修补。
5. **判读与重放**　`judge` 依次进行 `classify`、`coverage`、`accuracy`、`focus`、`evidence`，可以传末尾参数停止在相应阶段。再次运行前面阶段会核对原始响应哈希。仅格式错误、无效行号或漏答的题目允许重新发出。常规判读含首次共三次，准确性、局部复核和证据评委连续三次没有有效票时，附文件真实末行再请求至多两次，只处理无效票。全部计量独立列出。[原始封存与附加登记](versions/v1.0/README.md)可核查。双评不同再以打乱的独立问题裁决，不展示其他意见。
6. **成本与停止**　每组毛量按 input + output 计算，缓存输入和推理输出已在内。按每组的调用数、总量和输出量分别约束。模型输出目标为软值，CLI 仅在完成后可精确计量。触及硬上限不可追加重试。若发生可机械核实的额度不足或超额，可用 `pnpm bench limit next-run reverse` 将该组按时间顺序封存到最后一轮完整有效的交付，超额响应整批隔离并保留实际成本，随后再执行 `extract next-run` 汇总冻结。其他失败须公开原因。缺少必要批次不能作为完整交付参赛。
7. **校准规则**　只有首轮确实触顶，未启动评分、且全部组已冻结时，才支持一次 `pnpm bench fork initial calibrated`。新组复用相同参照及四组全部计划，保留原始计量，重新进行所有正文与复查，不复用任何正文或意见。首轮校准仅保留成本与完成度，不从两轮择优。正式研究应直接预注册稳定配置，避免按结果改目标。允许格式修正的额外回合不再看源码。若回合改变正文值或定位，整轮对内容评分排除。


### 限速、附加审计与归档

```sh
pnpm bench status next-run
pnpm bench throttle 2 judge next-run
pnpm bench diagnose next-run
pnpm bench links next-run
pnpm bench review-pack next-run
pnpm bench report next-run
pnpm bench verify next-run
pnpm bench export next-run
python3 experiments/knowledge-bench/scripts/check_results.py out/comparison/next-run/next-run-results.zip
```

- `status` 只看进度与用量。`pnpm bench throttle` 使用进程内队列限制 `judge`、`reference` 或 `scope` 同时运行的 CLI 子进程数，支持 1 到 4 个并发请求。同一次调度默认将本地进程的放行时间至少错开 20 秒，可通过 KB_INTERVAL 设置更长间隔。实际发出网络请求还会受到 CLI 冷启动和内部重试影响。遵守模型服务配额。发生未计量的服务失败后先等待服务恢复，再原样恢复任务。已完成的调用按摘要重放，任务结束后用 `pnpm bench failures next-run` 固定未计量尝试，再做报告。排队耗时包含在各次调用的墙钟时间内。
- `scope` 是可选的两次额外模型调用，独立讨论参照是否只含外部产品知识。新实验应在 `extract` 完成后且 `judge` 启动前调用 `pnpm bench scope next-run` 并预先登记该分析。本轮在匿名归类期间、任何内容评分产生前追加。只有双方都判为对外信息的项目进入附表。
- `diagnose` 需已锁定评分程序。它只在内存副本上检查收窄越界结束行后的错误。`links` 静态核对语义组的计划一致性、引用丢失和类型错误。都不影响正文或分数。`pnpm bench export` 打包离线读物和 SHA-256 清单，不打包会话标识、原始请求或目标源码。
- 评委代码版本在 `assessment-protocol.json` 中锁定。当前评委合计量预算按每个工作流 90 万毛量、8 万输出、30 次调用合并设限，覆盖归类、命中、准确性、单项敏感性和引文，不含预先编制参照及独立范围复核。多任务在途，触及上限会停止评分，仍需按真实计量披露。

### 独立复核与盲评包

`pnpm bench review-pack RUN` 从冻结文本和已经封存的抽样框离线生成两套空白判读材料，重放归类阶段。它不使用已知的判读分数、理由或排名。先跑完 `judge` 再生成即可。`pnpm bench export RUN` 将两套材料分别归档，同时打包揭盲后的主报告。

| 材料 | 实验中怎么用 |
| --- | --- |
| `*-blind-coverage.zip` | 四组匿名全文和每题对应的匿名文档，查等义事实是否齐全。每道题都查每一组，不把各个题目所用的原始引文提供给评审 |
| `*-blind-accuracy.zip` | 混排的待核原文、辅助语境和固定版本的源码文件清单，配合对应代码判定。没有共同题库和原始引文 |
| `independent/organizer-key.json` | 只在本地保存题号到方法和记录的映射。建议在两位独立评审的文件封存后再关联。各盲评包都不包含这个文件 |
| `*-results.zip` | 含方法名称及答案的离线主报告。独立复核完成前不要和盲评包一起提供给评审 |

这是后续人工或异模型交叉验证的可选入口。建议分别安排评审，先固定使用的样本范围、双人判定及争议处理方式，再做判读。填写后的票据另存，复核不覆盖首次结果。即使隐藏标题和方法名，文风及未解析的业务键名仍有可能透露来源。第一阶段只生成并核验了附加空表，没有把这些表当成人工确认的结果。

## 4　加入其他组件与框架

下一轮可以先填写[对照登记表](examples/study-plan.md)，把范围、可用性、等义格式校准和采纳条件写清楚。

同类文本工作流通常只要一个 JSON 描述文件。例如已有 [跨技术栈工作流示例](examples/extra-workflow.json)，已完成版本获取和输入预检，未参加本次真实对照。

```sh
pnpm bench extend methods.json examples/extra-workflow.json roster-five.json
pnpm bench setup microblog roster-five.json
pnpm bench check microblog roster-five.json protocol-compact.json
pnpm bench init five-run microblog roster-five.json protocol-compact.json
```

后续按第 3 节从 `reference five-run` 继续。扩展实际对照时应在新运行中同时重新登记原始基线和新增方法，不向已封存结果追加参赛者。

| 参数 | 用法 |
| --- | --- |
| `key`、`name`、`strategy` | 稳定标识、展示名、执行约定。描述方法，不写产品关键词或具体场景 |
| `adapter` | `text` 交付原生文本、Markdown、表格或流程说明。`semantic` 是当前项目输入与构建路径 |
| `repository`、`commit` | 外部方法固定到 GitHub 仓库和 40 位提交。未设置时读取本项目相对路径 |
| `files` | 每阶段共享的方法文件。方法本身占用的输入计入方案成本 |
| `plan_files`、`write_files`、`review_files` | 相应阶段的补充模板、检索逻辑或方法文档，可省略 |

有三种不同的扩展场景，避免把其中一种的成绩当作另一种。

- **复用方法**　可以把新 Skill、模板、规则清单接入 `text`。需验证标题、专名和来源标签在盲评时已隐藏。若是局部算法，保持其余阶段及底稿一致，只对目标能力及连带损失作比较。
- **原生执行框架**　当前脚本不会运行任意外部程序。若框架必须执行自己的索引、工具、服务或工作线程，应新增隔离的运行适配器，并为各组统一可读源码、模型和计费范围。逐调用提供来源快照、模型、缓存、工具计量、起止时间、提示与原始响应哈希、最终非空陈述单元及原引文映射。计量不全的独立列为可用性观察。保留原生运行与同宿主移植两个分组。
- **结构化交付**　新的序列化格式应先实现无增写的 `projectRows` 投影视图。保留原文编号、上下文、跨文档显式链接和引文。每条可回读到原始输出。禁止在投影时替作者推断对象关系、补全流程、改错或用本项目字段是否存在计分。增加反例测试后冻结代码哈希。实际写作流程适配器在 [adapters.ts](lib/adapters.ts)，全文匿名化在 [blind.ts](lib/blind.ts)，判读在 [panels.ts](lib/panels.ts)。

## 5　量表和数据文件

| 知识需求 | 广度辨识 | 深度辨识 |
| --- | --- | --- |
| 能力与入口 | 独立业务目标、可用渠道 | 入口可见性或同一目标的路径差异 |
| 适用条件与数据来源 | 主体、环境、前置对象、输入 | 组合条件、前态、跨步骤数据来源 |
| 业务对象与状态 | 身份、用途、归属与状态 | 状态迁移、保留条件、对象是否同一 |
| 字段与规则 | 默认、计算、约束 | 边界、例外、冲突、回退和实际生效端 |
| 行为与反馈 | 动作或事件与可见结果 | 时点、可见范围、失败和异步结果 |
| 跨功能关系 | 对其他功能或对象的方向性影响 | 触发、传递、消费与不生效分支 |
| 接口与系统协作 | 调用、接收、传递 | 参数映射、两端效果、受理与完成 |
| 端到端旅程 | 连续操作、真实交接、自然终点 | 同一身份、数据传递、条件出口和异常 |

**命中**　每维各 10 个广度、10 个深度参照，每组 160 题。全文逐题判 H 完整、P 部分、M 缺失、X 矛盾。H / 参照数为严格命中。任意位置的等义事实、跨行显式连接均可得分。不能用未声明的因果或时序拼出完整旅程。评内容时隐藏原引文，不检查专有字段。两位首评不同，独立第三票直接裁决，可能与前两票均不同。

**直接追溯**　合并支持最终 H 的判读所指向的正文行，取这些原文自带引文的并集。越界整段无效，没有有效定位直接为 N。仅按原引文范围单评 S 充分、P 部分、N 不充分。S / 全部参照是可直接追溯命中率。它与 S / H 的分母不同。多人联合定位、整行证据较多会改变证据跨度，报告列出实际行数。

**输出准确性**　不看参照，按主要事实对每条原文独立归类。源单位为一个非空实质段落、表格行或结构化记录。正文按 NFKC 并去空白后精确去重。各维按预设种子的 SHA-256 排序最多抽 8 条，不足用实际分母。核查完整同版源码，双评加分歧裁决。C 全对、P 部分、X 相反、U 不可核。只计 C，U 保留在分母内。八维等权为各维 C/n 均值，缺任一维时报缺测。另列所有样本的 C/总抽样数和按维度去重池大小加权的估计。未按难度配额，未做同义去重。单条多事实更难全对，附同样样本随机落字后的单项复核和长度分组，不改主分。

**校验和局限**　匿名化隐藏方法名称、原位置引文及自身记录键，保留必要事实、标题和显式引用。原文样式仍可能暴露方法。测试设计意图做独立单轮筛查，待人工核实。所有评分来自同模型独立会话，独立性限于上下文。参照不代表全产品事实全集，点之间可能共享代码和业务路径，不把 160 项当作独立实验。不同代码规模、多仓、语言、历史版本和真实测试设计增益需另测。

| 文件 | 含义 |
| --- | --- |
| `runs/<run>/registration.json`、`source.json`、`methods.json`、`protocol.json` | 固定设置、文件号、入口清单、扫描范围和工作流文本摘要 |
| `reference.json`、`gold-seal.json`、`outputs-seal.json` | 先有参照，再冻结各组输出 |
| `calls/` | 按阶段保存原始回复和每次用量，含私有会话标识，仅供本地复核 |
| `artifacts/<key>/` | 最终交付、逐行视图、核查报告和费用。若超额，另附隔离信息 |
| `assessment-protocol.json`、`assessment/`、`assessment-seal.json` | 封存匿名化脚本、抽样框、各票定位、分歧及引证判读 |
| `results.json`、`dimensions.csv`、`facts.csv`、`pairings.csv`、`accuracy.csv`、`usage.csv` | 机器摘要、八维明细、共同题对照、两种口径下各组两两配对、输出抽查、计分轮用量 |
| `out/comparison/<run>/report.html`、`audit.json` | 离线报告及可移植的数据副本，来源链接按固定版本跳到 GitHub |


## 固定原稿的入库验证

[同一份 mall 三仓原稿的配对结果](runs/mall-05/README.md)只改变结构转换。按固定题号计算完整保留、新命中、恢复和退化，分别检查落盘陈述和八类正式记录。前一阶段的 [三段交付](runs/mall-03/README.md) 仍可按原版本回放。

```sh
node --experimental-strip-types experiments/knowledge-bench/scripts/replay-storage.ts \
  experiments/knowledge-bench/runs/mall-03/project.json \
  out/comparison/mall-05/recording.json
```

需要本机有相同 Git 快照和脱敏的模型回复记录。命令只读取原有回复，临时重建两版知识，核对请求、响应、落盘与评审指纹，再通过原 MCP 执行固定查询。查询回复只做兼容性校验，未计入入库保留率。
