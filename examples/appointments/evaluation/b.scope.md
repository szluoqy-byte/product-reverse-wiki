# Easy!Appointments 六维独立参照范围

## 快照与证据边界

按 `examples/appointments/project.json` 解析 Easy!Appointments 1.6.1。仓库 `app` 对应 `alextselegidis/easyappointments` 的提交 `d30cba6d90772e3a76dcba358322e55746704339`，快照为 `S-f9cd99c3397718034204`。取材边界为 `readProject` 选入的 1002 个生产文件。主依据分布在 100 个文件中。

本表独立编制，用于产品黑盒 SDV、SIT、SVT 语义核对。以静态代码中用户可操作或可观察的业务条件、数据、结果为依据。未运行目标程序，未核对部署、发布版本、真实账号或外部服务。未使用提取计划、提取结果、评审、测试、产品文档或外部资料。排除纯部署、内部单元逻辑、攻击测试与 DFX。账号登录、角色分工、验证码和找回流程只考察产品正常使用与失败反馈。

## 抽样方法与分母

先按生产文件目录梳理入口，再从页面、表单、路由、API 和批处理分支出发，追踪操作发起、请求字段、控制器条件、对象读写及用户可见结果。对角色权限、跨对象删除效果和初始状态补查相应迁移。对邮件、日历和外部集成补查发送条件、载荷、关联标识以及错误分支。模板与脚本优先采用可读源文件。

采用跨域目的抽样，优先选择会改变业务结果的角色差异、开关、边界、历史数据与身份条件，同时保留可复核的常规路径、失败终点和修正重试。每项只归入一个样本域和一个维度。同一业务可有不同维度的问题。例如，预约的链接标识、改约时编号和标识的匹配要求、改约后按原链接复核新时间分别归入对象、规则与旅程。文件或代码行重叠不会增加一条命题的权重。

| 样本域 | contexts | objects | rules | behaviors | relations | journeys | 合计 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 公开预约、可约时段与客户自助 | 9 | 7 | 11 | 10 | 8 | 9 | 54 |
| 后台日历、排班例外、封锁与客户档案 | 9 | 8 | 8 | 8 | 9 | 9 | 51 |
| 服务目录、用户分工与业务配置 | 9 | 10 | 9 | 8 | 10 | 8 | 54 |
| 通知、第三方日历、Webhook、目录与统计集成 | 9 | 11 | 8 | 9 | 10 | 8 | 55 |
| 账号、本地化、数据保留与开放 API | 9 | 9 | 9 | 10 | 8 | 11 | 56 |
| 合计 | 45 | 45 | 45 | 45 | 45 | 45 | 270 |

每个维度以该列条目总数为分母，每项等权。合计只表示本表中的可核对命题数。未抽到的功能或分支不计入分母，样本命中率不能外推为全产品覆盖率。本表不统计能力（capabilities）和交互（interactions）两维。

## 如何判断

| 维度与编号 | 判断要点 |
| --- | --- |
| contexts · ctx | 明确身份或角色、所需权限、配置或数据前提，并指明其作用的入口、范围或可执行操作。 |
| objects · obj | 明确记录由什么标识、归属或关联区分，或给出特定阶段的取值与变化。区分预约编号、链接标识、客户编号、临时标识和外部事件编号。 |
| rules · rule | 明确规则适用对象、比较条件和结果。保持阈值、单位、时区、等号所在一侧、排除项及优先顺序等影响结论的细节。 |
| behaviors · bh | 说明实际触发条件和可核对结果。区分提示、跳转、阻断、复用、刷新、回退和继续处理。 |
| relations · rel | 说明作用从何处发起、通过何种设置或共享记录影响哪个对象与功能，保留方向、范围和限定条件。 |
| journeys · jr | 串起用户操作或 API 请求、中间交接和可观察终点。若声称回查，要说明前后如何识别同一对象与结果。失败旅程可终止在可复现的错误、页面保留、撤销或修正重试。 |

- `hit` 需要一条或多条同维且有证据的知识完整支持该命题。接受同义表达、同一逻辑的不同证据位置和合理的事实拆分。若位置不同，应说明证据链如何对应。
- `partial` 适用于同维证据已支持部分语义，但遗漏了关键角色、时间边界、对象限定、影响、反馈或旅程交接。指出尚缺的具体信息。
- `missing` 适用于没有同维支持，只有相关入口名、术语、代码位置重叠，或陈述与关键结果相反且没有可独立采信的支持部分。不同维度的信息可以帮助理解，不能代作同维命中。
- 未判断的条目保持 `unreviewed`，分别报告各状态数量。完整命中率按 `hit / total` 计算，部分支持不并入完整命中。

## 复核前提

1. 除所列变量外，其余前提按有效输入、已获所需权限、业务配置可用且没有并发变更理解。普通用户路径按可见服务、匹配的提供者和有效预约进行。未特别说明的改约和取消在原预约可管理时发起。回查改约时新时间也应处于可管理范围，同一服务仍可见。
2. 初始授权、初始状态和删除联动按仓内正向迁移及有效外键解释。已有自定义配置按实际分支区分。提供者指提供服务的后台用户，秘书受托范围由其与提供者的关联决定。全局封锁、单个提供者的不可用时段、按日覆盖的排班例外分别核对。
3. 列表回显以请求成功且重查窗口包含目标记录为条件。优先按返回编号或链接标识核对。日历按同一视图、筛选范围、提供者和可区分的客户、服务、时间或短备注核对。删除后用原标识查询或在原范围验证目标已移除。仅有成功提示时，检查到提示为止。
4. 普通 API 请求使用有效业务编号和允许操作的设置名称。除指定投影、排序、关键词等条件外，按默认查询理解。对时间换算统一比较同一时刻。普通同步取所选提供者及其同步窗口中的有效事件，成功导入的样本使用可区分的新增忙碌事件。
5. 对外部邮件、日历、目录、统计脚本和 Webhook，只据本地代码判断是否尝试、传出什么、如何处理响应或如何在应用中读回。涉及收到邮件或授权成功的路径以相应外部结果为前提。调用成功提示本身不能证明第三方最终送达或所有导入项成功。

