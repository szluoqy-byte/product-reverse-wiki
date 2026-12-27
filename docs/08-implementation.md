# 08 · 第一版实施结果与运行说明

> 本页保留 v0.3 的专用试点和盘点模式作为对照。接入新产品请看 [v0.4 通用接入](09-general-extraction.md)。现在省略 `profile` 会使用 `general`，无需为新产品编写业务适配器。

[首页](../README.md) · [按知识维度选型](07-dimension-review.md) · [清单](../examples/petclinic/project.json) · [CLI](../cli.ts) · [双仓回放测试](../pilot/petclinic.test.ts)

本版先验证一件事。对已经选定的代码版本，能否从原有操作找到关联入口、拿出有条件的观察点，并在依据被删除后撤回相应结论？

## 1. 这一版给测试人员什么

公开快照使用 Angular 前端 `ca185ae6` 和 Spring REST 后端 `226abcdc`，二者为分析组合，未核实共同发布。框架的静态信息由解析器读取。中文领域词汇、部分业务标识和交接条件由 [Petclinic 适配器](../src/petclinic.ts)定义，运行时逐项核对来源。无法证明连接时缩小输出范围。

| 维度 | 本次产物 | 如何解读 |
| --- | --- | --- |
| 能力与入口 | 60 项记录，5 项展开，55 项仅盘点 | 22 条带组件的路由、37 个契约操作，另有 1 个嵌入主人详情的就诊列表。这些入口可以重叠，不能按总数认定有 60 个独立产品功能 |
| 适用条件与数据准备 | 7 组条件 | 区分已有主人、该主人名下有目标宠物、已有可编辑就诊。服务角色注解与默认配置分别保留，实际账号和部署开关待核对 |
| 业务对象与状态 | 主人、宠物、就诊记录 | 在多个步骤间复用对象标识。没有依据的状态集合保持为空，界面跳转不记作业务状态迁移 |
| 字段与规则 | 64 条规则 | 覆盖多个界面和接口的可解析部分。`visit.date` 能查到新增初值、界面必填及接口请求约束。跨层保存独立规则及连接依据 |
| 行为与观察 | 11 条 | 区分进入、提交被禁用、请求正常返回、异常反馈与结果回查。静态推断随记录返回 |
| 关联与影响 | 142 条显式关系 | 包含入口引用规则、跨层字段对应等细粒度边。`related visit.create` 先返回编辑等关联入口。按关联理由判断后续调查范围 |
| 接口与协作 | 新增、编辑 2 条跨仓交互 | 新增页命中 `addVisitToOwner`。编辑保存代码含 204，契约的响应列表未列出 204，记录为差异，保留两处依据 |
| 端到端旅程 | 1 条候选旅程 | 5 步正常路径，另有日期为空、提交异常两个出口。静态代码无法证明实际执行通过 |

盘点口径来自 [清单](../examples/petclinic/project.json)选中的 78 个前端文件和 4 个后端文件。24 条路由声明中有父级分组和通配页。13 个表单、31 处 HTTP 调用均为解析线索。未支持的动态路径、自定义校验和复杂字段组合写入 `manifest.json` 的 `coverage`，没有据此生成“没有限制”的结论。

**实际操作示例**　测试人员可从 Owners → Search 查到主人，进入详情，按宠物名选择 Add Visit，填写 Date 和 Description 并提交。正常返回后，在原主人的同一只宠物下按本次描述核对 Visit Date 与 Description。若无法区分同名数据，应先确认可用标识。错误分支不能单凭界面提示判断是否已写入。

## 2. 运行与读取

已在 macOS arm64、Node.js 24.24.0、pnpm 11.25.0 和 Git 环境验证。工作目录为本项目根目录。使用工具依赖锁，不安装被测项目依赖，不运行其构建脚本。普通构建不下载代码，不调用模型。

```bash
pnpm install --frozen-lockfile --ignore-scripts
pnpm test
pnpm demo
pnpm run test:pilot
pnpm cli verify out/petclinic --project examples/petclinic/project.json
```

只有示例准备脚本会从 GitHub 拉取缺失的两个公开提交至 `.local/inputs`。内部项目直接使用本地 Git 清单和 `build`。一次构建生成一个新目录。相同输入、生成代码、依赖锁和工具运行版本复用同一构建。复用前校验证据和输出。读取时默认按 `current.json` 选择，可用 `--build` 固定。

```text
out/petclinic/
  current.json
  builds/<build_id>/
    manifest.json        生成版本、各维数量、已展开范围、扫描和限制
    knowledge.json       供测试设计 Agent 读取的八维产品记录
    evidence.json        提交、文件、行号、定位标记、Git blob
    wiki/index.md        按功能、旅程、对象、问题进入
    wiki/features/       仅为深入分析的功能生成详情
    wiki/journeys/       条件分支、数据交接与终点
    wiki/objects.md      规则与复用方
    wiki/gaps.md         未确认处和差异
    wiki/evidence.md     记录到来源的索引
```

Agent 可以按下列顺序使用 JSON 命令。查询只读选中的构建，不把查询内容写回产品知识。

