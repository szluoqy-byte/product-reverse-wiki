# 06 · 从多仓代码还原存量产品知识的开源选型

[项目首页](../README.md) · [原五项核查](03-research.md) · [Wiki Schema](05-wiki-schema.md) · [实验、脚本与结果](../experiments/oss-selection/README.md)

本篇保留组件候选与实验。按维度复审后的采用顺序见 [07 · 选型复审](07-dimension-review.md)。[08 · 首次实施](08-implementation.md) 记录了初期组件。v0.7 已将 MiniSearch 7.1.2 用于单题源码检索，并把 xsoway 的隐含规则检查表改编为六类检索方向。参见[复用范围及盲测结果](12-autonomous-inspection.md)和 [MIT 许可](../third_party/hidden-rules-LICENSE.txt)。

**2026-12-26 · 试点选型建议**　优先复用现成解析器和差异工具，按任务拆用成熟的分析步骤，把定制开发留给产品身份、行为证据、跨仓关联和旅程拼接。当前没有指定内部技术栈。以下决定分为跨技术栈可采用的做法与特定栈验证过的组件。尚无候选通过整套产品 Wiki 的端到端验收。

## 1. 先引入什么

| 顺序 | 选型决定 | 具体复用方式 | 暂时省掉什么 |
| --- | --- | --- | --- |
| 1 · 知识提取方法 | 首选 **codebase-reverse + codebase-knowledge-wiki**，辅以 **ekuttan/codewiki** 与 **aidocs** | 依次解决功能如何切分、每句话需要什么证据、跨仓怎么追、操作细节怎么查。整理成一套宿主无关的提取任务，按同一 Schema 输出 | 无需四套 Agent 各自读全仓、各生成一份文档再做融合 |
| 2 · 可直接调用的组件 | **ast-grep CLI** 初筛，原生编译器核实绑定。存在 OpenAPI 时用 **Swagger Parser** 解析，**oasdiff** 做版本差异 | 通过固定版本 CLI / 库调用，保留文件、范围、结构和引用。Angular + TypeScript 只是已试的适配实例 | 无需自建通用语法树、符号解析器或 OpenAPI 比较器 |
| 3 · 优先尝试局部改造 | Angular 选 **UserPravah** 路由模块。跨仓参考 **agentforge-graph** 唯一匹配策略。证据维护试用 **CodeToSpec** | 路由补丁已经验证局部收益。跨仓先用小适配器验证，再决定是否需要通用图。CodeToSpec 先用作独立检查器 | 暂不维护整套框架分支、图数据库和双份知识格式 |
| 4 · 检索和发布 | 先用稳定 ID、中文别名、关系反查，试用 **MiniSearch**。保留 **OpenWiki** 为首个完整集成候选，范围限于知识维护与发布 | 对同一批结构化记录渲染的页面做对照。优先测试现成宿主、审核、查询接口能否完整承接 | 不在第一版自建门户，也不让发布工具掌管产品版本和事实身份 |
| 5 · 暂缓 | **Skene** 只借动作发现思路，**Pecto** 等待可核查版本。通用仓库 Wiki 和调用图按瓶颈选一个试验 | 只有实测能多找对业务行为、减少维护或显著降低成本，才升级到默认依赖 | 无需将原稿五个项目串成强依赖 |

**入选条件**　只读变更前已选定的 V0 生产代码、随版本管理的配置和契约。先做路径白名单，再交给索引器。多仓提交组合、产品配置和证据位置必须可回放。禁止项目文本触发任意命令或上传源码。内部模型由宿主提供，可关闭模型并保留静态产物。新增需求、开发分支、历史用例以及仓内测试脚本均不参与产品事实归纳。V1 入选为下一条产品基线后才更新，V0 保留。

**证据口径**　“运行”仅指下文列出的命令、模块或实验，范围见[实验记录](../experiments/oss-selection/README.md)。“源码”指查看固定快照的实现、说明或模板。Skill 只评估任务拆法，未调用模型验证产出质量。许可列记录上游快照声明，未审计传递依赖。实际复制代码、模板或再发布前按所用版本核对许可证、署名与修改说明。

