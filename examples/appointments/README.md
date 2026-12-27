# Easy!Appointments 全产品逆向试验

[试验设计](../../docs/13-action-evidence.md) · [生产输入](project.json) · [分工台账](discovery.json) · [首轮发现](first/plan.json)

本例研究一份固定版本的预约产品源码。只有 `project.json` 中的生产范围作为产品知识输入。没有给定“怎样预约”这类任务名、目标页面、接口优先级、既有用例或需求文档。宿主在读完源码后才决定领域、任务和业务流程。目录里的产品词、编号、证据和逐轮判断都是该次运行的交付物，不能作为分析另一套产品的规则。

## 在本地复验

在工具根目录使用 Node.js 22.12+、pnpm 和 Git。首次获取仓库时需要网络。已有完整提交时可以离线执行。

```bash
pnpm install --frozen-lockfile --ignore-scripts
pnpm run demo:depth

P=examples/appointments/project.json
OUT=out/appointments
B=$(node -p 'require("./out/appointments/trial.json").profiles.at(-1).build_id')
pnpm cli contracts "$P" "$OUT" --build "$B"
pnpm cli explain "$OUT" host.booking.b.save --build "$B"
pnpm cli explain "$OUT" host.booking.b.save --build "$B" --focus conditions --limit 5
pnpm cli explain "$OUT" host.booking.b.save --build "$B" --focus lifecycle --limit 5
pnpm cli explain "$OUT" host.booking.o.appointment --build "$B" --focus causes --start 1 --limit 5
pnpm cli journey "$OUT" host.connections.holiday --build "$B"
pnpm cli inspect "$OUT" --project "$P" --task timeoff --build "$B" --limit 5
```

`demo:depth` 将指定版本的源码与已保存的宿主提交合并，重做证据定位、逐轮查漏和校验。它不调用模型、不启动预约产品、不读取评审目录，也不改变当前发布版本。`out/appointments/trial.json` 是各轮构建及摘要，`progress.md` 是结构变化，`sample.json` 是按预先登记的口径固定的待核查声明。首次发现或重新分析其他产品请使用[全产品流程](../../.agents/skills/reverse-product-knowledge/references/product.md)。

## 阶段与隔离

| 材料 | 用途 |
| --- | --- |
| `protocol.json` | 开始前规定输入、停止条件、抽样方法和评分口径 |
| `first/` | 覆盖整份生产快照的任务计划、各任务提交及跨任务合并 |
| `round1/` | 每个动作的应用条件、分支结果及对象的状态变化或保留 |
| `round2/` | 从写到读的直接影响、业务交接、失败后的去向，检查未引用实现 |
| `round3/` | 反例复核、证据纠正和剩余疑点，每轮只用前面已提交的知识及同一生产快照 |
| `freeze.json` | 首末版之间每轮内容、参照文件摘要及抽样摘要 |
| `evaluation/` | 封存后才合并使用的独立参照、逐项评分和抽样复核 |

运行 `pnpm run score:depth` 生成 `out/appointments/report.html` 和逐项记录，`pnpm run test:depth` 在隔离目录验证重放与防错。评审不写回 Wiki。报告中的命中率以检查清单为分母。读表时同时查看部分命中、缺失原因和抽样的来源支持程度。

## 阅读时需要区分

- 页面显示、提交前校验、接收权限、保存时校验和重新读取各有自己的条件。同一个动词在不同入口未必采用相同流程。
- 看到创建成功时，确认该标识是新建还是复用了原对象。看到报错时，核对哪些资料可能已写入。跨页对照要保留同一编号、日期、人员和当前查询条件。
- 代码可能调用外部服务。仅发起调用或捕获异常，无法证明邮件送达、远端日历内容或用户已实际看到反馈。部署配置、数据库约束是否启用、现场数据及外部响应均需结合测试环境核实。
