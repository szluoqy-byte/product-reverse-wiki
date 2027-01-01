# Product Reverse Wiki · 面向新增需求测试设计的产品知识库

**v0.10 · 知识格式 v0.3 · 存量产品系统知识**　供测试人员与测试设计 Agent 在 SDV、SIT、SVT 阶段了解已有产品能力。只分析指定版本的多仓代码、随版本管理的配置和接口契约，无需部署被测系统。

**版本边界**　为新增需求设计测试时，固定使用这项变更之前的产品基线 V0。测试设计 Agent 读取新增需求、查询 V0 Wiki，并单独检索历史用例库。需求文本、历史用例和本次开发中的代码都不进入 V0。后续选定 V1 为新的产品基线时，再从 V1 代码构建对应版本的 Wiki，V0 仍可查询。

算法迭代使用 [mall 三仓](experiments/knowledge-bench/MALL.md) 的 160 道题。运行 `pnpm bench mall-recall` 离线复算[同一份入库知识的两版 MCP 检索对照](experiments/knowledge-bench/runs/mall-12/README.md)，核对 531 项业务事实、整题保留率、返回量和 Token 用量。历史结果包括[入库重绑](experiments/knowledge-bench/runs/mall-11/README.md)、[知识归属](experiments/knowledge-bench/runs/mall-10/README.md)、[原稿提取](experiments/knowledge-bench/runs/mall-09/README.md)和[旧版评分](experiments/knowledge-bench/runs/mall-08/README.md)。

**要解决的问题**　拿到一条新需求，测试人员应能迅速看清原有能力、找到可能被牵动的旧行为、复用已有操作流程，把设计精力用在真正变化和容易遗漏的地方。

[短行业务事实、分批编译和定向查漏](docs/23-lightweight-knowledge.md) · [同首稿消融与四组对比协议](experiments/knowledge-bench/PAIRED.md) · [Microblog 四组复测](experiments/knowledge-bench/runs/microblog-05/README.md)

### 默认知识生产引擎

Web 新建全产品模型解析任务默认采用 [K 组单次读码与集中补查](docs/31-lightweight-production.md)（`index.v17.bridge/parallel.v2`）。规划提供业务线索，每组在一次读码中核对操作与反馈、对象与规则、协作与旅程。默认复查一轮，仅对有源码依据的缺口集中补查。复查轮数为零时直接使用首轮原稿。历史任务续跑沿用原版。[知识生产引擎](docs/24-production-engine.md)默认只将终稿构建为待发布草稿。可在任务详情按需生成复查对比。查询仍使用已发布版本。结构转换按稳定的原文编号绑定出处，只补缺失的位置。归属核实后，再从已确认动作和原文证据中整理跨功能影响、接口协作及多步旅程。字段约束、反馈和数据来源按原文片段提取，并核对其所属操作。见 [mall 三仓同稿入库对比](experiments/knowledge-bench/runs/mall-05/README.md) 和 [上一轮提取、入库及 MCP 逐题验证](experiments/knowledge-bench/runs/mall-03/README.md)。

[结构转换](docs/40-k-conversion-ablation.md)按任务与模型连接的较小并发上限执行。正文主映射按组并行。字段与关联核对共享并发额度。关联核对丢失或写错凭据时，仅对受影响的候选重新发证核对一次。未通过核实的关联不会入库。成功结果分别落盘，按原稿顺序归并。[超时恢复](docs/39-k-projection-cost.md)沿用原有重试预算。原文去重和动作目录压缩均未默认启用。

历史任务按原版本继续，静态解析和已发布 Wiki 不受影响。三视角调查增加模型用量。在 `agent-trace-diagnostics` 的三次盲测中，每次全流程平均已知用量约 882 万 Token，实际用量随代码规模和追查次数变化。设置了请求次数上限的任务仍按该上限执行。

### 当前输出边界

