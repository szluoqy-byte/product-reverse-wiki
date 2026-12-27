# 按操作验证产品事实

用于全产品 `discovery.v3` 和有明确证据的单项 `semantic.v2`。沿用八个维度，以下均为 `fields` 内的可选字段。数组内每项单独取证。`refs` 使用提交内的来源短名。反馈单独提供依据。无法确定的条件、对象或结果放在 `gaps`，不推断使用者如何验证。

## 从操作回到产品目标

先识别实际操作者、对象范围、入口和产品可见结果。若一个大功能下有多种独立目标，或同一目标有多种入口，在 `capabilities.goals` 分别列出。一个目标可由多个同功能操作达成。不同功能的先后顺序和交接写入旅程。

```json
{"actor":"经办人","goal":"撤回自己的申请","scope":"本人提交且尚在待处理的申请","result":"详情显示已撤回","behavior_ids":["host.work.b.withdraw"],"refs":["owner","write","detail"]}
```

只有 `detailed` 功能能绑定目标。每个关联操作都要有至少一处操作或对应交互的原始依据，其他来源可以补充权限、结果和说明。核对实际效果，前端请求成功不代表后续处理或外部送达。若只确认识别到入口，用 `inventory` 并注明限制。内部实现步骤、仅供筛选的参数或同义入口不能自动生成独立目标。

## 操作条件

先按用户动作拆 `behaviors`。给使用该上下文的具体行为增加 `contexts.conditions`。同一人能进入页面、能发送、接收端受理、后台实际生效、回查可见，可能各有条件。

```json
{"behavior_id":"host.work.b.withdraw","stage":"receiver","kind":"state","when":"单据仍在待处理状态","then":"受理撤回","otherwise":"拒绝并提示已处理","refs":["check","rejected"]}
```

`stage` 取 entry、submit、receiver、readback、background。`kind` 取 role、configuration、data、time、state、scope、input。只有确认另一分支才写 `otherwise`。角色、配置写在上下文。用 `contexts.data_dependencies` 关联动作和数据来源，真实数据来源不明时保留缺口。可见性、默认值或开关文案不能证明接收端结果。区分实际分支与仅能从常识推测的情形。

## 状态迁移和保留

每个 `behaviors.observations[]` 必须单列 `refs`。对有状态变化或保持结论的观察，分别给出状态分支依据和观察依据。核对“何时、在哪里、显示什么”三者。例如状态写入由接收方法证明，观察可能要用实际调用分支、响应构造、模板或翻译文件一起证明。若一个短区间确实同时证明两侧，可在两处明确引用。缺少反馈证明时只写可证实的层次，保留 `gaps`，不可借用其他分支的提示。

`behaviors.changes` 对应一步中的某个对象和某条观察。观察下标从 0 起，`outcome` 必须与实际观察一致。前后状态均取原对象 `states` 的原文。

```json
[
  {"object_id":"host.work.o.request","from_state":"待处理","to_state":"已撤回","when":"本次更新成功","observation":0,"outcome":"success","refs":["update","result"]},
  {"object_id":"host.work.o.request","from_state":"待处理","to_state":"待处理","when":"无操作权限且在写入前返回","observation":1,"outcome":"denied","refs":["permission","early_return"]}
]
```

普通改变状态需对该对象有 create、update 或 delete 效果，且结果为 success、partial 或 pending。保存过但业务状态不变时，可保留相同起止状态并在效果说明变动字段。失败后可能已有部分落地，不能仅凭错误响应断定回滚。区分本地输入、会话、持久记录和外部副本。只有读路径时不虚构生命周期。沿用旧单一 `transition` 时注意避免与分支矛盾。

若原操作失败，系统另行保存了失败状态，可在该条 `changes` 保持 `outcome: "failure"`，用 `recorded_failure` 描述明确写入的失败结果。例如处理任务由排队转成失败，详情可查失败记录。须有该对象的 create 或 update 效果、实际不同的前后状态，以及可区分的失败写入依据和对应观察的 `refs`。此时仍走异常边，不能取用成功产物。仅有日志、错误文案或猜测不构成失败状态记录。

## 两端可核对的影响

`relations.impact` 补充有方向的功能关系。`from_id`、`to_id` 分别是写入行为和读取行为所属的两个不同能力。核对两边的 `effects`，确认标识如何交接、何时读到、在哪些条件下失效。

```json
{
  "write":{"behavior_id":"host.work.b.withdraw","object_id":"host.work.o.request","access":"update"},
  "read":{"behavior_id":"host.queue.b.load","object_id":"host.queue.o.item","access":"read"},
  "scope":"同一组织和单据编号",
  "when":"单据状态已改为已撤回",
  "timing":"下次重新查询待办时",
  "result":"该条目不再出现在待办列表",
  "except":"尚未刷新的列表仍可能保留原条目",
  "refs":{"write":["update"],"read":["pending_only"],"link":["request_key","organization"]}
}
```

