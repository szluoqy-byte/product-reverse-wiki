# Fider 固定版本试验

[八维结果、复现与限制](../../docs/12-autonomous-inspection.md) · [来源快照](https://github.com/getfider/fider/tree/3824fb6c9e43f2463b5a9e9036ea962c89c4bc46) · [上游许可](https://github.com/getfider/fider/blob/3824fb6c9e43f2463b5a9e9036ea962c89c4bc46/LICENSE)

初次接入只给宿主 [project.json](project.json) 所指定的生产代码范围。这里的其他文件是这次 Agent 的交付物或评测数据。接入其他产品无需填写这些业务内容。

| 目录或文件 | 用途 |
| --- | --- |
| [project.json](project.json) | 只读生产源码清单，锁定一份 Git 提交 |
| [discovery.json](discovery.json) | 文件逐项归类、业务分工及普查统计 |
| [first/plan.json](first/plan.json) | 发现的业务域、任务、特性、功能和旅程候选 |
| [first](first/) | 首轮分域交付及跨域连接 |
| [round1](round1/) · [round2](round2/) · [round3](round3/) | 绑定对应轮次的源码自查修订。每轮保留变更 ID、原因和引用 |
| [freeze.json](freeze.json) | 提交、版本、知识、复查与样本摘要，含事先记下的参照摘要 |
| [evaluation](evaluation/) | 独立参照、两份对照判定和增量证据抽查。只供评分 |

在项目根目录执行 `pnpm run demo:blind` 即可重放，无需 evaluation。再执行 `pnpm run score:blind` 检查评分与封存版本是否匹配。`out/fider/report.html` 可按维度、状态、编号和关键词查阅。`pnpm run test:blind` 在临时环境验证不带评分的重放、拆仓重排、链接和错误拒绝。

## 测试人员和 Agent 从哪里读

`out/fider/trial.json` 的 profiles 最后一项对应末轮预览。进入 `out/fider/builds/<构建编号>/wiki/index.md` 浏览。机器检索使用同版 knowledge.json，按 ID 在 evidence.json 查来源和业务交接。可顺着以下几条已封存的产品知识检查成品。

| 用途 | 可查的记录 |
| --- | --- |
| SDV · 观察失败后页面保留了什么 | `host.oauth.email_state` 显式区分认证开关提交成功和失败回滚 |
| SIT · 追踪不同入口的同一类数据 | 对 `host.posts.attachment` 执行 impact，比较正文附件和评论附件的表示与消费方 |
| SVT · 核对跨功能结果 | `host.connections.erase_compare` 区分注销后投票、评论和表情的可见差异 |
| SVT · 判断多次操作的先后 | `host.connections.two_addresses` 以原成员编号回查多次换邮申请的实际确认结果 |
| 异常边界 | `host.webhooks.stale` 区分旧页面仍显示的选择、本次请求反馈和外部是否实际收到请求 |

这些记录用于了解当前实现。未验证真实账号、生产配置及外部送达。未将本次需求、历史用例、验收预期或评级写入 Wiki。
