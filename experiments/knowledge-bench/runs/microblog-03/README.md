# Microblog 严格编译校准轮

保留第一次轻量提取的完整作者输出和计量。匿名质量评审未启动，不能从这里得出质量排名。后续复测过程见[交付校准记录](../microblog-05/calibration.md)。

| 阶段 | 短行 | 进入构建 | 隔离 |
| --- | ---: | ---: | ---: |
| 首稿编译 | 221 | 20 | 201 |
| 首稿加普通复查 | 224 | 20 | 204 |
| 首稿加定向复查 | 222 | 45 | 177 |

原生预览虽已生成，首稿只保留 9.0% 的行，不能据“有构建 ID”宣称支持完整交付。校准依据为合并后的隔离数量。诊断和回执见 [首稿](artifacts/structure/final-check.json)、[普通复查](artifacts/ordinary/final-check.json)、[定向复查](artifacts/product/final-check.json)与[构建审计](calibration-audit.json)。

该轮新增 20 次作者调用，1,142,070 毛 Token，其中 18 次完整沿用到正式复测。两次校准复查另计 117,690。四次历史参照只保留来源。不得将两个轮次的全部用量直接相加。初版关键实现备份在 [strict-notes](../../versions/strict-notes)，只作审读资料。

