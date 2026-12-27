# 10 · 通用 CodeAgent 如何还原一条可回查的业务流程

> 版本说明　本文的已录制实验保留当时的格式、结果与限制。新项目按[存量知识约定](17-knowledge-boundary.md)和[现行提交协议](../.agents/skills/reverse-product-knowledge/references/submission.md)执行。旧样例中的测试操作和判据不应写入新 Wiki。

[首页](../README.md) · [通用 Skill](../.agents/skills/reverse-product-knowledge/SKILL.md) · [提交格式](../.agents/skills/reverse-product-knowledge/references/submission.md) · [回放测试](../replay/semantic.test.ts)

## 1. Petclinic 的验证结论

**在不加载 Petclinic 专用代码和任何框架提取器的条件下，Agent 从两个仓库恢复了新增就诊到回查的完整候选路径。** 这次任务限定于已有宠物新增一次就诊。正常路径有 9 步，另有 9 个分支步骤。静态分析没有运行被测产品。

| 步骤 | 测试人员如何操作 | 核对重点 |
| --- | --- | --- |
| 1 | 进入 Owners → Search，填写 Last name，点击 Find Owner | 普通姓氏文本可按前缀查找，初次空条件加载全部 |
| 2 | 结合地址、电话辨认主人，点击姓名 | 主人信息与预期一致，并显示 Pets and Visits |
| 3 | 按名称、出生日期和类型找到宠物，记下原有就诊，点该宠物的 Add Visit | 从所选宠物行取得宠物编号。与主人详情路由中的编号含义不同 |
| 4 | 在 New Visit 检查宠物信息及 Previous Visits | 核对 Name、Birth Date、Type。不要将空提示直接视为已成功读取空集合 |
| 5 | 等待 Owner 列出现姓名，确认主人和既有记录 | 宠物信息和主人信息分两次加载。表单有效时按钮可用，无法据此确认主人已载入 |
| 6 | 在 Date 选日期，在 Description 输入可辨认的描述 | 日期必填，描述长度 1 至 255，不能全为空白。事前没有同日期和描述的记录才易于区分 |
| 7 | 点击表单中的 Add Visit | 客户端向选定宠物提交。服务正常保存分支返回 201，客户端发起导航 |
| 8 | 确认返回原主人详情，等待宠物及就诊表重新加载 | 使用此前加载的主人编号重新请求详情。跳转本身不足以判定已写入 |
| 9 | 重新找到同一只宠物，比对同一行的 Visit Date 和 Description | 日期与描述都匹配本次输入，且记录在新增前不存在。不能只看首行或总行数 |

### 为什么能够恢复间接回查

