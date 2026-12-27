# 03 · 调研与选型

[系统规划](../README.md) · [提取与检索](02-system-design.md) · [试点](04-pilot.md)

**本篇保留首轮资料核查。** 最新决策见 [06 · 开源项目引入选型](06-open-source-selection.md)，包含新增开源候选、组件试跑、局部改造和[复现实验](../experiments/oss-selection/README.md)。

调研日期为 2026-12-26。原稿只列出名称，以下按能力描述匹配公开项目。首轮查看了项目说明、工作流、部分实现与包元数据，另对 [Spring Petclinic](../examples/petclinic/README.md) 做了人工源码走查。首轮未运行候选工具，未做性能、准确率、许可合规或私有化认证。所引版本是本次核查的快照，结论不自动延伸到后续版本或同名项目。

**v0.2 的取舍**　以测试设计能否找回既有行为、说明关联原因和复用操作流程衡量工具。架构重建只为追踪跨仓证据和提取产品边界服务。下面保留原调研的版本与能力核查。

## 1. 先明确需要解决的技术问题

| 研究线索 | 对本项目的启发与取舍 |
| --- | --- |
| [SEI 架构重建指南](https://www.sei.cmu.edu/library/architecture-reconstruction-guidelines-third-edition/)从实现中逐步提升抽象层次，区分实际构造和设计描述 | 先恢复源代码能证实的结构，再归纳业务职责。设计意图、原始需求和部署事实另找依据 |
| [C4 上下文](https://c4model.com/diagrams/system-context)、[容器图](https://c4model.com/diagrams/container)和 [arc42 运行视图](https://docs.arc42.org/section-6/)分别关注边界、职责和场景中的协作 | 借用边界和场景分析方法，提取角色交接、对外操作、异常出口和完成信号。无需交付通用架构视图 |
| [特性定位综述](https://onlinelibrary.wiley.com/doi/pdf/10.1002/smr.567)讨论由功能定位相关代码。[基于框架惯例的规则提取研究](https://ir.cwi.nl/pub/19417)以校验规则为例 | 项目同时需要由入口发现未知功能和由已知目标反查实现。先从试点框架反复出现的路由、校验、权限惯例入手。单个研究案例无法证明跨框架泛化 |
| [Web 应用静态与动态逆向研究](https://repositorio.inesctec.pt/items/c9e6a555-1f4a-4d2b-9d52-f9ac5e60e649)讨论两类技术的局限。[测试判定依据综述](https://ieeexplore.ieee.org/document/6963470)讨论如何判断执行结果是否正确 | 静态分析提供候选路径和观察点。运行轨迹只能证明特定条件下的某次执行。判定正确性仍需独立规格、领域判断或其他判据 |
| [LLM Wiki 原始构想](https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f)描述持久化页面、交叉引用和维护过程 | 复用持续整理与检查的工作方式。另加产品快照、陈述级证据、条件及撤销逻辑。需实测维护成本是否低于反复检索 |

## 2. 对原稿五个候选项目的核查

### Feature Inventory · 借鉴发现方法

[说明中的分析流程](https://github.com/alewcock/feature-inventory/blob/494d7ac162a817d06e902845c2b1ea6d7d998199/README.md#L97-L144)按入口、路径、结果归纳特性，列出符号索引、路径标注和手工重建索引。自动触发增量在该处仍列为后续工作。[多仓规划示例](https://github.com/alewcock/feature-inventory/blob/494d7ac162a817d06e902845c2b1ea6d7d998199/commands/create.md#L169-L205)已经存在。待验证的重点是跨仓边能否正确建立，以及能否无人值守完成变更处理。

[创建命令](https://github.com/alewcock/feature-inventory/blob/494d7ac162a817d06e902845c2b1ea6d7d998199/commands/create.md#L14-L73)要求 Claude Code Agent Teams 和阶段审批。直接作为生产引擎有宿主与交互成本。建议复用“从入口追到业务结果”和“反查无归属写入点”两种思路。先统计比入口清单多找出的有效功能、错误合并和人工介入次数。

版本按提交 `494d7ac` 识别。[README](https://github.com/alewcock/feature-inventory/blob/494d7ac162a817d06e902845c2b1ea6d7d998199/README.md#L1-L5) 标示 12.1.0，[插件元数据](https://github.com/alewcock/feature-inventory/blob/494d7ac162a817d06e902845c2b1ea6d7d998199/.claude-plugin/plugin.json) 标示 12.0.0 和 MIT。复用源码前另核对许可文件及适用范围。

### aidocs · 借鉴交互分析清单

[BinarCode/aidocs-cli 0.21.1 的元数据](https://github.com/BinarCode/aidocs-cli/blob/e46c28defba8e451761edd71351fd9034c34f1f9/pyproject.toml#L1-L7)声明 MIT。[分析模板](https://github.com/BinarCode/aidocs-cli/blob/e46c28defba8e451761edd71351fd9034c34f1f9/src/aidocs_cli/templates/workflows/analyze/workflow.md#L1-L128)明确支持以路由或组件为起点的纯代码分析，涉及控件、事件、表单、处理器、校验和副作用。[页面生成模板](https://github.com/BinarCode/aidocs-cli/blob/e46c28defba8e451761edd71351fd9034c34f1f9/src/aidocs_cli/templates/workflows/generate/workflow.md#L179-L211)要求 Playwright。

两条工作流须分开评价。试点只参考前者，重点看共享表单、动态选项、条件禁用和国际化文案。模板能引导 Agent 查找信息，无法单独保证解析覆盖、字段正确或真实可见。

### Skene · 不承担流程拼接

[Skene CLI 0.5.1](https://github.com/SkeneTechnologies/skene/blob/8eb7942f569a4f99387e5c05b086c7babc8ce3d3/pyproject.toml#L1-L7)声明 MIT。[使用说明](https://github.com/SkeneTechnologies/skene/blob/8eb7942f569a4f99387e5c05b086c7babc8ce3d3/README.md#L29-L39)支持代码或 SQL 模式，按产品增长生命周期的七个阶段组织里程碑。[流水线](https://github.com/SkeneTechnologies/skene/blob/8eb7942f569a4f99387e5c05b086c7babc8ce3d3/src/skene/analyzers/journey/pipeline.py#L1-L14)将连接推断列在当前范围之外，[组装代码](https://github.com/SkeneTechnologies/skene/blob/8eb7942f569a4f99387e5c05b086c7babc8ce3d3/src/skene/analyzers/journey/assemble.py#L50-L98)按候选标识符排序并输出空连接列表。

阶段排列不能证明实际业务先后、角色交接或状态守卫。若后续发现重要业务动作漏报，可单独评估其里程碑发现增益。企业流程仍须从业务对象、触发条件和状态转移恢复。

### Pecto · 等待可复核版本

公开检索出现与原稿描述相符的 [AliciaMartinelli/pecto](https://github.com/AliciaMartinelli/pecto)。本次通过 GitHub 查询该仓库返回 404，未取得可固定的源码版本。无法确认其持续可获得性、许可、语言覆盖和离线输出。暂不纳入依赖，保留“无模型规则提取”的对照路线。若后续获得可信版本，再比较增量命中、误报和接入成本。

### OpenWiki · 可选对照与发布适配器

[LangChain OpenWiki 0.11.0](https://github.com/langchain-ai/openwiki/blob/a4c3d673659239fa8a77f7022b3bd153d7e712b5/package.json#L1-L6)声明 MIT。以下几点直接影响集成边界。

| 已能确认 | 设计含义 |
| --- | --- |
| [宿主模式、MCP 流程及联查](https://github.com/langchain-ai/openwiki/blob/a4c3d673659239fa8a77f7022b3bd153d7e712b5/README.md#L114-L141)支持宿主执行、队列和 Claims 管理，可联查已有的各仓 Wiki。宿主模式说明限仓库代码与测试，未支持连接器来源 | 可测试它的检索和发布体验。尚不能假定能直接摄取外部抽取记录、合并多仓版本或维护一个统一产品身份 |
| [Claim 类型](https://github.com/langchain-ai/openwiki/blob/a4c3d673659239fa8a77f7022b3bd153d7e712b5/src/claims/core/types.ts#L1-L34)含陈述和带版本的来源。[仓库证据解析器](https://github.com/langchain-ai/openwiki/blob/a4c3d673659239fa8a77f7022b3bd153d7e712b5/src/claims/evidence/repository/resolver.ts#L151-L225)以一个根目录解析、校验路径 | 验证一条结论同时引用两个仓库、单仓更新后撤销及跨仓权限。产品层保存自己的版本组合、条件和冲突分类 |
| [目录和更新说明](https://github.com/langchain-ai/openwiki/blob/a4c3d673659239fa8a77f7022b3bd153d7e712b5/README.md#L259-L292)支持配置目录与更新。[宿主文件管理](https://github.com/langchain-ai/openwiki/blob/a4c3d673659239fa8a77f7022b3bd153d7e712b5/README.md#L355-L365)可能更新仓库级指令文件 | 在隔离副本验证目录、稳定 ID、人工段落保留及中断恢复。不能直接对只读目标仓进行初始化 |
| [遥测说明](https://github.com/langchain-ai/openwiki/blob/a4c3d673659239fa8a77f7022b3bd153d7e712b5/README.md#L777-L792)写明默认开启及关闭方法 | 内网试验设置 `OPENWIKI_TELEMETRY_DISABLED=1`，并独立验证模型、宿主、工具和网络出口。关闭一个开关不能证明全链路私有化 |

## 3. 可替代路线与投入顺序

| 路线 | 优势 | 本项目还需证明什么 | 决策 |
| --- | --- | --- | --- |
| Agent 按问题直接检索固定版本源码 | 启动快，适合低频探索 | 多次查询的重复投入、遗漏率和稳定性 | 必做强对照 |
| 通用仓库 Wiki，例如 [DeepWiki-Open](https://github.com/AsyncFuncAI/deepwiki-open) | 现成的仓库级文档与图示 | 跨仓业务边界、规则级版本和可执行操作信息 | 若已有同类设施可加入对照 |
| 纯静态结构提取 | 结构、引用和差异易于验证 | 别名、业务目标、跨角色语义和动态绑定 | 先实现可测的基础能力 |
| 静态证据加受约束的模型归纳 | 可用可复查的结构支撑业务解释 | 错误拼接、重复归纳及长期更新成本 | 推荐验证，保留关闭模型的对照 |
| 串联五个候选工具后统一写 Wiki | 可快速展示各类文档 | 重复扫描、身份不一致、证据丢失、宿主依赖和冲突归并 | 暂不采用 |

具体技术按试点决定。用 [Tree-sitter](https://tree-sitter.github.io/tree-sitter/) 或语言解析器识别语法，已有 [SCIP](https://github.com/scip-code/scip) 等符号索引可作为补充。语法层解析无法独立证明运行绑定。接口对照 [OpenAPI](https://spec.openapis.org/oas/v3.1.1.html) 的路径、操作和 Schema，事件系统按 [AsyncAPI](https://www.asyncapi.com/docs/reference/specification/v3.0.0) 的通道、消息和操作整理。只有项目实际使用的协议才需要适配。

变更入口可使用 [Git diff](https://git-scm.com/docs/git-diff) 获取版本差异，业务影响仍需按依赖传播。目标仓文本属于外部输入，依据 [OWASP 对间接提示注入的说明](https://genai.owasp.org/llmrisk/llm01-prompt-injection/)隔离指令与数据、限制工具权限。试点中任何新增工具均通过同一组离线样本比较新增正确记录、误报、耗时、模型用量及人工成本。
