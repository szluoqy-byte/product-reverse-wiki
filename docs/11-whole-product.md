# 11 · 无指定流程的全产品逆向与 Petclinic 八维验证

> 版本说明　本文的已录制实验保留当时的格式、结果与限制。新项目按[存量知识约定](17-knowledge-boundary.md)和[现行提交协议](../.agents/skills/reverse-product-knowledge/references/submission.md)执行。旧样例中的测试操作和判据不应写入新 Wiki。

[首页](../README.md) · [八维模型](05-wiki-schema.md) · [开源调研与原始链接](06-open-source-selection.md) · [宿主 Skill](../.agents/skills/reverse-product-knowledge/SKILL.md)

## 结论与使用边界

本文记录 v0.6 的双仓试验。这里的第二版使用过评审反馈。新一轮在打开参照前完成所有修订，逐任务复查协议和结果见 [12 · Fider 盲测](12-autonomous-inspection.md)。

这次只给发现 Agent 两个固定版本的生产源码范围。它发现了 5 个业务域、12 个特性、46 项能力，提出 13 条旅程。三个并行任务又找到一条接口直接回查路径。最终有 45 项能力可展开、1 项仅有声明、14 条有交接证据的候选旅程。独立初评暴露的主要弱点是对象和关系，尤其是提交后服务端如何重新匹配关联数据。

测试设计人员可先按业务域查现有能力，再按 SDV 查看条件、字段、分支和观察结果，按 SIT 找交接和关联影响，按 SVT 复用现有操作与回查。技术细节仅在影响外部行为或验证路径时进入 Wiki。历史用例由测试设计 Agent 单独检索。当前发布前基线不吸收新需求文本、开发分支、用例或预期结果。

### 查看实际交付

```bash
pnpm install --frozen-lockfile --ignore-scripts
pnpm run demo:full
pnpm run test:full
```

运行示例会按需取得公开样本的固定提交，重放已保存的发现、提取、跨域合并、复查结果。打开 `out/petclinic-full/audit.md` 对照两轮 Wiki、每项参照的源码位置、关联记录 ID 与判定说明。`audit.json` 和 `first-audit.json` 供程序读取。构建都在预览目录中，不切换当前基线。示例每次保留独立的任务工作目录，输入及生成器版本相同时复用相同构建。