## 补充证据索引

`reference.json` 的每项 `source` 指定主依据。下表列出同一快照中便于复核的前提、后续结果和跨文件交接位置。行号从 1 起，区间含首尾，逗号表示同一文件中的其他区间。主依据和补充区间均按快照文件内容检查，主锚点是所列范围内单行的原文片段。

| 路径简写 | 仓库内目录 |
| --- | --- |
| `C/` | `application/controllers/` |
| `M/` | `application/models/` |
| `L/` | `application/libraries/` |
| `V/` | `application/views/` |
| `J/` | `assets/js/` |

其余路径从 `app` 仓库根目录起算。

### 公开预约、可约时段与客户自助

| 条目 | 补充源码位置 |
| --- | --- |
| ctx.001 | `C/Booking.php#L117-120` · `V/pages/booking_message.php#L3-21` |
| ctx.002 | `J/pages/booking_settings.js#L170-180` · `C/Booking_settings.php#L102-125` · `J/http/booking_http_client.js#L188-193,207-215` · `application/helpers/http_helper.php#L207-217` |
| ctx.003 | `C/Booking.php#L147-153,301-303` · `V/components/booking_no_services_message.php#L1-23` |
| ctx.004 | `J/pages/booking.js#L189-200` |
| ctx.005 | `J/pages/booking.js#L376-397` |
| ctx.006 | `C/Booking.php#L93-98,231-244,269-284` · `L/Notifications.php#L68-70` |
| ctx.007 | `V/components/booking_cancellation_frame.php#L11-14` · `V/pages/booking.php#L13-17` · `C/Privacy.php#L52-56` |
| ctx.008 | `C/Booking.php#L459-475` |
| ctx.009 | `C/Booking_confirmation.php#L57-71` · `C/Google_calendar_settings.php#L68-70` |
| obj.001 | `C/Booking.php#L595-600` · `L/Notifications.php#L68-70` |
| obj.002 | `C/Booking.php#L449-457` · `M/Appointments_model.php#L97-107,140-147,155-164,173-177` |
| obj.003 | `V/components/booking_info_step.php#L57-68` · `J/pages/booking.js#L847-851,876-882` · `C/Booking.php#L26-44,384-400,418-425,498-510,565-568` · `M/Customers_model.php#L63-78,216-231,274-285` · `M/Appointments_model.php#L62-70,248-256` |
| obj.004 | `C/Booking.php#L46-58,381-384,565-568` · `M/Appointments_model.php#L62-70,248-256` |
| obj.005 | `M/Consents_model.php#L57-61,73-82` |
| obj.006 | `J/pages/booking.js#L1069-1082,1085-1098,1143-1165` |
| obj.007 | `J/pages/booking.js#L613-625` · `J/http/booking_http_client.js#L419-425` · `C/Privacy.php#L71-79` |
| rule.001 | `J/pages/booking.js#L876-884` · `M/Appointments_model.php#L197-207` |
| rule.002 | `L/Availability.php#L74-84` |
| rule.003 | `L/Availability.php#L82-84` · `application/core/EA_Controller.php#L173-183` |
| rule.004 | `L/Availability.php#L74-80` |
| rule.005 | `M/Appointments_model.php#L395-417` |
| rule.006 | `M/Appointments_model.php#L432-454` |
| rule.007 | `C/Booking.php#L624-634,676-684` |
| rule.008 | `M/Customers_model.php#L216-231,243-256` · `M/Appointments_model.php#L197-207` |
| rule.009 | `C/Booking.php#L184,231-232,265-267` |
| rule.010 | `V/components/booking_final_step.php#L57-79` |
| rule.011 | `M/Customers_model.php#L63-78,243-256` · `C/Booking.php#L549-554` |
| bh.001 | `J/pages/booking.js#L189-206,376-397` · `M/Providers_model.php#L289-301,669-690` |
| bh.002 | `J/http/booking_http_client.js#L146-148` |
| bh.003 | `J/http/booking_http_client.js#L107-123` · `C/Booking.php#L754-778` · `M/Providers_model.php#L289-301,669-690` |
| bh.004 | `C/Booking.php#L754-762` |
| bh.005 | `J/http/booking_http_client.js#L27,34-35,280-291,336-344,373-381` · `C/Booking.php#L872-878` |
| bh.006 | `J/pages/booking.js#L508-519` |
| bh.007 | `C/Booking.php#L636-660,601-603` |
| bh.008 | `C/Booking.php#L470-477` · `J/http/booking_http_client.js#L258` |
| bh.009 | `C/Privacy.php#L92-94` |
| bh.010 | `C/Appointments.php#L68-78` · `application/config/routes.php#L54` |
| rel.001 | `C/Booking.php#L147-148,301-304` · `V/components/booking_type_step.php#L16-23,26-44` |
| rel.002 | `M/Providers_model.php#L686-690` · `C/Booking.php#L147-153,283-286` · `J/pages/booking.js#L384-397` |
| rel.003 | `L/Availability.php#L114-129,341-344` · `C/Booking.php#L780-787` |
| rel.004 | `M/Blocked_periods_model.php#L446-454` · `C/Booking.php#L752-760,764-782` |
| rel.005 | `M/Appointments_model.php#L712-721` |
| rel.006 | `C/Booking.php#L46-52,565-568` |
| rel.007 | `M/Customers_model.php#L318-328,350` · `C/Privacy.php#L71-79` |
| rel.008 | `J/pages/booking.js#L263-273,1071-1083,1143-1150` |
| jr.001 | `V/components/booking_final_step.php#L36-48` · `J/pages/booking.js#L645-664,670-672` · `J/http/booking_http_client.js#L188-198,207-214` · `C/Booking.php#L478-494` |
| jr.002 | `J/pages/booking.js#L863-876` · `J/http/booking_http_client.js#L188-193,207-215` · `C/Booking.php#L556-568,595-600` · `C/Booking_confirmation.php#L45-54,57-71` · `L/Google_sync.php#L611-628,637-646` · `V/pages/booking_confirmation.php#L11-15,27-34` |
| jr.003 | `C/Booking.php#L93-98,207-211,231-244,293-295,384-400,565-568` · `J/pages/booking.js#L865-874,930-947` · `M/Appointments_model.php#L62-70,248-254` · `J/http/booking_http_client.js#L127-138` |
| jr.004 | `V/components/booking_cancellation_frame.php#L11-24` · `J/pages/booking.js#L570,583-598` · `C/Booking_cancellation.php#L71-87,105-111` · `M/Appointments_model.php#L379-382` · `V/pages/booking_cancellation.php#L11-15` · `C/Booking.php#L93-98,207-228` |
| jr.005 | `V/components/booking_cancellation_frame.php#L17-24` · `J/pages/booking.js#L570-581,595-606` · `C/Booking_cancellation.php#L71-85,125-148` · `V/pages/booking_cancellation.php#L11-15` |
| jr.006 | `V/components/booking_cancellation_frame.php#L17-24` · `J/pages/booking.js#L583-590` · `C/Booking_cancellation.php#L67-76,105-111` |
| jr.007 | `V/components/booking_cancellation_frame.php#L29-39` · `J/pages/booking.js#L613-634` · `C/Privacy.php#L52-60,71-91` · `M/Customers_model.php#L318-324,350` · `application/config/routes.php#L54` |
| jr.008 | `V/components/booking_info_step.php#L137-149` · `J/pages/booking.js#L263-272,1041-1059,1069-1082,1085-1099,1143-1150` |
| jr.009 | `J/pages/booking.js#L508-519,687-703,707-723` · `V/components/booking_final_step.php#L11-21` |

