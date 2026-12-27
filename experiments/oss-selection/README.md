# 开源组件选型实验

[选型结论](../../docs/06-open-source-selection.md) · [手工校准样例](../../examples/petclinic/README.md) · [项目验收方法](../../docs/04-pilot.md)

2026-12-26，macOS arm64。使用公开版本或合成材料，未构建、运行被分析的产品，未调用模型。实验在临时目录执行，依赖未引入产品工程。以下给出复跑方式和结果节选。只固定了直接依赖和源码提交，首次准备工具需要网络或内部镜像，未验证完全离线安装。第三方代码应先审核，在隔离环境运行。

| 记录 | 能复核什么 | 尚未证明什么 |
| --- | --- | --- |
| [petclinic-results.json](petclinic-results.json) | 模板、共享符号、请求 Schema、两条 URL 匹配及歧义反例 | 未知项目自动发现率、线上真实路由 |
| [feature-inventory-results.json](feature-inventory-results.json) | 7 个指定文件的脚本状态和关键导入 | 整个 Agent 工作流效果 |
| [userpravah-results.json](userpravah-results.json) | 路由、导航目标、菜单计数及补丁对照 | 用户可见性或完整业务旅程 |
| [codebase-memory-results.json](codebase-memory-results.json) | 两个真实仓和两个极小对照仓的跨仓命中，含本地只读查询 | 其他框架、其他发行版的结果 |
| [history-results.json](history-results.json) | 两次契约差异、引用存在性、证据片段变动与删除 | 语义验真、影响范围真值 |
| [retrieval-results.json](retrieval-results.json) | 八个查询在两组文本和三种检索配置下返回的页面 ID | 真实用户问句质量、MCP 全流程 |

## 1. 共同准备

从本项目根目录开始，在同一 shell 中保留变量。以下命令使用 Git、Node 24.24.0（ICU 78.3）、npm 12.2.3、Python 3.11 和带 C 工具链的 Go 1.26.12。可按需只准备对应实验。

```bash
E="$PWD/experiments/oss-selection"
T="$(mktemp -d)"
T="$(cd "$T" && pwd -P)"
mkdir -p "$T/fixture" "$T/lab" "$T/search"
WEB="$T/fixture/web"
API="$T/fixture/api"

checkout_public_snapshot() {
  git init -q "$3" &&
  git -C "$3" fetch -q --depth 1 "https://github.com/$1.git" "$2" &&
  git -C "$3" checkout -q --detach FETCH_HEAD
}
checkout_public_snapshot spring-petclinic/spring-petclinic-angular ca185ae6221dbe365f683bf5f339e8e949eb7000 "$WEB"
checkout_public_snapshot spring-petclinic/spring-petclinic-rest 226abcdc12baa65f2f1cf4f49f2733d4319b7324 "$API"
```

双仓版本组合只用于校准，未验证配套发布。首次复现时应使用干净目录。不要在内部业务仓直接初始化候选工具。实验 2、5、6 可与所附结果做 JSON 比较，部分换行、顺序或退出提示可能随平台变化。

## 2. 原生解析与 AST 候选

```bash
(
  cd "$T/lab" || exit 1
  printf '%s\n' '{"name":"wiki-lab","private":true}' > package.json
  npm install --save-exact --ignore-scripts --no-audit --no-fund \
    @angular/compiler@22.3.4 typescript@5.9.3 @apidevtools/swagger-parser@13.1.0 @ast-grep/cli@0.51.4
  cp "$E/petclinic.ts" .
  node --experimental-strip-types petclinic.ts "$WEB" "$API" > "$T/petclinic.json"
)
(
  cd "$T/fixture" || exit 1
  AST="$T/lab/node_modules/.bin/ast-grep"
  "$AST" run -l ts -p 'required($X)' web/src/app/visits/visit-form.ts
  "$AST" run -l ts -p 'form($X, visitSchema, $$$OTHERS)' web/src/app/visits/visit-{add,edit}/*.component.ts
  "$AST" run -l java -p '$X.saveVisit($V)' api/src/main/java/org/springframework/samples/petclinic/rest/controller/v1/OwnerRestControllerV1.java
)
```

