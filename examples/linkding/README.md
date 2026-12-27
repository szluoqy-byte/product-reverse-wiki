# Linkding 与浏览器扩展 · 双仓首轮

本轮停在首轮封存。两份独立参照未开封，未做后续自主修订或盲评。没有预设业务流程、旧 Wiki、历史用例或新增需求作为输入。未运行目标产品。

[生产清单](project.json) · [试验安排](protocol.json) · [普查与分工](discovery.json) · [任务计划](first/plan.json) · [跨任务交接](first/connections.json) · [首轮封存摘要](first-lock.json)

| 生产仓库 | 已选择 | 已引用 |
| --- | ---: | ---: |
| [Linkding](https://github.com/sissbruecker/linkding/tree/24b5ad6cc9bde497b5d1b1e86aed5a2fb7d25c2f) | 243 | 135 |
| [浏览器扩展](https://github.com/sissbruecker/linkding-extension/tree/d0221d9c5271245217d06e76c49b86a70b0fedb9) | 22 | 22 |

14 个普查片段分配到 8 个任务，另有一次合并。两仓均使用通用 source 模式。Python、JavaScript、模板和配置的解释由宿主 Agent 执行。产品专名、业务词和流程只存在于本次交付数据中，换产品不应沿用。已分工或已引用的文件并不保证其全部业务行为均已还原。

## 重放本轮

需要 Node.js 22.12+、pnpm 和 Git。公共示例首次运行会获取缺少的固定提交。重放使用已归纳的 Agent 提交，不访问评审目录，不调用模型，也不发布为当前版本。

```bash
pnpm install --frozen-lockfile --ignore-scripts
pnpm run demo:transfer
pnpm run test:transfer
P=examples/linkding/project.json
OUT=out/linkding
B=$(node -p 'require("./out/linkding/first.json").build_id')
pnpm cli verify "$OUT" --project "$P" --build "$B"
pnpm cli inspect "$OUT" host.addon.b.save --goals --project "$P" --build "$B"
pnpm cli inspect "$OUT" host.addon.x.save --handoffs --project "$P" --build "$B"
pnpm cli inspect "$OUT" host.copies.b.process --support --focus lifecycle --project "$P" --build "$B"
pnpm cli journey "$OUT" host.connections.j.popupWeb --build "$B"
```

从 `out/linkding/README.md` 打开离线阅读页。在搜索框中查找下列编号可直接到相应记录。

| 记录 | 可以核对什么 |
| --- | --- |
| `host.connections.j.popupWeb` | 同一账号从扩展保存，在网页按网址与标题核对，区分创建和同址合并 |
| `host.connections.j.retarget` | 编辑过程中改用新地址，查看原编号是否还在 |
| `host.connections.j.shareOther` | 切换账号读取共享记录，取消共享后重新加载原详情 |
| `host.connections.j.batchStatus` | 批量请求后按父收藏和附件编号区分排队、完成与失败 |
| `host.connections.j.removeCopy` | 删除当前快照后，查看日期链接改指其他副本或外部存档 |

## 接续边界

首轮内容摘要保存在 `first-lock.json`。复查前应以相同的生产清单和首轮重新构建，核对摘要。后续只读当前生产快照、首轮和当前查漏线索，按 [Agent 流程](../../.agents/skills/reverse-product-knowledge/references/product.md)分别提交两轮增量。按预登记方法封存末版及抽样后才能打开参照。当前交付不含参照正文、独立分数或末版。