### 后台日历、排班例外、封锁与客户档案

| 条目 | 补充源码位置 |
| --- | --- |
| ctx.010 | `application/helpers/permission_helper.php#L36-50,68-71` |
| ctx.011 | `J/utils/calendar_default_view.js#L1381-1384` |
| ctx.012 | `J/utils/calendar_table_view.js#L849-865,1584-1587` |
| ctx.013 | `application/helpers/permission_helper.php#L117-125` · `C/Calendar.php#L347,388-393` |
| ctx.014 | `C/Calendar.php#L499-504` · `application/helpers/permission_helper.php#L108-127` |
| ctx.015 | `M/Roles_model.php#L213-231,233-249` · `application/config/constants.php#L62-74` · `C/Calendar.php#L347,388-393,687-705` · `application/helpers/permission_helper.php#L121-125,150-160` |
| ctx.016 | `C/Customers.php#L149-170` |
| ctx.017 | `L/Permissions.php#L61-65` · `C/Customers.php#L201-219` |
| ctx.018 | `V/pages/customers.php#L8-16` |
| obj.008 | `C/Calendar.php#L47-60,448-452` · `J/utils/calendar_default_view.js#L149-160,181-184` |
| obj.009 | `J/components/appointments_modal.js#L343-364` · `C/Calendar.php#L23-41,361-379` |
| obj.010 | `C/Calendar.php#L66-74,604-608,632-634` · `J/components/unavailabilities_modal.js#L104-114` · `M/Appointments_model.php#L205-207` |
| obj.011 | `J/pages/blocked_periods.js#L143-153` |
| obj.012 | `M/Working_plan_exceptions_model.php#L90-98,457-476` |
| obj.013 | `J/components/working_plan_exceptions_modal.js#L183-191` · `M/Providers_model.php#L605-612` · `L/Availability.php#L379-388` |
| obj.014 | `J/pages/customers.js#L316-337,353-371,379-394` |
| obj.015 | `J/utils/calendar_default_view.js#L308-328,143-160` |
| rule.012 | `C/Calendar.php#L418-432` |
| rule.013 | `M/Appointments_model.php#L734-740,751-764` |
| rule.014 | `application/config/constants.php#L93` · `J/components/appointments_modal.js#L655-664` |
| rule.015 | `application/config/constants.php#L93` · `J/components/unavailabilities_modal.js#L88-105` |
| rule.016 | `J/utils/calendar_default_view.js#L735-737,755-765` |
| rule.017 | `M/Blocked_periods_model.php#L102-107` |
| rule.018 | `J/components/working_plan_exceptions_modal.js#L87-102` · `M/Providers_model.php#L566-581` |
| rule.019 | `J/utils/calendar_table_view.js#L1260-1284,1403-1415` |
| bh.011 | `J/components/appointments_modal.js#L318-330` |
| bh.012 | `J/components/appointments_modal.js#L382-391,401-409` |
| bh.013 | `J/utils/calendar_default_view.js#L869-890` |
| bh.014 | `J/utils/calendar_default_view.js#L585-596,618,685-698,702-712` |
| bh.015 | `C/Calendar.php#L418-434,448-452` |
| bh.016 | `J/components/working_plan_exceptions_modal.js#L183-191,495-499` |
| bh.017 | `J/pages/customers.js#L42-60,409-417` · `J/http/customers_http_client.js#L93-104` |
| bh.018 | `C/Customers.php#L212-219,222-246` |
| rel.009 | `C/Calendar.php#L179-195,243-246` |
| rel.010 | `C/Calendar.php#L979-982` · `J/utils/calendar_default_view.js#L869-883` |
| rel.011 | `C/Calendar.php#L846-850` · `J/utils/calendar_table_view.js#L1574-1587` |
| rel.012 | `J/components/appointments_modal.js#L444-448` |
| rel.013 | `J/components/appointments_modal.js#L196-213` · `J/http/calendar_http_client.js#L43-53` · `C/Calendar.php#L339-345` |
| rel.014 | `L/Permissions.php#L61-72` · `J/pages/customers.js#L324-330` |
| rel.015 | `C/Calendar.php#L632-636` · `L/Availability.php#L74-80,454-464,483-497` |
| rel.016 | `C/Customers.php#L355-367` · `M/Customers_model.php#L331-350` · `C/Privacy.php#L71-90` · `C/api/v1/Appointments_api_v1.php#L172-181` |
| rel.017 | `C/Calendar.php#L252` · `J/components/appointments_modal.js#L318-330` |
| jr.010 | `J/components/appointments_modal.js#L149-157,171-181,187-193,196-215,248` · `J/http/calendar_http_client.js#L43-60,78-92` · `C/Calendar.php#L309-320,418-434,452,491-493` |
| jr.011 | `J/utils/calendar_default_view.js#L559-575,585-596,618,685-698,702-712` · `C/Calendar.php#L418-434` |
| jr.012 | `J/components/appointments_modal.js#L106-117,124-145,149-156` · `J/http/calendar_http_client.js#L43-60,276-287` · `C/Calendar.php#L398-404,449-462,491-493,919-936,938-948` · `J/utils/calendar_default_view.js#L869-890,903-926` |
| jr.013 | `J/components/unavailabilities_modal.js#L104-128` · `C/Calendar.php#L614-629,632-643,955-962,964-982` · `J/http/calendar_http_client.js#L132-140,171-173,276-287` · `J/utils/calendar_default_view.js#L1195-1204,869-890,935-953` |
| jr.014 | `J/pages/calendar.js#L62-75` · `J/components/working_plan_exceptions_modal.js#L180-199` · `J/http/calendar_http_client.js#L212-225` · `C/Calendar.php#L699-710` · `J/utils/calendar_default_view.js#L1216-1226,987-1011` |
| jr.015 | `J/pages/blocked_periods.js#L143-163,208-218,238-240,278-284,373-384` · `J/http/blocked_periods_http_client.js#L25-44,93-104` · `C/Blocked_periods.php#L106-116,130-151` |
| jr.016 | `J/pages/customers.js#L139-150,159-167,297-307,409-417,437-440,482-493` · `J/http/customers_http_client.js#L26-44,54-62,93-104` · `C/Customers.php#L193-217,243-246,276-285,317-326` |
| jr.017 | `C/Customers.php#L219,222-246` · `C/Calendar.php#L108-110,156-173,247` · `J/utils/calendar_default_view.js#L1381-1384,143-160,163-168` |
| jr.018 | `J/utils/calendar_default_view.js#L331-338` · `J/http/calendar_http_client.js#L108-118,276-287` · `C/Calendar.php#L518-537,556-575,919-940` · `M/Appointments_model.php#L379-382` · `J/utils/calendar_default_view.js#L1195-1204,869-890,916-923` |

