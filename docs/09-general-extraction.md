# 09 · 从固定版本源码恢复产品操作与关联

> 本页记录 v0.4 的框架解析和首轮宿主实验。v0.5 增加独立于框架的 Agent 提取路径、数据交接与回查校验。新接入请参看 [跨语言业务语义归纳](10-semantic-agent.md)。

[首页](../README.md) · [八维知识模型](05-wiki-schema.md) · [开源选型](06-open-source-selection.md) · [跨产品回放](../acceptance/general.test.ts)

## 1. 新产品怎么接入

v0.4 默认使用 `general`。每个产品只维护一份清单，声明产品名、仓库、完整提交、技术类型和生产文件范围。清单不能填写功能名、业务分支、字段映射、流程步骤或自定义执行命令。产品名称、仓库键都不参与业务判断。新需求、历史用例和正在开发的变更由下游处理，知识输入保持为变更之前的 V0。

| 已有材料 | 接入方式 | 输出边界 |
| --- | --- | --- |
| Angular 生产代码 | `angular`，包含应用启动文件、路由、组件、模板、客户端和基址配置 | 自动盘点，支持的表单展开为条件、操作、字段规则和反馈。有声明不保证实际可见 |
| 随版本管理的 OpenAPI | `openapi`，读取 YAML 或 JSON 文件。整仓可发现 `specs/` 下的 `openapi.yml`、`openapi.yaml` 或 `openapi.json`，手动限定包含范围时须选中该文件 | 盘点接口与请求字段约束。匹配前端后才关联到操作。契约没有证明后端已实现 |
| Python、Java、Vue 等其他源码 | `source`，指定允许取证的生产代码目录或文件 | 由宿主 Agent 使用同一套规则按需归纳。单独配置 `source` 不会自动生成产品行为 |
| 上述任意组合 | 各仓独立命名，统一知识包。原生提取和宿主候选可以同时出现 | 候选能引用已有 ID，不能覆盖原生记录。需复核同义项与矛盾项 |

**选范围。** 以 [Conduit 清单](../examples/conduit/project.json) 或 [Petclinic 清单](../examples/petclinic/general.json) 为模板，内网仓省略 `github`。`path` 相对清单目录，可指向普通或裸 Git 仓。`include` 填写仓库根下的路径，保留业务运行需要的配置，避免包含文档、凭据、测试和样例。一个产品的各仓提交需要由使用方确认配套关系，分支名和未提交文件都不能构成基线。路径过滤是辅助措施，不能识别伪装在生产源文件里的其他材料。

**构建和查询。** 普通构建直接读取本地 Git 对象，不拉取依赖，不运行目标仓脚本，不调用模型。`packet` 输出同一快照的文件索引，可在构建前检查实际选中范围。

```bash
pnpm cli packet project.json
pnpm cli build project.json out/my-product
pnpm cli verify out/my-product --project project.json
pnpm cli search out/my-product "页面上的操作名称"
```

按返回的 `wiki/index.md` 进入。用 `manifest.json` 的 `coverage` 检查 `selected`、`unmatched`、`notes`。`traced` 逐项列出进入深入分析的表单路径、操作 ID、匹配契约、回查目标和第一处中断原因 `stopped`。未出现在该数组里的界面仍可能只有入口盘点。自动构建会更新该输出目录的 `current.json`。测试设计任务应固定 `--build` 读取选定的旧基线。相同输入和生成器复用产物，变更后全量重建，可用 `diff` 比较，局部增量重算尚未实现。

## 2. 测试人员应该怎样读 Wiki

以文章标题规则可能变化为例。先从旧版的“新建文章”找到“编辑文章”，然后分别核对字段约束和最后的可观察结果。是否要调整已有用例由测试设计 Agent 结合新增需求及独立用例库决定。