Wiki 回答谁在什么条件下能做什么，数据从哪里来、流向哪里，系统实际实现了哪些反馈，哪些环节证据不足。测试人员和测试设计 Agent 自行决定选样、覆盖、用例、断言与优先级。SDV、SIT、SVT 只影响查询顺序。

- [八维 Schema 与查询](docs/05-wiki-schema.md) · [整改记录、验收和旧版处理](docs/17-knowledge-boundary.md) · [新版 Agent 提交说明](.agents/skills/reverse-product-knowledge/references/submission.md)
- 旧流程和手工提交继续支持 `discovery.v3`、`semantic.v2`、`revision.v2`。模型服务和通用静态解析器生成 `product-wiki.v0.3`。旧版提交按原协议回放，读取时有旧版提示。未检查过语义的历史包不自动升级。

安装依赖后，运行以下命令重放 [Petclinic 现有就诊流程的取证样例](examples/petclinic/system-knowledge.json)。首次缺少固定提交时会取得公开 Git 对象。脚本无需模型，只生成预览。输出中 `reader` 是离线阅读页，`wiki` 是 Markdown 入口。

```bash
pnpm run demo:facts
```

**既往调研和实验**　[按动作追查现有行为与 Easy!Appointments 盲测](docs/13-action-evidence.md) · [自主查漏与 Fider 八维盲测](docs/12-autonomous-inspection.md) · [全产品发现与多仓合并](docs/11-whole-product.md) · [跨语言 Agent](docs/10-semantic-agent.md) · [开源选型](docs/06-open-source-selection.md)

### Taiga 四仓全产品盲测

[本轮结论、协议与复跑](examples/taiga/README.md) · [八维查漏和知识边界](docs/20-whole-product-review.md)

在没有指定业务流程的情况下，Codex 宿主模型对 2,031 个选定生产文件做全产品发现和两轮自主复查。400 个独立检查点中，严格命中从 200 增至 230。末版广度 124/200，深度 106/200，跨功能关系仅 8/50。对全部 2,522 条知识做了叙述意图复核，未发现测试设计混入。追加 80 条直接引文抽样中，仅 39 条充分支持。请结合限制说明阅读条件、反馈和影响链。

在项目根目录安装依赖后，可先重放再评分。首次可能下载固定的公开提交。下面的命令不调用模型。报告和末版阅读器保存在 `out/taiga/`。重放只生成预览，不发布到知识库服务。

```sh
pnpm run demo:field
pnpm run score:field
pnpm run test:field
```

### 打开本机知识库服务

需要 Node.js 22.12+、pnpm 和 Git。在项目根目录运行

```bash
pnpm install --frozen-lockfile --ignore-scripts
pnpm start
```