### 服务目录、用户分工与业务配置

| 条目 | 补充源码位置 |
| --- | --- |
| ctx.019 | `C/Services.php#L73-82,152-156` · `C/Service_categories.php#L56-66,125-129` |
| ctx.020 | `application/config/constants.php#L62-74` · `M/Roles_model.php#L213-231,233-249` · `C/Calendar.php#L179-187,197-211` · `J/utils/calendar_default_view.js#L1289-1299` · `C/Services.php#L73-82` · `V/components/backend_header.php#L48-63` |
| ctx.021 | `C/Providers.php#L97-105,144-151` · `C/Secretaries.php#L86-94,129-136` · `C/Admins.php#L80-88,120-123` |
| ctx.022 | `C/Account.php#L74-88` · `C/General_settings.php#L43-55` · `application/migrations/001_specific_calendar_sync.php#L495-505,519-529` · `M/Roles_model.php#L213-231,233-249` · `application/helpers/permission_helper.php#L36-50` |
| ctx.023 | `C/Business_settings.php#L57-67` · `C/Blocked_periods.php#L97-99` · `application/migrations/049_add_blocked_periods_column_to_roles_table.php#L21-35` · `M/Roles_model.php#L213-231,233-249` |
| ctx.024 | `C/Providers.php#L109-125` |
| ctx.025 | `J/pages/providers.js#L106-110` · `C/Providers.php#L125-126` |
| ctx.026 | `C/Booking.php#L182,334` · `V/layouts/booking_layout.php#L48-54` |
| ctx.027 | `J/pages/booking_settings.js#L151-164,219` |
| obj.016 | `J/pages/services.js#L151-164` |
| obj.017 | `C/Services.php#L23-41` · `J/pages/services.js#L371-372,511-520` · `M/Services_model.php#L98-107` |
| obj.018 | `M/Providers_model.php#L466-479` · `J/pages/services.js#L167-172` · `J/pages/providers.js#L214-219` |
| obj.019 | `J/pages/service_categories.js#L242-246` · `C/Service_categories.php#L193-213` |
| obj.020 | `M/Secretaries_model.php#L387-397,413-420` · `J/pages/secretaries.js#L221-227,421-431` |
| obj.021 | `C/Providers.php#L49-60` · `M/Providers_model.php#L360-376,379-397,454-455` |
| obj.022 | `J/utils/working_plan.js#L847-858,861-873` |
| obj.023 | `J/components/appointment_status_options.js#L44-60,113-115` · `J/pages/business_settings.js#L89-94,165-179` |
| obj.024 | `J/pages/business_settings.js#L165-179` · `V/components/appointments_modal.php#L138-145` |
| obj.025 | `V/pages/booking_settings.php#L253-266,268-282` · `M/Customers_model.php#L538-545` |
| rule.020 | `C/Services.php#L90` · `application/config/constants.php#L93` · `M/Services_model.php#L116-121` |
| rule.021 | `J/pages/services.js#L301-304` |
| rule.022 | `J/pages/services.js#L307-310` |
| rule.023 | `J/pages/services.js#L313-316` |
| rule.024 | `M/Secretaries_model.php#L111-119` · `C/Secretaries.php#L241-249` |
| rule.025 | `C/Admins.php#L278-280` · `C/api/v1/Admins_api_v1.php#L192-209` |
| rule.026 | `J/utils/working_plan.js#L690-697,856-866` · `J/pages/business_settings.js#L78-87` |
| rule.027 | `J/pages/booking_settings.js#L63-65,170-178` |
| rule.028 | `C/General_settings.php#L130-140,153-160` |
| bh.019 | `J/pages/admins.js#L165-181,267-272` · `J/http/admins_http_client.js#L72-80` |
| bh.020 | `J/pages/booking_settings.js#L187-190,221-223` |
| bh.021 | `J/pages/providers.js#L183-207,235` · `J/utils/working_plan.js#L881-892` |
| bh.022 | `M/Providers_model.php#L362-377,454` · `J/pages/providers.js#L206-207` |
| bh.023 | `J/pages/general_settings.js#L144-150,169-174` |
| bh.024 | `V/pages/booking_settings.php#L262-265` · `C/Booking_settings.php#L121-125` |
| bh.025 | `J/pages/services.js#L526-531` · `J/http/service_categories_http_client.js#L93-104` · `C/Service_categories.php#L100-110` |
| bh.026 | `J/pages/service_categories.js#L324-334,242-246` |
| rel.018 | `application/migrations/046_revert_rename_service_categories_table_to_categories.php#L19-22` · `application/migrations/047_revert_rename_id_service_categories_column_of_services_table.php#L19-34` · `C/Service_categories.php#L228-252` · `M/Service_categories_model.php#L135-138` · `M/Services_model.php#L515-516` |
| rel.019 | `C/Services.php#L251-272` · `M/Services_model.php#L269-272` · `C/api/v1/Appointments_api_v1.php#L172-181` |
| rel.020 | `V/components/booking_type_step.php#L26-44` · `M/Services_model.php#L348-356` |
| rel.021 | `J/pages/services.js#L399-408` · `J/pages/booking.js#L200-206,222-245` |
| rel.022 | `J/pages/providers.js#L214-235` · `M/Providers_model.php#L454-455` · `M/Services_model.php#L226-238` · `C/Services.php#L131-138` · `J/pages/services.js#L375-387` |
| rel.023 | `J/pages/business_settings.js#L123-128,132-150` · `M/Providers_model.php#L408-416` · `L/Availability.php#L341-344,377-388` |
| rel.024 | `J/pages/business_settings.js#L89-94` · `C/Calendar.php#L215,269` · `J/components/appointments_modal.js#L536-545` |
| rel.025 | `V/pages/booking_settings.php#L262-282` · `V/components/booking_info_step.php#L83` · `V/pages/customers.php#L194-197` · `V/components/appointments_modal.php#L295` |
| rel.026 | `J/pages/legal_settings.js#L135-143` · `C/Legal_settings.php#L93-106` · `C/Booking.php#L185-186,336-337` · `V/layouts/booking_layout.php#L48-54` |
| rel.027 | `V/pages/calendar.php#L84-96` · `J/pages/calendar.js#L140-145` · `J/pages/providers.js#L209` |
| jr.019 | `M/Services_model.php#L171-188,208-216,226-238` · `J/pages/services.js#L151-164,167-182,420-426,448-451,492-503,358-372,375-386` · `J/http/services_http_client.js#L25-44,54-62,93-104` · `C/Services.php#L125-138,152-173,220-237` |
| jr.020 | `J/pages/service_categories.js#L134-148,172-178,202-205,242-246,324-334` · `J/http/service_categories_http_client.js#L25-44,93-104` · `C/Service_categories.php#L92-111,125-145` |
| jr.021 | `J/pages/secretaries.js#L221-244,442-453,473-475,519-529,421-431` · `J/http/secretaries_http_client.js#L54-62,93-104` · `C/Secretaries.php#L151-153,235-257` · `M/Secretaries_model.php#L563-567,417-418` |
| jr.022 | `J/pages/providers.js#L183-186,204-209,227-235,518-525,545-547,590-600,498-504` · `J/http/providers_http_client.js#L54-62,93-104` · `C/Providers.php#L166-169,250-274` · `M/Providers_model.php#L454-455,744-748` |
| jr.023 | `J/pages/business_settings.js#L150,183` · `J/http/business_settings_http_client.js#L43-51` · `C/Business_settings.php#L129-148` |
| jr.024 | `J/utils/working_plan.js#L645-653,657-676` · `J/pages/business_settings.js#L78-87,102-117` · `J/http/business_settings_http_client.js#L26-33` · `C/Business_settings.php#L98-120` |
| jr.025 | `V/pages/booking_settings.php#L397-410` · `J/pages/booking_settings.js#L95-110,207-208` · `J/http/booking_settings_http_client.js#L25-33` · `C/Booking_settings.php#L102-125` · `C/Booking.php#L120-144` · `V/pages/booking_message.php#L9-13` |
| jr.026 | `J/pages/general_settings.js#L125-137,81-98,59-66,169-185` · `J/http/general_settings_http_client.js#L25-33` · `C/General_settings.php#L69-80,86-91,130-140,151-158` |

