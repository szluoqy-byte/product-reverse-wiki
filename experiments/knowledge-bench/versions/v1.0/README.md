# 评审程序 1.0 的原始文件

这里保留判读协议首次封存时 [assessment.mjs](lib/assessment.mjs) 和 [panels.mjs](lib/panels.mjs) 的原始字节。它们是版本证据副本，不在该目录中直接执行。其余运行模块未改变。对应的哈希见 [assessment-protocol.json](../../runs/microblog-02/assessment-protocol.json)。

在原始准确性评审中，模型反复提交不存在的文件末行。准确性批次 a-0 有 3 个项目三次均无有效判读。保留原始返回及计量，新增[文件行数说明](../../lib/reviewer-repair.mjs)和[附加登记](../../runs/microblog-02/reviewer-repair.json)。原有 3 次解析未得到合法票时才可对未完成项目补充文件真实末行，最多两次。保持模型、题目、快照、原始格式约束和总评审预算。没有自动裁剪评委或参赛者的正式引文，没有改变已判的有效票。

在实验目录可用以下命令复核实际差异。只读 diff 输出存在差异时退出码为 1。

```sh
diff -u versions/v1.0/lib/panels.mjs lib/panels.mjs
diff -u versions/v1.0/lib/assessment.mjs lib/assessment.mjs
```

本次的覆盖分与抽样在附加协议登记前已经写保护。它们按原始输入离线重放时必须逐项一致。新运行使用现行程序，首次登记就会锁定该处理规则，不需要执行补登记。

