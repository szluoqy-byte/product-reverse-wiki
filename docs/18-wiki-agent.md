# 18 · Agent 查阅产品 Wiki

[项目入口](../README.md) · [产品知识查询 Skill](../.agents/skills/read-product-wiki/SKILL.md) · [实测记录](19-wiki-agent-trial.md)

## 在本机接入

在项目根目录按[本机指南](16-local-workspace.md)安装依赖并用 `pnpm start` 启动服务。解析、发布由维护者完成，Agent 只需要查已发布的产品事实。

1. 打开 [Agent 接入](http://127.0.0.1:4180/agent)，选择知识库。如果列表为空，在版本管理中复核并发布合适的基线。查询端不会自动发布草稿。
2. 留空点击「浏览目录」，或填写业务词并点击「测试查询」。支持选择功能、对象、旅程，也可以检索明细。管理服务会启动一次本机 MCP 子进程，经标准输入输出完成工具发现、列库和浏览或检索。结果的链接指向固定版本。此测试不调用生成模型，也无法验证外部宿主是否已加载配置。
3. 复制 Codex TOML 到受信任项目的 `.codex/config.toml` 或个人配置。其他支持 stdio 的客户端可合并通用 JSON 中的 `mcpServers.product_wiki`。已存在同名项时合并或改名。重新加载客户端并确认能发现五个工具。服务保持运行，端口或安装目录改变后重新复制。参阅 [Codex MCP 配置](https://developers.openai.com/codex/mcp/)。
4. 按需安装 `$read-product-wiki`。本项目已内置。其他项目可在「产品知识查询 Skill」下载文件并保存到 `.agents/skills/read-product-wiki/SKILL.md`。也可以只配置 MCP，使用自己的 Agent 工作流。

**示例问题**　“请使用 `$read-product-wiki` 查 Conduit。新建和编辑文章时，摘要的界面初值和接口要求分别是什么？请附上对应版本的依据。”

**职责分工**　MCP 提供已发布版本的事实。Skill 指导选版、查找、阅读和引证。产品、研发、客服或测试设计 Agent 根据自己的任务使用查询结果。测试点、用例复用、阶段划分和回归取舍留给测试设计 Agent。

从旧版升级时，在「Agent 接入」重新复制启动配置并重载客户端即可，无需重建知识库。页面使用 `node --experimental-strip-types /绝对路径/mcp.ts --port 4180 --library conduit` 形式的启动参数。直接运行会等待 MCP 消息。需要一次查询时，运行下面的客户端命令，参数中的构建与记录 ID 仅适用于示例版本。

```sh
pnpm wiki:call wiki_list_baselines '{"product":"Conduit","history":true}'
pnpm wiki:call wiki_search '{"library_id":"conduit","build_id":"B-326ff4d056527b7c6b90e334","terms":["新建文章","New Article"],"kind":"feature"}'
pnpm wiki:call wiki_read '{"library_id":"conduit","build_id":"B-326ff4d056527b7c6b90e334","id":"ui.72713c759e98","section":"rules","field":"description"}'
```

## 如何选择起点

- **有业务问题**　可直接检索产品词、界面原文、字段或接口。遇到同名记录先按业务域、入口和角色区分。
- **没有合适关键词**　按域或分类浏览。查看目录中的数量与收录情况，再选择功能、对象或旅程。
- **已有条目链接**　沿用链接中的库和构建，取 `#` 后的条目 ID。阅读页的 `/api` 等页签名不属于 ID。已知章节可直接展开。
- **需要跨版本比较**　逐个指定版本，分别保存结果和链接。一个版本未收录某类知识不能说明该版本没有相应行为。

## 默认 MCP v2 的五个工具

[接口定义](../service/wiki-tools.ts)声明 MCP 的输入和输出 Schema。[stdio 服务](../mcp.ts)只注册五个只读工具。[HTTP 阅读逻辑](../service/wiki-reader.ts)执行同一套参数校验。目录、检索和阅读共用固定构建，无需生成新的索引或调用模型。底层仍保留八维记录。功能、对象、旅程是可直接访问的业务入口。

| 消费者要解决的问题 | 操作与可选参数 | 结果与下一步 |
| --- | --- | --- |
| 问题对应哪个产品和版本 | `wiki_list_baselines(product?, library_id?, history?)` | 默认每个库的当前发布版。查历史传 `history=true`。核对版本、范围、提交和知识覆盖。已绑定版本可跳过 |
| 不知道这个产品里如何称呼该业务 | `wiki_browse(kind?, domain?, group_by?)` | 无关键词。省略 `kind` 得到三类覆盖数量，指定分类返回带摘要的目录。单独传 `group_by="domain"` 查看按域汇总，再按返回的域名过滤 |
| 已知入口、业务词、字段、接口名 | `wiki_search(terms, kind?, actor?)` | `terms` 为 1 至 6 个词的数组，逐词检索合并。默认优先列出业务条目。有明细时给出数量和示例。只命中明细时直接展示 |
| 已知条目，要确认某个限制或某一步 | `wiki_read(id, section?, field?, step_id?)` | 省略章节返回按条目类型组织的摘要和 `available_sections`。已知 ID 和章节可直达。规则、动作、接口、关系 ID 也能直接读 |
| 条目与哪些功能、对象、旅程相关 | `wiki_related(id, relation?)` | 默认列出相邻功能、对象和旅程。依据在 `paths` 中，`via` 可以作为 `wiki_read` 的条目 ID。共同引用的约束不能证明两个入口行为一致 |

表中省略了通用参数。除列库外，每次必须传同一组 `library_id`、`build_id` 并核对 `snapshot_id`。无需创建会话。发布指针移动不会改变旧请求的基线。未发布、已归档和失效的版本会报错，不能自行回退。所有工具都可传 `start` 和 `limit`。

### 从任意问题开始

- 目录和检索的 `kind` 可选 `feature`、`object`、`journey`。目录中功能优先列出有详细行为的条目。对象与旅程按关联行为归域，跨域可重复出现。全库数量按 ID 计算。同名对象保留各自入口。
- 检索还可用 `kind="detail"` 查操作、规则、上下文、交互和关系。检索结果的 `groups` 按类别给出命中总数，`total` 只统计当前返回集合。省略类型时，`detail_hint` 指示还有可查的明细。切换类型时从第一页重查。角色过滤仅针对有角色依据的记录。
- `wiki_read` 默认 `overview`。功能给出角色、入口、目标、规则层次与相关对象。对象说明身份、属性、状态、参与功能和已识别读写数量。旅程给出起止点、步骤索引、分支去向、可用的回查限制。业务邻居摘要预览最多三条，更多用 `wiki_related` 查询。
- 章节 `actions` 查操作和反馈，`conditions` 查明确条件，`rules` 查各层规则，`interfaces` 查交互，`data` 查来源，`lifecycle` 查状态迁移。非旅程条目可用 `record` 查看原记录，去除旧包的测试准备和核查建议。只盘点的入口仍可能具备接口规则。
- `field` 仅用于 `rules`，匹配主题、字段 ID、条件和正文。若返回 `filtered_out`，去掉筛选复核组合约束。`steps` 只接受旅程 ID，省略 `step_id` 时分页返回步骤，指定时仅展开该步。沿 `next` 的条件边查成功、异常和重试，`behavior_id` 可以继续用作阅读 ID。只传 `field` 或 `step_id` 会自动选择相应章节。
- `wiki_related` 可用 `features`、`objects`、`journeys` 限定邻居。用 `links` 读原始直接关系，`operations` 查有依据的对象操作，`causes` 查明示的写入与读取。保留读写方向、生效条件、时点和例外。不能只凭共用对象推断读写因果。

### 实例 · 新建和编辑文章的摘要要求是否相同

产品和版本已确定时可以直接检索。以下为 Conduit 示例的精简调用参数，每次实际请求还要传相同的库和构建 ID。

| 工具 | 业务参数 | 可以据此做的判断 |
| --- | --- | --- |
| `wiki_search` | `{"terms":["新建文章"]}` | 同时定位新建功能与提交回查旅程 |
| `wiki_read` | `{"id":"ui.72713c759e98","section":"rules","field":"description"}` | 界面初值为空串，旧创建契约要求传递字符串。初值无法说明提交时接受哪些值 |
| `wiki_related` | `{"id":"ui.72713c759e98","relation":"features"}` | 编辑复用表单。应比较两个入口 |
| `wiki_read` | `{"id":"ui.325b62858552","field":"description"}` | 更新契约未把摘要列为必填。是否接受显式 null 仍缺依据 |
| `wiki_read` | `{"id":"J.9290a0dad9c9","step_id":"submit"}` | 成功路径用 article.slug 定位详情，另有失败分支。跳转不能证明已保存 |

[新建契约](http://127.0.0.1:4180/read/conduit/B-326ff4d056527b7c6b90e334#B.199361872398/api)与[编辑契约](http://127.0.0.1:4180/read/conduit/B-326ff4d056527b7c6b90e334#B.30a84963635c/api)的摘要必填要求有差异。若只关心约束，读到这里即可。最后一行用于追问发布后如何定位文章，详情中显示标题和正文，不能凭此确认摘要的持久化结果。

### 引证、分页与缺口

返回 `structuredContent` 和等价文本，宿主取其中一种即可。记录版本、条目 ID、`basis`、`gaps`、`warning`、`runtime_observed` 和 `release_verified`。优先引用条目的 `reader`。共享规则等可能有多个入口，`readers` 最多预览三个，`reader_count` 给出总数。无法唯一定位页面时保留 ID。静态依据不保证线上行为，也不能代替新需求。

分页从 1 开始，默认 5 条，每次 1 至 20 条。多条结果按约 14,000 个 JavaScript 字符单元分页，完整事实可能更长。以 `truncated` 与 `next_start` 续读，保持其余参数不变。不要将未读页当作不存在。

| 状态 | 处理 |
| --- | --- |
| `no_published_baseline` | 没有符合条件的已发布版本，说明可查询的范围和限制 |
| `not_collected` | 这个版本整类未收录，例如全库没有已整理旅程 |
| `not_found` | 本次关键词、域、条目或步骤未命中。错误步骤可查 `available_steps` |
| `inventory_only` | 只盘点了入口，请检查可用的契约规则。摘要查询也可能返回 `ok` 并标注 `depth="inventory"` |
| `no_facts`、`no_links` | 缺少查询的结构化事实或关联，不能推断业务不存在 |
| `page_out_of_range` | 超出页范围，按上一个响应中的游标继续 |

### 旧版接入如何迁移

原先在其他项目中安装过 `$test-design-wiki` 的用户，应将调用名称和安装目录改为 `read-product-wiki`，用新下载的文件替换旧指引，避免两份 Skill 同时触发。已经配置的 MCP 连接参数不变。

MCP 默认启动即为 v2。旧客户端如需原六个工具，在启动参数末尾增加 `--legacy`，例如 `pnpm mcp --port 4180 --library conduit --legacy`。两套工具不会同时注册。脚本 `scripts/wiki-call.ts` 同样支持该选项。

| 旧调用 | 当前查询方式 |
| --- | --- |
| `wiki_search(type="capabilities"/"objects"/"journeys")` | `wiki_search(kind="feature"/"object"/"journey")`，旧版其他类型统一用 `kind="detail"` 后按返回的 `type` 区分 |
| `wiki_get_behavior(view=...)` | `wiki_read(section=...)`。原默认动作视图需显式传 `section="actions"` |
| `wiki_get_journey(id=功能或行为)` | `wiki_related(relation="journeys")` 后按旅程 ID 读 `wiki_read(section="steps")` |
| `wiki_get_impact(view="links"/"objects"/"causes")` | `wiki_related(relation="links"/"operations"/"causes")`。新参数 `objects` 表示关联对象 |
| `wiki_trace` | 查阅时随文引用阅读链接和 ID。维护者需要定位旧仓库的提交、文件和行号时可用兼容模式回查 |

HTTP 仍支持旧的独立工具名和显式 `type` 参数。旧版无类型检索若要保留原顺序和扁平返回，添加请求头 `X-Wiki-Profile: legacy`。工具清单隔离用于减少误用，本机 HTTP 没有提供多用户权限边界。

## 自研宿主与范围控制

自研宿主可以直接向本机查询接口发出 POST，请求体和工具参数一致。下例只读取基线目录。

```sh
curl -fsS -H 'X-Wiki-Client: agent' -H 'Content-Type: application/json' \
  --data '{"history":true}' http://127.0.0.1:4180/api/agent/wiki_list_baselines
```

- 服务默认监听 `127.0.0.1`。[开启局域网访问](16-local-workspace.md#监听地址与访问范围)后，其他设备可用服务器的 IPv4 地址访问 HTTP 查询接口。MCP stdio 仍在服务所在机器上通过 `127.0.0.1` 连接，不跟随重定向。
- MCP 启动参数 `--library` 将**此进程**限定到一个库。受信任的多库宿主可省略该参数以发现所有未归档、已发布的库。自定义请求头和 MCP 启动参数不提供用户认证。能直接访问端口的设备也能操作管理接口。多人接入需另做身份、按库权限和审计。外部宿主可能把检索结果发给其配置的模型。
- 中英文补充词使用[示例词表](../examples/wiki-terms.json)，按库隔离。可在启动时通过 `WIKI_TERMS=/绝对路径/terms.json` 增补或覆盖，格式如 `{"库ID":{"新增订单":"Create Order"}}`。它只用于扩展完整查询词，结果标记 `expanded`。不自动翻译长句，不生成新知识。
- 不支持 MCP 的隔离环境可以按既有方式读取固定构建的 `knowledge.json` 和 `wiki/`。如需证据，按权限提取可分享的来源位置。不要向消费方分发整个工作区、任务目录或凭据。