- [源码清单](../examples/petclinic/full.json) 中客户端 [ca185ae](https://github.com/spring-petclinic/spring-petclinic-angular/tree/ca185ae6221dbe365f683bf5f339e8e949eb7000/src) 选择 `src`，服务端 [226abcd](https://github.com/spring-petclinic/spring-petclinic-rest/tree/226abcdc12baa65f2f1cf4f49f2733d4319b7324/src/main) 选择 `src/main`。快照 `S-8efe2bab424ae0e62653`。两仓配套发布情况、实际配置、数据库和运行反馈均未实测。
- [发现计划](../examples/petclinic/full/plan.json) 与[初次提交](../examples/petclinic/full/)是这次运行的输出。三组任务分别覆盖主人与访问配置、宠物与就诊、兽医及基础资料。目录归属可以交叠。同一任务能跨仓，同一领域也能由多个任务共同完成。
- [独立参照](../examples/petclinic/evaluation/reference.json) 在提取者看到结果前从同一快照单独建立。[首轮判定](../examples/petclinic/evaluation/first-review.json)、[补查记录](../examples/petclinic/evaluation/revisions.json)和[补查判定](../examples/petclinic/evaluation/review.json)分别保存。评审是隔离上下文的 Agent 评审，尚未由产品专家独立验收。

## 八维覆盖

| 维度 | 补查后条目 | 首次明确命中 / 参照 | 首次部分 | 首次遗漏 | 补查后命中 | 首轮主要问题 |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| 功能 | 46 | 42/42 | 0 | 0 | 42/42 | 按外部结果分组，多个入口可共用一个参照 |
| 适用条件与准备 | 24 | 11/16 | 5 | 0 | 16/16 | 页面预加载、配置分支、创建操作的角色证据不足 |
| 对象与状态 | 13 | 5/15 | 6 | 4 | 15/15 | 未表达分页字段、表单初始值、本地删除标记和对象基数 |
| 字段与规则 | 67 | 22/22 | 0 | 0 | 22/22 | 抽查命中，无法外推所有组合约束 |
| 行为与结果 | 67 | 15/17 | 1 | 1 | 17/17 | 角色名前缀处理和字段错误反馈不完整 |
| 关系与影响 | 70 | 5/13 | 4 | 4 | 13/13 | 多段归属、按名称重新关联、删除影响不够具体 |
| 交互 | 45 | 36/37 | 0 | 1 | 36/37 | `GET /oops` 只有契约声明，保留为清单项 |
| 用户旅程 | 14 | 13/13 | 0 | 0 | 13/13 | 样本偏向成功路径，只有两条旅程显式连出分支 |
| 合计 | 346 | 149/175 | 16 | 10 | 174/175 | 初评反映首次提取情况，补查反映已知缺口的修复 |

首次部分覆盖不计为命中。功能参照是独立审阅者按外部结果盘点的 42 项，交互枚举版本内 OpenAPI 的 37 个操作，另外六维均为抽样。评审只认同维、有来源且明确描述该事实的条目。一个对象可以支持多项检查，一个操作也能在不同场景有多条交互。因此不能用 Wiki 条目数除以参照项数。合计按检查点计数，不能据此推断整个产品的召回率、精确率或运行正确率。

### 具体能查到什么

| 业务域 | 特性 | 能力数 | 被旅程步骤直接使用 |
| --- | --- | ---: | ---: |
| 诊所访问 | 应用入口与导航、账号与角色权限、请求异常反馈 | 8 | 1 |
| 主人档案 | 主人查找与联络信息、主人资料维护 | 7 | 5 |
| 宠物档案 | 宠物查阅、宠物登记与维护、宠物类型目录 | 14 | 8 |
| 就诊记录 | 就诊历史查阅、就诊登记与维护 | 7 | 5 |
| 兽医管理 | 兽医名录、专科目录 | 10 | 8 |

- **跨域回查**　`host.care.recordvisit` 有 12 步。从 Owners 搜索并选择主人，在其宠物行进入 Add Visit，填写日期和描述，保存后重读原主人详情，在原宠物下核对本次记录。同日同描述可能重复，应结合返回的就诊编号。另有 `host.care.directvisit` 按返回编号直接读回。两条路径对回查身份的保证不同。
- **跨入口影响**　新增或编辑兽医时，页面按编号选专科，服务端按名称重新匹配。同名专科可能改变最终关联。删除类型可能影响已有宠物和就诊，需结合实际持久化实现。读取主人详情有七个调用场景，共用操作但保留各自目的。
- **不要把空列表当作业务事实**　JDBC 的宠物分页读取未加载就诊，返回空集合不能证明宠物没有就诊。主人搜索没有可用数据时也可能显示无匹配提示。页面反馈、服务响应和实际记录要分别确认。

13 条旅程具备回查链，其中 4 条直接回查，9 条间接回查。另 1 条为搜索并查看详情。旅程步骤涉及 27/46 个能力，其余包括仅接口能力、单步入口及删除动作等，未统一编造成完整流程。自动检查发现 11 条跨任务关系、41 条有多仓来源的交互和 4 条只有单仓来源的交互。多仓取证不能证明调用在运行环境成功。

### 源码范围

分片按每段最多 1,800 行计算，212 个文本文件共 23,405 行，形成 14 个片段。客户端选中 107 个文件、直接引用 77 个，服务端选中 105 个、直接引用 86 个。共有 705 处去重证据位置。分派覆盖全部选中文件，仍有 49 个未被直接引用，包含样式、字体、配置、资源、数据和辅助代码。另有非 UTF-8 德语资源 `messages_de.properties` 被跳过。完整范围见 `brief` 和 `coverage`。文件分配、源码引用、语义覆盖和真实执行是四种不同的度量。

## 新产品怎么接入

### 方式一 · 已有交互式 CodeAgent

给宿主一份项目 JSON，指定产品名及仓库路径、标识、完整提交、生产范围。省略 `adapter`。在项目目录使用 `reverse-product-knowledge`，要求从全产品开始。宿主自主拆分，多 Agent 不可用时可顺序执行。发现阶段不传业务流程、历史 Wiki 或样例答案。

```bash
pnpm cli brief project.json
pnpm cli survey project.json
pnpm cli survey project.json <片段ID>
pnpm cli dispatch project.json work
pnpm cli dispatch project.json work <任务键>
pnpm cli build project.json out/product --suite work
pnpm cli coverage out/product --build <构建ID>
pnpm cli verify out/product --build <构建ID> --project project.json
```

`survey` 枚举读取范围，宿主按需读取分片或通过 `packet / locate` 双向追踪。发现 Agent 生成 `work/plan.json` 后才能派发。每个执行者交付 `work/<任务键>.json`，汇总者可再交付 `work/connections.json`。交付物是有来源的声明数据。任务间允许引用其他任务已交付的 ID，最终在整套数据中验证。单独编译引用了邻居的任务可能因缺少依赖失败。

### 方式二 · 程序调用现有 Agent Runtime

使用 [runProduct](../src/run.ts) 的回调接口，或通过命令指定一个本机可信宿主模块。宿主模块会在本机执行，只从受信任的工具目录加载。不要从待分析仓库自动加载代码。模型、鉴权及会话隔离由宿主管理，同一个宿主模块适用于不同产品。

```bash
pnpm cli run project.json work-new out/product --agent ./runtime.ts --parallel 3 --rounds 1
```

导出 `default async function agent(job, tools)`。`tools.brief()` 提供提取规范和 Schema 路径，`tools.chunk(id)`、`tools.packet(repo,path,{start,limit})`、`tools.locate(term,options)` 只读所选快照。没有强制模型供应商或在线服务。Runtime 需把工具提供给模型并返回解析后的 JSON。仓内示例 [scripts/full.ts](../scripts/full.ts) 使用已记录的输出演示回调，不能直接用于推理新仓库。

| job.phase | 宿主收到 | 宿主返回 |
| --- | --- | --- |
| `discover` | `survey`，仓库、文件、分片范围 | [discovery.v3](../schemas/discovery.schema.json)，每个目标附来源 |
| `extract` | 当前任务、目标、可见文件、来源、邻居目标 | [semantic.v2](../schemas/semantic-input.schema.json)，含七类基础记录与旅程 |
| `connect` | 各任务记录摘要，可通过 `tools.part(id)` 读取完整任务 | 新增跨域关联或新旅程的语义包，无增补返回 `null` |
| `review` | 初次构建后的 `report` 与轮次，可读取各任务 | `{任务键: 修订后的完整任务包}`，只返回改动的任务，无修订返回 `null` |

`work-new` 为不存在的目录，父目录需存在。每轮补查生成 `revision-N`，保留初次发现和审阅前的交付。任务执行失败时停止派发新任务，等待在途任务结束。检查已落盘的结果后用 `dispatch` 查缺件，补齐再用 `build --suite` 重建。缺少整个任务、存在未分配文件、来源不符或图中有断边会中止构建。已规划但缺乏证据的单项能力或目标进入补查清单，允许预览。没有独立参照时只能报告结构检查，不能声称未知产品召回率。

### 合并与核查的分工

1. **按证据合并**　来源短名只在任务文件内有效，按仓、路径、起止行、锚点去重，同时改写步骤边和回查依据。同 ID 同字段合并来源和缺口。不同语义拒绝覆盖。同名不同 ID 只建议核对，由 Agent 判断能否合并。重复交互按调用意图区分。
2. **按任务查漏**　`coverage` 中 `follow_up` 提示未交付能力、仅盘点入口、未连通目标、孤立实体或规则等。`wording` 列出同 ID 目标变更，`review` 列出同名候选。检查额外发现、单仓交互、无证据文件、对象属性、分支和回查。独立入口和没有回查需求的只读操作可以合理保留。先核对来源，再决定是否补齐。
3. **按独立参照评审**　另一审阅者在看到提取结果之前建立 `audit.v1`，每项含 `id, dimension, label, source`。用下列第一条命令取得 `review` 模板和 `leads` 线索。每条 `decisions[参照ID]` 填 `{status,ids,note}`。只把有同维证据的 `hit` 计入明确命中。`partial` 与 `missing` 须写理由，遗漏的 IDs 为空。源码区间不交叠的命中需说明来源差异。未评审项单列，参照或知识内容变更后旧评审失效。

```bash
pnpm cli audit out/product reference.json --build <构建ID> --project project.json
pnpm cli audit out/product reference.json review.json --build <构建ID> --project project.json
```

### 开源复用与剩余风险

沿用[前期选型证据](06-open-source-selection.md)。本轮把 Feature Inventory 的入口与遗漏反查、ekuttan/codewiki 的多仓分工与跨组件追踪、codebase-reverse 的单功能深挖、OpenWiki 的来源和待审更新、ductus 的流程可达性思路写入宿主任务和本地校验。实际依赖复用 Ajv 校验 Schema，沿用 MiniSearch 检索、既有 Git 快照、交接和回查验证器。未把上述项目整套安装为强依赖。没有按语言、框架或 Petclinic 业务名称新建提取器。

本次验证覆盖固定的 Angular 与 Java 双仓样本。既有其他语言回归继续运行。本轮没有测量新产品首次推理的跨模型方差、成本、时间或同一任务重复发现的一致率。建议下次用未见产品冻结参照，优先增加空数据、权限拒绝、删除、重复名称和失败恢复等分支检查。
