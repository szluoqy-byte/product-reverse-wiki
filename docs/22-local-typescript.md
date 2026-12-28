# 22 · 单机版的 TypeScript 工程

## 运行边界

管理页和 API 共用一个服务，默认监听 `127.0.0.1`，可用 `HOST=0.0.0.0` 监听全部 IPv4 网卡。运行 `pnpm start` 会构建页面并启动服务。已构建时可以直接运行 `pnpm run serve`。安装、访问范围、工作区和目录授权方式见[本机使用指南](16-local-workspace.md)。

| 模块 | 实现 | 保持的行为 |
| --- | --- | --- |
| [管理端](../web/src/main.tsx) | React、TSX、Vite、React Router | 保留原 URL、浏览器前进后退、页面组件和 CSS。桌面验收尺寸为 1920×1080 和 2560×1440。 |
| [工作区与目录读取](../web/src/core.tsx) | TanStack Query | 本机断网时仍可访问。任务运行中按 1.2 秒刷新，空闲时按 15 秒刷新。未保存的编辑仍留在当前标签页。 |
| [管理接口](../shared/http.ts) | 共享路径、请求参数、响应类型和 [Zod 输入定义](../shared/inputs.ts) | 前端按操作名发起请求。[服务路由](../service/api.ts)复用路径，在服务端校验参数并检查返回类型。 |
| [HTTP 服务](../service/server.ts) | Fastify | 校验 Host、Origin、客户端标记、请求格式和体积。管理操作和 Agent 只读操作分开。 |
| [解析任务](../service/jobs.ts) | Node Worker Threads | 本机单队列。主线程维护工作区，后台检查和解析使用已固定的提交。结果先保存为草稿。 |
| [代码分析与构建](../src/build.ts) | TypeScript、Node.js 文件系统、版本化 JSON Schema | 用原始快照定位源码，保留知识、证据、页面和构建清单。 |
| [命令行](../cli.ts) | TypeScript、Node.js `parseArgs` | 使用 `pnpm cli`，保留命令参数、JSON 输出和退出码。 |
| [离线阅读器](../scripts/reader/reader.ts) | TypeScript、浏览器 DOM | 导出独立 HTML，可以直接双击打开，保留搜索、对象、旅程和证据链接。 |
| [MCP](../mcp.ts) | TypeScript SDK、Zod | 固定库与已发布构建。现有五个只读工具和显式 `--legacy` 均可继续使用。 |

单机版只有一个进程负责工作区写入。保留工作区锁、JSON 原子替换和发布恢复标记，已有构建继续按原目录校验和读取。无需迁移库、重建索引或增设数据库与队列服务。若工作区元数据写入或查询耗时成为瓶颈，再依据测量结果评估 SQLite。

[知识类型](../shared/knowledge.ts)定义八类条目、来源、源码快照、证据、构建清单和离线阅读数据。[宿主接口](../shared/host.ts)定义解析任务和工具。[构建与查询适配层](../service/engine.ts)复用引擎类型，服务和命令行读取相同的知识包。模型提交、文件内容和旧版本的字段约束仍通过运行时校验。

## 运行与版本兼容

- 使用 Node.js 22.12+ 自带的 TypeScript 类型擦除，运行命令由 pnpm 统一传入 `--experimental-strip-types`。后台任务直接启动 [worker.ts](../service/worker.ts)，继承主进程的执行参数。旧的 JavaScript 启动文件已移除。
- 本机 Agent 的 stdio 配置使用 Node 和 [mcp.ts](../mcp.ts) 的绝对路径。以前复制过配置的客户端需要回到「Agent 接入」重新复制一次。查询工具名称、参数和结果格式保持不变。
- [导出程序](../scripts/reader.ts)在进程内首次使用时编译阅读器，按内嵌脚本的实际字节计算 CSP 摘要。导出文件只含浏览器可执行脚本和阅读所需数据，离线查看无需 Node.js、模型或服务。
- 构建继续使用 `builds/<构建号>/` 和 `current.json`。历史版本按清单保存的输入、内容摘要和页面摘要校验，保留 `product-wiki.v0.2` 和 `product-wiki.v0.3` 两种结构。读取和导出不会更新发布指针。
- 新生成器的指纹包含引擎与共享层 TypeScript 源码、Schema、编译配置和依赖清单。同一源码快照升级生成器后可得到新构建号，重复构建按相同输入复用。预览、发布和回退沿用原流程。
- Taiga 的封存评审按[原文件和迁移文件的摘要对](../scripts/replay-digests.json)核验。只接受逐文件比对过的版本，内容有改动时按原协议报告变化或停止评审。新构建始终使用当前代码计算指纹。

[评测工程](../experiments/knowledge-bench/README.md)与开源选型脚本一起纳入严格类型检查。早期 Microblog 实验按登记摘要选择[封存的实现和指南](../experiments/knowledge-bench/versions/v1.1/README.md)，用现行 TypeScript 评审程序从原始响应复算。新实验按当前实现和操作指南登记。独立复核脚本仅依赖 Python 标准库。

## 验证

| 命令 | 覆盖范围 |
| --- | --- |
| `pnpm run typecheck` | 严格检查管理端、服务端、共享类型、分析引擎、命令行、阅读器、MCP、脚本、评测工程和测试 |
| `pnpm run check` | 类型检查、前端生产构建和常规测试。服务测试使用临时仓库和本机模拟模型 |
| `pnpm test:bench` | 评测协议、抽样、判读、评分、复核包及历史完整性测试 |
| `pnpm verify:bench` | 离线复核 Microblog 两轮关联记录、选题、判读、计量与发布结果，需要本地私有调用记录、公开源码和方法缓存 |
| `pnpm run test:semantic` | 验证只携带源码取证所需模块的独立 CLI，以及旧版语义提交 |
| `pnpm run test:general`、`pnpm run test:pilot` | 重新解析 Conduit 和 Petclinic，核对契约、旅程、规则和缺失证据 |
| `pnpm run test:full`、`test:blind`、`test:depth`、`test:field`、`test:transfer` | 分别用 pnpm 运行全产品、盲评、深度和迁移回归，需要相应示例源码 |
| `pnpm run verify:history` | 只读校验当前工作区和 `out/` 下各构建的内容、页面和离线阅读数据。每版选取首个功能和首条旅程回读，按两个存储位置分别计数。工作区路径可用 `WIKI_HOME` 指定。 |
| `pnpm run verify:wiki` | 在隔离工作区使用已有示例构建验证五个只读工具。需要本机示例产物，详见 [Agent 验证](19-wiki-agent-trial.md) |
| `pnpm verify:wiki --port 4180` | 通过真实 stdio 客户端查阅运行中的 Conduit 和 Petclinic 已发布版本，保留原发布指针 |

需要验证完整的写入流程时，可在第二个终端使用独立的空工作区。它沿用项目默认的仓库授权范围。

```sh
WIKI_HOME="$(mktemp -d)" WIKI_SAMPLES=0 PORT=4184 pnpm start
```

打开 [临时工作区](http://127.0.0.1:4184/)。本机有示例仓库时，依次完成导入 Conduit 静态清单、确认两个仓库的提交、解析、查看草稿、发布和 Agent 接入测试。留空检索词浏览目录，再检索 `article` 并打开结果。此流程不调用真实模型。