### 通知、第三方日历、Webhook、目录与统计集成

| 条目 | 补充源码位置 |
| --- | --- |
| ctx.028 | `C/Booking.php#L584-591` · `L/Notifications.php#L85-97` |
| ctx.029 | `L/Notifications.php#L184-198` · `M/Secretaries_model.php#L273-279,563-569` |
| ctx.030 | `L/Notifications.php#L68-70,85-96,116-127` |
| ctx.031 | `V/pages/calendar.php#L19-35,41-49,158-162` · `J/utils/calendar_default_view.js#L1270-1287,1289-1299` |
| ctx.032 | `application/helpers/permission_helper.php#L89-94` |
| ctx.033 | `C/Calendar.php#L248-251` · `J/utils/calendar_sync.js#L488-492` |
| ctx.034 | `C/Integrations.php#L51-63` · `V/pages/integrations.php#L19-38` · `application/migrations/041_add_webhooks_column_to_roles_table.php#L21-35` · `M/Roles_model.php#L213-231,233-249` |
| ctx.035 | `C/Ldap_settings.php#L43-55` · `J/pages/ldap_settings.js#L230-235` |
| ctx.036 | `V/layouts/booking_layout.php#L102-106` · `C/Booking.php#L121-123,338-340` |
| obj.026 | `L/Email_messages.php#L110-119` · `C/Booking.php#L560-563` |
| obj.027 | `L/Ics_file.php#L245-248` · `L/Notifications.php#L68-72` · `L/Email_messages.php#L117` |
| obj.028 | `L/Ics_file.php#L124-137` · `L/Email_messages.php#L117` |
| obj.029 | `L/Google_sync.php#L287-301` |
| obj.030 | `C/Google.php#L359-372,399-415` |
| obj.031 | `C/Google.php#L560-564,642-651` |
| obj.032 | `M/Appointments_model.php#L341-344` |
| obj.033 | `C/Webhooks.php#L89-108` · `J/pages/webhooks.js#L271-285` |
| obj.034 | `C/Booking.php#L593` · `C/Customers.php#L278-280` |
| obj.035 | `J/pages/ldap_settings.js#L196-209,220` |
| obj.036 | `J/components/ldap_import_modal.js#L114-122` · `C/Customers.php#L23-42` |
| rule.029 | `L/Synchronization.php#L65-74` |
| rule.030 | `C/Google.php#L427-439` |
| rule.031 | `C/Google.php#L427-439` |
| rule.032 | `C/Caldav.php#L191-200` |
| rule.033 | `C/Caldav.php#L300-303,351-360` |
| rule.034 | `C/Webhooks.php#L89-108` · `J/pages/webhooks.js#L125-132` |
| rule.035 | `V/pages/webhooks.php#L72-86` · `C/Webhooks.php#L155-167` |
| rule.036 | `V/components/matomo_analytics_script.php#L17-22` |
| bh.027 | `C/Booking.php#L584-591` |
| bh.028 | `L/Notifications.php#L85-97,115-131` |
| bh.029 | `C/Google.php#L451-460` · `J/http/google_http_client.js#L82-84` |
| bh.030 | `J/utils/calendar_sync.js#L403-415` · `C/Caldav.php#L395-415` · `application/helpers/http_helper.php#L187-189` |
| bh.031 | `C/Caldav.php#L300-304,351-360` · `J/utils/calendar_sync.js#L403-415` |
| bh.032 | `C/Google.php#L615-621` · `J/utils/calendar_sync.js#L165-174` |
| bh.033 | `L/Webhooks_client.php#L54-65,74-92` |
| bh.034 | `J/pages/ldap_settings.js#L183-188` |
| bh.035 | `J/pages/ldap_settings.js#L169-176` · `J/components/ldap_import_modal.js#L173-182` |
| rel.028 | `L/Notifications.php#L85-97,116-127` · `L/Email_messages.php#L100-110` · `V/emails/appointment_saved_email.php#L440-464` |
| rel.029 | `C/Booking_cancellation.php#L83,125-136` · `L/Email_messages.php#L164-174` · `V/emails/appointment_deleted_email.php#L607-611` |
| rel.030 | `J/components/appointments_modal.js#L106-117` · `L/Jitsi_client.php#L30-39` · `C/Jitsi_settings.php#L50-54` |
| rel.031 | `L/Google_sync.php#L205-211,242-256` · `C/Google_calendar_settings.php#L64-65` |
| rel.032 | `C/Calendar.php#L383,436-452,459-476` · `L/Synchronization.php#L203-209,107-125` |
| rel.033 | `C/Caldav.php#L317-329,351-360` |
| rel.034 | `C/Google.php#L87-105,156-167,321-340` · `M/Appointments_model.php#L379-382` · `M/Unavailabilities_model.php#L230-232` |
| rel.035 | `C/Booking_cancellation.php#L125-127` · `C/Calendar.php#L556-569` |
| rel.036 | `V/components/google_analytics_script.php#L7-10,34-35` · `V/layouts/booking_layout.php#L102` · `C/Booking.php#L121,338` |
| rel.037 | `L/Ics_file.php#L122` · `L/Notifications.php#L68-72,85-96` · `L/Email_messages.php#L117` |
| jr.027 | `J/utils/calendar_sync.js#L90-95,162-174,176-195` · `J/http/google_http_client.js#L27-35,64-71` · `C/Google.php#L567-575,615-621,632-652` |
| jr.028 | `J/utils/calendar_sync.js#L268-277,303-317,340-353` · `J/http/caldav_http_client.js#L87-99` · `C/Caldav.php#L79-94,95-115` |
| jr.029 | `J/utils/calendar_sync.js#L465-478` · `J/http/caldav_http_client.js#L82-84` · `C/Caldav.php#L289-297,300-317,331-346,351-360,372-375` · `J/utils/calendar_default_view.js#L1195-1204,869-890,935-953` · `J/http/calendar_http_client.js#L276-287` · `C/Calendar.php#L955-962,964-982` |
| jr.030 | `J/http/google_http_client.js#L82-84` · `C/Google.php#L359-372,393-415,420-444` · `J/utils/calendar_default_view.js#L1195-1204,869-890,935-953` · `J/http/calendar_http_client.js#L276-287` · `C/Calendar.php#L955-962,964-982` |
| jr.031 | `J/pages/webhooks.js#L114-123,125-142,296-304,324-326,370-380,271-285` · `J/http/webhooks_http_client.js#L25-44,93-104` · `C/Webhooks.php#L122-141,155-172` |
| jr.032 | `J/pages/ldap_settings.js#L103-113,118-138,196-209,220-222` · `J/http/ldap_settings_http_client.js#L26-33,43-51` · `C/Ldap_settings.php#L89-103,127-133` · `L/Ldap_client.php#L137-147,151-173` |
| jr.033 | `J/pages/ldap_settings.js#L169-177,212-222` · `J/components/ldap_import_modal.js#L66-75,88-103,114-122,173-182` · `J/http/customers_http_client.js#L36-45` · `C/Customers.php#L255-266,268-285` |
| jr.034 | `C/Booking.php#L567-590,93-98,207-211,231-244,293-295` · `L/Notifications.php#L75-97` · `L/Email_messages.php#L100-119` · `V/emails/appointment_saved_email.php#L613-629` · `J/pages/booking.js#L189-191,930-947` |

