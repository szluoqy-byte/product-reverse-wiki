# semantic.v2 提交格式

根对象为 `{format:"semantic.v2", snapshot_id, sources, records, flows}`，按 JSON 保存。见[输入 Schema](../../../../schemas/semantic-input.schema.json)。集合可以为空，至少有一条可用能力。不得增添格式外字段。

- `sources` 是可复用的证据字典，键为本次自定的短名，值为 `{repo,path,start,end,anchor}`。1 起算闭区间，使用合理的短区间，anchor 选其中一行包含的原始文本片段。引擎按固定快照补 blob，重复来源只写一次。
- `records` 是数组。元素为 `{dimension,id,fields,refs,gaps}`。`refs` 是非空证据短名数组，`gaps` 是字符串数组。所有记录和旅程 ID 使用 `host.` 前缀。`fields` 填[知识 Schema](../../../../schemas/product-wiki.schema.json)对应记录去掉 id、basis、evidence_ids、gaps 后的字段。
- `objects` 可附 `attributes` 字符串数组及 `associations` 数组。每条关联给出目标对象 `target_id` 和说明 `description`。从表单、详情、分页契约与写入实现核对属性、初始值、归属和数量关系，区分本地状态与已保存结果。引用另一任务已交付的对象时，统一构建后校验。
- `dimension` 选 capabilities、contexts、objects、rules、behaviors、relations、interactions。维护引用，展开的能力必须有行为。行为的 observations 为 `[{where,when,what,refs,outcome?}]`。交互指向实际发送或接收的行为。无证据的状态列表可以留空。
- `flows` 是旅程数组。每条 `{id,goal,start,end,gaps,steps,readback?}`。`steps` 按阅读顺序，第一项是起点。每步 `{step_id,behavior_id,needs,provides,next}`。`needs` 和 `provides` 是业务数据或状态的中文短名数组，同一个值在整条旅程中使用完全相同的名称。每个值只在首次产出的步骤声明一次，后续自动沿用。第一步 needs 为空，起点的先决条件写在 context。每个调用方到接收方的交接写进 `next` 数组，每项 `{to_step,when,refs}`，注明转移条件、非空来源短名数组。终点 next 为空。
- `contexts` 必有 `actor,configuration,prerequisites`。配置及已有条件均为字符串数组，未知时用空数组和缺口。选填 `data_dependencies:[{behavior_id,kind,data,source,object_id?,refs}]`，按动作记录业务数据及来源。`kind` 取现有记录 existing、输入 input、会话 session、响应 response、配置 configuration、外部 external。`data` 是业务名称，`source` 是实际来源。例 `{"behavior_id":"host.work.open","kind":"response","data":"单据编号","source":"列表选中行携带的编号","refs":["row"]}`。
- `observations` 每条单独提供非空 `refs`，只写产品在哪、何时、显示或返回什么。没有可定位反馈时填空数组，并说明未知项。操作 `action` 写角色操作或系统事件。`gaps` 不放调查清单、测试建议或需求。字段 `initial_value` 可用标量或标量数组，`options` 为标量数组。复合结构按有依据的业务子字段分别写规则。
- 旅程在自然出口结束。已证实写后再次读取与展示时才选填 `readback:{method,write,read,observe,scope,displayed,observation,link,limitation?,refs}`。`write/read/observe` 依次为提交、重读、展示的 step_id，读和展示可同一步。写、读分别有对应交互或对象读写效果，所有到展示的路径均经过两步。仅本地回显、异步受理或后续查看仅是可选动作时，保留已证明的局部行为与关系，不拼接必经路径。
- `method` 为 direct 时，`scope` 是写入提供的业务标识数组。indirect 时，`scope` 是写入前已取得且由 write.needs 使用的范围，必须用 `limitation` 说明聚合、重名或可见性限制。`read.needs` 包含 `scope`。单独展示时 `observe.needs` 至少使用一项 `read.provides`。`displayed` 只列重读后可见的字段，可以是系统生成的值。`observation` 是展示行为中相应 success 观察从零起的下标。`link` 说明产品如何关联数据。不要求展示环节携带原始输入或比较相等。
- `readback.refs` 为 `{write:[...],read:[...],observe:[...],link:[...]}`，全部为非空来源短名数组。写和读引自相应行为或交互，展示引自该条反馈，三个环节各有独立位置。link 提供关联依据。缺少写入、重读、展示或关联证据时省略整个 readback，记录未知边界。

上下文可附 conditions，行为可附 changes，关系可附 impact。按[分项事实](facts.md)为每个声明分别取证。

## 对象读写与异常路径

全产品提取时，尽量在行为 fields.effects 中逐对象标注 {object_id,access,detail,fields?}。access 取 read/create/update/delete/publish/consume，detail 是对应条件、变化或对外影响，fields 可选，用有依据的业务字段名数组。对象须已定义。不要用 read 指代单纯打开空表单，缺证据可以省略。一项行为可能读取一类对象，写入另一类。对象 attributes 记录字段和初值，associations 记录归属、数量或限定关系。引用别的任务时保持同一 ID。

观察项可加 outcome，取 success、invalid、denied、conflict、empty、cancelled、failure、expired、partial、pending。每项写明触发条件和用户可见结果。只有代码明确揭示异常后的去向，才在 flow 步骤的 next 元素内加 exception 对象。示例如下。

```json
{"to_step":"fix","when":"校验不通过，保留录入内容","refs":["validation","form"],"exception":{"observation":1,"resolution":"retry"}}
```

observation 从 0 起，指向本步骤 behavior.observations 中有非 success 的 outcome 的那一项。边 refs 至少含本行为或关联交互使用的一条依据。resolution 为 stop（去往无后继的终点）、retry（沿此边经修正后能回到原动作）、wait（明确等待结果）或 recover（另有恢复或替代路径）。异常步骤到达重试点前不能消费本次失败操作的 provides，也不能把失败当作回查成功。需在异常端保留的输入，在尝试提交之前取得。成功写入回查仍须有不经异常边的有效路径。无法确认下一步时只保留有依据的观察和缺口，不为增加旅程数虚构重试。
## 范围与对象表示

计划项确属范围外时，原任务可以在根级 out_of_scope 数组列出 {id,reason}。不得以排除掩盖没来得及核实的功能。数据不足的计划项留待补查。不得把同一目标同时列为已交付和范围外。

对同一业务实体的不同显示或读写表示，在 relations 记录中使用 kind 为 representation_of，从局部对象指向主体对象。必须保留双方证据与匹配条件，不能用这个关系连接两个不同实体。详见[自查说明](inspect.md)。