[提交逻辑](https://github.com/spring-petclinic/spring-petclinic-angular/blob/ca185ae6221dbe365f683bf5f339e8e949eb7000/src/app/visits/visit-add/visit-add.component.ts#L53-L103)使用宠物记录中的主人编号查询主人，成功后按已载入的主人编号返回。实际[新增请求](https://github.com/spring-petclinic/spring-petclinic-angular/blob/ca185ae6221dbe365f683bf5f339e8e949eb7000/src/app/visits/visit.service.ts#L61-L68)携带主人和宠物两个路径参数。[接收方法](https://github.com/spring-petclinic/spring-petclinic-rest/blob/226abcdc12baa65f2f1cf4f49f2733d4319b7324/src/main/java/org/springframework/samples/petclinic/rest/controller/v1/OwnerRestControllerV1.java#L172-L184)按路径中的宠物编号建立就诊关联。它与另一个同名功能的独立就诊接口有区别。

[主人详情](https://github.com/spring-petclinic/spring-petclinic-angular/blob/ca185ae6221dbe365f683bf5f339e8e949eb7000/src/app/owners/owner-detail/owner-detail.component.ts#L42-L54)按主人编号重新读取。显示时逐只宠物传入各自的就诊列表。[表格](https://github.com/spring-petclinic/spring-petclinic-angular/blob/ca185ae6221dbe365f683bf5f339e8e949eb7000/src/app/visits/visit-list/visit-list.component.html#L23-L47)按就诊编号跟踪行，用户直接看见日期和描述。这里实际有三种标识和两项可见比对值。

- **主人编号**限定重新查询的范围。需要确认初选主人、宠物记录中的主人和返回详情所用主人一致。
- **宠物编号**定位写入和最终核对的成员。资料表未直接展示编号，同名时可结合路由及接口响应复核。
- **就诊编号**用于进一步区分重复记录。页面没有按新就诊编号发起单条查询。多条同日同描述记录无法仅凭页面确认本次新增。SIT 有响应可用时，可对照新增返回的编号、重读记录的编号及所属宠物。
- **容易漏掉的分支**包括主人无宠物、宠物加载失败、主人未加载、表单无效、返回放弃、提交异常及保存后回查失败。服务[契约](https://github.com/spring-petclinic/spring-petclinic-rest/blob/226abcdc12baa65f2f1cf4f49f2733d4319b7324/src/main/resources/openapi.yml#L532-L579)声明了归属不符的 404，已定位的新增方法没有显式核对两者归属。这一差异列为待确认，不能直接用作预期。

## 2. 对照结果和证据范围

| 项目与范围 | 技术栈 | 选中文件 / 实际引用文件 | 证据位置 | 能力 / 规则 / 行为 / 交互 | 回查路径 |
| --- | --- | ---: | ---: | --- | --- |
| [Petclinic](../examples/petclinic/semantic.json) · 已有宠物新增就诊 | TypeScript、HTML、Java、配置与契约 | 189 / 50 | 121 | 4 / 10 / 17 / 6 | 9 步，另有 9 个分支步骤 |
| [Django Oscar](../examples/oscar/basket.json) · 修改购物篮商品数量 | JavaScript、Python、HTML 模板 | 44 / 21 | 115 | 4 / 16 / 14 / 5 | 6 步，另有 8 个分支步骤 |

**跨语言复验。** Oscar [前端脚本](https://github.com/django-oscar/django-oscar/blob/b2231ba8e6a8c3161515ccf4ec9e59ffc0439da5/src/oscar/static_src/oscar/js/oscar/ui.js#L137-L165)提交整篮表单并用响应片段刷新页面。[服务端](https://github.com/django-oscar/django-oscar/blob/b2231ba8e6a8c3161515ccf4ec9e59ffc0439da5/src/oscar/apps/basket/views.py#L186-L263)在有效的普通 AJAX 更新分支内按原篮编号重读，去掉原表单绑定后重新生成页面片段。校验失败也能返回含用户输入的片段。需要检查具体校验错误、当前购物篮与同一商品行，再比对数量。实际保存委托给清单外的父类，无法仅凭当前源码确认底层事务。

**验证方法。** 两个独立 Agent 分别接收通用 Skill、知识 Schema、目标流程和固定生产源码清单，不给已有 Wiki、专用适配器、测试或手工答案。两份首轮归纳均能通过编译。复核时回读源码，修订了可见列和内部编号、空数据回退、信息取得时点、小屏表头、校验回显等说明。最终保留 [Petclinic 候选](../examples/petclinic/semantic.candidates.json) 和 [Oscar 候选](../examples/oscar/basket.candidates.json)。这些是版本化的分析结果，接入其他项目无需编写类似的业务程序。

**对比限制。** v0.4 的 [Petclinic 自动清单](../examples/petclinic/general.json) 只分析前端与 OpenAPI，本次增加了同一版本的 Java 生产代码和配置。此次复验说明通用 Agent 能完成这项任务，无法把改善完全归因于提示词。未评估全产品召回率、任意模型的一致性或运行时成功率。

## 3. 新产品怎么用

**准备基线。** 只取本次需求开发前的固定提交和可信生产范围。不要把新需求文本、开发分支、测试脚本、历史用例或旧 Wiki 放入取证范围。清单示意如下，使用本地已有的完整 Git 提交替换占位值。

```json
{
  "product": "示例产品",
  "repos": {
    "portal": {"repository":"portal","path":"../portal","commit":"<完整提交>","include":["src"]},
    "service": {"repository":"service","path":"../service","commit":"<完整提交>","include":["app","config/routes.yml"]}
  }
}
```

`adapter` 省略或为 `source` 时，读取 Git 中普通 UTF-8 文本，支持任意扩展名和无后缀文件。二进制、非 UTF-8、链接、常见测试、文档和敏感文件会跳过。单文件连同 Git 输出头超过 128 MiB 也会跳过。路径筛选无法自动识别所有敏感内容，须合理划定范围。源码留在获准的宿主环境。`brief` 中的 `selected`、`skipped` 和 `unmatched` 可帮助检查是否遗漏来源。

**启动一次新的归纳。** 在能运行本项目 CLI 的 CodeAgent 中提供以下任务。按目标能力分批执行，各批保留同一快照。主流程与反例均要回源复核。其他 Agent 无需安装专有运行时，先读取 `pnpm cli brief project.json` 取得同一套工作说明与字段约定。

> 使用 $reverse-product-knowledge，基于 project.json 逆向现有的「目标操作」及结果回查。只读取固定生产源。给出入口、数据来源、正常和失败分支、跨系统交接、能观察的最终结果及歧义。按 semantic.v2 输出候选，构建和核查预览。证据不足时保留局部行为。

```bash
pnpm cli brief project.json
pnpm cli packet project.json
pnpm cli locate project.json '控件文字或业务标识' --limit 20
pnpm cli packet project.json portal src/page.ts --start 1 --limit 80
# 以下读取宿主生成的候选文件
pnpm cli build project.json out/product --candidates candidates.json
pnpm cli verify out/product --build "$BUILD" --project project.json
```

`locate` 在已选文件内按不区分大小写的字面词检索，用 `--repo` 限定仓库。`--start` 为命中行的序号，`packet` 的 `--start` 则为原文行号。`BUILD` 使用本次返回的构建 ID。所有带候选的构建均为预览，需显式 `select` 才会变更当前版本。工具只校验宿主提交的结构与证据，不会自行发起模型请求。混合接入时仍可选 `angular` 或 `openapi` 生成确定性事实。

## 4. 哪些逻辑来自已有项目

| 来源 | 在本项目中的落实 |
| --- | --- |
| codebase-reverse、aidocs、ekuttan/codewiki | 以业务结果拆分功能，正向追入口、表单与接收方，反向从可见字段追到数据来源。方法收在[通用追踪指引](../.agents/skills/reverse-product-knowledge/references/trace.md) |
| codebase-knowledge-wiki、OpenWiki | 区分单边声明、服务实现与最终展示。一个证据位置可以复用于多条记录，归纳结果先生成待审预览，沿用同一版本和证据存储 |
| ductus | 复用前期实现的可达性、孤立节点和出口检查。在此之上用控制流图的支配关系校验某项数据是否在**所有**到达路径中都能取得，包含分支合流和重试 |
| Ajv、MiniSearch | 直接复用现有依赖做结构校验和检索。沿用八维 Wiki Schema 及原来的查询和渲染接口 |

前期[开源核查及固定版本链接](06-open-source-selection.md)保留了来源和引入范围。前三行是方法借鉴与本地实现，没有把这些项目或额外的模型服务作为运行依赖。

[归纳输入](../schemas/semantic-input.schema.json)集中定义来源、业务记录和流程。[编译和检查](../src/semantic.ts)将来源绑定到清单内的 Git blob、行号与原文锚点。每条流程边需有证据。回查需声明提交、重读、展示、查询范围、比较值和混淆条件。直接回查使用提交产生的标识，间接回查沿用提交前已取得的范围。代码检查步骤依赖、证据位置和角色之间的对应关系，无法自动判定每句自然语言是否由代码蕴含，仍需独立复核。

## 5. 重放与验收

```bash
pnpm install --frozen-lockfile --ignore-scripts
pnpm run demo:semantic
pnpm run test:semantic
pnpm test
```

示例脚本仅在缺少公开提交时拉取，之后按已保存的两份 Agent 输出重放。要重新评估模型，请按第 3 节独立归纳，并使用新的预览目录。以下命令可从示例报告取出 Petclinic 构建 ID。

```bash
pnpm demo:semantic > .local/semantic-report.json
BUILD=$(node -p "require('./.local/semantic-report.json')['petclinic-semantic'].build_id")
pnpm cli verify out/petclinic-semantic --build "$BUILD" --project examples/petclinic/semantic.json
pnpm cli journey out/petclinic-semantic '新增就诊' --build "$BUILD"
pnpm cli describe out/petclinic-semantic host.add --stage SIT --build "$BUILD"
pnpm cli trace out/petclinic-semantic host.visitJourney --limit 150 --build "$BUILD"
```

旧包回放时可先读 `verification_path` 中的步骤 ID，再按 ID 展开 `steps` 的行为、所需数据、输出、分支和交互。`check` 给出比对范围、写入、重读、展示、交接来源和歧义。完整交接保存在 `evidence.json` 的 `semantic` 段，和既有知识一起参与构建完整性及版本差异检查。

[隔离回放](../replay/semantic.test.ts)会在临时目录仅复制通用工具及 Schema，不携带产品代码适配器、框架分析器和既有 Wiki。另验证删除回查步骤、丢失查询范围、伪造来源时会被拒绝。[通用反例](../test/semantic.test.ts)覆盖角色错位、绕过写入、伪装成多个位置的同一证据和循环依赖。