### 账号、本地化、数据保留与开放 API

| 条目 | 补充源码位置 |
| --- | --- |
| ctx.037 | `C/Login.php#L51-57` |
| ctx.038 | `C/Account.php#L78-95` |
| ctx.039 | `C/Login.php#L152-158` · `L/Ldap_client.php#L51-55,77-85` |
| ctx.040 | `C/Recovery.php#L129-146` |
| ctx.041 | `C/Console.php#L170-172` · `L/Cleanup.php#L43-48` |
| ctx.042 | `C/api/v1/Appointments_api_v1.php#L34-41` · `C/api/v1/Availabilities_api_v1.php#L28-32` |
| ctx.043 | `application/config/routes.php#L179` · `C/api/v1/Availabilities_api_v1.php#L76` · `application/core/EA_Controller.php#L173-182` |
| ctx.044 | `C/api/v1/Providers_api_v1.php#L117-126` · `M/Providers_model.php#L953-968` |
| ctx.045 | `application/config/routes.php#L151,165` · `application/helpers/routes_helper.php#L28` · `M/Unavailabilities_model.php#L154-170` · `M/Appointments_model.php#L197-207` |
| obj.037 | `C/Login.php#L178-186` |
| obj.038 | `C/Account.php#L23-44,92-96,124-147` · `J/pages/account.js#L104-123` · `M/Users_model.php#L225-236` |
| obj.039 | `L/Accounts.php#L256-266,298-306` · `C/Recovery.php#L300-304` |
| obj.040 | `V/pages/about.php#L37-59` |
| obj.041 | `application/config/routes.php#L151` · `application/helpers/routes_helper.php#L28` · `C/api/v1/Appointments_api_v1.php#L187-199` |
| obj.042 | `C/api/v1/Providers_api_v1.php#L96-108` · `M/Providers_model.php#L289-304,630-644,843-845` |
| obj.043 | `application/config/routes.php#L171` · `application/helpers/routes_helper.php#L28` · `C/api/v1/Working_plan_exceptions_api_v1.php#L127-139` |
| obj.044 | `application/config/routes.php#L173-177` · `application/helpers/setting_helper.php#L35,64-66` |
| obj.045 | `M/Services_model.php#L283-294,483-494` · `C/api/v1/Services_api_v1.php#L92-108` · `application/core/EA_Model.php#L135-145` |
| rule.037 | `application/core/EA_Controller.php#L130-135` |
| rule.038 | `L/Cleanup.php#L141-154,173-180` |
| rule.039 | `L/Api.php#L33` · `C/api/v1/Appointments_api_v1.php#L52-54,112-114` |
| rule.040 | `L/Api.php#L198-208` · `application/core/EA_Model.php#L210-213` · `M/Appointments_model.php#L35-51` |
| rule.041 | `C/api/v1/Appointments_api_v1.php#L66-86,90-109` · `M/Appointments_model.php#L477-492,498-505` |
| rule.042 | `application/config/routes.php#L151` · `application/helpers/routes_helper.php#L27` · `C/api/v1/Appointments_api_v1.php#L112-114` · `M/Appointments_model.php#L197-207` |
| rule.043 | `application/config/routes.php#L171` · `application/helpers/routes_helper.php#L27` · `M/Working_plan_exceptions_model.php#L295-309` |
| rule.044 | `M/Appointments_model.php#L646-652,712-720` |
| rule.045 | `C/Consents.php#L79-84` |
| bh.036 | `J/http/account_http_client.js#L47-55` · `C/Account.php#L177-193` · `M/Users_model.php#L452-458` |
| bh.037 | `L/Accounts.php#L208-220` · `C/Recovery.php#L129-147,161-165` · `J/pages/recovery.js#L64-74` |
| bh.038 | `V/pages/logout.php#L8-24` |
| bh.039 | `C/About.php#L83-98,185-193` · `V/pages/about.php#L37-53` |
| bh.040 | `L/Cleanup.php#L148-154,158-174` |
| bh.041 | `application/config/routes.php#L157` · `application/helpers/routes_helper.php#L28` |
| bh.042 | `L/Api.php#L240-264` · `M/Appointments_model.php#L564-588` |
| bh.043 | `C/api/v1/Appointments_api_v1.php#L195-202` · `application/helpers/http_helper.php#L176-189` |
| bh.044 | `M/Providers_model.php#L1028-1035` |
| bh.045 | `application/config/routes.php#L169` · `application/helpers/routes_helper.php#L27` · `C/api/v1/Blocked_periods_api_v1.php#L84-96` · `M/Blocked_periods_model.php#L304-318,345-353` |
| rel.038 | `application/core/EA_Controller.php#L114-135` · `C/Calendar.php#L261` |
| rel.039 | `C/Localization.php#L50-59` · `L/Notifications.php#L75-82` |
| rel.040 | `C/Legal_settings.php#L93-106` · `L/Cleanup.php#L139-148` · `V/pages/legal_settings.php#L102-111` |
| rel.041 | `M/Customers_model.php#L318-328,331-350` |
| rel.042 | `C/api/v1/Appointments_api_v1.php#L243-251,302-312` |
| rel.043 | `M/Customers_model.php#L63-78,216-231` |
| rel.044 | `M/Working_plan_exceptions_model.php#L370-394,443-451,455-476` · `C/api/v1/Availabilities_api_v1.php#L60-76` · `L/Availability.php#L61-84,114-129,341-344,379-388` |
| rel.045 | `C/Google.php#L65-81` · `C/Caldav.php#L151-169` |
| jr.035 | `C/Customers.php#L72-90,138` · `C/Login.php#L34-36,178-186` · `J/http/login_http_client.js#L29-45` · `J/pages/login.js#L84` |
| jr.036 | `L/Accounts.php#L256-267` · `C/Recovery.php#L136-145,199-209` · `V/pages/password_reset.php#L20-25` |
| jr.037 | `C/Recovery.php#L199-220,286-304` · `L/Accounts.php#L285-307` · `J/http/password_reset_http_client.js#L30-47` · `J/pages/password_reset.js#L89-92` |
| jr.038 | `V/components/booking_footer.php#L28-32` · `J/layouts/booking_layout.js#L18-27` · `J/http/localization_http_client.js#L23-31` · `C/Localization.php#L47-60` · `application/core/EA_Controller.php#L114-135` |
| jr.039 | `J/pages/account.js#L119-124,144-151,196-201` · `J/http/account_http_client.js#L27-35` · `C/Account.php#L78-96,116-132,140-149` · `M/Users_model.php#L178-200,225-238,247-253` · `V/pages/account.php#L177-179` |
| jr.040 | `application/config/routes.php#L151` · `application/helpers/routes_helper.php#L24-28` · `M/Appointments_model.php#L603-622,646-652,674-684` · `C/api/v1/Appointments_api_v1.php#L172-181,183-199` |
| jr.041 | `application/config/routes.php#L151` · `application/helpers/routes_helper.php#L24-28` · `M/Appointments_model.php#L634-652,670-672,603-617` · `C/api/v1/Appointments_api_v1.php#L175-199` |
| jr.042 | `application/config/routes.php#L151` · `application/helpers/routes_helper.php#L24-28` · `C/api/v1/Appointments_api_v1.php#L323-336,172-181` · `M/Appointments_model.php#L379-382` |
| jr.043 | `application/config/routes.php#L171` · `application/helpers/routes_helper.php#L24-28` · `C/api/v1/Working_plan_exceptions_api_v1.php#L112-121,123-139` · `M/Working_plan_exceptions_model.php#L336-351,362-376,378-394` |
| jr.044 | `application/config/routes.php#L155,163` · `application/helpers/routes_helper.php#L24-28` · `M/Service_categories_model.php#L135-138` · `application/migrations/047_revert_rename_id_service_categories_column_of_services_table.php#L38-45` · `C/api/v1/Services_api_v1.php#L81-90,92-108` · `M/Services_model.php#L283-294,502-519` · `application/core/EA_Model.php#L135-145` |
| jr.045 | `application/config/routes.php#L173-177` · `application/helpers/setting_helper.php#L46-66` · `C/api/v1/Settings_api_v1.php#L85-99` |