打开 [产品知识库](http://127.0.0.1:4180/)。首次启动会复制本机 `out/` 中可校验的示例版本。没有示例也可直接新建库。建库、选代码、检查范围、阅读和搜索均无需模型。

默认仅本机可访问。需要从可信局域网访问时，用 `HOST=0.0.0.0 pnpm start` 启动，其他设备打开 `http://<服务器局域网 IP>:4180/`。**服务没有登录认证，能连接此端口的设备均可管理工作区。** 详见[监听地址与访问范围](docs/16-local-workspace.md#监听地址与访问范围)。

- **体验完整流程**　有示例仓库时，选择「导入清单 → Conduit · 静态提取」，改个库名，确认导入。选择「新建任务 → 检查范围 → 确认下发」。完成后点击「查看草稿」，预览并核对后再发布。缺示例仓库可先运行 `pnpm run demo:general`，首次需要获取公开 Git 提交。
- **接入自己的产品**　在「知识库 → 代码来源」添加并保存本机 Git 仓库。默认读取当前提交中符合过滤规则的文件，忽略未提交的修改。可在「高级配置」限定该库允许的路径。点「新建任务」勾选本次要解析的仓库，按需点「选择范围」缩小到目录或文件，选择解析方式。点「检查范围」，核对提交、入选文件数、模型去向与请求上限后再确认下发。本次范围只用于生成这份草稿，不会改动知识库的代码来源。
- **继续未完成的解析**　全产品解析失败或服务重启后，进入最近一次任务详情，选择[按原快照续跑](docs/16-local-workspace.md#从断点继续解析)。已保存并通过校验的模型结果会直接复用。

管理页面和在线阅读器面向桌面 Web，按 1920×1080 和 2560×1440 验收。命令行项目清单仍按指定提交构建。

单机版使用 TypeScript 开发，管理端采用 React 和 Vite，服务端采用 Fastify。前后端共享[管理接口](shared/http.ts)，代码分析引擎、CLI、离线阅读器和 MCP 共用[知识数据类型](shared/knowledge.ts)。历史构建可以直接读取。应用入口已统一为 TypeScript，命令行用 `pnpm cli`，评测用 `pnpm bench`。原先直接指向 JavaScript 文件的 MCP 配置需要在「Agent 接入」重新复制一次。开发时用 `pnpm run check` 执行严格类型检查、前端构建和自动化测试。模块分工和现有知识库验证方式见[本机版开发说明](docs/22-local-typescript.md)。

### 让 Agent 查阅产品 Wiki

打开 [Agent 接入](http://127.0.0.1:4180/agent)，选一个已发布的库，留空浏览目录或输入业务词测试查询，然后复制 Codex TOML 或通用 JSON。宿主用 [MCP stdio](mcp.ts) 访问 5 个只读工具，按功能、对象和旅程浏览、检索、分节阅读和查询关联。旧客户端可用 `--legacy` 保留原六个工具。无需重新解析代码。自研客户端也可直接调本机 HTTP 查询。

可选的[产品知识查询 Skill](.agents/skills/read-product-wiki/SKILL.md) 帮助 Agent 选定版本、按需查阅并标注依据和缺口。例如，使用 `$read-product-wiki` 查询 Conduit 新建与编辑文章时对摘要的要求。如何评审需求、设计测试或判断回归范围，由使用知识的 Agent 决定。

详见[接入与工具参数](docs/18-wiki-agent.md)和[五个产品的试用记录](docs/19-wiki-agent-trial.md)。在服务运行时，可用 `pnpm wiki:call wiki_list_baselines` 验证当前工作区有哪些可用版本。

详细说明见[使用指南与本机接口](docs/16-local-workspace.md)和[规划复审](docs/15-knowledge-service.md)。原 CLI 和离线阅读器继续可用。

### 历史实验与旧版回放

- `pnpm verify:history` 只读检查当前知识库和 `out/` 归档，包括 v0.2、v0.3 的正文、证据、页面以及离线阅读数据。
- `pnpm verify:bench` 使用本地私有调用记录及已缓存的源码和方法复核 [Microblog 对照实验](experiments/knowledge-bench/README.md)。用 `pnpm bench replay microblog-02` 可从已记录的评审响应重放评分。这两个操作均不调用模型。轻量提取复测的本地复核命令为 `pnpm bench:paired verify microblog-05`，可分享结果包可用 `python3 experiments/knowledge-bench/scripts/check_results.py out/comparison/microblog-05/microblog-05-results.zip` 独立验算。

v0.8 对 [Easy!Appointments](examples/appointments/README.md) 的 1,002 份生产文件做全产品逆向，未指定业务场景。自主复查前后严格命中 466 → 517 / 687。适用条件 24 → 41 / 45，跨功能关联 13 → 32 / 45。能力仍为 99 / 213，状态变化与保留的增量声明仅 2 / 12 获充分支持。完整结果见[八维评审](docs/13-action-evidence.md#八维结果)。

后续用 [Linkding 与浏览器扩展双仓首轮](examples/linkding/README.md) 验证目标、分项反馈和跨仓交接。覆盖分工 265 个文件，获得 104 项能力、346 项目标、94 条旅程，56 条提供回查依据。当前停在首轮封存，尚无独立评分。用 `pnpm run demo:transfer` 重放，打开 `out/linkding/README.md`。该轮结论和后续建议见[阶段总结](docs/14-stage-summary.md)。

需要 Node.js 22.12+、pnpm 和 Git。首次运行按清单取得缺少的公开提交。以下命令用已保存的 Agent 提交重放，不调用模型或启动目标产品。

```bash
pnpm install --frozen-lockfile --ignore-scripts
pnpm run demo:depth
pnpm run score:depth
pnpm run test:depth
```

打开 `out/appointments/README.md` 进入 Wiki 和离线报告。只要知识预览时运行 `demo:depth` 即可。评分与知识构建分开，示例不会切换已发布的版本。

### Fider 自主查漏基线

只给出 [Fider 的生产源码范围和提交](examples/fider/project.json)，宿主 Agent 自主发现 13 个业务域、42 个特性。三轮复查只用同一生产快照与先前提取结果。封存后独立核对，严格命中从 394/460 提升到 400/460。业务对象从 28/31 到 29/31，跨功能关系从 14/31 到 17/31，异常旅程从 11/15 到 12/15。适用条件仅 8/28，数据准备和开关组合仍需核实。能力与入站操作按清单评估，其他六维为抽查。

```bash
pnpm run demo:blind
pnpm run score:blind
pnpm run test:blind
```

`demo:blind` 不读评审目录，生成四版 Wiki 与 `out/fider/progress.md`。评分命令另行生成 `out/fider/report.html`，可离线筛选八维检查点、异常旅程、新增命中和剩余缺口，展开首末两版依据。所有入口见 `out/fider/README.md`。盲测目录只有预览，不切换已生效的版本。

### 用于自己的产品

给 [reverse-product-knowledge](.agents/skills/reverse-product-knowledge/SKILL.md) 一份或多份固定生产源码组成的清单。由 CodeAgent 完成发现、分工、取证、合并和自主查漏。无需先提供流程、已有 Wiki 或评估清单。自研宿主可通过 [runProduct](src/run.ts) 接入一次，跨产品复用。新产品需要具备读码能力的宿主与模型，录制样本只用于复验。

| 任务 | 入口 |
| --- | --- |
| 运行全产品发现与逐任务复查 | `pnpm cli run project.json work-new out/product --agent ./runtime.ts --per-task --rounds 3`，模块接口见[宿主说明](docs/12-autonomous-inspection.md) |
| 检查版本内的接口声明 | `contracts` 对照本地 OpenAPI 和已提取的交互，核实前缀、重名、字段差异和实现缺口 |
| 从操作查用户目标和交接 | `inspect --goals` 查看操作与目标，`--support` 核查分项取证，`--handoffs` 比较已记录的 HTTP 请求与多仓来源，`--branches` 检查异常去向 |
| 看八维问题和分项引文 | `diagnose` 按维度轮换，`inspect --support --round 1` 对有提示、仅相邻有分支和无提示声明分别取样 |
| 反查跨对象影响 | `inspect --propagation --focus combined` 交替阅读回调、旧值、新值、接收端、未引位置与历史变更 |
| 判断知识意图 | `intent` 查疑似设计表述和分层样本，`intent-pass` 对全部正文分包供模型或人复核。判据单独留存 |
| 导出离线阅读页 | `pnpm cli reader out/product --build 构建ID` 生成版本独立的 HTML，内含产品知识与证据位置，不内嵌目标源码或评审材料 |
| 控制 Agent 读取量 | `explain` 用 `--focus conditions`、`--focus data`、`--focus lifecycle` 或 `--focus causes` 分别读取各类声明。用 `--start 1 --limit 5` 分页，详见[示例命令](examples/appointments/README.md) |
| 追查未建档的对象、影响和分支 | `inspect` 支持单题回源、按任务派发与 `--uncovered` 未引区间检索，`revise` 合并增量，`progress` 比较同一快照的两轮结果 |
| 测试人员阅读 | Wiki 的功能页、对象读写与影响、异常与恢复、旅程和来源。用 `impact` 查询同一对象的表示和消费方，用 `journey` 查看步骤、条件、回查与证据 |

### Petclinic 双仓验证

给 CodeAgent 一份[多仓生产源码清单](examples/petclinic/full.json)，用 [reverse-product-knowledge](.agents/skills/reverse-product-knowledge/SKILL.md) 自主发现业务域、特性、功能和旅程。无需预设流程。具备模型调用接口的宿主可接入 [runProduct](src/run.ts)，并行派发、合并、查漏和生成预览。

Petclinic 的两个仓库共选中 212 个文本文件。首轮发现 5 个业务域、12 个特性、46 项能力和 14 条旅程。独立清单 175 项首次明确命中 149 项，查看评审漏项后回源修订至 174 项。这是已知漏项修复，不能作为自主查漏成绩。剩余的 `GET /oops` 只有契约依据。查看[双仓验证](docs/11-whole-product.md)。

```bash
pnpm install --frozen-lockfile --ignore-scripts
pnpm run demo:full
pnpm run test:full
```

示例重放两轮已保存的 Agent 输出，不调用模型。打开 `out/petclinic-full/audit.md` 可对照两版 Wiki 和每个检查点。新产品从源码发现开始，示例计划和评审数据仅用于回放。

### 用 CodeAgent 还原跨语言业务流程

需要 Node.js 22.12+、pnpm 和 Git。首次运行示例时获取缺少的公开 Git 提交，之后可离线重建。工具不会安装或运行样例应用。

新产品只需指定仓库、完整提交和生产路径。省略 `adapter` 时按通用源码读取。让代码 Agent 使用 [reverse-product-knowledge](.agents/skills/reverse-product-knowledge/SKILL.md) 分析目标能力。其他宿主可用 `pnpm cli brief project.json` 取得同一套任务说明。模型由宿主提供，本地工具负责锁定版本、检索、证据与数据交接校验和 Wiki 渲染。

以下命令重放两份旧版 Agent 结果，保留原有回查判据供历史实验比对。Petclinic 从搜索主人一路还原到同一宠物的就诊回查，Django Oscar 区分购物篮重新加载与校验失败后的输入回显。脚本只读源码和已保存的候选，生成待审预览，不调用模型。

```bash
pnpm install --frozen-lockfile --ignore-scripts
pnpm run demo:semantic
pnpm run test:semantic
```

构建结果中的 `wiki` 是可打开的 Markdown 入口。用 `pnpm cli journey out/petclinic-semantic "新增就诊" --build <构建ID>` 查看成功路径、异常分支、每步输入输出与来源。详见[操作及验证记录](docs/10-semantic-agent.md)。

### 可选的 Angular 和 OpenAPI 静态提取

```bash
pnpm run demo:general
pnpm cli search out/conduit "New Article"
pnpm cli related out/conduit ui.72713c759e98
pnpm cli describe out/conduit ui.72713c759e98 --stage SIT
pnpm cli journey out/conduit "New Article"
pnpm cli verify out/conduit --project examples/conduit/project.json
```

构建返回 `wiki/index.md` 的绝对路径和构建 ID。[Conduit](examples/conduit/project.json) 和 [Petclinic](examples/petclinic/general.json) 共用默认模式。两份清单只指定产品、仓库、提交、技术类型和读取范围。普通构建不调用模型。已有本地代码可直接运行 `pnpm cli build project.json out/my-product`。

**怎么读结果**　Conduit 新建和编辑文章共用一个表单。两条路径的请求约束不同，却可复用同一个详情回查操作。Petclinic 部分操作通过上级对象回查，纯框架解析只保留局部步骤。旧版带专用逻辑的对照实验仍可用 `pnpm demo` 运行，详见 [v0.3 说明](docs/08-implementation.md)。

**旧版协议兼容**　运行 `pnpm run demo:host` 可回放 [Django Oscar 心愿单候选](examples/oscar/candidates.json)，只生成预览。两组示例准备好后，用 `pnpm run test:general` 验证跨项目提取和反例。

## 1. 从一条需求看 Wiki 的价值

> 示例需求（假设）　从主人详情新增就诊时允许不填日期，保存后能在该宠物的就诊列表识别这条记录。编辑规则保持不变。

| 测试人员要做的判断 | Wiki 应提供的产品知识 | 本次设计要继续判断的内容 |
| --- | --- | --- |
| 原来能做什么 | 新增和编辑都使用包含日期必填条件的表单。新增成功路径返回主人详情 | 新增的空日期分支发生变化，有日期的正常路径仍有复用价值 |
| 容易漏在哪里 | 编辑共用校验，新增接口的日期当前必填，列表消费日期和描述 | 编辑必填需保护。字段省略与显式空值、列表展示方式需要确认 |
| 旧用例能否复用 | 原有行为的稳定标识、前态、操作、条件和观察点 | 对照已有用例的实际断言。若只验了页面跳转，仍缺少业务结果核对 |
| E2E 怎么写清楚 | 查询主人、选择宠物、录入就诊、返回详情、宠物行展示记录的条件和限制 | 选择本次实际路径、数据和断言，处理同日同描述的歧义 |

[查看新版双仓取证样例](examples/petclinic/system-knowledge.json) · [查看早期实例及范围](examples/petclinic/README.md)

## 2. 是否保留系统设计视角

**保留系统全景，取消独立的架构师视图和架构问答验收。** 全景从角色、业务域、能力、对象和外部系统边界展开。保留能说明用户入口、适用条件、状态变化、结果可见性或跨功能影响的系统设计信息。

| 信息 | 处理方式 |
| --- | --- |
| 共享业务规则、可操作条件、对象状态、跨入口差异、上下游数据、异步完成信号 | 进入测试人员可检索的产品知识。例如“申请被受理”和“审批已完成”使用不同观察点 |
| 源文件、调用链、内部存储、注解、框架绑定 | 用于建立关联、核查证据和刷新知识。按需追溯，默认不展示为测试步骤或判据 |
| 详细类图、部署拓扑、设计动机、代码路径覆盖 | 不设独立交付物。产品本身要求用户选择部署形态时，只保留能改变功能行为的选项 |

## 3. 一份产品基线，八个知识维度

| 维度 | 测试设计者需要了解的产品事实 |
| --- | --- |
| ① 能力与入口 | 已有能力有哪些？从哪里、通过什么渠道操作？ |
| ② 适用条件与数据来源 | 谁能做？受哪些配置与已有数据限制？具体动作使用的数据从哪里取得？ |
| ③ 业务对象与状态 | 操作的是哪个对象？前态、后态及允许的后续动作是什么？ |
| ④ 字段与业务规则 | 输入、默认值、约束、组合条件及例外是什么？ |
| ⑤ 行为与可观察结果 | 在这个条件下触发什么动作？在哪里看成功、拒绝或未完成？ |
| ⑥ 功能关联与影响线索 | 哪些旧入口共用规则，哪些功能创建或消费同一数据？ |
| ⑦ 接口与系统协作 | 参与方如何交换数据？如何关联同一笔业务，产品发出了什么完成信号？ |
| ⑧ 端到端旅程 | 在什么条件下流向哪些业务出口？分支、交接和等待发生在哪里？ |

**以条件化行为为最小检索单元。** 同一功能的成功、拒绝、处理中和其他有证据的分支分别记录。多个页面、接口和旅程引用同一份行为。版本、证据、适用条件与未知项贯穿各维度。详见 [Schema 设计](docs/05-wiki-schema.md)。

## 4. 项目边界与使用方式

```mermaid
flowchart LR
    A[指定版本多仓代码] --> B[产品知识基线]
    B --> C[测试人员或测试设计 Agent]
    D[本次新增需求与验收条件] --> C
    E[可用的历史用例及断言] --> C
    C --> F[变化与关联影响]
    C --> G[复用与待补充项]
    C --> H[E2E 步骤及待确认问题]
```

- **长期维护**。Wiki 保存已有产品能力、行为、关联和来源。用代码增量更新，保留可回看的旧基线。新需求尚未实现时也能查旧能力。
- **按需求使用**。测试人员或 Agent 将新条款与旧行为对齐，形成当次差异和复用判断。目标预期取自经确认的需求，现有代码可能包含缺陷。
- **避免重复**。产品功能已存在、历史用例已设计、当前版本已执行通过是三种不同的事实。单凭代码只能提醒潜在重叠。复用旧用例可以避免重写，仍须按本次风险判断是否执行。
- **阶段**。SDV、SIT、SVT 共享知识，阶段只调整检索重点。暂按单项功能、跨系统协作、完整业务目标分别侧重，允许项目自定义。
- **排除**。不开展白盒、单元、安全测试设计。业务角色能否正常办理某项操作仍属功能条件。如果新需求明确提出性能或可靠性指标，由下游测试设计方处理相应条款及测量要求，V0 知识保留原范围。

## 5. 建设顺序

| 阶段 | 交付与继续条件 |
| --- | --- |
| M0 定义试点 | 选定可复核的产品版本和历史需求，冻结新增需求之前的代码。明确现有用例的可用范围，建立独立评分依据 |
| M1 建立产品基线 | 先盘点全产品入口，再深入一个业务对象的主次流程。能查到旧行为、关联原因、操作步骤和证据，能发现新需求没有直接点名的相关功能 |
| M2 验证消费与更新 | 用需求回放验证查漏、历史复用与 E2E 质量，回放代码增量并检查过期结论。与直接检索同一批资料对照 |
| M3 有条件扩展 | 质量与投入通过验收后扩业务域和语言栈。已提供本机 MCP，根据实测瓶颈决定是否引入外部 Wiki、数据库或远程服务 |

当前没有指定内部试点或技术栈。可运行版本已实现指定快照的全量构建、查询、验证、差异比较和版本切换。已有多仓全产品发现、不同技术栈的源码分析及独立盲测。每轮自主修订针对同一快照。跨版本局部增量重算和实际测试设计收益仍待验证。

## 6. 阅读入口

- [20 · 八维自主查漏与存量知识边界](docs/20-whole-product-review.md) · [Taiga 四仓盲测结果](examples/taiga/README.md)
- [17 · 产品知识与测试设计的边界](docs/17-knowledge-boundary.md)

- [19 · 产品知识查询与 Agent 试用记录](docs/19-wiki-agent-trial.md)
- [18 · Agent 接入、工具与版本约定](docs/18-wiki-agent.md)

- [16 · 本机知识库服务使用指南与接口](docs/16-local-workspace.md)
- [15 · 产品知识库服务规划与旅程复审](docs/15-knowledge-service.md)
- [14 · 阶段总结与验证结果](docs/14-stage-summary.md)
- [13 · 操作条件、状态、跨功能影响与预约产品盲测](docs/13-action-evidence.md)
- [12 · 自主查漏与 Fider 全产品盲测](docs/12-autonomous-inspection.md)
- [11 · 全产品发现与 Petclinic 双仓验证](docs/11-whole-product.md)
- [10 · 跨语言的业务语义归纳与回查验证](docs/10-semantic-agent.md)
- [09 · 通用提取、Agent 取证与跨产品回放](docs/09-general-extraction.md)
- [08 · 实施结果和使用说明](docs/08-implementation.md) · [07 · 按知识维度复审选型](docs/07-dimension-review.md)
- [01 · 需求和测试设计工作流](docs/01-requirements.md)
- [05 · Wiki Schema 及阶段检索](docs/05-wiki-schema.md) · [JSON Schema 草案](schemas/product-wiki.schema.json)
- [02 · 提取、检索和更新机制](docs/02-system-design.md)
- [06 · 开源项目引入选型](docs/06-open-source-selection.md) · [实验与结果](experiments/oss-selection/README.md)
- [03 · 首轮调研与原五项核查](docs/03-research.md)
- [04 · 试点与验收](docs/04-pilot.md)