## 2. 最值得先拆用的开源逻辑

### 2.1 从代码走到产品功能

| 项目与核查入口 | 可直接转成哪一步 | 使用限制与取舍 |
| --- | --- | --- |
| [sharptoolbox/codebase-reverse · 单功能规格](https://github.com/sharptoolbox/codebase-reverse/blob/2fc2a71d2d9a477a13b694849b7c4f70e3758636/references/single-function-requirements-spec.md#L35-L92) · MIT，源码 | 用独立业务结果确定功能粒度。列出入口、前提、操作、控件、反馈，补查无菜单入口的任务 | 作为功能页骨架。只抽实现可支持的字段，跳过原型、验收用例和缺失需求补写 |
| [SYZ-Coder/codebase-knowledge-wiki · 证据分层](https://github.com/SYZ-Coder/codebase-knowledge-wiki/blob/217ddcbdb13eace4012804d27496d3b008e70de0/backend-service-spec-skill/references/requirement-fact-extraction.md#L73-L133) · [跨栈追踪](https://github.com/SYZ-Coder/codebase-knowledge-wiki/blob/217ddcbdb13eace4012804d27496d3b008e70de0/cross-tech-stack-spec-skill/references/extension-usage-guide.md#L271-L338) · MIT，源码 | 拆开只有入口、只有数据、仅发送方、仅接收方、仅契约等证据，跟踪字段、异常和异步交接 | **最值得优先参考的证据规范**。映射到现有记录的支持范围、未知项。发起成功不能推断业务办结 |
| [ekuttan/codewiki · 多仓分解](https://github.com/ekuttan/codewiki/blob/be3a4875d72e28d59c05f460f4f5228842433318/SKILL.md#L123-L201) · [跨组件追踪](https://github.com/ekuttan/codewiki/blob/be3a4875d72e28d59c05f460f4f5228842433318/SKILL.md#L385-L467) · MIT，源码 | 每仓先做轻量清单，再从一个用户动作跟踪客户端、契约、服务和返回结果。逐段回源核实 | 只用分工和追踪方法。去掉强制访谈、外部资料和自动 Git 写操作。仓摘要不能当最终证据 |
| [lihanglogan/code-to-prd · 页面分析](https://github.com/lihanglogan/code-to-prd/blob/282d9ce71d93d521349739c818ebfe17a465f091/SKILL.md#L86-L144) · MIT，源码 | 补充字段初值、交互和异常状态清单 | 与 aidocs 重叠，合成一张检查表。禁止从 Mock 构造线上 API 或产品能力 |
| [xsoway/codebase-graph-prd-rules · 隐含规则清单](https://github.com/xsoway/codebase-graph-prd-rules/blob/a5c66186209eae93d76aa642a27fff90d3e2d823/codebase-graph-business-rules/references/hidden-rules-checklist.md#L16-L34) · [文档检查器](https://github.com/xsoway/codebase-graph-prd-rules/blob/a5c66186209eae93d76aa642a27fff90d3e2d823/codebase-graph-business-rules/scripts/verify_rules_doc.py#L156-L199) · MIT，源码 | 在第一遍提取后，反查默认值、开关、枚举和错误分支，检查规则引用 | 作为查漏步骤。跳过测试用例映射，不增加第二份规则库 |
| [PlaxXOnline/ductus · 流程校验](https://github.com/PlaxXOnline/ductus/blob/ce9d7f1db3dffb1f868cd11c00d9450c7cd32bd5/packages/core/src/graph/validate.ts#L175-L276) · MIT，源码 | 借用流程引用、孤立步骤和环路检查，标出没有终点的路径 | 依赖显式标注，不能凭空恢复旅程。退回修改等合法循环应标清退出条件 |

**如何组合**　每仓入口清单只建一次。按业务结果分组后，把候选入口及有关文件交给同一个提取任务。第一遍写事实和未知项，第二遍用规则清单反查遗漏，最后按对象标识拼接操作。输出统一的[八类记录](05-wiki-schema.md)，不保留各上游自带的 PRD、架构目录或测试格式。若只先试两个项目，就用前两项分别检验功能粒度和证据质量。

### 2.2 原五项重新定级

原稿匹配的仓库、版本和详细源码证据见[首次调研](03-research.md)。以下为这轮的增量判断。

| 项目 | 复用级别 | 取舍依据 |
| --- | --- | --- |
| [Feature Inventory](https://github.com/alewcock/feature-inventory/blob/494d7ac162a817d06e902845c2b1ea6d7d998199/commands/create.md#L14-L73) | 借入口追结果、反向检查无归属写入。独立脚本已运行 | 已有多仓工作流，依赖 Claude Code Agent Teams 和交互审批。[符号脚本](https://github.com/alewcock/feature-inventory/blob/494d7ac162a817d06e902845c2b1ea6d7d998199/scripts/extract_symbols.py#L25-L44)处理了 4 个 TS 文件，定位到共享规则声明和两处导入，HTML、Java、YAML 三个样本未处理，[校验失败](../experiments/oss-selection/feature-inventory-results.json)。插件元数据标 MIT，所查根目录未见独立许可文件，先保留方法 |
| [BinarCode/aidocs-cli](https://github.com/BinarCode/aidocs-cli/blob/e46c28defba8e451761edd71351fd9034c34f1f9/src/aidocs_cli/templates/workflows/analyze/workflow.md#L1-L128) · MIT | 优先复用 `analyze` 工作流，源码 | 从页面追控件、事件、提交、校验和反馈。与原生模板解析互补。排除依赖 Playwright 的生成工作流 |
| [Skene](https://github.com/SkeneTechnologies/skene/blob/8eb7942f569a4f99387e5c05b086c7babc8ce3d3/src/skene/analyzers/journey/assemble.py#L50-L98) · MIT | 仅参考里程碑候选发现，源码 | 该版本按候选标识排序，连接列表为空。缺少企业流程的对象交接和条件边，不能承担 SVT 旅程拼接 |
| [Pecto 候选地址](https://github.com/AliciaMartinelli/pecto) | 暂停 | 按原描述匹配的仓库本轮仍返回 404，版本和许可不可复核。保留重新识别同名项目的可能 |
| [LangChain OpenWiki](https://github.com/langchain-ai/openwiki/blob/a4c3d673659239fa8a77f7022b3bd153d7e712b5/README.md#L114-L141) · MIT | 借 Claims / Evidence、待审更新、宿主模式。运行了 0.11.0 的检索模块 | 值得试完整发布与维护流程。多 Wiki 联查和单条结论关联两个仓的版本是不同需求。[证据解析](https://github.com/langchain-ai/openwiki/blob/a4c3d673659239fa8a77f7022b3bd153d7e712b5/src/claims/evidence/repository/resolver.ts#L151-L225)使用单一根目录。须试验外部记录导入、版本隔离、撤销和中文召回后再扩大权限 |


## 3. 组件实测和集成边界

以[公开双仓样本](../examples/petclinic/README.md)中的“从主人详情为宠物新增就诊”为校准任务。两仓固定在指定提交，未确认同一次发布。没有运行被分析系统。把 **找入口、还原规则、找到实际调用、拼出可核对的步骤** 分开验证。

### 3.1 路由、操作和共享规则

| 实测组件 | 找到的内容 | 决定 |
| --- | --- | --- |
| [ast-grep](https://github.com/ast-grep/ast-grep) CLI 0.51.4 · MIT | 在指定 TS 文件找出日期和描述的必填调用、两个表单使用点，在 Java 文件找到保存调用 | 直接复用 CLI 做候选扫描。匹配到调用语法后，再验证同一符号和实际分支。当前机器原生 Node 绑定加载失败，独立 CLI 可用 |
| [Angular 编译器](https://github.com/angular/angular/tree/main/packages/compiler) 22.3.4 · MIT， [TypeScript Compiler API](https://github.com/microsoft/TypeScript/wiki/Using-the-Compiler-API) 5.9.3 · Apache-2.0 | 模板解析出 Add Visit 的禁用表达式和 Back 的事件。类型检查器将新增第 78 行、编辑第 87 行同时解析到 `visit-form.ts:15` | 栈相符时直接用两个库。由此能反查共享规则的另一个入口。规则是否覆盖某个业务条件仍需追表达式。[结果](../experiments/oss-selection/petclinic-results.json) |
| [UserPravah · Angular 分析器](https://github.com/ksrpraneeth/userpravah/blob/6087363a85fe6fd31904b3cc4004ff06d4619cb4/src/frameworks/angular/angular-analyzer.ts#L478-L556) · MIT 声明 | 原源码和 npm 0.1.4 均输出 2 条路由。展开[分散定义的路由数组](https://github.com/spring-petclinic/spring-petclinic-angular/blob/ca185ae6221dbe365f683bf5f339e8e949eb7000/src/app/app.routes.ts#L33-L43)后为 21 条，再按路径和组件一起去重后为 24 条 | 有明确局部复用价值。保留[小补丁](../experiments/oss-selection/userpravah-6087363.patch)，先补框架回归样本再考虑维护或向上游提交。许可文件带占位署名，集成前复核 |

[路由对照](../experiments/oss-selection/userpravah-results.json)中，主人列表、主人详情、新增就诊三个抽查入口在**路由定义**里从 0/3 变到 3/3。原版的导航目标已经包含这三条。各组均为 34 条导航记录、0 个菜单。由此可知，路由声明和导航操作要互相查漏，24 条路由也不能换算成 24 个用户功能。SVT 仍需核查入口是否可见、是否携带同一只宠物、是否能回查就诊。

### 3.2 跨仓 SIT 关联

**最能区分方案的反例**　前端方法 [`addVisit`](https://github.com/spring-petclinic/spring-petclinic-angular/blob/ca185ae6221dbe365f683bf5f339e8e949eb7000/src/app/visits/visit.service.ts#L61-L75) 通过主人和宠物标识构造 URL。契约恰好另有一个同名操作。按名称关联就会挂到错误入口。

| 静态证据 | 匹配到的契约 | 对 Wiki 的意义 |
| --- | --- | --- |
| `addVisit`，`POST /owners/{ownerId}/pets/{petId}/visits` | `addVisitToOwner`，直接引用 `VisitFields` | 记录关联标识，继续查服务实现和回查位置 |
| `updateVisit`，`PUT /visits/{visitId}` | `updateVisit`，直接引用 `VisitFields` | 与新增共享请求约束，显示编辑入口及关联原因 |
| 另一个 `POST /visits` | `addVisit`，请求体为 `Visit` | 保留为单独接口。没有从上方新增按钮通往它的依据 |

- **直接集成候选**　[Swagger Parser](https://github.com/APIDevTools/swagger-parser) 13.1.0，MIT。对 OAS 3.0.1 文件关闭外部引用后解引用，读到 19 个路径。与 TypeScript 组合，通过[小适配器](../experiments/oss-selection/petclinic.ts)处理选定服务的局部变量、模板字符串、基础路径和简单拼接。在所有路径中按方法和模板匹配，两处调用均符合上表。重复提供方或缺失路径的人工反例均返回未知。[实测结果](../experiments/oss-selection/petclinic-results.json)。这段逻辑只覆盖指定写法，未验证真实网关、环境配置和运行时路由。
- **复用算法**　[agentforge-graph 的服务匹配](https://github.com/Scaffoldic/agentforge-graph/blob/62d7526ce0231b3c25a4d899e678fc760aa1c70b/src/agentforge_graph/serve/federation.py#L91-L171)，Apache-2.0，源码。借用“唯一命中才连，零个或多个保留未决”。在生产版先按服务、契约和配置限定范围，再校验方法、路径模板、字段和关联标识。[其 JS 适配](https://github.com/Scaffoldic/agentforge-graph/blob/62d7526ce0231b3c25a4d899e678fc760aa1c70b/src/agentforge_graph/frameworks/packs/jshttpclient/__init__.py#L1-L10)侧重字面量 fetch / axios。这里的 Angular 路径适配是本地验证，未运行该项目整包。
- **图工具对照**　[codebase-memory-mcp v0.9.0](https://github.com/DeusData/codebase-memory-mcp/blob/b637e3330c96cfe452da623db068c241aaa3ec01/src/pipeline/pass_cross_repo.c#L388-L470)，[MIT](https://github.com/DeusData/codebase-memory-mcp/blob/b637e3330c96cfe452da623db068c241aaa3ec01/LICENSE)。本地两仓均成功建索引，找到前端符号和后端保存调用，两个方向的跨仓边都为 0。合成 Python + Flask 明文 URL 对照命中 1 条。诊断性整仓扫描中，前端 21 条 HTTP 边全部来自文档及 E2E 目录，生产源码 0 条。[记录与查询](../experiments/oss-selection/codebase-memory-results.json)。这批边全部排除。后续版本已有[新的匹配模式](https://github.com/DeusData/codebase-memory-mcp/blob/923fca481f5185e0dd309978616036f03b317eb1/internal/cbm/service_patterns.c#L53-L70)，须按目标版本复测，不能据本轮否定所有版本。

### 3.3 增量更新和证据检查

单独选取 REST 仓[历史上将日期改为必填的提交](https://github.com/spring-petclinic/spring-petclinic-rest/commit/5180cc9bd0163393c4e628bedc1bc4c27cfaab1b)及其父提交。该实验与上面的双仓样本独立，用于验证以后如何刷新已确认的产品版本。[历史回放数据](../experiments/oss-selection/history-results.json)

| 工具 | 实测 | 引入方法 |
| --- | --- | --- |
| [oasdiff v1.46.0 · allOf 处理](https://github.com/oasdiff/oasdiff/blob/b2472076c1c99085d3e84afe87a712ff448150f3/docs/ALLOF.md) · Apache-2.0 | 默认 23 条变化，4 条请求、19 条响应，其中 21 条带组合结构提示。启用 `--flatten-allof` 后仍为 23 条，提示消失 | 直接用 CLI。保留原始定义位置和展开后的传播路径。按“字段定义 + 操作 + 请求或响应 + 嵌套路径”去重，沿关系重查消费者 |
| [CodeToSpec · verify](https://github.com/edouard-claude/codetospec/blob/e1164e32b3be6831bb4c08dea31aa1f724e6c356/internal/verify/verify.go#L30-L94) 与 [drift](https://github.com/edouard-claude/codetospec/blob/e1164e32b3be6831bb4c08dea31aa1f724e6c356/internal/drift/drift.go#L49-L113) · MIT | 两条陈述引用同一片段，真陈述与虚构的“金额必填”都通过 verify。真实变化和文件开头插入空行都令两条引用过期。文件删除时两条引用均损坏 | 优先试以临时兼容投影调用检查器。若维护双格式成本更高，仅复用校验顺序。行号移动先按符号和内容重定位，语义另验。未测试其他模型复核功能 |

展开后，请求变化涉及 `addVisitToOwner`、`updateVisit`、`addVisit` 的顶层日期，以及 `updatePet` 的嵌套 `visits/items/date`。只查直接指向 `VisitFields` 的两处会漏掉后两处。反过来，23 条契约差异也不能当成 23 个用户功能或测试点。对消费者应返回“共享哪条规则、从哪条路径受到影响、是否找到实际调用”。

### 3.4 中文检索和 Wiki 维护

用三页合成中文材料、八个查询，分别在正文和补充别名两种条件下调用 [OpenWiki 的检索实现](https://github.com/langchain-ai/openwiki/blob/a4c3d673659239fa8a77f7022b3bd153d7e712b5/src/retrieval/wiki.ts#L614-L639)与 [MiniSearch](https://github.com/lucaong/minisearch) 7.1.2（MIT，配置中文分词）。下表为[原始结果](../experiments/oss-selection/retrieval-results.json)节选。

| 查询 | OpenWiki 正文 | OpenWiki 加显式别名 | MiniSearch 中文分词 AND，仅正文 |
| --- | --- | --- | --- |
| `visitSchema` | 新增、编辑 | 新增、编辑 | 新增、编辑 |
| 新增就诊 | 无 | 新增 | 新增 |
| 日期必填 | 无 | 无 | 新增、编辑 |
| 新增就诊时日期可以为空吗 | 无 | 无 | 无 |
| 新增住院（负例） | 无 | 无 | 无 |

MiniSearch 换为 OR 时，“新增住院”误召回新增就诊。推荐精确 ID 和别名优先，中文分词找候选，再按业务对象、动作、字段及关联边扩展。测试 Agent 可先把问句拆为“新增就诊、日期、必填”检索，读到条件与证据后再作答。面向人的入口还需要问句测试。三页小样本无法评出通用搜索优劣。

**完整接入 OpenWiki 的判断**　只在隔离工作区写入，关闭默认遥测并验证无外发。用同一个跨仓规则，试验外部生成记录导入、宿主读取、带证据查询、删除来源、重建和回滚。要求 ID 与条件无损、V0 可回查、V1 不再返回已撤销结论、检索不会漏掉关键中文短语。若通过且减少自建维护量，优先采用现成发布层。未通过时，继续使用按版本保存的结构化记录、Markdown 和可重建索引。

## 4. 仍值得保留的成套方案

以下均为源码或说明核查，未跑完整链路。表内同名 CodeWiki 来自不同作者，不能相互套用能力或许可证。

| 何时考虑 | 方案与可借用的实现 | 当前决定 |
| --- | --- | --- |
| 需要一个现成的领域地图作效果对照 | [Understand Anything · 业务域分析](https://github.com/KnowifyLab/Understand-Anything/blob/865ea118445ac0455f96ad2b2af037663e428c1b/understand-anything-plugin/agents/domain-analyzer.md#L32-L113) · MIT。域、流程、步骤和规则的组织很接近目标 | 选作**整套领域发现对照**。[上下文采样](https://github.com/KnowifyLab/Understand-Anything/blob/865ea118445ac0455f96ad2b2af037663e428c1b/understand-anything-plugin/skills/understand-domain/extract-domain-context.py#L31-L37)有文件和行数上限，需另补未涉及入口和规则证据 |
| 重复分析代价过高 | [FSoft-AI4Code/CodeWiki · MCP 分析](https://github.com/FSoft-AI4Code/CodeWiki/blob/bfa95b6b201a12164e8713d4a802639a1c9a6dbe/codewiki/mcp/tools/analysis.py#L355-L402)和[组件差异](https://github.com/FSoft-AI4Code/CodeWiki/blob/bfa95b6b201a12164e8713d4a802639a1c9a6dbe/codewiki/src/be/updater/graph_diff.py#L219-L272) · MIT | 比较签名、正文、关系和重命名。先拿其分析层与 Git 文件差异对照，衡量节约的重提取量及漏刷量 |
| 技术栈多，需管理多个插件 | [doxiebuilds/codewiki · 提取器接口](https://github.com/doxiebuilds/codewiki/blob/57abff1abf52ea6228b7ebb59851798cf5a25127/codewiki/indexer/domain/base.py#L21-L68) · MIT | 复用提取器注册和排序思路。[内置规则](https://github.com/doxiebuilds/codewiki/blob/57abff1abf52ea6228b7ebb59851798cf5a25127/codewiki/indexer/domain/builtin.py#L219-L247)对路径写法有假设，须按真实栈做反例 |
| 大仓引用回溯耗时过高 | [CodeGraphContext · 有界调用遍历](https://github.com/CodeGraphContext/CodeGraphContext/blob/4884fc0918c9643d1195a1b5c7231c65c41d5133/src/codegraphcontext/tools/bounded_calls.py#L205-L239) · MIT | 参考有上限的图搜索。达到上限须报告未展开范围。只在实测需持久索引时与 codebase-memory-mcp 二选一 |
| 内网多人门户成为刚需 | [AIDotNet/OpenDeepWiki · 多仓文档工具](https://github.com/AIDotNet/OpenDeepWiki/blob/00e779ca1ba2f9654296420acd24ff783d6fa132/src/OpenDeepWiki/Agents/Tools/ChatMultiRepoDocTool.cs#L94-L132) · MIT | 与 OpenWiki 对比权限、浏览和多仓查询，优先消费已发布知识，避免平台重新生成第二份产品事实 |
| 需要通用代码 Wiki 作为基准 | [AsyncFuncAI/deepwiki-open · 页面生成提示](https://github.com/AsyncFuncAI/deepwiki-open/blob/ae9300cac413ff3bdac963043859b299410a5f24/api/services/wiki/prompts.py#L25-L59) | 可作基准。按页面组织相关文件无法保证每个条件、结果及异常都有独立证据 |
| 团队已有 GitNexus | [GitNexus 许可说明](https://github.com/nxpatterns/gitnexus/blob/76b53c0f3a1d8ca48416d5067e628adefa652792/README.md#L208-L213) | 该快照声明 PolyForm Noncommercial，商业使用另有安排。单列为可读源码候选，不列入默认企业开源依赖 |

## 5. 最小实施范围和升级条件

### 八个维度交给谁

| Wiki 维度 | 上游能给的输入 | 项目需要补齐的判断 |
| --- | --- | --- |
| 能力与入口 | codebase-reverse、Feature Inventory、路由和接口清单 | 同一目标的多个入口合并，新增和编辑保留独立行为。未深入的能力标为仅盘点 |
| 适用条件与准备 | aidocs、角色注解、开关、页面守卫 | 按具体配置说明能否操作、所需数据从哪个既有入口获得。缺少账号配置时标未知 |
| 业务对象与状态 | 类型、枚举、契约、状态写入候选 | 追踪同一业务标识、前态、动作、结果。枚举值不能单独证明可达转换 |
| 字段与规则 | 编译器、Swagger Parser、隐含规则清单 | 区分 UI / 接口 / 服务约束，保留冲突、共享定义和生效条件 |
| 行为与观察点 | aidocs 的交互追踪、分层证据清单 | 分开保存不可提交、提交中、被拒绝、跳转、回查等有依据的行为 |
| 关系与影响 | 编译器引用、oasdiff、可选图索引 | 建立双向关联，解释共享原因、传播路径及不确定处 |
| 接口与协作 | 客户端调用、接口契约、agentforge-graph 匹配方法 | 处理网关、同名接口、字段映射、消息关联及完成信号。只有发送端时保留断点 |
| 端到端旅程 | ekuttan/codewiki 跨仓追踪、导航目标、ductus 检查思路 | 按业务对象、前后条件、角色交接和可见终点拼接。没有证据的步骤不补写 |

**最小定制边界**　同一产品快照下汇总各工具候选，每条带仓库提交、相对路径、位置、提取器版本和支持范围。按业务身份生成稳定 ID。保留每项判断的支持证据、冲突与未知。由这些记录派生产品地图、功能页、规则页、旅程页和 Agent 可查的关系索引。详细字段遵循[现有 Schema](05-wiki-schema.md)。先用文件和可重建索引，不增加独立图服务。测试阶段只改变读取重点。

### 下一轮只做三组取舍

| 顺序 | 同条件比较 | 引入或停止条件 |
| --- | --- | --- |
| A · 功能与证据 | 同一 V0、同一宿主和模型预算。直接查源码，对比整套领域发现，再对比静态候选加本报告的两份核心提取规范 | 闭卷抽查未提前点名的功能、共用规则、失败分支和引用支持率。只保留能增加正确记录或降低复核时间的步骤。若整套方案达标且成本更低，采用整套方案 |
| B · 跨仓与旅程 | 在同一源文件白名单下，对比原生解析加契约、补丁后路由模块和最匹配的一款图工具。加入同名不同路径、同路多服务、动态开关、跨角色和异步交接 | SDV 能找回共享编辑规则，SIT 不把同名接口接错，SVT 能按同一对象走到可复核终点。出现无依据的成功结论或不报告断链，阻止自动发布该条知识 |
| C · 查询与演进 | 同一批记录，对比本地索引与 OpenWiki。回放真实字段变化、只移动行号、单仓删除、跨仓不同步和回滚 | 记录中文关键事实召回、负例误报、误过期、旧事实残留、人工分钟、模型用量和构建耗时。出现跨版本串读或撤销失败，暂不接管发布 |

**如何作最终决策**　先检查版本隔离、只读、无外发、许可和证据完整性，再以新增正确行为数、漏报和人工维护量比较剩余选项。若局部适配开始复制上游的大部分逻辑，优先回到原组件或贡献小补丁。最终价值按[独立试点](04-pilot.md)检验测试点查漏、用例复用判断和 E2E 步骤质量。历史用例与新增需求仅在下游对照中出现。本轮没有验证真实业务收益、私有化部署、跨角色异步旅程或大仓成本。

## 0.8 开发复核

本轮保留[前期选型及固定版本](12-autonomous-inspection.md#复用了什么)的分层引入方式，围绕八维中最容易混淆的条件、对象状态和功能关系增加校验。具体责任如下。

| 采用方式 | 项目或机制 | 本轮交付 |
| --- | --- | --- |
| 执行依赖 | [Swagger Parser](https://github.com/APIDevTools/swagger-parser)、[YAML](https://github.com/eemeli/yaml) | 通过 [contracts](../src/contracts.ts) 在通用 Agent 流程中复用现有静态解析器。无需专用适配或运行服务。读取清单中的本地声明并按方法与路径模板对照交互，保留来源区间、歧义和未匹配项 |
| 执行依赖 | [MiniSearch](https://github.com/lucaong/minisearch)、[Ajv](https://github.com/ajv-validator/ajv) | 分别用于查漏时定向检索生产源码、按具体操作条件召回行为，以及校验提交与 Wiki 结构。跨记录约束由本项目检查 |
| 改编工作清单 | [xsoway 隐含规则检查项](https://github.com/xsoway/codebase-graph-prd-rules/blob/a5c66186209eae93d76aa642a27fff90d3e2d823/codebase-graph-business-rules/references/hidden-rules-checklist.md) | 沿用六类回源方向，新增按条件、状态和影响选择检索方向。保留[原许可](../third_party/hidden-rules-LICENSE.txt) |
| 复用方法 | Feature Inventory、aidocs、codebase-reverse、ductus、OpenWiki | 沿用功能清单、入口到反馈、单项行为及其分支、逐步交接、声明与证据分离。操作条件、状态分支和影响三类分项证据从宿主提交产生。未把这些项目作为运行服务接入 |

Skene 候选排序不负责构造跨角色交接。Pecto 在既有调查中缺少可核实版本，未加入依赖。多来源检索和 Wiki 存储仍可另行评估。对本轮引擎来说，替换引擎或部署额外图服务缺乏足够的结果依据。

在双仓首轮中继续沿用上述复用方式。针对仓库中没有完整本地契约的情形，新增[交接核查](../src/handoffs.ts)，仅从已取证交互中按方法和路径模板选组。按原始请求、接收操作、状态写入和回查逐项核对，不按路径推断业务对象等价。目标和反馈分项检查沿用当前的结构校验及来源绑定，不增加产品或语言解析器。范围和限制见[双仓试验](../examples/linkding/README.md)。
