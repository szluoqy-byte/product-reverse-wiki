# 从新增需求查原有能力 · 为宠物新增就诊

[系统规划](../../README.md) · [需求](../../docs/01-requirements.md) · [产品记录](knowledge.json) · [证据索引](evidence.json)

> **假设的新需求**　从主人详情新增就诊时，允许不填日期。保存后能在该宠物的就诊列表识别这条记录。编辑规则保持不变。
>
> 这句话是演示输入，未声称 Petclinic 有此需求。下文明确区分既有代码、示例目标和仍要澄清的行为。

**证据范围**　人工阅读 [Angular 前端 `ca185ae6`](https://github.com/spring-petclinic/spring-petclinic-angular/tree/ca185ae6221dbe365f683bf5f339e8e949eb7000) 和 [REST 后端 `226abcdc`](https://github.com/spring-petclinic/spring-petclinic-rest/tree/226abcdc12baa65f2f1cf4f49f2733d4319b7324) 的部分文件。两仓组合用于分析，未核对共同发布记录。未构建、启动或操作系统。下文的历史提交单独评价。样例用于说明目标产物，不代表自动化提取效果或内部试点已选型。

## 1. 测试设计方先看什么

| 阶段侧重 | 查到的原有产品行为 | 这次的差异与疑问 |
| --- | --- | --- |
| SDV | `B.empty` 表明描述有效、日期为空时，原表单不能提交。`L.ui` 显示编辑也共用日期必填规则 | 新增的该条件发生改变。编辑必填是明确保持项。日期格式错误和空日期不是同一个输入条件 |
| SIT | `X.add` 对应主人和宠物名下的新增接口，当前请求契约要求 date，编辑也引用相同字段定义 | 客户端应省略该字段、传 null 还是由服务补值？须确认各入口各自的约定，避免照搬旧契约 |
| SVT | `J.create` 可从查找主人走到就诊回查。`L.read` 表明列表显示日期和描述 | 留空后仍须定位到同一只宠物的新增记录。列表如何呈现空日期尚无约定，不自行指定为空白、横线或当天日期 |

如果需求只写“新增日期可空”，删除“编辑规则保持不变”，编辑仍是值得核对的关联项，但“仍必填”应降为待确认。这个差别是同一 Wiki 支持不同需求的关键。

## 2. 可复用的 E2E 操作和观察点

以下为**原有版本**的候选步骤。准备已有主人和名下宠物，记住主人姓氏、完整姓名和宠物名。为本次描述选择容易辨认的合规文本，先确认它不会和目标宠物的原记录混淆。实际账号、环境和数据创建方式未核实。

| 步骤 | 在哪里、做什么 | 核对什么和带到下一步的数据 |
| --- | --- | --- |
| 1 · `B.search` | 选择 [Owners → Search](https://github.com/spring-petclinic/spring-petclinic-angular/blob/ca185ae6221dbe365f683bf5f339e8e949eb7000/src/app/app.component.html#L32-L48)，在 [Last name](https://github.com/spring-petclinic/spring-petclinic-angular/blob/ca185ae6221dbe365f683bf5f339e8e949eb7000/src/app/owners/owner-list/owner-list.component.html#L21-L33) 输入姓氏，点击 Find Owner | 在有匹配结果时按主人姓名与宠物信息确认目标行。[搜索逻辑](https://github.com/spring-petclinic/spring-petclinic-angular/blob/ca185ae6221dbe365f683bf5f339e8e949eb7000/src/app/owners/owner-list/owner-list.component.ts#L41-L66) |
| 2 · `B.owner` | 点击[主人姓名](https://github.com/spring-petclinic/spring-petclinic-angular/blob/ca185ae6221dbe365f683bf5f339e8e949eb7000/src/app/owners/owner-list/owner-list.component.html#L40-L63)，进入详情 | 在 [Pets and Visits](https://github.com/spring-petclinic/spring-petclinic-angular/blob/ca185ae6221dbe365f683bf5f339e8e949eb7000/src/app/owners/owner-detail/owner-detail.component.html#L55-L61) 找到目标宠物。没有宠物时这条入口无法继续 |
| 3 · `B.open` | 点击[目标宠物行的 Add Visit](https://github.com/spring-petclinic/spring-petclinic-angular/blob/ca185ae6221dbe365f683bf5f339e8e949eb7000/src/app/pets/pet-list/pet-list.component.html#L23-L45) | 在 New Visit 核对[主人和宠物](https://github.com/spring-petclinic/spring-petclinic-angular/blob/ca185ae6221dbe365f683bf5f339e8e949eb7000/src/app/visits/visit-add/visit-add.component.html#L19-L34)，保持同一业务对象 |
| 4 · `B.submit` | 选择 Date，填写 Description，点击[表单下方的 Add Visit](https://github.com/spring-petclinic/spring-petclinic-angular/blob/ca185ae6221dbe365f683bf5f339e8e949eb7000/src/app/visits/visit-add/visit-add.component.html#L34-L77) | 原路径正常返回后触发[跳转至主人详情](https://github.com/spring-petclinic/spring-petclinic-angular/blob/ca185ae6221dbe365f683bf5f339e8e949eb7000/src/app/visits/visit-add/visit-add.component.ts#L78-L103)。保留原主人、目标宠物、日期及本次描述 |
| 5 · `B.read` | 主人详情加载后找到同一只宠物，在[就诊记录列表](https://github.com/spring-petclinic/spring-petclinic-angular/blob/ca185ae6221dbe365f683bf5f339e8e949eb7000/src/app/pets/pet-list/pet-list.component.html#L41-L49)中定位本次记录 | 在 [Visit Date 和 Description](https://github.com/spring-petclinic/spring-petclinic-angular/blob/ca185ae6221dbe365f683bf5f339e8e949eb7000/src/app/visits/visit-list/visit-list.component.html#L23-L46) 核对对应行。列表包含本次记录尚需运行验证，不能仅凭页面跳转认定成功 |

**本次设计复用方式**　保留步骤 1–3。步骤 4 改为留空日期并填写合规描述，按新目标应可提交。步骤 5 仍要核对同一宠物和新增记录，不能依赖日期唯一定位。记录无法区分时需准备更明确的数据或确认其他可用标识。日期列的期望展示单独待定。

**原有分支**　描述合规且日期为空时，原按钮禁用。字段已修改且出现必填错误时才有相关提示分支。若请求进入[提交错误处理](https://github.com/spring-petclinic/spring-petclinic-angular/blob/ca185ae6221dbe365f683bf5f339e8e949eb7000/src/app/error.service.ts#L46-L66)，页面有[警告区](https://github.com/spring-petclinic/spring-petclinic-angular/blob/ca185ae6221dbe365f683bf5f339e8e949eb7000/src/app/visits/visit-add/visit-add.component.html#L21-L24)，不据此推断数据一定没有保存。

### 字段与反馈

| 字段 | 表单初始值 | 约束与显示条件 | 提交数据 |
| --- | --- | --- | --- |
| Date | `null` | 必填，日期选择器。字段已修改且出现必填错误时，模板有对应提示 | 格式化为 `YYYY-MM-DD` |
| Description | 空字符串 | 必填，拒绝纯空白，长度 1–255。模板在字段已修改后区分必填、最短和最长错误 | 传递表单描述值 |

依据包括[初始值和序列化](https://github.com/spring-petclinic/spring-petclinic-angular/blob/ca185ae6221dbe365f683bf5f339e8e949eb7000/src/app/visits/visit-add/visit-add.component.ts#L69-L88)、[表单规则](https://github.com/spring-petclinic/spring-petclinic-angular/blob/ca185ae6221dbe365f683bf5f339e8e949eb7000/src/app/visits/visit-form.ts#L14-L21)、[纯空白处理](https://github.com/spring-petclinic/spring-petclinic-angular/blob/ca185ae6221dbe365f683bf5f339e8e949eb7000/src/app/utils/form-utils.ts#L3-L9)及[错误渲染条件](https://github.com/spring-petclinic/spring-petclinic-angular/blob/ca185ae6221dbe365f683bf5f339e8e949eb7000/src/app/visits/visit-add/visit-add.component.html#L34-L68)。表单无效和错误文案已显示的条件不同。进入页面时不能断言立即显示两条报错。请求发出、页面返回、重新查询看见记录是三个观察点，最后一个仍待验证。

## 3. 历史用例怎么处理

下表为**虚构的用例摘录**，仅演示消费方判断，不写入产品事实。

| 已有设计 | 新需求下的处理 | 为什么 |
| --- | --- | --- |
| H01 · 有日期时新增并在同一宠物下回查成功 | 引用既有设计，按影响决定是否执行回归 | 原路径可复用，未验证日期为空 |
| H02 · 描述有效、日期为空时不能提交 | 复用准备步骤，改写操作及断言，保留旧版适用范围 | 验证条件相同，预期相反 |
| H03 · 编辑现有记录时日期必填 | 作为保持项候选，复核已有断言后引用 | 需求明确保持，且与新增共享校验，不能因已有用例而漏掉必要回归 |
| H04 · 新增成功后返回主人详情 | 可复用导航步骤，补足列表回查 | 返回页面与业务结果可见是两个观察点 |

如果没有历史用例输入，以上判断都不能声称已覆盖。返回原有行为、可复用的操作步骤和待核对问题即可。

## 4. SIT 交互及可追溯证据

从目标宠物取主人和宠物标识，提交到 `POST /owners/{ownerId}/pets/{petId}/visits`。原请求中的日期会按 `YYYY-MM-DD` 格式传递。当前契约成功响应为 201，另声明 404。响应、页面跳转、再次查到同一条记录分别核对。

<details>
<summary>展开源码依据、待核实的接口路径与历史差异</summary>

| 关联 | 判断与依据 |
| --- | --- |
| 客户端 → 操作 | [客户端](https://github.com/spring-petclinic/spring-petclinic-angular/blob/ca185ae6221dbe365f683bf5f339e8e949eb7000/src/app/visits/visit.service.ts#L61-L68)提交到 `POST owners/{ownerId}/pets/{petId}/visits`。[示例基址](https://github.com/spring-petclinic/spring-petclinic-angular/blob/ca185ae6221dbe365f683bf5f339e8e949eb7000/src/environments/environment.ts#L23-L27)与[契约服务器](https://github.com/spring-petclinic/spring-petclinic-rest/blob/226abcdc12baa65f2f1cf4f49f2733d4319b7324/src/main/resources/openapi.yml#L9-L10)相符。对应契约操作为 [addVisitToOwner](https://github.com/spring-petclinic/spring-petclinic-rest/blob/226abcdc12baa65f2f1cf4f49f2733d4319b7324/src/main/resources/openapi.yml#L528-L567) |
| 操作 → 处理器 | [构建配置](https://github.com/spring-petclinic/spring-petclinic-rest/blob/226abcdc12baa65f2f1cf4f49f2733d4319b7324/pom.xml#L359-L390)描述从契约生成 Spring API 接口。[控制器类](https://github.com/spring-petclinic/spring-petclinic-rest/blob/226abcdc12baa65f2f1cf4f49f2733d4319b7324/src/main/java/org/springframework/samples/petclinic/rest/controller/v1/OwnerRestControllerV1.java#L49-L53)实现 OwnersApi，[处理方法](https://github.com/spring-petclinic/spring-petclinic-rest/blob/226abcdc12baa65f2f1cf4f49f2733d4319b7324/src/main/java/org/springframework/samples/petclinic/rest/controller/v1/OwnerRestControllerV1.java#L172-L184)接收路径标识和 VisitFieldsDto。生成的接口和运行时装配未现场核验 |
| 处理器 → 写入 | 方法映射对象、按 petId 建立宠物引用，调用保存，正常返回路径构造 201。[服务实现](https://github.com/spring-petclinic/spring-petclinic-rest/blob/226abcdc12baa65f2f1cf4f49f2733d4319b7324/src/main/java/org/springframework/samples/petclinic/service/ClinicServiceImpl.java#L219-L224)在带事务注解的方法中调用存储库。是否提交成功需另有运行证据 |
| 权限 | 处理方法声明 OWNER_ADMIN 条件。[基础配置](https://github.com/spring-petclinic/spring-petclinic-rest/blob/226abcdc12baa65f2f1cf4f49f2733d4319b7324/src/main/resources/application.properties#L50-L52)默认关闭该安全开关，[启用配置](https://github.com/spring-petclinic/spring-petclinic-rest/blob/226abcdc12baa65f2f1cf4f49f2733d4319b7324/src/main/java/org/springframework/samples/petclinic/security/BasicAuthenticationConfig.java#L18-L21)和[关闭配置](https://github.com/spring-petclinic/spring-petclinic-rest/blob/226abcdc12baa65f2f1cf4f49f2733d4319b7324/src/main/java/org/springframework/samples/petclinic/security/DisableSecurityConfig.java#L16-L26)使用不同条件。目标环境覆盖值和上游策略未知，不能仅凭注解填写实际账号要求 |

### 两个应保留的分歧或疑点

1. **同名方法可能接错。** 后端还有 [`POST /visits`](https://github.com/spring-petclinic/spring-petclinic-rest/blob/226abcdc12baa65f2f1cf4f49f2733d4319b7324/src/main/resources/openapi.yml#L1093-L1098) 下的 [`addVisit` 操作](https://github.com/spring-petclinic/spring-petclinic-rest/blob/226abcdc12baa65f2f1cf4f49f2733d4319b7324/src/main/resources/openapi.yml#L1127-L1142)，该操作的契约成功码写为 200，对应[另一控制器方法](https://github.com/spring-petclinic/spring-petclinic-rest/blob/226abcdc12baa65f2f1cf4f49f2733d4319b7324/src/main/java/org/springframework/samples/petclinic/rest/controller/v1/VisitRestControllerV1.java#L74-L83)返回 CREATED。记录这条契约差异，不能把它移植到当前页面走的嵌套路径上。
2. **声明了 404，但尚未定位完整产生路径。** 嵌套路径的[契约](https://github.com/spring-petclinic/spring-petclinic-rest/blob/226abcdc12baa65f2f1cf4f49f2733d4319b7324/src/main/resources/openapi.yml#L568-L579)有未找到该主人名下宠物的描述。[对应方法体](https://github.com/spring-petclinic/spring-petclinic-rest/blob/226abcdc12baa65f2f1cf4f49f2733d4319b7324/src/main/java/org/springframework/samples/petclinic/rest/controller/v1/OwnerRestControllerV1.java#L172-L184)未直接展示该判断。参数处理、下游及全局异常映射仍待查。此处只保留问题，不裁定实际响应或缺陷。

### 关联依据与历史回放

下列材料解释为什么能查到关联项。实现细节只供追溯。

- [新增](https://github.com/spring-petclinic/spring-petclinic-angular/blob/ca185ae6221dbe365f683bf5f339e8e949eb7000/src/app/visits/visit-add/visit-add.component.ts#L78-L88)和[编辑](https://github.com/spring-petclinic/spring-petclinic-angular/blob/ca185ae6221dbe365f683bf5f339e8e949eb7000/src/app/visits/visit-edit/visit-edit.component.ts#L84-L90)使用同一[表单规则](https://github.com/spring-petclinic/spring-petclinic-angular/blob/ca185ae6221dbe365f683bf5f339e8e949eb7000/src/app/visits/visit-form.ts#L14-L21)。编辑的保持项需要复核。不能只修改提示文字。
- [VisitFields](https://github.com/spring-petclinic/spring-petclinic-rest/blob/226abcdc12baa65f2f1cf4f49f2733d4319b7324/src/main/resources/openapi.yml#L2268-L2289)将日期列为必填。嵌套新增、[编辑](https://github.com/spring-petclinic/spring-petclinic-rest/blob/226abcdc12baa65f2f1cf4f49f2733d4319b7324/src/main/resources/openapi.yml#L1231-L1252)以及通过 [Visit 组合定义](https://github.com/spring-petclinic/spring-petclinic-rest/blob/226abcdc12baa65f2f1cf4f49f2733d4319b7324/src/main/resources/openapi.yml#L2290-L2299)使用它的接口均需评估。需要澄清字段缺失、显式空值、保留旧值分别如何处理。
- [实体](https://github.com/spring-petclinic/spring-petclinic-rest/blob/226abcdc12baa65f2f1cf4f49f2733d4319b7324/src/main/java/org/springframework/samples/petclinic/model/Visit.java#L31-L37)有非空约束，[MySQL 建表脚本](https://github.com/spring-petclinic/spring-petclinic-rest/blob/226abcdc12baa65f2f1cf4f49f2733d4319b7324/src/main/resources/db/mysql/schema.sql#L49-L55)要求非空。已有实例迁移、其他存储配置和历史数据读取逻辑需另查。

**真实历史样本**　后端提交 [`5180cc9`](https://github.com/spring-petclinic/spring-petclinic-rest/commit/5180cc9bd0163393c4e628bedc1bc4c27cfaab1b) 记录了相反方向的一次变化。比较[父版本](https://github.com/spring-petclinic/spring-petclinic-rest/blob/d35009035de3b6981d8aaaaf7ac4c0995e89ff91/src/main/resources/openapi.yml#L2264-L2285)与[变更版本](https://github.com/spring-petclinic/spring-petclinic-rest/blob/5180cc9bd0163393c4e628bedc1bc4c27cfaab1b/src/main/resources/openapi.yml#L2264-L2285)的同一 Schema，可看到 `date` 加入必填清单。下表是阅读差异后制定的验收参考，尚未运行增量引擎。

| 差异证据 | 增量产物应如何变化 |
| --- | --- |
| VisitFields 的必填项增加日期 | 修订契约陈述，向引用它的请求及功能传播。旧版未列为必填不等于旧环境一定接受缺失值 |
| Visit.date 添加非空注解，移除构造器自动设当天的逻辑 | 新增实体层约束，撤销该构造器默认行为。不能据此宣称前端初值从当天改成空 |
| HSQLDB、MySQL、PostgreSQL 的建表脚本变化 | 分别更新脚本层证据。保留已有部署是否迁移的未知项 |
| 新增日期为空时检查 400 的控制器测试 | 来源标为测试断言。未运行测试，不记为实际观测或已批准需求 |

</details>

## 5. 机器读取

[knowledge.json](knowledge.json) 包含八类产品记录。举例来说，按日期找到 `rule.date.ui`，从 `B.empty` 定位 `visit.create`，沿 `L.ui` 找到编辑，沿 `L.read` 找到列表。需要操作步骤时读取 `J.create`，按 `behavior_id` 展开，结合分支条件选择路径。

[evidence.json](evidence.json) 保存分析组合、底层证据和日期规则的追溯示例。此处保留的控制器、实体和建表脚本用于解释关联依据。测试人员的日常入口是上面的行为、步骤和观察点。
