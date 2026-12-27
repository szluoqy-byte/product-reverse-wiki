# 自主查漏

输入只含固定生产快照 P、本次全产品任务目录 W 和已校验的预览构建 B。不得读取评估文件、独立参照、历史用例、已有产品文档或待实现需求。无需事先给定流程或业务词。宿主负责读代码、提出解释和寻找反例。

## 1. 派发

按 `pnpm cli inspect OUT --project P --build B --job 任务键` 取得 inspect.v1。任务键来自计划，另有 connections。宿主调用 `run --per-task` 时，review 阶段已经按这个协议派发。用 `--task 任务键 --focus objects` 分页查看，另有 impacts、exceptions、inventory。discovery.v3 还支持 conditions、lifecycle、causes、depth 和 boundary。boundary 提示语义有歧义的动作。回到原文判断实际操作者，不要删除业务自身的验证、对账和审批。优先查清可能改变产品反馈、数据交接或操作顺序的问题。遇到大量相同前提的提醒可以按共享证据成组核对，不能把一组无差别标成已解决。

每题可用 `pnpm cli inspect OUT Q-编号 --project P --build B` 找相关源文件和未引用片段。`--topic` 选 gate、storage、setting、async、downstream、divergence。通过 packet 读完整上下文，也可直接用 locate 按业务标识查其他仓。宿主回调可用 tools.part、questions、investigate、readLead、packet、locate。线索为空只说明检索未命中，换用实际字段、配置项、报错文案、事件名和调用点反查。

### 大产品的八维复查

先读取 `pnpm cli diagnose OUT --build B --task 任务键 --round 1`。每个维度的分子与分母记录在 profile。它描述已经写出的结构，无法据此判断真实功能召回率。queue 按维度和问题类型轮换。用 `--focus` 加八维英文名或 boundary，按 next_start 和 `--start` 续查，用问题 ID 取详情。任务筛选只改变问题队列。连接任务也能查询跨任务线索。

新版 inspect.v1 仍保留完整 items 和摘要。优先浏览 page，再按需要看其余问题和下一轮的 recheck。宿主可用 tools.diagnose。服务端模型可调用 review_questions，并用 read_part 的 task 和 id 取得一条原记录及其证据别名。见到 peer 时成对读 pointers 指向的已引位置与未引位置。sibling 指同仓同名或同后缀文件，需要确认其中是否有独立业务入口。没有接口、产品对象或业务结果的技术文件无需补写功能。

先追查能推翻已有结论的代码。特别注意受理是否等于完成、取消后是否产生持久变化、同一业务目标在哪个步骤换了对象、同一失败在这条旅程与其他旅程的实际去向。范围外的第三方结果保留缺口。不要为了凑齐八维或提高比例添加人工操作、测试断言或无依据的目标。

### 分项追踪

- conditions 的 checks 按行为给出未限定范围、共用上下文、只有页面条件、分支缺口及附近线索。读 clues 附近的方法和调用链，区分设置值与实际覆盖值。
- lifecycle 的 checks 标出修改对象但没有迁移，或具体结果尚未说明状态的步骤。沿成功、拒绝、冲突和部分完成逐个核实。isolated 是未连入迁移的状态名。
- causes 依对象读写、同名字段、已有关系和任务边界给消费端排序。每个写入端只预览前八项。有 omitted 时用 `pnpm cli inspect OUT Q-编号 --project P --build B --readers --start 9 --limit 30` 或 `tools.readers(id,{start:9,limit:30})` 继续。没有同名字段时也要沿转换、消息与回查反查。候选只供定位。

新增声明按[分项事实](facts.md)提交。只说明未知时写明哪个入口、标识或条件尚无法确认。

## 2. 沿生产实现反向核对

