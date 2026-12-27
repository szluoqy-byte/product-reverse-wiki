# Taiga 独立盲评参照

## 边界与封存

本参照只使用 `examples/taiga/project.json` 固定的四仓生产源码和本项目的取证与评审协议。快照为 `S-5cf4ffc952b984fb2fe0`。通过 `readProject` 载入同一份文件清单，只从入选的生产代码取证。审阅期间未联网，未运行产品，也未观察部署。建立参照时未接触待评产物，未预先给定用户流程。

按源码清单检查了选取范围和跳过情况。后端选入 958 个文件，前端 1055 个，事件服务 14 个，媒体服务 4 个，合计 2031 个。范围以清单筛选后的内容为准，包含和排除项没有未匹配项。文件清单用于确定可见范围。细读集中在有业务含义的实现及其相邻调用，未逐行阅读全部文件。

参照 `reference.json` 采用 `audit.v1`。封存值由 `src/source.mjs` 对解析后的完整 JSON 执行 `digest` 得到。编号只用于回查。每项的 `source` 是一个主定位，名称、范围与非空原文锚点均经 `citation` 生成。跨文件或跨片段的补充依据列在本文末尾，定位格式使用仓名、源文件路径及从 1 开始的闭区间行号。主定位 400 个，补充定位 237 个，合计覆盖 224 个不同的仓内文件。两组定位均通过 `propose` 调用的 `checkSource` 校验。位置校验只说明可以回读，事实是否成立还要读整个范围与必要的上下文。

## 抽取方法

先从四仓的文件结构、界面入口、路由与资源调用、后台命令、配置、数据模型和事件消费端独立发现业务区域。把指向同一结果的入口放在一起，追踪调用、参数、状态写入及可见反馈。再从接收代码、权限、模型约束、保存信号、后台任务和失败出口反向核对，保留可单独从生产代码说明的事实。涉及多步的路径按明确的数据传递、调用、回调或事件连接，没有证据的中间动作不补写。样本涵盖以下范围。

- 身份、注册、邀请、个人资料与偏好。
- 项目创建、模板、所有权、角色、成员、配额和模块设置。
- 史诗、故事、估点、待办、看板、泳道及在制品限制。
- 迭代、任务板、任务、问题、跨项目迁移、筛选与投票。
- Wiki、评论与历史、附件、受保护资源、标签、自定义字段和截止日期。
- 个人首页、发现、团队、搜索、时间线、联系、反馈、关注、通知和实时事件。
- 导入导出、报表、外部授权、平台集成、入站与出站回调、后台处理。

按业务区域进行有目的的分层抽取。先保留主要入口、不同角色和目标，再选择在默认值、状态迁移、异常、共享数据、双端约束或异步时点上具有辨别力的事实。每个检查点只计入一个维度和一个轴。一个产品动作可以有多项参照，例如对象组成、执行权限与操作后的状态分别回答不同问题。

| 维度 | breadth 广度所问 | depth 深度所问 |
| --- | --- | --- |
| capabilities | 能完成的独立目标与可用入口 | 同一目标的细分选项、方式或限制 |
| contexts | 哪些人、对象状态或环境可用 | 多个前提组合、分支及权限差异 |
| objects | 可识别的数据对象和用途 | 联合标识、归属、基数及不同表示 |
| rules | 明确的业务约束或默认规则 | 边界值、冲突、优先级与回退 |
| behaviors | 动作产生的状态或可见结果 | 特定分支、错误、重入和异步结果 |
| relations | 对象或功能之间的实际依赖 | 写入如何传播、重算、迁移或清理 |
| interactions | 真实的请求、消息或数据交接 | 双端映射、附加信息与条件处理 |
| journeys | 从触发到结果的一条可核对路径 | 分支、重试、跨阶段交接或完成时点 |

每维均取广度 25 项、深度 25 项，共 400 项。两轴只区分抽取意图。广度也要说清标签所列的区分性事实，深度也允许简洁且等义的表达。按维度平衡选样不代表线上流量、功能价值、仓库规模或自然发生频率。样本允许共用来源，不构成独立随机抽样，不能据此推算未抽部分的覆盖率。