| 阶段 | 从旧版查什么 | 本次找到的证据及边界 |
| --- | --- | --- |
| SDV | 入口、数据准备、输入、禁用与失败分支 | [编辑器](https://github.com/realworld-apps/angular-realworld-example-app/blob/a7a19c511b0b25aab1d929a4c0fe6ba55aaeff5c/src/app/features/article/pages/editor/editor.component.ts#L73-L94)使用同一个 Publish Article 按钮，按当前路由是否提供 slug 选择新增或更新。共享表单值得联查 |
| SIT | 请求对应哪个契约，传递哪些值，哪里有差异 | [客户端](https://github.com/realworld-apps/angular-realworld-example-app/blob/a7a19c511b0b25aab1d929a4c0fe6ba55aaeff5c/src/app/features/article/services/articles.service.ts#L27-L44)分别发出 `POST /articles` 和 `PUT /articles/{slug}`。在[契约](https://github.com/realworld-apps/realworld/blob/4248dbe042138a357578c15a655a38c12abba353/specs/api/openapi.yml#L583-L612)中，新增的标题、描述、正文为必填，更新未列出相同的必填要求。不能由此断言允许空字符串或界面必然拦截 |
| SVT | 怎样回到本次提交的同一对象，用户在哪里核对 | 两个入口都用正常响应里的 slug 导航。[详情页](https://github.com/realworld-apps/angular-realworld-example-app/blob/a7a19c511b0b25aab1d929a4c0fe6ba55aaeff5c/src/app/features/article/pages/article/article.component.ts#L68-L80)按该参数回查。保留标题和正文作为可比对值，提交失败进入单独分支。未证明持久化成功 |

```bash
pnpm cli search out/conduit 'New Article'
pnpm cli describe out/conduit ui.72713c759e98 --stage SDV
pnpm cli related out/conduit ui.72713c759e98 --limit 30
pnpm cli describe out/conduit ui.325b62858552 --stage SIT
pnpm cli journey out/conduit 'Edit Article'
pnpm cli trace out/conduit J.9290a0dad9c9 --limit 100
```

## 3. 哪些判断可复用

同一个[组装模块](../src/general.ts)消费技术提取器输出的结构化事实。界面词汇来自模板、路由与契约摘要，契约标签标为“契约分组”。尚未确认真实业务层次时，展示入口和分组即可。旧版 `profile: petclinic` 单独保留作对照，默认构建不加载该业务模块。

| 知识维度 | 生成依据 | 遇到缺口时 |
| --- | --- | --- |
| 能力与入口 | 从路由、懒加载组件、启动组件及模板挂载追到菜单或按钮。对可识别的必传输入，检查父模板绑定 | 同一路由多义、未挂载或动态跳转，保留盘点或局部行为 |
| 条件与准备 | 入口可见表达式、路由守卫、重定向、所选数据及路由参数 | 无角色证据时不给角色命名。条件表达式可能仍需 Agent 解读 |
| 业务对象与状态 | 表单声明、请求外层对象、响应标识及回查关系 | 状态未知可留空。跨表单同名字段不足以合并对象 |
| 字段与规则 | 表单初值、可识别的校验、嵌套请求字段定义及必填声明 | 分开界面与契约。标签控件有独立加工逻辑时保留输入，不自动声称与接口一一对应 |
| 行为与观察 | 操作事件、条件分支、禁用、正常返回、异常处理及展示绑定 | 处理错误不等于出现指定文案。跳转不证明保存 |
| 功能关联 | 同一表单、同一规则声明、同一契约约束及实际数据消费者 | 关联给出双向查询和证据，供下游判断影响 |
| 接口协作 | 基址、HTTP 方法和路径形状唯一匹配。进一步核对方法实参、路径参数和请求体来源 | 提供方有歧义时不连。只能匹配接口时，保留字段映射缺口 |
| 端到端旅程 | 上游入口 → 提交分支 → 请求值 → 响应标识 → 目标页按该标识回查 → 页面绑定可比对字段 | 限于已支持的单标识同步路径。缺环时保留局部操作并列出中断原因 |

**直接依赖**见 [package.json](../package.json)。使用 TypeScript 和 Angular Compiler 解析代码与模板，Swagger Parser 和 YAML 处理本地契约与定义位置，Ajv 校验结构，MiniSearch 检索。代码在 [Angular](../src/angular.ts)、[表单](../src/reactive.ts)、[导航](../src/navigation.ts)、[契约](../src/openapi.ts) 和 [知识视图](../src/views.ts)。

**方法复用**沿用[前期开源项目核查及上游链接](06-open-source-selection.md)。UserPravah 提供路由分析参考，agentforge-graph 提供唯一匹配思路，codebase-reverse、aidocs 与 codebase-knowledge-wiki 用于拆分操作、界面反馈和证据范围，ductus 用于检查流程引用与出口。OpenWiki 提供宿主归纳、证据与待审发布的思路。这些项目没有整包接入。新增框架优先复用宿主取证流程，多产品反复出现且可以稳定验证的语法，再考虑补框架提取器。

## 4. 技术栈未覆盖时如何取证

使用仓内 [reverse-product-knowledge Skill](../.agents/skills/reverse-product-knowledge/SKILL.md)。普通 CLI 不会向外部模型发送源码。宿主 Agent 需要在获准处理源码的环境内运行。给它产品清单与要核查的存量功能范围，读取选定版本的代码片段。示例以 [Oscar 的清单](../examples/oscar/project.json) 为准。

```bash
pnpm cli packet examples/oscar/project.json
pnpm cli packet examples/oscar/project.json store src/oscar/apps/customer/wishlists/views.py --start 74 --limit 20
pnpm cli build examples/oscar/project.json out/oscar --candidates examples/oscar/candidates.json
# 将构建返回的 ID 赋给 BUILD 后读取预览
pnpm cli verify out/oscar --build "$BUILD" --project examples/oscar/project.json
pnpm cli journey out/oscar host.wishlist.edit-count --build "$BUILD"
```

[候选示例](../examples/oscar/candidates.json)是本次 Agent 的归纳结果，随版本提供以便复核和重放。没有为 Oscar 新增 Python 业务规则。候选只允许 `host.` 标识，逐条检查快照、文件范围、Git blob、行号和原文锚点，再校验 Schema 与跨记录引用。整个批次参与构建标识。候选一律标注为推断，`--candidates` 不切换当前版本。核对业务含义和反例后可用 `pnpm cli select out/oscar "$BUILD"` 启用。V0 候选不能套用到其他快照。

**复核实例。** [列表模板](https://github.com/django-oscar/django-oscar/blob/b2231ba8e6a8c3161515ccf4ec9e59ffc0439da5/src/oscar/templates/oscar/customer/wishlists/wishlists_list.html#L8-L16)显示商品行数。若同一行数量从 1 改到 2，列表计数仍应核对为 1。[详情处理函数](https://github.com/django-oscar/django-oscar/blob/b2231ba8e6a8c3161515ccf4ec9e59ffc0439da5/src/oscar/apps/customer/wishlists/views.py#L83-L90)在整组校验通过后才会按非正数量删行。输入 0 能否通过校验、实际提示如何展示仍待确认。交互记录止于返回重定向响应，用户跟随跳转及重新查看列表属于后续观察。

## 5. 公开样例回放

在 Node.js 24.24.0 和 pnpm 11.25.0 下运行。`demo:general` 校验 Conduit 前端的 `realworld` Git 子模块提交与配套契约一致。Petclinic 采用旧试点的两个提交，只选择前端和接口契约。两次自动构建都未输入人工知识或 Agent 候选。Oscar 只抽查心愿单流程，单独统计。

| 样例 | 选中文件 | 能力记录 / 展开 | 条件 | 对象 | 规则 | 行为 | 关联 | 交互 | 候选旅程 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Conduit 自动提取 | 51 + 1 | 31 / 7 | 7 | 5 | 40 | 24 | 61 | 7 | 2 |
| Petclinic 自动提取 | 79 + 1 | 59 / 13 | 13 | 11 | 64 | 49 | 161 | 13 | 0 |
| Oscar 宿主归纳预览 | 14 | 2 / 2 | 2 | 2 | 4 | 5 | 1 | 2 | 1 |

能力记录包含界面和契约入口，可能指向同一业务功能。Conduit 六个表单入口匹配六个接口，两条旅程共用一个详情回查交互。Petclinic 的新增就诊可定位到主人详情中的宠物行，按钮把 `pet.id` 带入目标路径。成功后经上级对象回查缺少直接的返回标识链，因此未自动生成完整旅程。旧版专用结果见 [v0.3 对照](08-implementation.md)。这些计数不代表产品覆盖率、运行通过率或测试设计收益。

```bash
pnpm install --frozen-lockfile --ignore-scripts
pnpm run demo:general
pnpm run demo:host
pnpm test
pnpm run test:general
pnpm demo
pnpm run test:pilot
```

[反例回放](../acceptance/general.test.ts)只修改内存中的源码副本。批量替换产品词汇、路由、字段、标识、文件路径和仓库键后，两条候选旅程仍成立。改空新增请求体、固定编辑对象、固定回查参数、移除菜单挂载或增加同等匹配的契约提供方，受影响的链路会撤回。变异副本不写入产品基线。下一步可优先用真实项目验证间接回查、角色与状态迁移、跨页面列表和异步完成信号。