- **遗漏的业务对象**。先看标识反查和未引用文件，沿创建、读取、变更、失效、删除寻找持久化对象、关系记录、临时草稿、凭据、任务消息和外部实体。区分界面输入、持久化结果与再次读取的表示。检查实际主键、外部编号、复合唯一性、归属和默认值。字段能否不传、被谁覆盖、何时失效都需要有依据。重复标识可以只对应技术细节。
- **跨功能影响**。从写入的具体字段追向列表、详情、其他身份、搜索、导出、数量、通知、外部消费者，再由读端反找上游。复核重新加载、过滤、排序、软删除、重试及并发影响。把已证实的业务影响写成有方向和生效条件的 relations。效果行 effects 逐条限定对象及适用分支。只共享对象、文件或工具函数不足以建立功能关系。
- **异常旅程**。既看错误返回也看成功返回但未生效、草稿保留、空结果、分步完成、过期、取消、异步等待。检查调用发出、接收接受、实际生效和用户观察四个位置。从每个失败观察回查调用方怎么处理，再看失败后数据还能否使用。只在能确认失败后的去向时提交异常边，区分 stop、retry、wait、recover。没有处理依据时保留观察和缺口，避免虚构补救动作。正常路径和失败路径都要有真实出口。
- **跨任务查漏**。connections 比对不同任务的编号含义和作用域，寻找无需新增写端即可闭合的交接。只有同一业务实体且定位方式已确认时才添加 `kind: representation_of` 关系，从局部对象指向一个主体对象，reason 说明如何对应及局部字段差异。禁止串联、环、重复主体。对相互关联但身份不同的对象使用 associations 或普通关系，不由关联推断读写因果。

## 3. 提交并验证

每次仅返回[revision.v2](../../../../schemas/revision.schema.json)。`task、snapshot_id、base_digest、inspection_digest` 原样取自 job。sources 只含新增来源，不能覆盖原别名。records、flows 只写新增记录和同 ID 的完整修订，格式与[首轮](submission.md)相同。保持首轮 ID 和跨任务引用，修改行为观察顺序时同步核对旁路旅程。notes 每条为 `{tickets,ids,reason}`，分别列本任务的问题 ID、确有变更的知识 ID 和核查理由。可以只记核对后无法补证的问题，或记录没有现成题号的新发现。两列不能同时为空。所有修订都要说明原因。不得把候选引用本身当作证据。

将修订分别存于 D/任务键.json。每轮执行 `pnpm cli revise P W D OUT --round 1`，从返回的 directory 继续下一轮。原任务保持不变。宿主按任务模式会自动汇总。检查新增项、跨域读写和异常边，运行 verify --project 回读。统计未说明、新增、仍存在和不再触发的问题。提示仍在不等于知识错误，提示消失也不等于确认覆盖。需要继续时优先查高影响且尚有新取证路径的事项。

## 4. 基于合并结果继续查漏

从第 2 轮起，读取 `pnpm cli inspect OUT --project P --build 新构建ID --job 任务键 --round 2` 返回的 `recheck`。宿主的 `run --per-task --rounds 2` 也会给出同一结果。

- `candidates` 把尚未进入任何旅程的功能、未连接的功能、未交代结果的部分完成或冲突等观察、其他任务消费了同一对象的写操作列在前面。先从 `paths` 找可以修正的旧旅程，再判断需要新增的起点或出口。任务内的具体问题在 `questions` 中。对独立入口不强求拼接。
- `objects` 按已确认的主体聚合表示、写入方和读取方。沿实际字段反查适用条件和生效时点。跨任务仅共写或仅读同一数据时不作为读写交接推荐。
- `uncited` 按仓库及任务目录列出尚无证据的文件。核对有产品含义的展示、选项、默认值及边界。无需强行引用每个文件。对查到的新事实仍需回到同一生产快照取证。

每轮从最新构建生成任务包。只对实际追查的问题和增量作说明，不给尚未检查的问题批量打勾。再次输出时也应保留未确认的分支。连续重复的提示不要求无限复查。

## 5. 从尚未引用的源码开始

不要让首轮目录限定复查范围。用 `pnpm cli inspect OUT --project P --build B --uncovered --task 任务键 --focus exceptions --start 1 --limit 30` 或 `tools.uncovered({task,focus,start,limit})` 找从未入题的候选片段。省略 task 或 focus 可扩大范围，按 total 翻页。objects、impacts、exceptions 可在同一段命中。优先覆盖不同的文件和操作，合并检查成组的文案。被引用过的文件仍有未核实的区间。

通过 `tools.readLead(片段)` 或 packet 看实现，再按声明、调用者、读写方和反馈位置扩读。消息文本和命名只能帮助定位。无词命中时继续核对初始普查中的事件、命令、无菜单操作和同步入口。对全新发现可提交空 tickets 和非空 ids，说明新依据。不要围绕任何评分项反查。