## 独立判读

待所有提取版本各自冻结后，才按版本核对快照、参照摘要和知识摘要。每项先读标签及原始代码，再看同维度知识记录及其所引证据。区间相交只帮助找候选。适用时扩大至其他位置的同维记录，核实等义事实以及可能相反的条件。只看关键词、路由同名、相邻方法、相同文件或同一主题，不足以判定命中。

- **严格命中 hit** 要求同维且有证据的记录明确覆盖标签中所有实质要素，包括适用主体、对象、动作、条件、分支及实际结果中该项写出的部分。允许等义描述和不同的实现证据。若依赖多条记录，它们须指向同一事项、能通过明确关系或步骤核对，且不需要评审者推导关键事实。旅程须有明确顺序、交接依据与终点，可沿该旅程列出的步骤核实。主定位不同的命中说明对应依据。
- **部分命中 partial** 要求至少一个可核对的同维实质事实正确。若遗漏关键前提、分支、方向、时点或结果，缺少必要的交接，或把不同阶段合为一个结果，则列出同维 ID 并写明已覆盖和欠缺内容。存在关键矛盾时不给严格命中。
- **遗漏 missing** 包括没有对应同维条目、只有主题名称或邻近事实、仅在别的维度出现、证据无法支撑任何要求，或核心意思相反且没有可保留的正确实质内容。ID 列表置空，说明原因。不能把散落的源代码或其他维度材料拼成输出中未出现的答案。

每版分别报告总分母 400、两轴各 200、单维 50、单维单轴 25 下的严格命中、部分和遗漏。严格命中率只以 hit 为分子，部分另列。各版本使用同一参照与标准，不依分数修改参照或反向修订受评内容。外部参照覆盖、产物结构统计和另行抽查输出的正确性是不同问题。

## 解释限制

参照描述这组固定源码能支持的静态行为。页面显示、客户端发出、服务端接受、异步执行和外部实际交付各有不同的完成条件。对声明的前端校验与服务端强制条件分开解读。配置取值仅代表对应设置文件或分支，未核实四仓属于可共同部署的版本，也未核实浏览器、代理、身份数据、外部平台、队列或邮件的实况。资源、翻译、样式与重复结构主要用于定位视图和入口，未把每个变体、字段、迁移或配置组合单独列项。

## 补充取证位置