```bash
pnpm cli search out/petclinic '新增就诊时日期可以为空吗'
pnpm cli describe out/petclinic B.empty --stage SDV
pnpm cli search out/petclinic visit.date
pnpm cli related out/petclinic visit.create --limit 20
pnpm cli describe out/petclinic visit.edit --stage SIT
pnpm cli trace out/petclinic X.edit --limit 100
pnpm cli describe out/petclinic visit.create --stage SVT
pnpm cli journey out/petclinic J.create
```

`search` 返回候选及命中理由，`describe` 将对应阶段的内容提前，`related` 保留正向与反向引用，`trace` 返回证据位置，`journey` 展开行为、上下文与数据交接。`results` 默认最多 10 项，结合 `total`、`truncated`、`status` 和 `gaps` 读取。关键词未命中仅表示在当前范围内未找到，不能推断产品没有此能力。增加 `--limit` 可展开更多结果。`verify` 不带清单时只查已发布文件和记录一致性，带清单还核对来源版本、Git blob 和行号边界。无法依靠结构校验保证业务解释正确。

## 3. 接入另一个现有系统

用 `inventory` 模式先盘点。以下是结构示意，提交值应替换为本地 Git 仓已有的完整提交 ID。仓库可以只配一个，也可以配置多个。路径相对清单文件。内网仓省略 `github`，输出不生成外链。

```json
{
  "product": "订单系统",
  "profile": "inventory",
  "repos": {
    "portal": {
      "path": "../portal",
      "repository": "portal",
      "commit": "<前端完整提交ID>",
      "adapter": "angular",
      "include": ["src/app"]
    },
    "orders": {
      "path": "../orders",
      "repository": "orders",
      "commit": "<后端完整提交ID>",
      "adapter": "openapi",
      "include": ["contracts/openapi.yaml"]
    }
  }
}
```

```bash
pnpm cli build project.json out/orders
pnpm cli verify out/orders --project project.json
pnpm cli diff out/orders "$OLD_BUILD" "$NEW_BUILD"
pnpm cli select out/orders "$OLD_BUILD"
```

- **来源**。清单只允许显式仓库、版本、范围及适配器。直接读取指定提交的普通 Git 对象，跳过链接及常见测试、文档和示例路径。路径规则不能识别伪装成生产代码的材料，需选定可信的生产根和版本。清单不接受需求、用例或外部指令。内部使用需自行限制输出目录访问权限。
- **解析**。通用 Angular 适配器支持静态路由数组、可解析的展开和子路由、部分信号表单及注入式 HttpClient。OpenAPI 适配器读取本地 YAML/JSON，支持本文件引用、部分 allOf 和 JSON 请求顶层字段。禁用外部引用。其他框架、分散契约、运行期注入及复杂动态配置均需补充适配。
- **产品语义**。`inventory` 生成入口、规则、引用和证据。其余维度在无可靠证据时留空。`petclinic` 使用明确的文件名、框架绑定和针对该应用的窄匹配规则。该模式仅用于旧样例回放。重命名、重构和条件变化可能导致漏报或误判。
- **更新**。为新增需求设计测试期间固定旧构建。只有选定下一个产品基线后，才更改清单并再次构建。`diff` 区分新增、撤销、语义变化、仅定位变化及引用影响候选。`select` 复核已发布产物后切换当前指针。当前为单写者全量重建，尚未实现按文件的增量重算、跨构建改名跟踪和多人审批。
- **边界**。本版不接入历史用例库，不读取新增需求，不生成测试用例，不推断测试覆盖。没有引入宿主绑定、通用代码图、OpenWiki 服务和模型推理。没有验证真实测试设计收益、跨角色异步业务、完整生命周期或内网多租户部署。

## 4. 实现与可证伪检查

| 部分 | 已落地 | 反向验证 |
| --- | --- | --- |
| [输入](../src/source.ts)、[发布](../src/build.ts) | 固定提交、版本目录、产物检查、切换当前指针 | 工作区变更和 HEAD 前移不污染 V0，失败版本不覆盖当前结果 |
| [Angular](../src/angular.ts)、[OpenAPI](../src/openapi.ts)、[入口与规则](../src/inventory.ts) | 用 TypeScript 和 Angular 原生解析器定位同一声明，用 Swagger Parser 与 YAML 源位置解析契约 | 删除共享日期校验后两个界面的原禁用分支消失，接口必填仍在 |
| [就诊适配](../src/petclinic.ts) | 按客户端基址、方法、路径、参数及服务分支连接，按业务标识组织步骤 | 移除按钮绑定、变更列表数据源或基址时，不再产生完整旅程 |
| [验证](../src/validate.ts)、[差异](../src/diff.ts) | Ajv、跨记录引用、状态、步骤可达、出口、证据行号及影响路径 | 文件头增加空行仅改变位置，断边、无出口或失效来源不通过 |
| [阅读层](../src/views.ts) | MiniSearch 中文分词、显式引用和 Markdown 阅读页 | 空日期问句优先找回 `B.empty`，“新增住院”负例未命中 |

公开实验只校准这套实现。是否降低测试遗漏和重复设计，仍须在独立需求、历史用例和人工评审条件下按[试点计划](04-pilot.md)比较。