## 6. 核对异常去向

运行 `pnpm cli inspect OUT --project P --build B --branches --start 1 --limit 30`，或用 `tools.branches({task,start,limit})`。可选 `--task` 限定任务或跨任务交接。沿 journey_id、from、to、edge 找到异常边，回看本行为的 observation、observed 和原始 refs。observation 与 edge 都从 0 开始，分页从 1 开始。检查明确的错误码矛盾、拒绝被挂在输入错误下、条件恰好属于同一动作的别处等问题。alternatives 只是其他观察项。回读接收端的判断顺序和界面反馈后，再决定应改分支、改文字或保留原判断。零提示也不能证明所有分支都正确。

## 7. 查明补充与退化

用 `pnpm cli progress OUT 前版ID 后版ID` 核对同一快照和计划。第 2 轮起 `tools.progress()` 可取上一次修订前后对照。比较新增主体、表示变化、消失的功能方向和不再有后继的观察。原文改写会同时表现为旧记录消失和新表述，回到原版核对，不直接算作修复。用 lost_trace、still_untraced、new_untraced 的 behavior_id 和 indices 读取对应行为。只补有证据的去向，保留被拒绝就结束的场景。最终列出具体完成内容、仍缺的证据和观察限制。

## 8. 从实现结果反查能力

每轮查看 `pnpm cli inspect OUT --goals --project P --build B --task T` 或 `tools.goals({task:T})`，沿 `next_start` 分页。没有具体行为的入口标 `entry_only`，行为没有被显式目标引用标 `unbound`。两者仅提示需要核对。关注多操作、多角色、跨任务、发往外部的操作，对照同功能其他入口和全局同义目标。

指定功能或行为 `pnpm cli inspect OUT 记录ID --goals --project P --build B` 或 `tools.goals({subject:id})` 获取具体结果、交互、已有目标、旅程与候选位置。在同快照用 `tools.readLead(item.sources[i])` 或 `packet` 回源。检查未被功能名表达的独立用户结果，尤其只读、默认处理、异步消费者、外部交接和已暴露但未接通的入口。根据证据补到已有目标、拆出独立能力，或只记行为及限制。目标总数和未绑定数都不能直接当成覆盖率。参见[分项事实](facts.md)。

## 9. 复核每项声明的原始依据

新版可用 `--support --focus data` 复查按动作取证的数据来源，用 `--support --focus readback` 分别查看写入、重读、展示和关联的来源。只有能在生产代码中定位的交接才写进知识。

用 `pnpm cli inspect OUT --support --project P --build B --task T --focus lifecycle` 或 `tools.support({task:T,focus:'lifecycle'})` 分页核对。可按记录 ID 过滤，其他方向包括 `conditions`、`lifecycle`、`observations`、`causes`。用 `inspect OUT P-声明编号 --support --project P --build B` 或 `tools.support({id})` 读该版本声明全文及来源。编号只在同一构建内有效。

- `cited` 是当前声明自己绑定的位置，`candidate` 是同动作等关联记录中命中未见字面值的候选。每个位置可用 `tools.readLead` 核查。补充证据须显式修订记录，候选不能直接成为事实。
- `feedback_not_separate` 表示观察缺少独立取证。`unseen_literal` 表示原始区间里未直接找到某个标识符或数字，`related_location` 表示关联记录可能有对应的位置。翻译、格式化、计算、间接引用都可能不命中。不能以命中词、提示数或没有提示证明正确性。
- 逐项找反例。分别验证条件的另一分支、保留状态的前置依赖、写入失败前后的副作用、读取的对象范围及例外。条件允许时缩窄结论范围，不能证明时写明未知。


## 10. 沿调用两端核查交接

`pnpm cli inspect OUT --handoffs --task connections --project P --build B` 和 `tools.handoffs({task:'connections'})` 可列出取证跨仓或跨任务的 HTTP 操作组。省略任务时显示所有组，包括单条操作。把 `example_id` 或已知交互 ID 传给 `inspect OUT 交互ID --handoffs` 或 `tools.handoffs({subject:id})`，沿 `next_start` 翻页，查看各端原始 operation、字段映射、业务关联、响应及来源。限定任务会保留同组其他端，可用 `tools.readLead(source)` 回源。