- Q001　`front/app/coffee/app.coffee#L519–545`
- Q004　`back/taiga/users/services.py#L600–620`
- Q005　`back/taiga/routers.py#L32–32`
- Q006　`back/taiga/auth/services.py#L68–78`、`back/taiga/auth/serializers.py#L44–54`
- Q007　`back/taiga/auth/api.py#L106–117`
- Q008　`back/taiga/users/permissions.py#L52–52`
- Q015　`front/app/partials/includes/modules/register-form.jade#L57–64`
- Q027　`back/taiga/users/api.py#L339–349`
- Q028　`back/taiga/auth/api.py#L67–86`、`front/app/coffee/modules/auth.coffee#L319–327`
- Q029　`back/taiga/auth/serializers.py#L57–61`、`back/taiga/auth/api.py#L89–93`、`back/taiga/auth/services.py#L81–87`
- Q030　`back/taiga/users/api.py#L327–337`
- Q031　`front/app/coffee/modules/auth.coffee#L606–632`
- Q032　`back/taiga/users/api.py#L157–195`、`back/taiga/users/templates/emails/password_recovery-body-text.jinja#L9–12`、`front/app/coffee/modules/auth.coffee#L411–436`
- Q033　`back/taiga/users/api.py#L268–294`
- Q034　`back/taiga/users/api.py#L305–325`
- Q035　`front/app/coffee/app.coffee#L664–682`
- Q036　`front/app/coffee/modules/auth.coffee#L191–206`
- Q041　`front/app/coffee/modules/admin/roles.coffee#L74–110`
- Q042　`back/taiga/projects/permissions.py#L71–75`
- Q045　`back/taiga/projects/permissions.py#L97–105`
- Q046　`back/taiga/projects/api.py#L398–417`
- Q048　`back/taiga/projects/api.py#L245–258`
- Q056　`back/taiga/projects/api.py#L516–521`
- Q059　`back/taiga/projects/permissions.py#L27–38`
- Q063　`back/taiga/projects/services/projects.py#L266–282`
- Q069　`back/taiga/users/models.py#L349–356`
- Q070　`front/app/coffee/modules/user-settings/user-project-settings.coffee#L41–50`
- Q071　`back/taiga/projects/settings/api.py#L38–46`
- Q073　`back/taiga/projects/api.py#L497–523`
- Q074　`back/taiga/projects/api.py#L1035–1058`
- Q075　`back/taiga/projects/api.py#L464–488`
- Q076　`back/taiga/projects/api.py#L398–418`
- Q077　`back/taiga/projects/api.py#L1151–1158`
- Q078　`back/taiga/projects/api.py#L1077–1085`
- Q081　`front/app/modules/resources/projects-resource.service.coffee#L20–34`、`back/taiga/projects/api.py#L481–491`
- Q082　`back/taiga/auth/api.py#L82–86`、`back/taiga/projects/services/invitations.py#L69–82`
- Q083　`front/app/coffee/modules/auth.coffee#L191–212`、`back/taiga/auth/services.py#L180–209`
- Q084　`back/taiga/users/api.py#L466–474`
- Q085　`back/taiga/projects/services/transfer.py#L31–44`、`front/app/modules/projects/transfer/transfer-project.controller.coffee#L76–87`
- Q089　`front/app/coffee/modules/backlog/main.coffee#L444–467`
- Q094　`front/app/modules/services/project.service.coffee#L105–106`
- Q096　`front/app/modules/epics/related-userstories/related-userstories-controller.coffee#L21–25`
- Q097　`front/app/coffee/modules/kanban/main.coffee#L564–569`
- Q098　`back/taiga/projects/userstories/api.py#L385–392`
- Q102　`back/taiga/projects/epics/models.py#L105–116`
- Q117　`back/taiga/projects/userstories/services.py#L48–60`
- Q125　`back/taiga/projects/signals.py#L102–114`
- Q126　`front/app/coffee/modules/resources/kanban.coffee#L29–37`、`front/app/coffee/modules/kanban/main.coffee#L582–585`
- Q127　`back/taiga/projects/userstories/services.py#L491–507`
- Q129　`back/taiga/projects/epics/api.py#L222–230`
- Q130　`back/taiga/projects/epics/api.py#L261–287`
- Q131　`back/taiga/projects/userstories/api.py#L385–398`
- Q132　`front/app/coffee/modules/backlog/main.coffee#L394–398`
- Q133　`back/taiga/projects/userstories/api.py#L427–464`
- Q134　`front/app/coffee/modules/resources/userstories.coffee#L112–129`、`back/taiga/projects/userstories/api.py#L481–508`
- Q135　`front/app/coffee/modules/resources/swimlanes.coffee#L48–54`、`front/app/coffee/modules/resources/userstories.coffee#L141–147`
- Q136　`front/app/modules/epics/related-userstories/related-userstories-controller.coffee#L27–30`
- Q137　`front/app/modules/epics/create-epic/create-epic.controller.coffee#L39–53`
- Q138　`front/app/modules/resources/epics-resource.service.coffee#L84–87`
- Q139　`front/app/coffee/modules/backlog/main.coffee#L539–546`
- Q140　`front/app/coffee/modules/resources/userstories.coffee#L27–37`
- Q141　`back/taiga/projects/userstories/services.py#L351–373`
- Q142　`front/app/coffee/modules/kanban/main.coffee#L552–562`
- Q143　`front/app/coffee/modules/backlog/lightboxes.coffee#L103–118`
- Q144　`front/app/modules/components/move-to-sprint/move-to-sprint-lb/move-to-sprint-lb.controller.coffee#L49–72`
- Q148　`back/taiga/projects/mixins/promote.py#L24–42`
- Q149　`back/taiga/routers.py#L132–132`
- Q152　`back/taiga/projects/milestones/api.py#L162–180`
- Q154　`back/taiga/projects/tasks/permissions.py#L28–32`
- Q158　`back/taiga/projects/tasks/models.py#L51–68`
- Q164　`front/app/coffee/modules/backlog/lightboxes.coffee#L120–127`
- Q170　`front/app/modules/components/move-to-sprint/move-to-sprint-lb/move-to-sprint-lb.controller.coffee#L120–137`
- Q176　`back/taiga/projects/tasks/signals.py#L94–100`
- Q178　`back/taiga/projects/services/promote.py#L136–149`
- Q179　`back/taiga/projects/tasks/models.py#L59–67`
- Q182　`back/taiga/projects/milestones/api.py#L74–87`
- Q183　`back/taiga/projects/milestones/api.py#L162–180`
- Q184　`back/taiga/projects/tasks/api.py#L245–259`
- Q185　`front/app/coffee/modules/taskboard/main.coffee#L639–655`
- Q186　`back/taiga/projects/issues/api.py#L224–240`
- Q188　`front/app/coffee/modules/backlog/main.coffee#L170–176`
- Q189　`front/app/coffee/modules/taskboard/main.coffee#L439–473`
- Q191　`front/app/coffee/modules/taskboard/main.coffee#L355–360`
- Q193　`front/app/modules/components/promote-to-us/promote-to-us.directive.coffee#L13–39`、`back/taiga/projects/mixins/promote.py#L24–42`、`back/taiga/projects/services/promote.py#L35–67`
- Q194　`front/app/modules/components/promote-to-us/promote-to-us.directive.coffee#L18–39`、`back/taiga/projects/mixins/promote.py#L34–42`
- Q196　`front/app/coffee/modules/wiki/main.coffee#L157–166`
- Q198　`front/app/modules/history/history-lightbox/comment-history-lightbox.controller.coffee#L18–24`
- Q199　`front/app/modules/components/attachments-full/attachments-full.controller.coffee#L75–87`
- Q200　`protected/server.py#L98–120`
- Q201　`back/taiga/projects/custom_attributes/api.py#L29–76`
- Q203　`front/app/coffee/modules/wiki/main.coffee#L101–114`
- Q205　`back/taiga/projects/history/permissions.py#L16–31`
- Q208　`front/app/modules/components/due-date/due-date-controller.coffee#L29–35`
- Q210　`back/taiga/projects/tagging/api.py#L73–80`
- Q216　`back/taiga/projects/custom_attributes/models.py#L139–147`
- Q220　`back/taiga/projects/wiki/permissions.py#L20–23`
- Q221　`back/taiga/projects/history/services.py#L347–364`
- Q223　`protected/server.py#L67–87`
- Q235　`back/taiga/projects/wiki/permissions.py#L37–46`
- Q237　`back/taiga/projects/attachments/services.py#L27–44`、`back/taiga/projects/attachments/serializers.py#L37–39`
- Q239　`back/taiga/projects/tagging/services.py#L116–119`
- Q242　`back/taiga/projects/wiki/api.py#L54–58`
- Q243　`back/taiga/projects/wiki/api.py#L61–76`
- Q244　`back/taiga/projects/history/api.py#L73–83`
- Q245　`back/taiga/projects/attachments/api.py#L53–64`
- Q246　`back/taiga/projects/custom_attributes/api.py#L115–126`
- Q247　`front/app/modules/resources/attachments-resource.service.coffee#L51–60`、`back/taiga/projects/attachments/validators.py#L35–64`
- Q248　`front/app/coffee/modules/wiki/main.coffee#L220–240`
- Q250　`back/taiga/projects/history/api.py#L95–111`
- Q251　`front/app/coffee/modules/resources/history.coffee#L29–34`、`back/taiga/projects/history/api.py#L57–70`
- Q252　`front/app/modules/services/attachments.service.coffee#L47–53`
- Q253　`protected/server.py#L67–87`
- Q258　`front/app/coffee/modules/team/main.coffee#L119–129`
- Q259　`back/taiga/routers.py#L253–255`
- Q260　`front/app/modules/projects/components/like-project-button/like-project-button.controller.coffee#L25–45`
- Q261　`back/taiga/projects/likes/mixins/viewsets.py#L65–75`、`back/taiga/projects/api.py#L559–561`
- Q263　`front/app/coffee/modules/user-settings/notifications.coffee#L102–122`、`front/app/coffee/modules/user-settings/live-notifications.coffee#L76–96`、`front/app/coffee/modules/user-settings/web-notifications.coffee#L65–100`
- Q277　`back/taiga/events/events.py#L63–79`
- Q278　`events/src/rabbitmq/subscription-manager.js#L22–48`
- Q279　`front/app/modules/home/home.service.coffee#L150–182`
- Q282　`back/taiga/searches/services.py#L13–13`、`back/settings/common.py#L528–528`
- Q284　`back/taiga/projects/notifications/services.py#L136–157`
- Q287　`back/taiga/projects/notifications/services.py#L526–537`
- Q299　`back/taiga/projects/notifications/services.py#L526–544`
- Q301　`back/taiga/projects/notifications/signals.py#L20–25`
- Q302　`back/taiga/events/events.py#L82–94`、`front/app/coffee/modules/events.coffee#L108–116`、`front/app/modules/notifications/notifications.controller.coffee#L37–51`
- Q305　`back/taiga/searches/api.py#L23–28`
- Q306　`front/app/modules/discover/discover-search/discover-search.controller.coffee#L69–80`
- Q307　`back/taiga/projects/contact/api.py#L25–38`
- Q309　`back/taiga/projects/notifications/api.py#L79–95`
- Q310　`back/taiga/projects/notifications/api.py#L56–74`
- Q311　`events/src/ws/client.js#L73–75`、`events/src/ws/client.js#L95–98`
- Q312　`front/app/coffee/modules/events.coffee#L80–84`
- Q313　`front/app/coffee/modules/events.coffee#L177–190`
- Q314　`back/taiga/events/backends/rabbitmq.py#L44–62`
- Q315　`front/app/modules/home/home.service.coffee#L88–127`、`front/app/modules/home/home.service.coffee#L150–182`
- Q316　`front/app/modules/discover/services/discover-projects.service.coffee#L79–88`
- Q317　`front/app/coffee/modules/search.coffee#L84–96`、`front/app/coffee/modules/resources/search.coffee#L14–35`
- Q318　`back/taiga/projects/contact/services.py#L17–34`、`front/app/modules/projects/components/lb-contact-project/lb-contact-project.controller.coffee#L19–28`
- Q319　`back/taiga/feedback/api.py#L22–42`
- Q320　`front/app/modules/resources/users-resource.service.coffee#L167–175`
- Q321　`front/app/modules/notifications/notifications.controller.coffee#L82–84`、`back/taiga/projects/notifications/api.py#L89–95`
- Q322　`events/src/ws/client.js#L68–70`、`events/src/ws/client.js#L135–141`、`front/app/coffee/modules/events.coffee#L252–260`
- Q323　`back/taiga/events/events.py#L129–139`、`back/taiga/events/events.py#L165–175`
- Q324　`front/app/coffee/app.coffee#L333–345`
- Q326　`front/app/coffee/modules/resources/projects.coffee#L182–194`
- Q331　`front/app/coffee/modules/admin/third-parties.coffee#L140–143`、`front/app/coffee/modules/admin/third-parties.coffee#L206–210`
- Q332　`back/taiga/hooks/gitlab/api.py#L22–27`、`back/taiga/hooks/github/api.py#L16–21`、`back/taiga/hooks/gogs/api.py#L16–19`
- Q334　`back/taiga/routers.py#L304–318`
- Q335　`back/taiga/importers/github/api.py#L25–30`
- Q338　`back/taiga/webhooks/permissions.py#L14–32`
- Q339　`back/settings/common.py#L602–602`、`back/docker/config.py#L46–46`
- Q340　`back/taiga/export_import/services/render.py#L76–88`
- Q350　`back/taiga/export_import/services/store.py#L464–473`
- Q363　`back/taiga/projects/issues/api.py#L211–221`
- Q364　`back/taiga/export_import/services/store.py#L103–110`
- Q365　`back/taiga/export_import/services/store.py#L873–889`
- Q366　`back/taiga/export_import/services/store.py#L831–837`
- Q368　`back/taiga/hooks/github/event_hooks.py#L65–80`
- Q370　`front/app/coffee/modules/resources.coffee#L200–201`、`back/taiga/export_import/api.py#L319–333`
- Q371　`front/app/modules/projects/create/import/import-project.service.coffee#L61–100`
- Q372　`back/taiga/importers/trello/api.py#L71–84`
- Q373　`front/app/modules/projects/create/import-project-members/import-project-members.controller.coffee#L78–93`
- Q374　`back/taiga/external_apps/api.py#L68–78`
- Q375　`back/taiga/external_apps/models.py#L81–85`
- Q376　`back/taiga/webhooks/tasks.py#L67–74`、`back/taiga/webhooks/tasks.py#L93–99`
- Q377　`front/app/coffee/modules/resources/webhooklogs.coffee#L16–18`
- Q379　`front/app/modules/projects/create/import-taiga/import-taiga.controller.coffee#L20–31`、`back/taiga/export_import/api.py#L371–386`
- Q380　`back/taiga/export_import/tasks.py#L32–75`、`front/app/coffee/modules/admin/project-profile.coffee#L357–365`
- Q381　`front/app/modules/resources/importers-resource.service.coffee#L113–126`
- Q382　`back/taiga/external_apps/api.py#L29–49`、`back/taiga/external_apps/services.py#L25–33`
- Q383　`front/app/coffee/modules/resources/webhooklogs.coffee#L12–18`、`back/taiga/webhooks/api.py#L54–67`
- Q384　`back/taiga/hooks/event_hooks.py#L334–371`
- Q386　`back/taiga/projects/userstories/models.py#L65–65`、`back/taiga/projects/tasks/models.py#L23–23`、`back/taiga/projects/issues/models.py#L23–23`、`back/taiga/projects/epics/models.py#L23–23`
- Q388　`back/taiga/projects/votes/models.py#L14–23`
- Q389　`front/app/coffee/modules/issues/list.coffee#L51–63`
- Q390　`back/taiga/auth/serializers.py#L72–76`
- Q391　`back/taiga/projects/tasks/models.py#L23–23`
- Q392　`back/taiga/projects/votes/mixins/viewsets.py#L30–37`
- Q393　`back/taiga/projects/votes/mixins/viewsets.py#L39–46`
- Q394　`back/taiga/projects/models.py#L350–363`
- Q395　`front/app/modules/projects/components/like-project-button/like-project-button.service.coffee#L16–38`
- Q396　`front/app/coffee/modules/issues/list.coffee#L51–53`、`front/app/coffee/modules/issues/list.coffee#L199–209`
- Q397　`front/app/coffee/modules/resources/locales.coffee#L13–19`、`front/app/coffee/modules/user-settings/main.coffee#L64–66`
- Q398　`front/app/coffee/modules/issues/list.coffee#L174–186`
- Q399　`front/app/coffee/modules/resources/memberships.coffee#L34–37`
- Q400　`front/app/coffee/modules/resources/issues.coffee#L50–56`、`back/taiga/projects/votes/mixins/viewsets.py#L30–46`、`back/taiga/projects/issues/api.py#L41–47`
