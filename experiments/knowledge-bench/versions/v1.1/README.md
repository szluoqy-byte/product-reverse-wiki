# Microblog 两轮评测的核验材料

这里保存迁移前的 19 个程序文件和本地提取指南、Schema 的原始字节。文件末尾的 `.txt` 表示只读存档。加载器不会导入或执行这些文件。第一次登记的两份评审源码另存于 [v1.0](../v1.0/README.md)，补充判读规则的版本保留在本目录。

- [历史核验模块](../../lib/history.ts) 用两轮原始 `registration.json` 的内容摘要识别封存运行。只有名称和摘要都匹配才读取本目录。第三方方法仍按登记的 Git 提交取回。
- 当年的脚本路径、顺序及内容摘要按照旧协议核验。现行 TypeScript 实现再逐项重放抽样、双评、裁决和计量，核对原始正文、评审记录和发布结果。历史运行缺少调用记录时会报错。
- 后续实验记录实际 TypeScript 实现和当前 Skill 的摘要。在副本上重新发布旧报告时，派生清单记录本次报告生成器的 TypeScript 摘要。

在工程根目录运行 `pnpm verify:bench` 可同时检查首轮交付、校准轮评审以及两轮共享的检查点。仅需重放评委响应时运行 `pnpm bench replay microblog-02`。准备公开源码缓存和第三方方法的步骤见[复核说明](../../README.md)。

复查补充评审协议前后程序的差异可在 `experiments/knowledge-bench/` 目录运行

```sh
diff -u versions/v1.0/lib/panels.mjs versions/v1.1/lib/panels.mjs.txt
diff -u versions/v1.0/lib/assessment.mjs versions/v1.1/lib/assessment.mjs.txt
```