`write` 用 create、update、delete，对应 `read` 用 read。事件用 publish 对 consume。对象相同或通过 `representation_of` 直接指向同一个有证据的主体。跨实体的间接影响沿实际链路分段，另写普通关系或旅程。`except` 可省略。写入和读取需为两处可区分的位置，必须对应各自行为或所绑定交互已有的引用。跨任务时，将两端原来源按原样拷贝到本任务的 `sources` 并起不同的短名。`link` 需说明同一对象如何传递。若能证明相关性但无法证明消费，保留关系及缺口。

## 宿主与回读

- 可用 `src/draft.ts` 的 `citation(project,repo,path,start,end,anchor)` 和 `draft(project,plan,task,{base,job})` 写提交。首次省略第 4 个参数，复查传原任务和匹配的查漏包。`source` 添加来源，`put` 添加完整记录或旅程，`edit(id,copy=>{…})` 就地修改副本，`note(tickets,ids,reason)` 说明修订，`finish()` 收集实际使用的引用。自动选的锚点仍要人工核对内容和敏感性。
- `get(id)` 取当前记录的副本。用 `dependency(行为ID,数据依赖)` 绑定数据来源，用 `condition(行为ID,条件)` 将条件加入该行为的上下文，用 `change(行为ID,分支)` 按观察下标绑定结果。这些方法返回实际改动的记录 ID。`borrow(其他任务原始提交,短名数组)` 引入同一快照的来源并返回新短名，供两端举证。
- 用 `pnpm cli explain OUT 记录ID --build B` 看指定功能、对象或行为的条件、状态与影响。对照 `data.md`、`conditions.md`、`lifecycle.md` 和 `causes.md`，用原始引证检查是否将同一上下文、同一对象下的另一动作混入本动作。没有相应事实时不会生成空索引。
- 行为很多时用 `explain OUT 记录ID --build B --focus conditions --start 1 --limit 5` 按声明逐项读取。`conditions` 查动作的适用条件，`data` 查数据来源，`lifecycle` 查本次变化或保留及对应观察，`causes` 查直接影响的两端。没有 `--focus` 时按行为分页。`start` 从 1 开始，`truncated` 为真时在同一个构建中加上已返回条数继续。影响的 `matched` 表示本次筛选匹配写端、读端或两端。同一条关系只列一次，适用条件不同的关系分别保留。引用 ID 可用 `trace` 核实。

通过 `runProduct` 集成时，所有阶段都能调用 `tools.citation(repo,path,start,end,anchor)`。在 `extract`、`connect` 和逐任务 `review` 中，`tools.draft()` 自动绑定当前任务、计划和相应修订底稿，每次调用返回独立副本。一次提交中保留同一个副本，完成时返回 `d.finish()`。这允许不直接读工作目录的宿主沿用同一套来源和修订检查。

用 `d.goal('capability',{actor,goal,scope,result,behavior_ids:['action'],refs:['write','result']})` 追加目标。短 ID 只对本任务展开，跨任务用完整 ID。用 `d.observe('action',0,['response','notice'])` 给已有第 0 个观察绑定依据，已有独立依据须用 `edit` 明确改动。两者返回被修改的记录 ID，复查时可传入 `note`。仅补依据不会被算作新增语义。

### 从两个任务绑定影响

`impact(关系ID, 上述影响对象, {writePart, readPart})` 可把核对过的两端绑定到新关系或已有同向关系。来自其他任务时传该任务的原始提交和完整行为 ID。`refs.write`、`refs.read` 各用对应任务的来源短名，`refs.link` 用当前任务的短名，可由 `borrow` 得到。两端来自本任务时省略相应的 `writePart` 或 `readPart`。对象 ID 总用完整名称。已有影响用 `edit` 修订。合并时仍会核实依据归属和对象表示关系。

## 核对每一条引文能证明的范围

在提交时逐个问清操作者、对象身份、作用范围、条件满足与不满足的去向、动作结果和实际显示。检查引文是否只包含主分支，是否漏掉决定角色或默认值的相邻片段。特别区分下列情况。

- 用数量控制某个按钮是否出现，不能推导出界面会显示该数量。
- 回调处理成功、消息发出或任务受理，不能单独证明接收方已修改状态或完成后续处理。
- 变更了对象的归属时，旧归属和新归属都可能受影响。对照保存前后的标识、接收端重算及过滤条件。引用确切位置，避免把共用对象图中的任意相邻功能写成确定的影响。
- 如果某一条件、反馈或例外尚无依据，先收窄文字并标明缺口。切勿用“验证是否”“应该怎样”或“建议执行”代替未知的产品行为。