分组忽略查询串、片段和单个尾斜杠，整段占位符名称不作区分。分组不能证明实际调用，也不确定哪端接收。同一动作已经引用多仓同样会出现。逐项核查完整 URL 形成、部署范围、方法、参数、默认值、身份、用户操作、服务状态与重新读取。送达失败、成功后本地处理失败、使用缓存和异步等待各自记录。涉及同一业务对象的不同表示，须有标识和范围的直接证据才写 `representation_of`。无匹配不代表功能不存在。`skipped` 统计无法按这种路径归组的操作，仍可按交互 ID 读取。事件、文件、动态地址等交接依旧需要沿源码查证。

## 10. 从源码追问其他对象的变化

- 先读 `pnpm cli inspect OUT --project P --build B --propagation --focus combined --task T`，或调用 `tools.propagation({task:T,focus:'combined'})`。模型服务的 `review_propagation` 默认按此混合顺序提供线索。用 `start` 翻页，按 `id` 取详情，再用 `read_source`、`tools.readLead` 或 `packet` 读源码。线索只标位置，没有读过的行不能充当引文。
- 分别查 `hook` 的注册与回调、`delta` 的原归属与新归属、`dependency` 的依赖与级联、`refresh` 的刷新与派生、`retained` 的作用域与保留。一个窗口可属于多种方向。`links` 是稀有复合标识或事件主题的候选对应位置。核对实参、注册是否生效、接收方如何使用业务标识以及不同分支的去向。不能凭名字相似就建立关系。
- `unseen` 表示当前片段没有交叠引文，`other` 表示已被其他维度引用，`linked` 表示和关系引文有交叠。三种都可能有其他尚未描述的影响。`evolution` 只表示文件可能属于特定版本变更，去看后续迁移、当前模型声明与读写端。只找到历史定义时记下生效性未知。
- 没有共同对象时也要检查后果。真实操作改写的次生对象可单独列入 `effects`。有证据的跨功能后果可先提交普通定向关系，说明触发、身份范围、处理与例外，分别附依据。结构化 `impact` 两端仍要求同一对象或已证明的表示关系，不能仅为连通而合并两个不同的业务实体。
- `--branches` 或 `review_branches` 同时看上一步进入条件和这一步的异常观察。若同一主体一处要求存在而另一处要求缺失，先调查中间有无重读、并发变化或角色切换，查实后再改变路径。

## 11. 回查引文并避免错把产品知识写成测试设计

`pnpm cli inspect OUT --project P --build B --support --round 1 --task T` 与 `tools.proofPlan({task:T,round:1})` 按方向分别轮换三种声明。`prompted` 有具体线索，`adjacent` 仅是相邻位置有条件，`unprompted` 没有提示。逐组阅读，不能跳过无提示样本。模型服务在复查请求中提供 `evidence_review`。用 `review_support` 传声明编号 `id`，或 `inspect OUT 声明编号 --project P --build B --support` 取得本项的声明、引证角色、建议核对的分支和位置。`hints[].neighbors` 是未引用线索，不能计作原始引文。

可按 `goals` 查执行角色、作用域与结果，按 `objects` 查看唯一性、可空属性和依赖对象，按 `rules` 核对值来源和生效层，按 `interactions` 检查接收端选值、回退及结果应用。其余方向见上节。重点分清数值用于显隐还是实际显示、成功回调和持久状态、发布和消费、角色可见和操作获准。逐条回源后只提交确定的事实，其余写入缺口。

用 `pnpm cli intent OUT --build B --task T`、`tools.intents({task:T})` 或服务工具 `review_intent` 看分层样本和歧义。按 `id` 读整条，未入选的原始记录可加 `--all`。判别由谁执行、为何执行、由谁决定结果。产品内置的核对、测试按钮、重复请求、提醒与清理功能保留。额外安排对照、强制造数、约定次数、选择样本、判定通过或事后清理属于下游设计，不能写进任何产品知识字段或缺口。

如果要声明做了整版意图核对，先用 `pnpm cli intent-pass OUT --build B` 取清单，再按包 ID 逐条阅读。记录每条判定和每包独立理由，按清单摘要校验。不要把提示组当全量，也不要把“产品意图”当作“事实正确”。[完整协议](../../../../docs/20-whole-product-review.md)