[petclinic.ts](petclinic.ts) 校验仓库 HEAD 和工作区，选定组件后解析模板和绑定，关闭外部引用读取 OpenAPI。仅按给定服务中的局部常量、属性、简单字符串拼接和模板变量还原路径。基础 URL 作为参数边界处理。匹配候选来自全部契约路径。后两个断言模拟重复服务和缺失路径。该脚本特意保留了对样本文件和标识符的依赖，用于比较解析能力。

ast-grep 分别命中 `visit-form.ts:16–17`、新增表单第 78 行、编辑表单第 87 行和 `OwnerRestControllerV1.java:180`。当前机器的 `@ast-grep/napi` 绑定加载时遇到签名团队不一致，以上使用独立 CLI。关闭安装脚本会产生回退到运行时定位二进制的提示。

## 3. Feature Inventory 独立提取脚本

```bash
checkout_public_snapshot alewcock/feature-inventory 494d7ac162a817d06e902845c2b1ea6d7d998199 "$T/fi"
python3.11 -m venv "$T/venv"
"$T/venv/bin/python" -m pip install tree-sitter==0.20.4 tree-sitter-languages==1.10.2
FILES="$(python3 -c 'import json,sys; print(",".join(json.load(open(sys.argv[1]))["files"]))' "$E/feature-inventory-results.json")"
(
  cd "$T/fixture" || exit 1
  "$T/venv/bin/python" "$T/fi/scripts/extract_symbols.py" --files "$FILES" --repo-root . --output "$T/fi.jsonl"
)
tail -1 "$T/fi.jsonl"
```

本轮退出码为 1，预期看到 4 个已处理、3 个失败、46 个符号、25 个调用、3 个提示、校验未通过。所附 JSON 只留摘要、声明和导入。脚本语言映射未覆盖这批 HTML、Java 和 YAML。

## 4. UserPravah 原版和局部改造

```bash
checkout_public_snapshot ksrpraneeth/userpravah 6087363a85fe6fd31904b3cc4004ff06d4619cb4 "$T/nav"
(
  cd "$T/nav" || exit 1
  npm ci --ignore-scripts --no-audit --no-fund
  run_angular_scan() {
    mkdir -p "$T/$1" &&
    ./node_modules/.bin/tsc &&
    node dist/src/main.js "$WEB" --framework angular --output json --output-dir "$T/$1" --no-image &&
    test -s "$T/$1/user-flows.json"
  }
  run_angular_scan original
  git apply --check "$E/userpravah-6087363.patch" &&
  git apply "$E/userpravah-6087363.patch" &&
  run_angular_scan adapted
)
```

对比两个输出目录下的 `user-flows.json`。所附摘要中 `output` 为源码原版，`out-npm-latest` 是当次 npm 0.1.4，`out-adapted` 仅增加数组展开，`out-adapted2` 同时修改按组件合并路径的条件。上面命令复现源码原版与最终补丁两组。中间版只应用[补丁](userpravah-6087363.patch)后两个区块即可。忽略时间戳后，此样本原版与 npm 版结果相同。

原版 2 条路由，仅数组展开 21 条，最终 24 条。抽查 `/owners`、`/owners/:id` 和 `/pets/:id/visits/add` 的路由定义，同时单独查看导航目标。补丁仅处理能解析到变量数组的展开语法，未覆盖函数构造、任意懒加载或所有循环引用。保留[上游许可文本](userpravah-LICENSE.txt)，其版权行仍为占位符。

## 5. 历史契约和引用检查

```bash
git -C "$API" fetch --depth 2 https://github.com/spring-petclinic/spring-petclinic-rest.git 5180cc9bd0163393c4e628bedc1bc4c27cfaab1b
checkout_public_snapshot oasdiff/oasdiff b2472076c1c99085d3e84afe87a712ff448150f3 "$T/oas-src"
checkout_public_snapshot edouard-claude/codetospec e1164e32b3be6831bb4c08dea31aa1f724e6c356 "$T/spec-src"
(cd "$T/oas-src" && go build -mod=readonly -o "$T/lab/oasdiff" .)
(cd "$T/spec-src" && go build -mod=readonly -o "$T/lab/codetospec" ./cmd/codetospec)
node --experimental-strip-types "$E/history.ts" "$API" "$T/lab/oasdiff" "$T/lab/codetospec" > "$T/history.json"
```

