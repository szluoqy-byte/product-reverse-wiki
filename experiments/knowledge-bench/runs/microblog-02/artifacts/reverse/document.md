# `docs/meta-model/part1-business-architecture.md`
## 产品现状总览
这是一个 Flask 微博客系统，静态可见功能包括账户认证、用户资料、发帖、关注关系、首页关注流、公开探索流、帖子搜索、帖子翻译、用户弹窗预览、私信、通知轮询、异步帖子导出、API 用户管理、API Token，以及翻译 CLI。应用注册 `errors`、`auth`、`main`、`cli`、`api` 五个蓝图，并初始化数据库、迁移、登录、邮件、时间、本地化、Elasticsearch、Redis 和 RQ 队列。〔F3:31-60〕
本批重点覆盖网页认证、用户、帖子、关注和页面主链；私信、通知、异步导出、API、部署和公共能力仅保留产品边界，不在本批展开。源码未提供运行数据、实际数据库内容、外部服务可用性或邮件送达结果，以下结论均为静态事实或明确标注的未知。〔F3:35-44〕
未登录访问受保护页面时，Flask-Login 将用户引导至 `/auth/login`；登录成功后进入安全检查后的 `next` 地址，否则进入首页。〔F3:21-26〕〔F12:14-30〕
已登录用户可从顶部导航进入首页、探索、搜索、消息、个人主页和退出；匿名用户仅显示登录入口，注册和密码重置从登录页进入。〔F28:18-65〕〔F24:5-14〕
页面主要使用服务端模板和 WTForms；表单隐藏字段由 `form.hidden_tag()` 输出，因此关注、登录、注册、发帖和资料修改均依赖表单校验链。〔F29:47-69〕〔F37:5-11〕
## 入口与功能目录
| ID | 功能与入口 | 主要结果 |
|---|---|---|
| `FUNC-AUTH-LOGIN` | `GET/POST /auth/login` | 建立 Flask-Login 会话，支持记住登录。〔F12:14-30〕 |
| `FUNC-AUTH-LOGOUT` | `GET /auth/logout` | 注销当前会话并回首页。〔F12:33-36〕 |
| `FUNC-AUTH-REGISTER` | `GET/POST /auth/register` | 创建用户并转登录页。〔F12:39-52〕 |
| `FUNC-AUTH-RESET-REQUEST` | `GET/POST /auth/reset_password_request` | 按邮箱发送重置邮件。〔F12:55-69〕 |
| `FUNC-AUTH-RESET-COMPLETE` | `GET/POST /auth/reset_password/<token>` | 校验令牌并修改密码。〔F12:72-85〕 |
| `FUNC-POST-CREATE` | `GET/POST /`、`/index` | 创建当前用户帖子。〔F19:25-51〕 |
| `FUNC-FEED-HOME` | `/`、`/index` | 展示本人及关注对象的帖子。〔F19:41-51〕 |
| `FUNC-FEED-EXPLORE` | `GET /explore` | 展示全站帖子。〔F19:54-67〕 |
| `FUNC-USER-PROFILE` | `GET /user/<username>` | 展示用户资料、关系和帖子。〔F19:71-86〕 |
| `FUNC-PROFILE-EDIT` | `GET/POST /edit_profile` | 修改本人用户名和简介。〔F19:97-111〕 |
| `FUNC-FOLLOW` | `POST /follow/<username>` | 建立当前用户到目标用户的关注关系。〔F19:114-133〕 |
| `FUNC-UNFOLLOW` | `POST /unfollow/<username>` | 删除当前用户到目标用户的关注关系。〔F19:135-151〕 |
| `FUNC-USER-POPUP` | 页面内悬浮用户名、`GET /user/<username>/popup` | 异步展示用户摘要及关注操作。〔F19:89-95〕〔F28:114-142〕 |
| `FUNC-POST-TRANSLATE` | 帖子翻译链接、`POST /translate` | 调用外部翻译服务并替换页面文本。〔F23:17-27〕〔F19:156-162〕 |
| `FUNC-SEARCH-POST` | 顶部搜索框、`GET /search` | 从 Elasticsearch 查询帖子并分页展示。〔F28:32-37〕〔F19:165-178〕 |
---
# `docs/meta-model/part1-business-function-requirements.md`
## `FUNC-AUTH-LOGIN` - 登录
- 目标：使用用户名和密码建立登录身份；输入来源是登录表单，主体是匿名用户。〔F11:10-15〕
- 规则：用户名和密码均必填；校验失败显示 `Invalid username or password` 并返回登录页；成功后按安全检查后的 `next` 跳转，否则进入首页。〔F12:18-30〕
- 选项：`remember_me` 控制是否记住登录，具体会话持久化时长未在源码中给出。〔F11:10-15〕
- 失败与可见反馈：表单校验错误留在当前页面，凭据错误通过 flash 消息可见；已登录用户直接跳转首页。〔F12:15-30〕
- 数据与状态：读取 `user.username`、`user.password_hash`，成功后由 Flask-Login 建立会话；会话存储和过期策略未知。〔F12:20-25〕〔F20:134-139〕
- 主链：登录页 → `LoginForm` → 查询 `User` → `check_password` → `login_user` → 首页或安全 `next`。〔F11:10-15〕〔F12:18-30〕
## `FUNC-AUTH-LOGOUT` - 退出登录
- 目标：结束当前登录会话；入口是顶部导航的 Logout 链接。〔F28:40-61〕
- 行为：调用 `logout_user()` 后重定向到首页；源码未展示额外数据库写入、审计或服务端 Token 撤销。〔F12:33-36〕
- 适用条件：匿名访问该地址的具体表现未单独定义，源码只确认执行注销并跳转。〔F12:33-36〕
## `FUNC-AUTH-REGISTER` - 注册用户
- 目标：匿名用户创建账户；表单输入用户名、邮箱、密码和重复密码。〔F11:17-24〕
- 规则：字段必填，邮箱须通过 Email 校验，两次密码须相等；用户名和邮箱分别查询 `User`，重复时返回字段错误。〔F11:17-37〕
- 成功结果：创建 `User`，调用 `set_password` 保存密码哈希，提交数据库，显示注册成功提示并跳转登录页。〔F12:43-52〕〔F20:134-138〕
- 失败结果：表单重新渲染并显示校验错误；数据库唯一索引仍作为底层约束存在。〔F11:26-37〕〔F60:21-31〕
## `FUNC-AUTH-RESET-REQUEST` - 申请密码重置
- 目标：匿名用户以邮箱请求密码重置邮件；入口从登录页的“Forgot Your Password?”进入。〔F24:9-11〕
- 规则：邮箱必填且须通过 Email 校验；匹配到用户时生成 JWT 重置令牌并异步发送文本和 HTML 邮件。〔F11:39-42〕〔F10:6-14〕
- 结果：无论是否找到用户，成功提交后均显示“检查邮箱获取重置说明”并返回登录页；源码未显示用户不存在时的区别反馈。〔F12:59-69〕
- 依赖：令牌使用 `SECRET_KEY`，默认有效期为 600 秒；邮件发件人使用 `ADMINS[0]`，实际邮件服务可用性未知。〔F20:181-193〕〔F10:6-14〕〔F47:8-10〕〔F47:15-20〕
## `FUNC-AUTH-RESET-COMPLETE` - 使用令牌重置密码
- 目标：持有重置链接的匿名用户提交新密码和重复密码。〔F12:72-85〕
- 规则：令牌由 JWT 解码并取用户 ID；令牌失效、过期或解析异常时回首页；密码字段必填且必须一致。〔F11:44-47〕〔F20:186-193〕
- 成功结果：调用 `set_password` 更新 `password_hash`，提交后显示密码已重置并返回登录页。〔F12:79-85〕〔F20:134-138〕
- 未知：源码未定义令牌一次性使用、旧会话清除或密码复杂度要求。〔F20:181-193〕
## `FUNC-POST-CREATE` - 发布帖子
- 目标：已登录用户发布一条不超过 140 个字符的帖子。〔F18:33-37〕
- 输入与计算：文本来自 `PostForm.post`；系统调用 `langdetect.detect` 计算语言，识别失败时保存空字符串。〔F19:29-37〕
- 状态变化：创建 `Post`，关联当前用户为作者，写入正文、语言和默认当前时间，提交数据库。〔F19:35-39〕〔F20:287-297〕
- 可见结果：提交成功后显示 “Your post is now live!” 并重定向首页；校验失败时页面保留表单错误。〔F19:38-50〕
- 跨功能影响：提交后的 `Post` 会由 SQLAlchemy commit 事件同步加入 Elasticsearch 索引；外部索引不可用时索引操作直接返回。〔F20:33-60〕〔F21:4-11〕
## `FUNC-FEED-HOME` - 首页关注流
- 目标：已登录用户查看自己以及所关注用户的帖子。〔F19:25-51〕
- 数据规则：查询条件包含当前用户本人或其关注对象，按 `Post.timestamp` 倒序分页，默认每页 25 条。〔F20:166-179〕〔F47:25〕
- 页面：显示问候语、发帖表单、帖子片段和新旧帖子分页链接；帖子作者、头像、相对时间和翻译入口来自公共帖子片段。〔F37:5-25〕〔F23:1-30〕
- 前置副作用：每次已登录请求都会将 `current_user.last_seen` 更新为当前时间并提交。〔F19:16-23〕
## `FUNC-FEED-EXPLORE` - 公开探索流
- 目标：已登录用户浏览全站帖子，不受关注关系限制。〔F19:54-67〕
- 数据规则：直接查询全部 `Post`，按时间倒序分页，分页大小使用 `POSTS_PER_PAGE`。〔F19:56-66〕〔F47:25〕
- 页面与首页复用 `index.html` 和 `_post.html`，但探索页不传发帖表单，因此源码可见页面行为与首页不同。〔F19:59-67〕〔F37:5-11〕
## `FUNC-USER-PROFILE` - 用户主页
- 目标：已登录用户按用户名查看目标用户的公开资料和帖子。〔F19:71-86〕
- 展示：头像、用户名、简介、最近在线时间、粉丝数、关注数及目标用户帖子分页。〔F41:4-13〕
- 本人分支：显示编辑资料和导出帖子入口；已有未完成导出任务时隐藏导出链接。〔F41:14-18〕
- 他人分支：根据当前用户是否关注目标用户显示 Follow 或 Unfollow，并提供发送私信入口。〔F41:19-36〕
- 异常：不存在的用户名由 `first_or_404` 进入 404 处理；HTML/JSON 返回形式取决于 Accept MIME。〔F19:73-74〕〔F16:7-16〕
## `FUNC-PROFILE-EDIT` - 编辑个人资料
- 目标：用户修改自己的用户名和简介。〔F18:11-27〕
- 规则：用户名必填；用户名变化时查询重复用户名；简介长度最多 140 个字符。〔F18:11-27〕
- 成功结果：更新当前用户的 `username`、`about_me`，提交后显示保存成功并回到编辑页。〔F19:97-111〕
- 进入页面时：GET 请求将当前用户名和简介回填到表单；修改后的用户名影响后续个人主页 URL。〔F19:99-110〕
## `FUNC-FOLLOW` / `FUNC-UNFOLLOW` - 关注与取消关注
- 目标：当前用户建立或删除与目标用户的关注关系；入口分别是用户主页或悬浮弹窗中的 POST 表单。〔F41:19-32〕〔F42:10-25〕
- 约束：目标用户不存在时提示并回首页；不能关注或取消关注自己；无效表单回首页。〔F19:114-151〕
- 关系写入：`follow()` 仅在尚未关注时加入关系，`unfollow()` 仅在已关注时移除关系，关系写入 `followers` 复合主键表。〔F20:144-154〕〔F20:88-95〕
- 结果：成功提交后提示关注或取消关注，并回到目标用户主页；关系会改变用户主页按钮和首页关注流结果。〔F19:127-150〕〔F20:166-179〕
## `FUNC-USER-POPUP` - 悬浮用户预览
- 目标：用户将鼠标悬停或聚焦帖子作者链接时，异步加载用户摘要。〔F23:9-15〕〔F28:114-142〕
- 反馈：弹窗初始显示 `Loading...`，请求 `/user/<username>/popup`，成功后填充服务端 HTML，并只加载一次。〔F28:117-139〕
- 内容：头像、用户名、简介、最近在线时间、粉丝数、关注数；对他人根据关系显示 Follow 或 Unfollow。〔F42:1-27〕
- 依赖：弹窗操作复用关注功能；具体网络失败提示未在源码中定义。〔F28:127-139〕
## `FUNC-POST-TRANSLATE` - 帖子翻译
- 入口可见性：只有帖子存在 `language` 且不同于当前 `g.locale` 时显示 Translate 链接。〔F23:17-27〕
- 请求：浏览器读取帖子原文，以 JSON 传递 `text`、`source_language`、`dest_language` 到 `/translate`。〔F28:98-112〕
- 外部协作：服务端使用 `MS_TRANSLATOR_KEY`、固定区域 `westus`，调用 Microsoft Translator；成功取返回 JSON 的首项翻译文本。〔F43:6-21〕
- 回退：未配置密钥或外部响应非 200 时返回错误文本，前端仍将结果写入翻译区域；实际外部请求是否成功未知。〔F43:7-21〕
## `FUNC-SEARCH-POST` - 搜索帖子
- 入口与条件：已登录用户使用导航搜索框，查询参数 `q` 必须非空；空查询回到探索页。〔F28:32-37〕〔F19:165-170〕
- 查询链：`Post.search()` 先查询 Elasticsearch，取得帖子 ID 和总数，再按 ID 查询数据库并恢复搜索引擎返回顺序。〔F20:19-30〕
- 分页：分页大小使用 `POSTS_PER_PAGE`；结果页提供前后页链接。〔F19:171-178〕
- 回退：未配置 Elasticsearch 时返回空 ID 和总数 0，因此页面显示空结果；索引状态和搜索结果一致性未知。〔F21:19-28〕
---
# `docs/meta-model/part1-domain-model.md`
## `OBJ-USER` - 用户
`User` 是账户、登录身份、社交关系和 API 身份的统一实体，包含 `id`、`username`、`email`、`password_hash`、`about_me`、`last_seen`、`last_message_read_time`、`token`、`token_expiration`。〔F20:98-110〕
`username` 长度 64、唯一且有索引；`email` 长度 120、唯一且有索引；`about_me` 长度 140；密码只保存哈希；`last_seen` 新建时默认当前 UTC 时间。〔F20:99-108〕〔F60:21-31〕
用户通过 `followers` 与其他 `User` 建立双向可查询的关注关系，通过 `posts`、`messages_sent`、`messages_received`、`notifications` 和 `tasks` 关联其他对象。〔F20:113-129〕
## `OBJ-POST` - 帖子
`Post` 是用户发布的短文本内容，字段为 `id`、`body`、`timestamp`、`user_id`、`language`；正文长度 140，作者通过 `user_id` 外键关联 `User`。〔F20:287-297〕
`language` 长度 5，可为空；它来自发帖时的语言识别结果，用于判断是否展示翻译入口。〔F19:29-37〕〔F23:17-27〕
`Post` 实现 `SearchableMixin`，可在提交后写入或删除 Elasticsearch 文档，当前可搜索字段为 `body`。〔F20:19-60〕〔F21:4-17〕
## `OBJ-FOLLOWERS` - 关注关系
`followers` 是物理关联表，包含 `follower_id` 和 `followed_id` 两列，二者共同组成主键，并分别外键指向 `user.id`。〔F20:88-95〕〔F57:21-27〕
当前用户是 `follower_id`，被关注用户是 `followed_id`；关注流通过该关系反查作者并读取帖子。〔F20:166-179〕
## 页面表单对象
`LoginForm` 包含用户名、密码、记住登录和提交按钮；`RegistrationForm` 包含用户名、邮箱、密码、重复密码和提交按钮。〔F11:10-24〕
`EditProfileForm` 包含用户名、简介和提交按钮；`PostForm` 与 `MessageForm` 的文本长度均为 1–140；`SearchForm` 从请求查询参数读取 `q`，并显式关闭 CSRF 元数据。〔F18:11-18〕〔F18:33-47〕〔F18:50-53〕
---
# `docs/meta-model/part1-function-chain-index.md`
## 页面公共主链
已登录请求先经过 Flask-Login 的 `login_required` 保护；进入请求前，`before_request` 更新当前用户最近在线时间、创建搜索表单并设置当前语言环境。〔F19:16-23〕
页面操作通常由 Jinja 模板中的表单或链接触发，服务端路由读取表单或查询参数，调用 SQLAlchemy 模型关系，提交数据库后通过重定向、模板、flash 或 JSON 返回结果。〔F19:25-51〕〔F19:97-111〕
帖子新增、修改或删除后的 Elasticsearch 同步由 SQLAlchemy `before_commit` / `after_commit` 事件完成；本批源码未发现帖子修改和删除页面入口。〔F20:33-60〕
## 主数据访问矩阵
| 功能 | `user` | `post` | `followers` | 外部对象 |
|---|---|---|---|---|
| 登录 | R | - | - | Flask-Login 会话〔F12:20-25〕 |
| 注册 | C | - | - | 邮箱格式校验〔F12:43-49〕 |
- 密码重置：R/U | - | - | JWT、SMTP〔F10:6-14〕
| 发布帖子 | R | C | - | langdetect、Elasticsearch〔F19:29-39〕 |
| 首页关注流 | R | R | R | -〔F20:166-179〕 |
| 探索流 | - | R | - | -〔F19:56-66〕 |
| 用户主页 | R | R | R | Gravatar URL〔F19:73-86〕 |
| 编辑资料 | U | - | - | -〔F19:101-105〕 |
| 关注 | R | - | C | -〔F19:119-129〕 |
| 取消关注 | R | - | D | -〔F19:140-150〕 |
| 用户弹窗 | R | - | R | -〔F19:89-95〕 |
| 帖子翻译 | - | - | - | Microsoft Translator〔F43:14-21〕 |
| 帖子搜索 | - | R | - | Elasticsearch〔F20:19-30〕 |
## 端到端旅程：注册至首页发帖
匿名用户从登录页进入注册页，提交用户名、邮箱、密码和重复密码；校验通过后创建 `User`，提交成功并回到登录页。〔F24:7-11〕〔F12:39-52〕
用户使用新账户登录，系统读取 `User` 并校验密码，成功后建立登录会话并跳转首页。〔F12:18-30〕
用户在首页填写 1–140 字帖子，系统识别语言、创建 `Post`、提交事务，并在页面显示发布成功提示。〔F18:33-37〕〔F19:29-39〕
提交完成后，帖子被加入关注流数据源；若 Elasticsearch 已配置，commit 后同步建立帖子搜索文档，否则仅保留关系数据库结果。〔F20:33-60〕〔F21:4-11〕
## 端到端旅程：查看用户并关注
已登录用户打开 `/user/<username>`，系统按用户名读取目标用户及其帖子，页面显示资料、关系统计和操作按钮。〔F19:71-86〕
若目标不是当前用户且尚未关注，页面显示 Follow；提交后系统校验目标存在、禁止自关注，并在 `followers` 表创建关系。〔F19:114-133〕〔F41:19-32〕
关系提交后返回目标主页，按钮变为 Unfollow；该关系同时改变首页关注流的帖子范围。〔F19:127-133〕〔F20:166-179〕
## 静态缺口与未知
源码未提供前端独立 JavaScript 工程、运行日志、真实数据库、角色权限模型、租户模型、实际菜单配置、邮件送达结果、Microsoft Translator 响应、Elasticsearch 集群状态和 Gravatar 可访问性，因此这些内容不能从本快照确认。〔F3:41-44〕〔F43:14-21〕
源码未显示帖子编辑、帖子删除、用户删除或关注关系管理员维护入口；不能据此断定产品永远不具备这些能力，但在本快照中它们没有可确认的业务入口。〔F19:25-241〕
本批未执行脚本、未运行应用、未访问数据库、未连接外部服务，未形成自动校验 `PASS`；本交付仅代表该固定源码快照的静态可证范围。
# `docs/meta-model/part2-interface-index.md`
## API-001 `POST /api/tokens`：获取 API Token
已认证方式为 HTTP Basic Auth；用户名由 `verify_password` 查询 `User` 并校验密码哈希，成功后生成或复用 Token，提交数据库并返回 `{"token": token}`。Token 默认有效期约 3600 秒；若现有 Token 距过期超过 60 秒则复用。〔F5:7-25〕〔F7:6-11〕〔F20:259-267〕
失败时由 HTTP Basic Auth 错误处理返回统一 JSON 错误结构；实际状态码由认证组件传入，源码未给出运行时响应示例。〔F5:17-21〕〔F6:6-11〕
## API-002 `DELETE /api/tokens`：撤销 API Token
调用方必须通过 HTTP Token Auth；当前用户的 `token_expiration` 被设置为当前时间之前一秒，事务提交后返回 HTTP 204 空响应。〔F7:14-17〕〔F20:269-279〕
撤销只改变 Token 的过期时间，没有清空 `User.token` 字段；后续校验因过期时间早于当前时间而失败。〔F20:269-279〕
## API-003 `GET /api/users/<int:id>`：查询单个用户
调用方必须持有有效 API Token；系统按路径 ID 获取用户并调用 `to_dict()` 返回用户公开信息、统计数和相关链接。〔F8:10-14〕〔F20:231-250〕
响应默认不包含邮箱；`to_dict(include_email=False)` 只有显式传入真值时才加入邮箱，当前端点未传入该参数。〔F8:10-14〕〔F20:231-250〕
## API-004 `GET /api/users`：分页查询用户
调用方必须持有有效 API Token；`page` 默认值为 1，`per_page` 默认值为 10，最大值为 100。响应包含 `items`、分页元数据以及 self、next、prev 链接。〔F8:16-23〕〔F20:63-85〕
源码未指定用户列表排序条件，因此实际返回顺序依赖数据库查询计划或 ORM 默认行为。〔F8:16-23〕
## API-005 `GET /api/users/<int:id>/followers`：查询关注者
调用方必须持有有效 API Token；系统按目标用户 ID 查询其 `followers` 关系并分页返回用户集合，分页参数规则与用户列表一致。〔F8:25-33〕〔F20:113-122〕
该接口读取目标用户及 `followers` 关联关系，不改变用户或关系数据。〔F8:25-33〕〔F20:88-95〕
## API-006 `GET /api/users/<int:id>/following`：查询关注中用户
调用方必须持有有效 API Token；系统按目标用户 ID 查询其 `following` 关系并分页返回用户集合。〔F8:35-43〕〔F20:113-122〕
`following` 与 `followers` 使用同一张 `followers` 物理表，但两个关系方向的连接条件相反。〔F20:88-95〕〔F20:113-122〕
## API-007 `POST /api/users`：API 创建用户
该端点没有 `token_auth.login_required`，因此源码静态可见为无需 API Token 的公开创建入口。请求 JSON 必须包含 `username`、`email`、`password`；用户名和邮箱重复时返回 400 业务错误。〔F8:45-56〕
创建成功后调用 `User.from_dict(..., new_user=True)`，其中密码被转换为哈希，提交 `user` 表并返回用户数据、HTTP 201 和指向单用户接口的 `Location` 响应头。〔F8:56-62〕〔F20:252-257〕
创建成功后调用 `User.from_dict(..., new_user=True)`，其中密码被转换为哈希，提交 `user` 表并返回用户数据、HTTP 201 和指向单用户接口的 `Location` 响应头。请求体缺失或不可解析为 JSON 时没有专门校验分支，具体错误表现取决于 Flask 的异常处理。〔F8:45-62〕〔F20:252-257〕〔F16:12-22〕
## API-008 `PUT /api/users/<int:id>`：更新本人用户
调用方必须持有有效 Token，且 Token 对应用户的 ID 必须等于路径 ID，否则返回 403。系统允许更新 `username`、`email`、`about_me`，并在用户名或邮箱变化时检查唯一性。〔F8:64-80〕〔F20:252-258〕
更新成功后提交 `user` 表并返回更新后的公开用户数据；当前端点同样没有传入 `include_email=True`。〔F8:69-80〕〔F20:231-250〕
API 更新没有页面表单中的简介长度校验；`from_dict` 直接按字段赋值，数据库列长度约束和数据库方言行为成为剩余限制，源码未确认超长输入的实际结果。〔F8:79-80〕〔F20:252-258〕〔F60:21-31〕
## API-009 `POST /translate`：帖子文本翻译
已登录页面用户从浏览器发起 JSON POST，提交原文、源语言和目标语言；服务端调用 Microsoft Translator 并返回 `{"text": ...}`。〔F28:98-112〕〔F19:156-162〕
缺少 `MS_TRANSLATOR_KEY` 时返回本地化错误文本，外部响应非 200 时也返回错误文本；源码未显示请求超时、重试或异常捕获分支。〔F43:6-21〕
## API-010 `GET /notifications?since=<timestamp>`：增量通知
该端点要求页面登录身份，按当前用户和 `Notification.timestamp > since` 查询通知，按时间升序返回名称、解析后的数据和时间戳。〔F19:230-241〕
浏览器首次以 `since=0` 查询，之后每 10 秒轮询一次，并把最近收到的时间戳作为下一次查询的起点。〔F28:157-175〕
## API-011 `GET /user/<username>/popup`：用户弹窗片段
端点要求登录，按用户名查询用户并渲染 `user_popup.html`；该片段提供资料摘要和关注/取消关注表单。〔F19:89-95〕〔F42:1-27〕
浏览器只在弹窗第一次显示时请求该端点，并将 HTML 直接设置为 Popover 内容；网络失败时源码没有专门的用户可见错误处理。〔F28:114-142〕
---
# `docs/meta-model/part2-business-function-requirements.md`
## FUNC-MESSAGE-SEND - 发送私信
- 目标：已登录用户按用户名向另一用户发送 1–140 字私信。〔F18:50-53〕〔F19:181-196〕
- 入口：用户主页上的“发送私信”链接进入 `/send_message/<recipient>`。〔F41:34-36〕
- 前置条件：当前用户已登录，收件人用户名存在；消息正文不能为空且长度不得超过 140。〔F19:181-186〕〔F18:50-53〕
- 主流程：查询收件人，创建 `Message`，写入发送者、收件人、正文和时间；同时更新收件人的 `unread_message_count` 通知并提交事务。〔F19:184-193〕
- 结果：显示“消息已发送”提示并返回收件人用户主页。〔F19:187-196〕
- 影响：消息写入 `message`，通知写入 `notification`；通知更新采用同名记录先删后建，因此它表示当前未读数而非通知历史。〔F20:202-207〕
- 失败：收件人不存在时由 `first_or_404` 进入错误处理；表单无效时停留在发送页面并显示字段错误。〔F19:184-196〕
## FUNC-MESSAGE-INBOX - 查看私信
- 目标：查看当前用户收到的私信并清除当前未读消息状态。〔F19:199-216〕
- 入口：登录后的顶部导航“Messages”。〔F28:46-55〕
- 主流程：先将 `last_message_read_time` 更新为当前时间，再将 `unread_message_count` 通知设置为 0；随后按收件人和消息时间倒序分页查询。〔F19:199-215〕
- 结果：渲染 `messages.html`，展示消息列表和分页区域。〔F19:205-216〕
- 现状差异：模板循环变量命名为 `post`，但传入对象是 `Message`，并复用 `_post.html`。`Message` 具有 `author`、`id`、`body`、`timestamp` 等被片段使用的属性，但没有 `language` 属性；片段访问 `post.language`，因此消息页存在渲染异常风险。〔F38:4-21〕〔F23:1-30〕〔F20:303-319〕
- 分页现状：模板中的“新消息”和“旧消息”链接均为 `href="#"`，路由虽计算了前后页 URL，但模板未使用。〔F19:211-216〕〔F38:8-20〕
## FUNC-NOTIFICATION-POLL - 通知轮询与页面刷新
- 目标：将服务端保存的未读消息数和异步任务进度同步到当前页面。〔F19:230-241〕〔F28:144-175〕
- 触发：已登录页面在 DOM 加载完成后启动定时器，每 10 秒调用通知端点。〔F28:157-177〕
- 分支：`unread_message_count` 更新消息徽标；`task_progress` 按任务 ID更新任务进度文本；未知通知名称没有处理分支。〔F28:144-175〕
- 数据条件：通知查询使用时间戳增量，但同一名称的通知会覆盖旧记录，因此轮询读取的是当前保留记录，不是可靠的逐条事件队列。〔F19:230-241〕〔F20:202-207〕
- 失败与环境：请求失败、JSON 解析失败、页面元素不存在等情况未定义专门反馈；实际轮询是否成功未知。〔F28:157-177〕
## FUNC-POST-EXPORT-REQUEST - 发起帖子导出
- 目标：由用户发起本人帖子导出任务。〔F19:219-227〕
- 入口：本人用户主页上的“Export your posts”链接；已有未完成同名任务时不显示该链接。〔F41:14-18〕
- 规则：路由再次检查是否存在未完成的 `export_posts` 任务；存在时只显示进行中提示，否则调用 `launch_task` 入队并创建 `Task`。〔F19:219-227〕〔F20:209-224〕
- 结果：立即返回本人用户主页；异步任务的进度通过 `notification` 和页面轮询展示。〔F19:219-227〕〔F22:15-26〕
- 未知：源码没有下载响应；导出结果通过邮件附件交付，实际邮件送达不可由静态源码确认。〔F22:44-51〕
## FUNC-POST-EXPORT-WORKER - 后台生成并发送帖子归档
- 触发：RQ worker 从 `microblog-tasks` 队列执行 `app.tasks.export_posts`。〔F2:1〕〔F20:209-215〕
- 主流程：按用户 ID读取用户及其帖子，逐条生成包含正文和 ISO 时间的 JSON 数据，每处理一条更新进度。〔F22:28-43〕
- 反馈：进度写入 RQ Job 元数据，同时写入用户通知；进度达到 100 时把 `Task.complete` 设为真。〔F22:15-26〕
- 完成结果：通过管理员地址向用户邮箱同步发送邮件，邮件附带 `posts.json`，内容类型为 `application/json`。〔F22:44-51〕
- 异常：异常被记录为未处理异常日志，并将任务进度设置为 100；`finally` 还会再次设置完成状态，因此源码没有把失败任务保留为未完成或单独失败状态的实现。〔F22:52-55〕
- 性能现状：每处理一条帖子固定 `sleep(5)`；零帖子时循环体不会执行，因此源码中未出现该场景的除零路径。任务异常仍会进入异常记录和最终完成标记分支。〔F22:34-55〕
## FUNC-API-TOKEN-ISSUE / FUNC-API-TOKEN-REVOKE
Token 获取使用 Basic Auth，Token 撤销使用 Token Auth；二者共享 `User.token` 和 `User.token_expiration`，但与页面 Flask-Login 会话是不同身份渠道。〔F5:7-25〕〔F7:6-17〕
Token 获取成功后返回 Token；撤销只提前设置过期时间，后续校验查询用户并拒绝已过期 Token。〔F20:259-279〕
## FUNC-API-USER-MANAGEMENT - API 用户管理
该功能由多个独立端点组成：单用户查询、用户分页、关注者、关注中、用户创建和本人更新；查询端点要求 Token，创建端点不要求 Token，更新端点要求 Token 与路径 ID 一致。〔F8:10-80〕
API 返回的是结构化用户数据和分页链接；用户公开数据包含统计数及用户、关注者、关注中、头像链接，不默认返回邮箱。〔F20:231-250〕〔F20:63-85〕
创建和更新均直接提交 `User`；创建时密码被哈希，更新时 `from_dict` 不处理密码字段。〔F8:56-80〕〔F20:252-258〕
## FUNC-SEARCH-INDEX-MAINTAIN - 帖子搜索索引维护
`SearchableMixin` 在 SQLAlchemy 提交前记录新增、修改、删除对象，提交后对实现该 Mixin 的对象分别调用 Elasticsearch 的新增/更新或删除操作。〔F20:19-60〕
`SearchableMixin` 在 SQLAlchemy 提交前记录新增、修改、删除对象，提交后对实现该 Mixin 的对象分别调用 Elasticsearch 的新增/更新或删除操作。〔F20:19-60〕
---
# `docs/meta-model/part2-domain-and-data.md`
## OBJ-MESSAGE - 私信
`Message` 表示用户之间的短文本消息，字段为 `id`、`sender_id`、`recipient_id`、`body`、`timestamp`；发送者和收件人均通过外键指向 `user.id`，正文长度为 140。〔F20:303-319〕〔F59:21-35〕
发送者通过 `User.messages_sent` 关联消息，收件者通过 `User.messages_received` 关联消息；消息收件箱只读取 `recipient_id` 属于当前用户的记录。〔F20:123-126〕〔F19:205-208〕
## OBJ-NOTIFICATION - 通知
`Notification` 是面向用户轮询的当前状态通知，包含 `name`、`user_id`、浮点型 `timestamp` 和 JSON 字符串 `payload_json`。〔F20:324-335〕〔F61:21-35〕
`add_notification` 先删除当前用户同名通知，再插入新记录；因此 `unread_message_count` 和 `task_progress` 的持久化表现是按名称覆盖的状态槽位。〔F20:202-207〕
## OBJ-TASK - 异步任务
`Task` 记录 RQ 任务与用户的关系，字段包括字符串任务 ID、任务名、描述、用户 ID 和完成标志；实际进度从 Redis/RQ Job 的 `meta['progress']` 读取，数据库本身不保存独立百分比字段。〔F20:338-355〕
任务 ID同时作为 RQ Job ID和 `task.id` 主键；`get_rq_job()`通过当前应用 Redis连接查找任务，Redis 异常或任务不存在时返回空。〔F20:338-353〕
## TBL-message - `message`
| 字段 | 类型/约束 | 读写用途 |
|---|---|---|
| `id` | Integer，主键，非空 | 消息身份。〔F59:21-30〕 |
| `sender_id` | Integer，外键 `user.id`，非空，索引 | 发送者。〔F59:21-35〕 |
| `recipient_id` | Integer，外键 `user.id`，非空，索引 | 收件者及收件箱过滤。〔F59:21-35〕 |
| `body` | String(140)，非空 | 私信正文。〔F18:50-53〕〔F59:21-30〕 |
| `timestamp` | DateTime，非空，索引 | 消息排序和时间显示。〔F19:205-210〕〔F59:32-35〕 |
## TBL-notification - `notification`
| 字段 | 类型/约束 | 读写用途 |
|---|---|---|
| `id` | Integer，主键，非空 | 通知记录身份。〔F61:21-29〕 |
| `name` | String(128)，非空，索引 | 通知类型，如 `unread_message_count`、`task_progress`。〔F28:164-171〕〔F61:31-35〕 |
| `user_id` | Integer，外键 `user.id`，非空，索引 | 通知所属用户。〔F61:21-35〕 |
| `timestamp` | Float，非空，索引 | 增量轮询游标。〔F19:230-241〕〔F61:21-35〕 |
| `payload_json` | Text，非空 | JSON 序列化的数据负载。〔F20:202-207〕〔F61:21-29〕 |
## TBL-task - `task`
| 字段 | 类型/约束 | 读写用途 |
|---|---|---|
| `id` | String(36)，主键，非空 | RQ Job ID。〔F20:338-343〕〔F58:21-30〕 |
| `name` | String(128)，非空，索引 | 任务类型和防重复判断。〔F19:222-225〕〔F58:21-31〕 |
| `description` | String(128)，可空 | 页面展示的任务说明。〔F20:338-345〕〔F28:69-75〕 |
| `user_id` | Integer，外键 `user.id`，非空 | 任务所有者。〔F20:338-345〕〔F58:21-30〕 |
| `complete` | Boolean，非空，默认值来自 ORM | 任务完成状态。〔F20:338-345〕〔F58:21-30〕 |
`User.last_message_read_time` 是私信已读游标，迁移中以可空 DateTime 添加到 `user`；进入消息页时写入当前 UTC 时间，并据此计算未读消息。〔F59:37-38〕〔F19:199-204〕〔F20:195-200〕
---
# `docs/meta-model/part2-function-chain-index.md`
## FUNC-MESSAGE-SEND - 发送私信
需求面板：`part2-business-function-requirements.md#func-message-send`。入口是用户主页或用户对象对应的发送私信链接，经 `send_message(recipient)`读取 `User`，校验 `MessageForm`，创建 `Message`并更新收件人通知。〔F41:34-36〕〔F19:181-196〕
物理数据操作：`user` 为目标收件人查询；`message` 为核心创建；`notification` 为间接创建或替换。事务在路由中统一提交，成功后通过 flash 和重定向返回用户主页。〔F19:184-196〕〔F20:202-207〕
状态出口：消息成为收件人的可读消息，通知槽位保存最新未读数；邮件、MQ、独立消息推送和审计表在源码中未发现。〔F19:187-193〕
## FUNC-MESSAGE-INBOX - 查看私信
入口为顶部导航 `/messages`，路由先更新当前用户的 `last_message_read_time` 和通知槽位，再读取 `message` 中收件人为当前用户的记录并分页。〔F28:46-55〕〔F19:199-216〕
核心写入是 `user.last_message_read_time` 的更新及 `notification` 的清零；核心读取是 `message`，结果交给 `messages.html`。〔F19:199-216〕
实现状态为 `partial`：路由链路和数据读取明确，但消息模板访问不存在的 `language` 属性，存在渲染异常风险；分页链接也未接入路由计算出的 URL。〔F38:4-21〕〔F23:1-30〕〔F19:211-216〕
## FUNC-NOTIFICATION-POLL - 通知轮询
入口为页面脚本定时器，调用 `/notifications?since=...`；路由读取当前用户的 `notification`，返回 JSON，浏览器按通知名称分别更新消息徽标或任务进度。〔F28:157-175〕〔F19:230-241〕
该功能不直接写表；消息发送和异步任务是生产者，页面脚本是消费者。通知按名称覆盖导致旧通知可能不再被轮询读到。〔F19:187-193〕〔F22:20-26〕〔F20:202-207〕
## FUNC-POST-EXPORT-REQUEST / FUNC-POST-EXPORT-WORKER - 帖子异步导出
请求链为用户主页 → `export_posts` 路由 → `User.launch_task` → RQ 队列和 `Task` 表；同名未完成任务阻止重复入队。〔F19:219-227〕〔F20:209-224〕
执行链为 RQ worker → `app.tasks.export_posts` → 查询用户帖子 → 逐条组装 JSON → 写入任务进度和通知 → 同步发送带附件邮件。〔F2:1〕〔F22:28-51〕
核心关系库访问为读取 `user`、`post`，创建或更新 `task`，创建或替换 `notification`；Redis/RQ Job 元数据和 SMTP 邮件属于外部系统副作用。〔F20:338-355〕〔F22:15-26〕
闭环状态为 `partial`：源码可证明入队、执行逻辑和完成标记，但无法证明 worker 实际运行、Redis 可用、邮件送达或失败任务的业务可见状态。〔F3:41-44〕〔F22:44-55〕
## FUNC-API-USER-MANAGEMENT - API 用户管理
入口由六个独立路由组成，查询类接口使用 Token Auth，创建接口无需 Token，更新接口要求 Token 用户与路径 ID一致。〔F8:10-80〕
查询链路为认证 → `User`/关系查询 → `to_dict`或分页序列化 → JSON；创建和更新链路为 JSON → `from_dict` → `user`表提交 → JSON响应。〔F8:10-80〕〔F20:63-85〕〔F20:231-258〕
主要数据操作为 `user` 的 R/C/U，关注者和关注中接口额外读取 `followers`；源码未提供 API 删除用户、修改密码或管理关注关系的端点。〔F8:10-80〕
## FUNC-SEARCH-INDEX-MAINTAIN - 搜索索引维护
`Post` 的数据库提交触发 SQLAlchemy session 事件；新增和更新调用 `add_to_index`，删除调用 `remove_from_index`，索引名使用模型的 `__tablename__`，文档 ID使用模型 ID。〔F20:33-60〕〔F21:4-17〕
搜索读取 Elasticsearch 返回的 ID 和总数，再查询 `post` 表并按 Elasticsearch 返回顺序组装结果；未配置 Elasticsearch 时返回空结果。〔F20:19-30〕〔F21:19-28〕
---
# `docs/meta-model/part2-common-capabilities-and-flow.md`
## COMMON-AUTH-API-TOKEN - API 身份认证
该公共能力通过 Basic Auth 签发 Token、Token Auth 校验 Token，并将身份映射到 `User`；消费者是 API Token 和全部受保护用户 API。〔F5:7-25〕〔F8:10-43〕
Token 生命周期由 `User.token` 和 `User.token_expiration`控制，签发时长默认 3600 秒，撤销通过提前过期实现；源码未见刷新端点、Token 黑名单或重放保护。〔F20:259-279〕
## COMMON-NOTIFICATION - 用户通知状态
该能力通过 `User.add_notification`写入按名称覆盖的通知记录，并由 `/notifications`向页面提供增量 JSON；消费者包括私信发送、异步导出和基础模板轮询。〔F20:202-207〕〔F19:230-241〕〔F22:20-26〕
当前实现更接近“可轮询的当前状态”，不具备源码可证的可靠消息队列语义；持久化历史、推送渠道和失败重试均未知。〔F20:202-207〕
## COMMON-TASK-QUEUE - RQ 异步任务
应用以 Redis 连接创建名为 `microblog-tasks` 的 RQ 队列，用户导出任务通过队列异步执行，独立 worker 由 Procfile 或 Supervisor 启动。〔F3:41-44〕〔F2:1〕〔F49:1-8〕
源码可见任务进度存于 RQ Job 元数据，任务业务记录存于 `task`；没有源码可证的分布式锁、分片、死信、重试策略或人工补跑接口。〔F22:15-26〕〔F20:347-355〕
## COMMON-MAIL - 邮件发送
密码重置和帖子导出均调用统一邮件能力；普通发送默认启动线程异步发送，导出任务显式使用 `sync=True` 同步发送。〔F10:6-14〕〔F14:7-24〕〔F22:44-51〕
邮件服务器、端口、TLS和账号来自配置，发件人使用固定管理员地址；实际 SMTP 连接和送达结果未知。〔F47:15-20〕
## COMMON-SEARCH - Elasticsearch 帖子搜索
`SearchableMixin` 提供提交后索引维护，`Post.search` 提供按关键词分页查询；索引文档当前只采集 `body` 字段。〔F20:19-60〕〔F21:4-28〕
Elasticsearch URL 为空时应用对象设为 `None`，索引写入、删除和查询均静默回退；源码未显示错误通知、重建任务或一致性修复机制。〔F3:41-44〕〔F21:4-28〕
## 端到端旅程：私信到消息徽标
已登录用户从目标用户主页点击发送私信，填写 1–140 字正文并提交；系统创建 `Message`，重新计算收件人的未读消息数并覆盖其 `unread_message_count` 通知。〔F41:34-36〕〔F18:50-53〕〔F19:184-193〕
收件人的页面脚本每 10 秒请求通知接口；若返回该通知，浏览器更新顶部消息徽标。〔F28:157-175〕
收件人进入消息页后，系统写入当前时间作为已读游标并把通知数清零，再读取收到的消息；消息页的对象模板和分页链接存在源码可见的实现缺口。〔F19:199-216〕〔F38:4-21〕
## 端到端旅程：帖子导出
用户在本人主页发起导出，系统检查是否已有未完成任务；没有则将 RQ Job 入队并创建 `Task`，随后立即返回用户主页。〔F19:219-227〕〔F20:209-215〕
RQ worker 逐条读取用户帖子，生成 JSON，持续更新 RQ 进度、`Task.complete`和 `task_progress`通知；浏览器通过轮询显示进度。〔F22:15-43〕〔F28:157-175〕
任务完成后以邮件附件发送 `posts.json`；异常会写日志并被标记为进度 100，源码无法证明用户能区分成功完成与异常结束。〔F22:44-55〕
## 端到端旅程：API Token 到用户更新
API 客户端先以 Basic Auth 调用 Token 接口，系统校验 `User`密码并返回 Token；客户端随后携带 Token 调用用户查询或更新端点。〔F5:11-25〕〔F7:6-11〕
更新时系统要求 Token 用户 ID与路径 ID一致，检查用户名和邮箱唯一性后更新用户字段并返回公开用户 JSON；邮箱不会默认出现在响应中。〔F8:64-80〕〔F20:231-250〕
Token 被撤销后，其过期时间已早于当前时间，后续 Token Auth 校验失败；页面登录会话不随 API Token 撤销而被源码直接改变。〔F7:14-17〕〔F20:269-279〕
## 本批静态边界
源码可以证明路由、对象关系、事务提交、队列入队和外部调用代码路径；不能证明数据库当前数据、Redis/RQ worker运行、Elasticsearch索引内容、SMTP送达、页面实际渲染结果或外部 API响应。〔F3:35-44〕〔F22:28-55〕
本批未运行应用、脚本、数据库迁移或自动校验，因此不形成运行验证结论，也不将异步任务、外部服务和消息页面标记为完整运行闭环。
# `docs/meta-model/part3-technical-architecture.md`
## 系统边界与运行拓扑
系统是 Flask 应用，应用工厂统一初始化数据库、迁移、登录、邮件、时间、本地化、Elasticsearch、Redis 和 RQ，并注册 `errors`、`auth`、`main`、`cli`、`api` 五个蓝图。〔F3:31-60〕
Web 进程由 Gunicorn 加载 `microblog:app`；RQ Worker 消费 `microblog-tasks` 队列。Docker 容器对外暴露 5000 端口，传统部署中 Supervisor 分别守护 Web 和任务 Worker。〔F1:7-16〕〔F2:1〕〔F49:1-8〕〔F50:1-8〕
传统入口由 Nginx 接收 HTTP/HTTPS 请求，HTTP 重定向到 HTTPS，HTTPS 请求转发至本机 8000 端口的 Gunicorn；静态文件由 Nginx 直接读取。〔F48:1-36〕
应用层以 Flask 路由和蓝图承接页面、JSON API、错误处理及 CLI；业务状态主要由 SQLAlchemy 模型写入关系数据库，Elasticsearch 保存帖子搜索文档，Redis 保存 RQ 任务状态和队列数据。〔F3:35-44〕〔F20:19-60〕〔F20:338-355〕
源码未提供网关鉴权、租户隔离、角色权限、限流、熔断、分布式锁、死信队列或独立审计模块；这些能力在本快照中属于未知，不能按框架依赖推定已实现。〔F3:46-60〕〔F62:1-54〕
## 框架与组件能力
| ID | 组件能力 | 代码接口/调用点 | 消费者 |
|---|---|---|---|
| `TCAP-FLASK-APP` | 应用工厂、路由和请求处理 | `create_app`、Blueprint 注册 | 全部 Web 功能〔F3:31-60〕 |
| `TCAP-SQLALCHEMY` | ORM 查询、事务、分页和模型事件 | `db.session`、`db.paginate`、`db.event.listen` | 用户、帖子、关注、私信、通知、任务〔F19:25-241〕〔F20:19-60〕 |
| `TCAP-FLASK-MIGRATE` | Alembic 迁移执行 | `migrate.init_app`、`flask db upgrade` | 启动和部署〔F3:35-37〕〔F46:2-11〕 |
| `TCAP-FLASK-LOGIN` | 页面会话与登录保护 | `login_user`、`login_required`、`login_manager` | 页面认证及所有受保护页面〔F3:21-26〕〔F12:14-36〕 |
| `TCAP-HTTP-AUTH` | Basic Auth 和 Token Auth | `HTTPBasicAuth`、`HTTPTokenAuth` | API Token、用户 API〔F5:7-30〕 |
| `TCAP-RQ-QUEUE` | 异步入队、Job 元数据和 Worker 消费 | `rq.Queue`、`enqueue`、`get_current_job` | 帖子导出〔F3:41-44〕〔F20:209-215〕 |
| `TCAP-ELASTICSEARCH` | 帖子索引、删除和全文查询 | `index`、`delete`、`search` | 搜索和提交后索引维护〔F21:4-28〕 |
| `TCAP-MAIL` | 文本/HTML 邮件和附件发送 | `Mail`、`Message`、`mail.send` | 密码重置、帖子导出、错误告警〔F10:6-14〕〔F14:12-24〕〔F3:61-76〕 |
| `TCAP-BABEL` | 语言选择和翻译资源编译 | `locale_selector`、`flask translate` | 页面本地化和 CLI〔F3:40〕〔F13:8-40〕 |
| `TCAP-TRANSLATOR` | 外部文本翻译 | `requests.post` | 帖子翻译〔F43:6-21〕 |
| `TCAP-LANGDETECT` | 帖子语言识别 | `detect` | 发布帖子〔F19:29-37〕 |
| `TCAP-FLASK-WTF` | 表单校验和隐藏字段 | `FlaskForm`、`hidden_tag` | 页面登录、注册、发帖、关系操作〔F11:10-47〕〔F29:47-69〕 |
依赖文件同时声明 Flask、SQLAlchemy、Alembic、Flask 扩展、Elasticsearch、Redis、RQ、PyJWT、requests 和 langdetect 等版本；仅凭依赖声明不能证明每个包在运行环境中均可用，但源码中上述主要组件均有实际调用点。〔F62:1-54〕
# `docs/meta-model/part3-config-index.md`
## 配置键
| 配置 | 来源/默认值 | 控制行为 | 状态 |
|---|---|---|---|
| `SECRET_KEY` | 环境变量；否则固定 `you-will-never-guess` | JWT 重置令牌签名及 Flask 安全机制 | 已实现；默认值存在安全风险〔F47:8-10〕 |
| `DATABASE_URL` | 环境变量；否则 `sqlite:///app.db` | SQLAlchemy 数据库连接 | 已实现，实际数据库未知〔F47:11-13〕 |
| `SERVER_NAME` | 环境变量；无代码默认值 | Flask Server Name | 已实现，实际值未知〔F47:9-11〕 |
| `LOG_TO_STDOUT` | 环境变量 | 非空写标准输出，否则写轮转文件 | 已实现〔F47:14〕〔F3:78-95〕 |
| `MAIL_SERVER`、`MAIL_PORT` | 环境变量；端口默认 25 | SMTP 连接 | 已实现，实际 SMTP 可用性未知〔F47:15-18〕 |
| `MAIL_USE_TLS` | 环境变量是否存在即为真 | SMTP TLS | 已实现，值内容本身不参与判断〔F47:17〕 |
| `MAIL_USERNAME`、`MAIL_PASSWORD` | 环境变量 | SMTP 认证 | 已实现，敏感值未知〔F47:18-19〕 |
| `ADMINS` | 固定 `your-email@example.com` | 邮件发件人及错误通知收件人 | 已实现，非环境配置〔F47:20〕 |
| `LANGUAGES` | 固定 `['en', 'es']` | 请求语言匹配范围 | 已实现〔F47:21〕 |
| `MS_TRANSLATOR_KEY` | 环境变量 | Microsoft Translator 调用凭据 | 未配置时明确回退错误文本〔F47:22〕〔F43:7-12〕 |
| `ELASTICSEARCH_URL` | 环境变量；缺失为空 | 创建 Elasticsearch 客户端 | 缺失时搜索和索引静默为空/跳过〔F47:23〕〔F3:41-44〕 |
| `REDIS_URL` | 环境变量；默认 `redis://` | Redis 与 RQ 连接 | 已实现，实际可连接性未知〔F47:24〕 |
| `POSTS_PER_PAGE` | 固定 25 | 页面帖子分页大小 | 已实现〔F47:25〕 |
配置由 `.env` 文件和进程环境共同提供；源码只展示读取逻辑，没有环境文件内容、不同环境覆盖值或实际生效配置，因此环境差异均为未知。〔F47:1-6〕
## 部署与启动配置
Docker 构建阶段安装依赖、复制应用和迁移文件，并编译翻译资源；容器启动脚本循环执行数据库升级，失败后每 5 秒重试，成功后启动 Gunicorn。〔F1:1-16〕〔F46:2-11〕
Procfile 的 Web 命令先执行数据库升级和翻译编译，Worker 命令启动 RQ；Supervisor 配置则直接启动 Gunicorn 和 RQ Worker，传统部署是否已执行迁移取决于外部操作顺序。〔F2:1〕〔F49:1-8〕〔F50:1-8〕
应用非调试且非测试时配置日志：存在 `MAIL_SERVER` 时增加 SMTP 错误处理器；`LOG_TO_STDOUT` 非空写标准输出，否则写 `logs/microblog.log`，文件最多 10 个轮转备份。〔F3:61-95〕
# `docs/meta-model/part3-non-menu-function-index.md`
## 无菜单和生命周期功能
| 功能 ID | 触发入口 | 结果 | 结论 |
|---|---|---|---|
| `FUNC-APP-STARTUP` | `create_app()` | 初始化扩展、客户端、队列并注册蓝图 | 事实，无独立业务表〔F3:31-60〕 |
| `FUNC-DB-MIGRATION` | `flask db upgrade` | 将迁移脚本应用到目标数据库 | 事实；执行结果未知〔F1:12-16〕〔F46:2-11〕 |
| `FUNC-TRANSLATION-COMPILE` | Dockerfile、Procfile、CLI | 编译 `app/translations` | 事实；是否成功未知〔F1:12-14〕〔F13:36-40〕 |
| `FUNC-TRANSLATION-CLI-INIT` | `flask translate init <lang>` | 提取消息并初始化语言目录 | 事实〔F13:8-23〕 |
| `FUNC-TRANSLATION-CLI-UPDATE` | `flask translate update` | 更新全部语言消息 | 事实〔F13:26-33〕 |
| `FUNC-TRANSLATION-CLI-COMPILE` | `flask translate compile` | 编译全部语言文件 | 事实〔F13:36-40〕 |
| `FUNC-REQUEST-LAST-SEEN` | 每次应用请求 | 更新已登录用户 `last_seen` | 事实，属于请求前置副作用〔F19:16-23〕 |
| `FUNC-ERROR-HTML-404` | Flask 404 | 返回 HTML 404 页面或 JSON 错误 | 事实〔F16:7-16〕 |
| `FUNC-ERROR-HTML-500` | Flask 500 | 回滚会话并返回错误页面或 JSON | 事实〔F16:19-22〕 |
| `FUNC-SHELL-CONTEXT` | `flask shell` | 暴露模型、数据库和 SQLAlchemy 名称 | 事实，运维入口〔F51:9-12〕 |
CLI 翻译命令通过 `os.system` 调用 `pybabel`，失败时抛出 `RuntimeError`；命令执行环境、系统命令是否存在及生成文件是否成功均未在源码中验证。〔F13:14-40〕
`before_request` 不是用户单独可见的页面入口，但会在所有应用请求中为已登录用户更新 `last_seen`，并创建搜索表单、设置当前语言；它因此同时影响个人资料展示、搜索入口和用户活跃时间。〔F19:16-23〕
错误处理根据请求的 `Accept` MIME 在 HTML 和 JSON 之间选择；500 分支先执行数据库回滚，非调试和非测试环境还可能通过 SMTP 通知管理员。〔F16:7-22〕〔F3:61-76〕
# `docs/meta-model/part3-database-schema.md`
## `TBL-user` - `user`
| 字段 | 类型/约束 | 默认/用途 |
|---|---|---|
| `id` | Integer，主键，非空 | 用户稳定身份〔F60:21-27〕 |
| `username` | String(64)，唯一索引，非空 | 登录名、页面路径标识〔F20:99-101〕〔F60:21-31〕 |
| `email` | String(120)，唯一索引，非空 | 注册、重置邮件和导出邮件地址〔F20:102-104〕 |
| `password_hash` | String(256)，可空 | 密码哈希，不保存明文〔F20:104-105〕 |
| `about_me` | String(140)，可空 | 个人简介〔F20:105-106〕〔F54:21-25〕 |
| `last_seen` | DateTime，可空 | 默认当前 UTC 时间；请求中更新〔F20:106-108〕〔F19:16-20〕 |
| `last_message_read_time` | DateTime，可空 | 私信已读游标〔F20:108-109〕〔F59:37-38〕 |
| `token` | String(32)，唯一索引，可空 | API Token〔F20:109-110〕〔F56:21-24〕 |
| `token_expiration` | DateTime，可空 | API Token 失效时间〔F20:109-110〕〔F56:21-24〕 |
## `TBL-post` - `post`
| 字段 | 类型/约束 | 默认/用途 |
|---|---|---|
| `id` | Integer，主键，非空 | 帖子身份〔F55:21-27〕 |
| `body` | String(140)，非空 | 帖子正文〔F20:289-290〕 |
| `timestamp` | DateTime，索引，非空 | 默认当前 UTC 时间，列表倒序依据〔F20:291-292〕〔F55:21-31〕 |
| `user_id` | Integer，外键 `user.id`，索引，非空 | 帖子作者〔F20:293-294〕〔F55:25-31〕 |
| `language` | String(5)，可空 | 语言识别结果和翻译入口条件〔F20:295〕〔F53:19-23〕 |
## `TBL-followers` - `followers`
| 字段 | 类型/约束 | 用途 |
|---|---|---|
| `follower_id` | Integer，复合主键，外键 `user.id` | 发起关注的用户〔F20:88-95〕 |
| `followed_id` | Integer，复合主键，外键 `user.id` | 被关注的用户〔F20:88-95〕 |
## `TBL-message`、`TBL-notification`、`TBL-task`
`message` 包含 `id`、`sender_id`、`recipient_id`、`body`、`timestamp`；发送者和收件者均外键指向 `user.id`，正文长度为 140，发送者、收件者和时间字段有索引。〔F59:21-35〕
`notification` 包含 `id`、`name`、`user_id`、`timestamp`、`payload_json`；用户外键和名称、用户、时间字段索引共同支持按用户和时间轮询。〔F61:21-35〕
`task` 包含 `id`、`name`、`description`、`user_id`、`complete`；`id` 同时作为 RQ Job ID 和数据库主键，任务进度实际来自 Redis Job 元数据。〔F58:21-31〕〔F20:338-355〕
源码未发现独立视图、存储过程、触发器或关系数据库缓存表；Redis Job 数据和 Elasticsearch 索引属于外部数据对象，不应并入关系表清单。〔F20:19-60〕〔F20:347-355〕
# `docs/meta-model/part3-data-ownership-and-relations.md`
`user` 是用户、认证、资料、API Token、私信已读游标和任务归属的主写表；`post` 由发帖功能主写；`followers` 由关注和取消关注功能主写；`message` 由发送私信功能主写；`notification` 由私信和异步任务共同写入；`task` 由导出请求创建、Worker 更新完成状态。〔F19:35-39〕〔F19:127-150〕〔F19:187-193〕〔F20:209-215〕〔F22:15-26〕
`post.user_id`、`message.sender_id`、`message.recipient_id`、`notification.user_id` 和 `task.user_id` 均显式外键指向 `user.id`；`followers` 两列也分别外键指向 `user.id`。〔F55:21-27〕〔F57:21-27〕〔F58:21-30〕〔F59:21-30〕〔F61:21-29〕
| 功能 | 核心表操作 | 依赖/间接对象 |
|---|---|---|
| 发布帖子 | `post C` | `user R`、Elasticsearch 写入 |
| 首页/探索/主页 | `post R` | `user`、`followers R` |
| 关注/取消关注 | `followers C/D` | `user R` |
| 发送私信 | `message C` | `user R`、`notification C/U` |
| 查看私信 | `message R`、`user U` | `notification U` |
| 导出请求 | `task C` | `user R`、Redis/RQ |
| 导出 Worker | `task U`、`notification C/U` | `user R`、`post R`、SMTP |
| API 用户管理 | `user R/C/U` | `followers R` |
| 搜索 | `post R` | Elasticsearch R |
通知不是不可变事件表：`add_notification` 会先删除当前用户同名通知，再插入新记录，因此 `unread_message_count` 和 `task_progress` 是按名称覆盖的当前状态。〔F20:202-207〕
# `docs/meta-model/part3-consistency-report.md`
## 跨批整合结论
已有功能面板、实现链、接口索引和对象/数据模型已按统一 `FUNC-*` 关联；本批补充了应用启动、迁移、翻译 CLI、请求前置、错误处理、日志告警、Shell 上下文、部署和配置资产。〔F3:31-60〕〔F13:8-40〕〔F16:7-22〕
网页身份与 API Token 是两条不同身份链：页面使用 Flask-Login 会话，API 使用 Basic Auth 签发并由 Token Auth 校验的 `User.token`；撤销 API Token 只提前设置 Token 过期时间，不直接注销页面会话。〔F5:7-30〕〔F7:6-17〕〔F20:259-279〕
私信、通知和异步导出形成跨对象链：私信创建 `message` 并更新通知；Worker 更新 `task` 和任务通知；浏览器通过 `/notifications` 轮询并刷新消息徽标或任务进度。〔F19:181-241〕〔F22:15-26〕〔F28:157-175〕
## 已确认的实现缺口
消息页路由计算了前后页 URL，但模板分页链接固定为 `#`；同时消息对象复用帖子片段，片段访问 `language`，而 `Message` 模型未定义该属性，源码存在页面渲染异常风险。〔F19:205-216〕〔F38:4-21〕〔F23:1-30〕〔F20:303-319〕
帖子导出逐条更新进度；零帖子时循环不会执行，因此源码未显示除零问题。异常分支仍将任务进度设为 100，源码没有独立失败状态或用户可见失败反馈。〔F22:34-55〕
翻译请求未显示超时、重试或异常捕获；Elasticsearch 未配置时搜索、索引和删除均静默回退；实际外部服务响应、索引一致性和邮件送达均无法静态确认。〔F21:4-28〕〔F43:14-21〕〔F14:12-24〕
API 创建用户没有 Token 保护；API 更新虽要求 Token 与路径用户一致，但 `from_dict` 不复用页面简介长度校验，超长输入的实际数据库行为取决于数据库方言。〔F8:45-80〕〔F18:11-27〕〔F20:252-258〕
## 静态边界与交接
本快照可证明源码中的路由、模型、迁移定义、调用关系、配置读取和部署命令；不能证明实际数据库已迁移到最新版本、Worker 正在运行、Redis/Elasticsearch/SMTP 可用、外部翻译成功、页面实际渲染结果或邮件已送达。〔F1:12-16〕〔F3:41-44〕〔F22:28-55〕
未发现可确认的角色权限、租户、管理员后台、帖子编辑/删除、用户删除、关注关系管理、审计表、补偿入口或人工重跑入口；这些属于当前快照未提供的范围，不应作为已实现功能交付。〔F19:25-241〕〔F62:1-54〕
自动校验脚本、应用、数据库迁移、外部服务和部署环境均未运行；因此本批及跨批整合只能标记为静态覆盖结果，不能宣称 `PASS`、运行闭环或环境完成。〔F1:12-16〕〔F46:2-11〕