[history.ts](history.ts) 用 `git show` 读取 `d3500903` 与 `5180cc9b` 的契约，不切换工作区。对比原始与 `--flatten-allof` 结果，禁止解析外部引用。该[展开功能](https://github.com/oasdiff/oasdiff/blob/b2472076c1c99085d3e84afe87a712ff448150f3/docs/ALLOF.md)标为 Beta，保留两份输出。计数按变化项，不按功能。原始与展开视图均为 4 条请求变化、19 条响应变化。

另一半实验为 CodeToSpec 人工构造两条规则，指向父版本 `openapi.yml:2281–2284`。正确项陈述只有 description 必填，错误项虚构 amount 必填。程序在未变、真实修改、整体下移一行、删除文件四种状态下分别运行 `verify` 和 `drift`。只测试此两条命令。未使用 `run` 或项目指令。[配置读取器](https://github.com/edouard-claude/codetospec/blob/e1164e32b3be6831bb4c08dea31aa1f724e6c356/internal/config/config.go#L243-L267)可读取目标仓内配置，需要完整执行时应固定可信配置并隔离权限。

## 6. OpenWiki 和 MiniSearch 中文检索

本次复跑时，完整安装 OpenWiki 的界面依赖无法解析。以下步骤按原版本解包发布文件，仅准备检索路径用到的依赖。Zod 复用本项目锁定的版本，运行前在项目根目录执行 `pnpm install --frozen-lockfile`。

```bash
(
  cd "$T/search" || exit 1
  printf '%s\n' '{"name":"wiki-search","private":true,"type":"module"}' > package.json
  npm install --save-exact --ignore-scripts --no-audit --no-fund minisearch@7.1.2 yaml@2.8.2 marked@18.4.4 ci-info@4.5.0 jsonc-parser@3.3.1
  ln -s "$E/../../node_modules/zod" node_modules/zod
  archive="$(npm pack --ignore-scripts --silent openwiki@0.11.0)"
  mkdir -p node_modules/openwiki
  tar -xzf "$archive" -C node_modules/openwiki --strip-components 1
  cp "$E/retrieval.ts" .
  OPENWIKI_TELEMETRY_DISABLED=1 node --experimental-strip-types retrieval.ts > "$T/retrieval.json"
)
```

[retrieval.ts](retrieval.ts) 创建临时目录，将三篇短文写成 Markdown，同一份正文分别提供给两种检索器。第二组在各页末尾增加空格分隔的显式检索词。OpenWiki 使用固定包的内部 `searchWiki` 函数，未启动服务或生成 Wiki。MiniSearch 用 `Intl.Segmenter("zh")`，分别运行 AND 和 OR。两种实现的索引字段、排序策略并不相同。本实验只观察哪些页面可找回，不比较相关性总分。Node 可能输出 SQLite 实验特性提示。

## 7. 跨仓图工具对照

使用 [codebase-memory-mcp v0.9.0](https://github.com/DeusData/codebase-memory-mcp/releases/tag/v0.9.0) 的 macOS arm64 发行包，在隔离 HOME、缓存及只读样本目录中执行。版本、归档校验值、正对照源码、索引规模和诊断 SQL 见[结果](codebase-memory-results.json)。`v0.11.0` 在此次禁止套接字的隔离条件下未完成守护进程启动，不计入结果。

1. 在隔离副本对两个仓库分别执行 `codebase-memory-mcp cli index_repository --repo-path "$ABS" --mode full`，记录返回的 `project`。此次刻意保留文档、E2E 文件以诊断污染风险。结果不进入 Wiki。
2. 通过标准输入向 `codebase-memory-mcp cli index_repository` 提交以下 JSON。替换绝对路径和另一个仓返回的项目名，交换方向再做一次。
3. 按结果中 `examplefrontend` 和 `examplebackend` 的两段源码各建独立目录，以 Python 文件保存，重复建索引与前端至后端的跨仓匹配。两个文件都无需运行。
4. 检查 `projects_scanned`、`cross_http_calls` 和 `total_cross_edges`。本轮真实仓双向各扫描 1 个项目、命中 0 条跨仓边。合成样本命中 1 条。用结果中的只读 SQL 区分来自生产源文件和其他目录的边。

```json
{"repo_path":"<本仓绝对路径>","mode":"cross-repo-intelligence","target_projects":["<另一仓的 project 值>"]}
```

整仓图实验和指定文件解析的覆盖范围不同。前者用于发现缺口，后者用于证明特定写法可以恢复。不能把 0 条和 2 条据此换算成通用工具的准确率排名。
