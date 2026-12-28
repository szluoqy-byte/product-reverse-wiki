# `functional-inventory.md`
## 产品基线与本批范围
本快照是一个 Flask 微博客系统：应用装配 Web、认证、主页、CLI 和 API 蓝图；默认数据库可为 SQLite，也可由 `DATABASE_URL` 指定 PostgreSQL；API 统一挂载在 `/api` 下。F3:31-60；F47:8-13
本批覆盖账户注册、Web 登录/退出、密码重置、API Token、用户资源 API，以及 404/500 和 API 错误响应。页面、关注、发帖、私信等业务使用本批产出的 `User`、认证主体和 API Token，但其业务动作属于后续批次。F4:1-5；F9:1-5；F15:1-5
## FUNC-AUTH-LOGIN - Web 登录
- 状态：active；结论级别：事实
- 类型：business；交互方式：interactive；触发：`GET/POST /auth/login`
- 入口：`auth.login`
- 独立结果：建立 Flask-Login Web 会话并跳转至目标页面。
- 前置条件：用户未登录；已登录用户直接跳转首页。
- 输入：`username`、`password`、`remember_me`。
- 规则：用户名查找失败或密码校验失败时显示 `Invalid username or password` 并回到登录页；成功后按安全校验后的 `next` 跳转，否则跳转首页。
- 结果：成功建立登录态；失败保留在登录流程。
- 证据：F11:10-15；F12:14-30
## FUNC-AUTH-LOGOUT - Web 退出
- 状态：active；结论级别：事实
- 入口：`GET /auth/logout`
- 行为：调用 Flask-Login 的 `logout_user()`，随后跳转至首页。
- 结果：Web 登录态被清除；未见额外数据库写入。
- 证据：F12:33-36
## FUNC-AUTH-REGISTER - Web 注册账户
- 状态：active；结论级别：事实
- 入口：`GET/POST /auth/register`
- 输入：`username`、`email`、`password`、`password2`。
- 规则：用户名和邮箱必填，邮箱须通过 Email 校验，两个密码必须相同；用户名和邮箱分别查询 `user` 表，重复时在表单中返回错误。
- 结果：新建 `User`，密码通过 `set_password()` 转为哈希，提交事务后显示注册成功并跳转登录页。
- 已知限制：源码明确检查唯一性，但未显示数据库迁移中的 `password_hash` 非空约束；注册成功后的自动登录未实现。
- 证据：F11:17-37；F12:39-52；F60:21-30
## FUNC-AUTH-RESET-REQUEST - 请求密码重置
- 状态：active；结论级别：事实
- 入口：`GET/POST /auth/reset_password_request`
- 输入：邮箱。
- 规则：邮箱格式必须有效；邮箱对应用户时生成重置 JWT 并发送邮件；邮箱不存在时不发送邮件，但仍显示统一提示。
- 结果：统一提示用户检查邮箱并跳转登录页，避免从页面反馈直接区分邮箱是否存在。
- 环境依赖：实际邮件投递依赖 `MAIL_SERVER` 等邮件配置；本快照未证明邮件服务可用。
- 证据：F11:39-42；F12:55-70；F10:6-16；F47:15-20
## FUNC-AUTH-RESET-COMPLETE - 使用令牌重置密码
- 状态：active；结论级别：事实
- 入口：`GET/POST /auth/reset_password/<token>`
- 前置条件：用户未登录，且 Token 能由当前 `SECRET_KEY` 解码；Token 默认有效期为 600 秒。
- 规则：解码失败、过期或找不到用户时直接跳转首页；有效 Token 可提交新密码及重复密码，校验通过后覆盖 `password_hash` 并提交。
- 结果：密码重置成功后显示提示并跳转登录页；未见重置后自动登录。
- 证据：F11:44-47；F12:72-85；F20:181-193；F47:9-10
## FUNC-API-TOKEN-ISSUE - 获取 API Token
- 状态：active；结论级别：事实
- 入口：`POST /api/tokens`
- 认证：HTTP Basic Auth；用户名查询 `User`，密码使用哈希校验。
- 规则：用户已有且距离过期超过 60 秒的 Token 时复用；否则生成 16 字节随机值的十六进制字符串，设置默认有效期 3600 秒。
- 结果：提交数据库事务并返回 `{"token": token}`。
- 证据：F5:7-16；F7:6-11；F20:259-267
## FUNC-API-TOKEN-REVOKE - 撤销 API Token
- 状态：active；结论级别：事实
- 入口：`DELETE /api/tokens`
- 认证：HTTP Token Auth。
- 行为：将当前用户的 `token_expiration` 设为当前时间前一秒，提交事务。
- 结果：返回 HTTP 204 空响应；Token 值本身未被清空。
- 证据：F5:23-30；F7:14-17；F20:269-270
## FUNC-API-USER-READ - 查询单个用户
- 状态：active；结论级别：事实
- 入口：`GET /api/users/<int:id>`
- 认证：HTTP Token Auth。
- 行为：按整数 ID 获取用户；不存在时由 `get_or_404` 产生 404；成功返回 `User.to_dict()`。
- 结果：返回 ID、用户名、在线时间、简介、帖子/粉丝/关注计数和相关链接；默认不返回邮箱。
- 证据：F8:10-13；F20:231-250
## FUNC-API-USER-LIST - 分页查询用户
- 状态：active；结论级别：事实
- 入口：`GET /api/users`
- 认证：HTTP Token Auth。
- 输入：`page`，默认 1；`per_page`，默认 10，最大 100。
- 结果：返回 `items`、分页元数据 `_meta` 和 self/next/prev 链接 `_links`。
- 证据：F8:16-23；F20:63-85
## FUNC-API-FOLLOWERS - 查询用户粉丝
- 状态：active；结论级别：事实
- 入口：`GET /api/users/<int:id>/followers`
- 认证：HTTP Token Auth。
- 行为：先获取目标用户，再按 `page` 和 `per_page` 分页查询其 `followers` 关系。
- 结果：返回分页用户集合；每个用户使用 `to_dict()`。
- 证据：F8:25-33；F20:113-121
## FUNC-API-FOLLOWING - 查询用户关注对象
- 状态：active；结论级别：事实
- 入口：`GET /api/users/<int:id>/following`
- 认证：HTTP Token Auth。
- 行为：先获取目标用户，再按分页参数查询其 `following` 关系。
- 结果：返回分页用户集合。
- 证据：F8:35-43；F20:113-121
## FUNC-API-USER-CREATE - API 注册用户
- 状态：active；结论级别：事实
- 入口：`POST /api/users`
- 认证：源码未加 `token_auth.login_required`，属于无需 Token 的公开创建入口。
- 输入：JSON 中必须包含 `username`、`email`、`password`。
- 规则：用户名或邮箱已存在时返回 HTTP 400；通过后调用 `User.from_dict(..., new_user=True)`，写入用户并提交。
- 结果：返回用户字典、HTTP 201 和指向新用户的 `Location`。
- 证据：F8:45-61；F20:252-257
## FUNC-API-USER-UPDATE - API 修改本人资料
- 状态：active；结论级别：事实
- 入口：`PUT /api/users/<int:id>`
- 认证与身份约束：必须使用 Token；Token 对应用户的 ID 必须等于路径 ID，否则 HTTP 403。
- 输入：JSON 中支持 `username`、`email`、`about_me`；修改用户名或邮箱时分别检查唯一性。
- 结果：调用 `from_dict(..., new_user=False)` 后提交并返回用户字典。
- 未知：源码未提供统一 JSON Schema；空 JSON、未知字段及字段类型错误的完整运行反馈未由静态代码确定。
- 证据：F8:64-80；F20:252-258
## FUNC-API-ERROR - API 错误响应
- 状态：active；结论级别：事实
- 行为：API 错误响应使用 HTTP 状态码对应的英文名称作为 `error`；传入附加消息时增加 `message` 字段。
- 结果：API Blueprint 捕获 `HTTPException`；全局 404/500 根据客户端 Accept 头在 JSON 和 HTML 页面之间选择，500 先回滚数据库会话。
- 证据：F6:6-18；F16:7-24
## FUNC-CLI-TRANSLATE - 翻译资源 CLI
该 CLI 不属于账户业务，但在应用注册时挂载，且启动脚本会调用 `flask translate compile`。它提供 `init`、`update`、`compile` 三个命令，分别调用 Babel 命令提取、初始化、更新或编译翻译资源。F3:54-60；F13:8-40；F1:12-14；F2:1-2
# `business-function-requirements.md`
## FUNC-AUTH-LOGIN - Web 登录
- 业务目标：让已注册用户建立 Web 登录态。
- 角色：匿名用户。
- 入口：登录页 `/auth/login`；页面提供用户名、密码、“记住我”和登录按钮，并链接注册与密码重置。
- 主流程：填写凭据 → 服务端校验 → 建立登录态 → 跳转 `next` 或首页。
- 失败反馈：用户名或密码无效时显示提示并重新进入登录页；缺失字段由表单校验反馈。
- 权限与数据范围：登录前无业务数据访问；成功后的主体由 Flask-Login 当前用户提供。
- 证据：F24:5-15；F11:10-15；F12:18-30
## FUNC-AUTH-REGISTER - Web 注册账户
- 业务目标：创建可登录账户。
- 角色：匿名用户。
- 入口：登录页的注册链接进入 `/auth/register`。
- 主流程：填写用户名、邮箱、两次密码 → 校验格式和唯一性 → 保存哈希密码 → 跳转登录。
- 失败反馈：重复用户名、重复邮箱、邮箱格式错误或两次密码不一致时保留注册页并显示字段错误。
- 业务状态：账户创建后处于可登录状态；源码未发现待审核、冻结或激活状态字段。
- 证据：F24:7-7；F25:5-7；F11:17-37；F12:43-52
## FUNC-AUTH-RESET-REQUEST / FUNC-AUTH-RESET-COMPLETE - 密码恢复
- 业务目标：通过注册邮箱重设账户密码。
- 角色：匿名用户；外部邮件系统是依赖方。
- 主流程：输入邮箱 → 若用户存在则发送带 JWT 链接的邮件 → 打开链接 → 输入并确认新密码 → 保存新哈希。
- 备选流程：邮箱不存在仍显示相同的检查邮箱提示；Token 无效或过期时返回首页。
- 反馈：发送请求后显示“检查邮箱”；重置成功后显示密码已重置；邮件发送失败的页面反馈未在此流程中显式定义。
- 证据：F27:5-7；F26:5-7；F12:61-85；F33:5-15
## FUNC-API-TOKEN-ISSUE / FUNC-API-TOKEN-REVOKE - API 凭据管理
- 业务目标：为 API 客户端取得或撤销用户 Token。
- 角色：已知用户名和密码的客户端；撤销操作需要现有 Token。
- 主流程：Basic Auth 获取 Token → 客户端携带 Token 访问 API；撤销时 Token Auth 调用 DELETE。
- 结果：获取返回 Token JSON；撤销返回 204。
- 差异：Web 登录使用 Flask-Login 会话，API 使用 Basic/Token Auth；二者不是同一个凭据传输流程。
- 证据：F7:6-17；F5:7-30；F12:3-4
## FUNC-API-USER-CREATE - API 创建用户
- 业务目标：通过机器接口创建用户。
- 角色：未认证 API 客户端。
- 主流程：发送包含三个必需字段的 JSON → 检查用户名和邮箱重复 → 保存用户 → 返回 201 和资源位置。
- 失败反馈：缺字段、用户名重复或邮箱重复均返回 API JSON 400；缺字段错误文案为 `must include username, email and password fields`。
- 证据：F8:45-61；F6:6-15
## FUNC-API-USER-UPDATE - API 修改本人资料
- 业务目标：让 Token 持有者修改自己的公开资料。
- 角色：已认证用户。
- 主流程：路径 ID 与 Token 主体一致 → 校验变更字段唯一性 → 保存用户名、邮箱或简介。
- 禁止路径：尝试修改其他用户的路径资源返回 403；重复用户名或邮箱返回 400。
- 未知：字段为空、字段类型错误和未知字段的具体错误契约未由源码定义。
- 证据：F8:64-80；F20:252-258
# `interface-index.md`
## API-AUTH-TOKEN-POST - 获取 Token
- 类型：REST；方向：inbound
- 协议标识：`POST /api/tokens`
- 提供者：`api.get_token`
- 认证：HTTP Basic Auth；成功条件为用户名存在且密码哈希校验通过。
- 请求：Basic Auth 凭据；无 JSON 请求体。
- 响应：HTTP 200，`{"token": "<token>"}`。
- 数据操作：读取 `user`；新增或更新当前用户的 `token`、`token_expiration`。
- 证据：F5:11-16；F7:6-11；F20:259-267
## API-AUTH-TOKEN-DELETE - 撤销 Token
- 类型：REST；方向：inbound
- 协议标识：`DELETE /api/tokens`
- 提供者：`api.revoke_token`
- 认证：HTTP Token Auth。
- 请求：Token Auth 头。
- 响应：HTTP 204，空响应体。
- 数据操作：更新当前用户 `token_expiration`。
- 证据：F5:23-30；F7:14-17；F20:269-270
## API-USER-GET - 获取用户
- 类型：REST；方向：inbound
- 协议标识：`GET /api/users/<int:id>`
- 认证：HTTP Token Auth。
- 响应：用户字典；不存在返回 404。
- 数据操作：读取 `user` 及其帖子、关注关系的统计数据；默认不包含 `email`。
- 证据：F8:10-13；F20:231-250
## API-USER-LIST - 分页获取用户
- 类型：REST；方向：inbound
- 协议标识：`GET /api/users`
- 认证：HTTP Token Auth。
- 参数：`page` 默认 1；`per_page` 默认 10，限制为不超过 100。
- 响应：集合项、分页元数据和分页链接。
- 证据：F8:16-23；F20:63-85
## API-USER-FOLLOWERS - 获取粉丝
- 类型：REST；方向：inbound
- 协议标识：`GET /api/users/<int:id>/followers`
- 认证：HTTP Token Auth。
- 参数：`page`、`per_page`。
- 响应：目标用户的粉丝分页集合。
- 证据：F8:25-33
## API-USER-FOLLOWING - 获取关注对象
- 类型：REST；方向：inbound
- 协议标识：`GET /api/users/<int:id>/following`
- 认证：HTTP Token Auth。
- 参数：`page`、`per_page`。
- 响应：目标用户关注对象的分页集合。
- 证据：F8:35-43
## API-USER-POST - 创建用户
- 类型：REST；方向：inbound
- 协议标识：`POST /api/users`
- 认证：源码未声明认证装饰器。
- 请求：JSON 必须包含 `username`、`email`、`password`。
- 成功响应：HTTP 201，用户字典，`Location: /api/users/<id>`。
- 失败响应：HTTP 400；重复用户名或邮箱分别返回不同错误信息。
- 证据：F8:45-61
## API-USER-PUT - 修改本人用户资料
- 类型：REST；方向：inbound
- 协议标识：`PUT /api/users/<int:id>`
- 认证：HTTP Token Auth，且主体 ID 必须等于路径 ID。
- 请求：JSON 可含 `username`、`email`、`about_me`。
- 成功响应：HTTP 200，用户字典。
- 失败响应：其他主体为 403；用户名或邮箱重复为 400。
- 证据：F8:64-80
## API-ERROR - API 异常响应
- 类型：REST 错误处理器
- 错误格式：`{"error": "<HTTP status text>"}`，可选 `message`。
- API Blueprint 捕获 HTTP 异常；未发现为所有未捕获业务异常定义统一 JSON 处理路径。
- 证据：F6:6-18
# `domain-model.md`
## OBJ-USER - User
- 类别：实体、认证主体、API 资源。
- 身份：`id` 是主键；`username` 和 `email` 具有唯一索引。
- 凭据：`password_hash` 保存密码哈希；`token` 唯一索引；`token_expiration` 控制 API Token 有效期。
- 资料：`about_me` 最长 140；`last_seen` 记录最近访问时间。
- 关系：拥有帖子、关注对象、粉丝、发送消息、接收消息、通知和异步任务。
- 对外表示：`to_dict()`输出 id、username、last_seen、about_me、计数和链接；邮箱仅在 `include_email=True` 时输出。
- 证据：F20:98-129；F20:231-250
## OBJ-USER-API-DICT - 用户 API 返回对象
- 类别：DTO/字典对象。
- 字段：`id`、`username`、`last_seen`、`about_me`、`post_count`、`follower_count`、`following_count`、`_links`；可选 `email`。
- 分页集合外层增加 `items`、`_meta` 和 `_links`。
- 证据：F20:63-85；F20:231-250
## OBJ-AUTH-FORM - Web 认证表单
- 类别：表单 DTO。
- `LoginForm`：username、password、remember_me、submit。
- `RegistrationForm`：username、email、password、password2、submit。
- `ResetPasswordRequestForm`：email、submit。
- `ResetPasswordForm`：password、password2、submit。
- 证据：F11:10-47
## OBJ-PASSWORD-RESET-TOKEN - 密码重置 Token
- 类别：值对象/签名凭据。
- 内容至少包含 `reset_password` 用户 ID 和 `exp` 过期时间；使用 `SECRET_KEY` 和 HS256 编码。
- 有效期默认 600 秒；验证失败返回空结果。
- 证据：F20:181-193
## OBJ-API-TOKEN - API Token
- 类别：值对象/认证凭据。
- 生成值为 `secrets.token_hex(16)`，存入 `User.token`；默认有效期 3600 秒。
- 复用条件是剩余有效期超过 60 秒；撤销通过提前设置过期时间实现。
- 证据：F20:259-279
# `database-model.md`
## TBL-USER - user
- 对象类型：table
- 所有者：账户与认证域
- 业务用途：保存账户身份、凭据、公开资料和各类关系所有者。
- 主写功能：Web 注册、API 注册、资料修改、Token 获取/撤销、密码重置、请求访问时间更新。
- 主要读取功能：登录、Token 校验、用户 API、密码重置、关注关系、消息和通知。
- DDL/迁移证据：F20:98-111；F60:21-30；F54:21-26；F56:21-23；F59:37-39
## TBL-FOLLOWERS - followers
- 对象类型：table；复合主键：`follower_id`、`followed_id`
- 业务用途：保存用户之间的关注关系。
- 两个字段都外键指向 `user.id`。
- 本批用途：API 查询 followers/following；关注写入属于后续批次。
- 证据：F20:88-95；F57:21-26
# `database-schema.md`
## TBL-USER - user
| 物理字段 | 类型 | 可空 | 键/索引 | 业务含义 | 写入来源 | 证据 |
|---|---|---|---|---|---|---|
| `id` | Integer | 否 | PK | 用户稳定身份 | 数据库 | F60:21-26 |
| `username` | String(64) | 否 | 唯一索引 | 登录名及展示名 | 注册、资料修改 | F20:99-101；F60:22-30 |
| `email` | String(120) | 否 | 唯一索引 | 邮箱及密码恢复地址 | 注册、资料修改 | F20:102-103；F60:23-30 |
| `password_hash` | String(256) | 是 | unknown | 密码哈希 | 注册、密码重置 | F20:104；F60:24-25 |
| `about_me` | String(140) | 是 | unknown | 个人简介 | 资料修改 | F20:105；F54:21-24 |
| `last_seen` | DateTime | 是 | unknown | 最近访问时间 | 登录用户请求前置处理 | F20:106-108；F19:16-21 |
| `last_message_read_time` | DateTime | 是 | unknown | 消息已读时间游标 | 后续消息功能 | F20:108；F59:37-39 |
| `token` | String(32) | 是 | 唯一索引 | API Token | Token 获取 | F20:109-110；F56:21-23 |
| `token_expiration` | DateTime | 是 | unknown | API Token 过期时间 | Token 获取、撤销 | F20:111；F56:21-23 |
`password_hash`、资料字段和 Token 字段的数据库可空性来自迁移或模型定义；Token 校验路径直接对 `token_expiration` 调用 `replace()`，空值场景的运行行为仅凭本快照无法确认。F20:273-279
## TBL-FOLLOWERS - followers
| 物理字段 | 类型 | 可空 | 键/索引 | 业务含义 | 写入来源 | 证据 |
|---|---|---|---|---|---|---|
| `follower_id` | Integer | 否 | PK、FK → `user.id` | 发起关注的用户 | 后续关注功能 | F20:91-94；F57:21-26 |
| `followed_id` | Integer | 否 | PK、FK → `user.id` | 被关注的用户 | 后续关注功能 | F20:92-94；F57:22-26 |
# `common-capability-index.md`
## COMMON-AUTH - 身份认证与凭据
- `CAPI-WEB-SESSION`：使用 Flask-Login 建立、读取和销毁 Web 登录态；消费者为 Web 登录、退出及所有 `login_required` 页面。
- `CAPI-BASIC-AUTH`：以用户名和密码查询 `User` 并校验哈希，用于签发 API Token。
- `CAPI-TOKEN-AUTH`：按 Token 和有效期查询 `User`，用于保护 API 资源及撤销 Token。
- `CAPI-PASSWORD-HASH`：使用 Werkzeug 生成和校验密码哈希。
- `CAPI-PASSWORD-RESET`：使用 JWT 生成和验证短时密码重置链接。
- 证据：F3:21-27；F5:7-30；F12:21-25；F20:134-138；F20:181-193；F20:259-279
## COMMON-MAIL - 邮件发送
- `CAPI-ASYNC-MAIL`：默认通过线程发送邮件；`sync=True` 时在当前调用中发送。
- 消费功能：密码重置使用默认异步发送；本批之外的帖子导出使用同步发送并携带附件。
- 前置条件：`MAIL_SERVER` 等配置和可用邮件服务；本快照未证明外部邮件服务已部署。
- 证据：F10:6-16；F14:7-24；F3:61-76
## COMMON-ERROR - 错误反馈
- `CAPI-API-ERROR`：把 HTTP 状态转换成 JSON 错误对象。
- `CAPI-WEB-ERROR`：HTML 客户端收到 404/500 页面；JSON 偏好客户端收到 JSON。
- 500 处理会先执行 `db.session.rollback()`；非 debug、非 testing 且配置邮件服务器时，应用为 ERROR 日志增加 SMTP Handler。
- 证据：F6:6-18；F16:7-24；F3:61-95
# `flow-index.md`
## FLW-AUTH-WEB - Web 账户旅程
匿名用户从登录页进入：可直接登录，也可转向注册或密码重置。注册成功后不会自动建立会话，而是跳回登录页；登录成功后建立 Flask-Login 会话并进入安全校验后的目标地址或首页。F24:5-15；F25:5-7；F12:14-52
密码恢复旅程从重置请求页开始：系统按邮箱查找用户，存在时生成 600 秒 JWT 并异步发送邮件；页面无论邮箱是否存在都显示统一提示。用户通过邮件链接进入重置页，Token 无效时回首页，有效时提交新密码并回到登录页。F12:55-85；F20:181-193；F10:6-16
## FLW-AUTH-API - API 账户旅程
API 客户端先通过 Basic Auth 调用 `POST /api/tokens`，取得存入 `user` 表的 Token；之后携带 Token 访问用户资源、粉丝和关注对象接口。Token 剩余有效期不超过 60 秒时，下一次签发会生成新 Token。F5:11-25；F7:6-17；F20:259-279
API 注册是独立公开入口，不要求先取得 Token；创建成功返回资源位置。API 修改则要求 Token 主体 ID 与路径 ID 相同，因此当前源码允许用户修改本人资料，但不提供通过该端点修改其他用户资料的路径。F8:45-80
# `source-asset-inventory.md`
| 资产类型 | 来源 | 稳定 ID | 归属 | 状态 |
|---|---|---|---|---|
| Blueprint | `app/auth` | ENTRY-AUTH | 账户 | active |
| Web route | `auth.login` | FUNC-AUTH-LOGIN | 账户 | active |
| Web route | `auth.logout` | FUNC-AUTH-LOGOUT | 账户 | active |
| Web route | `auth.register` | FUNC-AUTH-REGISTER | 账户 | active |
| Web route | `auth.reset_password_request` | FUNC-AUTH-RESET-REQUEST | 账户 | active |
| Web route | `auth.reset_password` | FUNC-AUTH-RESET-COMPLETE | 账户 | active |
| API endpoint | `POST /api/tokens` | API-AUTH-TOKEN-POST | API 认证 | active |
| API endpoint | `DELETE /api/tokens` | API-AUTH-TOKEN-DELETE | API 认证 | active |
| API endpoint | `GET /api/users/<id>` | API-USER-GET | 用户 API | active |
| API endpoint | `GET /api/users` | API-USER-LIST | 用户 API | active |
| API endpoint | `GET /api/users/<id>/followers` | API-USER-FOLLOWERS | 用户 API | active |
| API endpoint | `GET /api/users/<id>/following` | API-USER-FOLLOWING | 用户 API | active |
| API endpoint | `POST /api/users` | API-USER-POST | 用户 API | active |
| API endpoint | `PUT /api/users/<id>` | API-USER-PUT | 用户 API | active |
| Model | `User` | OBJ-USER | 账户与用户 | active |
| Association table | `followers` | TBL-FOLLOWERS | 社交关系 | active |
| Table | `user` | TBL-USER | 账户与用户 | active |
| Error handler | `api.errors` / `errors.handlers` | API-ERROR | 公共错误 | active |
| CLI group | `translate` | FUNC-CLI-TRANSLATE | 平台工具 | active |
本批未提供运行时测试、OpenAPI 文件、完整数据库 DDL 或外部服务状态；因此 API 实际可达性、邮件投递、Token 空值异常表现及部署环境差异均保持未知（unknown），不作为已运行结论。F6:17-18；F10:6-16；F47:15-25
# `functional-inventory.md`
## FUNC-POST-CREATE - 发布帖子
- 状态：active；交互方式：interactive；触发：`POST /`、`POST /index`；结论级别：事实。
- 登录用户提交 `post` 字段，长度为 1—140；系统检测语言，创建 `Post`，写入正文、作者、语言和时间，并显示发布成功提示。F18:33-37；F19:25-40
- 入口页面还展示当前用户及其关注对象的帖子；分页大小由 `POSTS_PER_PAGE` 控制。F19:41-51；F47:25
## FUNC-FEED-HOME - 首页关注流
- 状态：active；入口：`GET /`、`GET /index`；前置：登录；结论级别：事实。
- 查询结果包含当前用户自己的帖子及其关注作者的帖子，按 `Post.timestamp` 倒序分页。F19:41-51；F20:166-179
- 页面显示发帖表单、帖子列表和新旧帖子分页链接；帖子正文可能附带翻译入口。F37:5-25；F23:14-27
## FUNC-FEED-EXPLORE - 探索全部帖子
- 状态：active；入口：`GET /explore`；前置：登录；结论级别：事实。
- 系统直接查询全部 `Post`，按时间倒序分页，复用 `index.html` 展示，但不传入发帖表单。F19:54-68；F37:5-11
## FUNC-PROFILE-VIEW - 查看用户主页
- 状态：active；入口：`GET /user/<username>`；前置：登录；结论级别：事实。
- 页面显示头像、用户名、简介、最近在线时间、粉丝数、关注数和该用户发布的帖子，并提供分页。F19:71-86；F41:4-56
- 查看本人主页时显示编辑资料和导出帖子入口；查看他人主页时显示关注/取消关注和发送私信入口。F41:14-36
## FUNC-PROFILE-POPUP - 悬浮查看用户摘要
- 状态：active；入口：浏览帖子中的用户链接后由浏览器请求 `/user/<username>/popup`；结论级别：事实。
- 前端在 hover/focus 后延迟加载摘要，并在同一页面中缓存已加载结果；摘要包含头像、用户名、简介、在线时间、关注统计及关注操作。F28:114-142；F42:1-26
## FUNC-PROFILE-EDIT - 修改本人资料
- 状态：active；入口：`GET/POST /edit_profile`；前置：登录；结论级别：事实。
- 用户可修改 `username` 和 `about_me`；用户名必填且不能与其他用户重复，简介最大 140 字符。F18:11-27
- 保存后更新 `user` 表并显示成功提示；GET 请求将当前值回填到表单。F19:97-111
## FUNC-SOCIAL-FOLLOW - 关注用户
- 状态：active；入口：`POST /follow/<username>`；前置：登录且 CSRF 表单有效；结论级别：事实。
- 目标用户不存在时回首页并提示；不能关注自己；其他情况向 `followers` 关系加入当前用户与目标用户的组合。F19:114-133；F20:144-154
## FUNC-SOCIAL-UNFOLLOW - 取消关注
- 状态：active；入口：`POST /unfollow/<username>`；前置：登录且 CSRF 表单有效；结论级别：事实。
- 目标不存在或目标为自己时分别给出提示；目标存在时调用 `unfollow()`，只有关系已存在才执行删除。F19:135-153；F20:144-150
## FUNC-SEARCH-POST - 搜索帖子
- 状态：active；入口：`GET /search?q=...`；前置：登录；环境依赖：Elasticsearch；结论级别：事实。
- 查询词来自 `SearchForm.q`，搜索结果由 Elasticsearch 返回帖子 ID，再按 ID 顺序从数据库读取 `Post`。F18:39-47；F19:165-178；F21:19-28
- Elasticsearch 未配置时返回空 ID 集合和总数 0；页面显示空的搜索结果，而非数据库兜底搜索。F21:19-28
## FUNC-POST-TRANSLATE - 翻译帖子文本
- 状态：active；入口：`POST /translate`；前置：登录；外部依赖：Microsoft Translator；结论级别：事实。
- 请求 JSON 需提供 `text`、`source_language`、`dest_language`；服务端把结果返回为 `{"text": ...}`。F19:156-162
- 未配置 `MS_TRANSLATOR_KEY` 或外部响应状态不是 200 时返回错误文本；网络请求异常未见捕获处理，可能直接中断请求。外部服务地址和区域固定为 Microsoft Translator 与 `westus`。F43:6-21
## FUNC-MESSAGE-SEND - 发送私信
- 状态：active；入口：`GET/POST /send_message/<recipient>`；前置：登录；结论级别：事实。
- 收件人由用户名解析，正文长度为 1—140；保存 `Message` 后覆盖收件人的 `unread_message_count` 通知，并返回收件人主页。F18:50-54；F19:181-196
- 收件人不存在时由 `first_or_404` 产生 404；成功时显示消息已发送提示。F19:181-196
## FUNC-MESSAGE-LIST - 查看收件箱
- 状态：active；入口：`GET /messages`；前置：登录；结论级别：事实。
- 进入页面即把当前时间写入 `last_message_read_time`，并将未读消息通知值设为 0；随后按接收人和时间倒序分页读取消息。F19:199-216
- 页面使用 `_post.html` 展示消息；`messages.html` 的循环变量也是 `post`，而 `Message` 提供 `author`、`body`、`timestamp`，因此静态代码可见字段能够对应该模板。其分页链接实际写为 `#`，未使用服务端生成的 `prev_url`、`next_url`，消息翻页入口现状不完整。F38:4-20；F23:4-18；F19:205-216；F20:303-319
## FUNC-NOTIFICATION-POLL - 前端通知轮询
- 状态：active；入口：浏览器定时请求 `/notifications?since=...`；交互方式：hybrid；结论级别：事实。
- 浏览器每 10 秒拉取通知，按 `name` 处理 `unread_message_count` 和 `task_progress`，并用返回的时间戳推进游标。F28:157-177
- 服务端只返回当前登录用户、时间戳大于 `since` 的通知；结果包含名称、解码后的数据和时间戳。F19:230-241
## FUNC-POST-EXPORT - 异步导出本人帖子
- 状态：active；入口：`GET /export_posts`；前置：登录；触发类型：hybrid；结论级别：事实。
- 若当前用户已有同名未完成任务，则只显示进行中提示；否则创建 RQ 任务并写入 `Task` 记录。F19:219-227；F20:209-224
- Worker 逐条读取用户帖子，生成 JSON 内容，更新任务进度，完成后同步发送带 `posts.json` 附件的邮件。F22:28-55
- 进度通过 `Notification` 写入并由浏览器轮询显示；异常被记录后任务仍设置为 100%，源码未提供失败状态字段。F22:15-26；F22:52-55
# `business-function-requirements.md`
## FUNC-POST-CREATE - 发布帖子
- 业务目标：让登录用户发布不超过 140 字符的短文本。
- 主流程：填写正文 → 校验 → 检测语言 → 保存帖子 → 返回首页并显示成功提示。F18:33-37；F19:25-40
- 状态变化：新增 `Post`；语言检测失败时语言保存为空字符串，帖子仍继续保存。F19:30-36
- 失败反馈：正文为空或超过 140 字符时由表单校验反馈；语言检测异常不阻断发布。F18:33-37
- 下游影响：新帖子会在提交后被同步加入 Elasticsearch 索引，前提是配置了 Elasticsearch。F20:33-50；F21:4-10
## FUNC-FEED-HOME / FUNC-FEED-EXPLORE - 帖子浏览
- 业务目标：分别浏览个性化关注流和全站公开帖子。
- 差异：首页只包含本人及关注对象的帖子；探索页查询全部帖子；两者均按时间倒序分页。F19:41-68；F20:166-179
- 入口可见性：首页和探索页均出现在登录后的导航栏；帖子中的用户名还可进入用户主页或悬浮摘要。F28:18-38；F23:4-12
- 依赖：帖子展示依赖 `Post` 的作者关系、时间和正文；语言不同于当前 locale 时显示翻译链接。F23:14-27
## FUNC-PROFILE-VIEW / FUNC-PROFILE-EDIT - 个人资料
- 业务目标：查看用户公开资料，并允许用户修改自己的用户名和简介。
- 资料查看不区分本人或他人，但动作区分：本人看到编辑和导出，他人看到关注操作和私信入口。F41:14-36
- 修改资料只允许当前会话主体修改当前资料；用户名保持唯一，简介最长 140 字符。F18:11-27；F19:97-111
- 关注关系会影响首页关注流，故资料页上的关注操作不仅改变关系，也改变后续首页查询范围。F20:144-179
## FUNC-SOCIAL-FOLLOW / FUNC-SOCIAL-UNFOLLOW - 管理关注关系
- 业务目标：建立或解除当前用户与其他用户之间的关注关系。
- 前置条件：用户已登录，且请求通过 `EmptyForm` 的 CSRF 校验；目标用户必须存在且不能是当前用户。F19:114-153
- 结果：关系写入或删除 `followers`；后续首页、粉丝统计、关注统计和 API 粉丝/关注查询都会读取该关系。F20:88-95；F20:156-179；F8:25-43
- 未发现关注通知、审批、双向确认或关系历史记录。F19:127-149；F20:88-95
## FUNC-SEARCH-POST / FUNC-POST-TRANSLATE - 帖子辅助能力
- 搜索目标：按文本从帖子索引中定位帖子，并保留搜索引擎返回的相关顺序。F20:19-30；F21:19-28
- 搜索未配置 Elasticsearch 时静态可见的结果是空集合；是否存在外部索引、索引同步成功与否依赖环境，源码未证明。F21:4-28
- 翻译目标：将当前展示的帖子正文从其记录语言翻译到当前 locale；翻译链接只在两者不同且帖子语言非空时显示。F23:17-27
- 翻译失败只返回错误文本，前端仍把返回内容写入目标元素；未见重试或本地回退。F28:98-112；F43:14-21
## FUNC-MESSAGE-SEND / FUNC-MESSAGE-LIST - 私信
- 业务目标：向指定用户发送并查看私信。
- 主流程：从用户主页选择发送私信 → 输入 1—140 字符 → 写入 `Message` → 更新收件人未读计数。F40:4-7；F18:50-54；F19:181-196
- 查看收件箱会推进已读时间并清零通知计数；未读数量按消息时间晚于该游标计算。F19:199-204；F20:195-207
- 收件箱复用 `_post.html`，但模板所需的 `author`、`body`、`timestamp` 均可由 `Message` 提供；可静态确认模板字段映射基本成立。消息页的上一页、下一页链接固定为 `#`，因此分页交互未接到后端分页 URL。F38:4-20；F23:4-18；F20:303-319
## FUNC-NOTIFICATION-POLL / FUNC-POST-EXPORT - 异步任务与反馈
- 导出由用户主动进入个人主页后触发，但实际处理由 RQ worker 异步执行；页面只展示当前未完成任务及进度。F41:14-18；F19:219-227；F2:1-2
- 任务进度通过 Redis/RQ 元数据和数据库 `Notification` 双重传递，浏览器每 10 秒读取通知并更新对应 DOM。F22:15-26；F28:144-175
- 任务异常没有单独失败状态、错误通知或补偿入口；worker 记录异常并最终把进度置为 100%，该行为的用户可见含义存在歧义。F22:52-55
# `function-chain-index.md`
## FUNC-POST-CREATE - 发布帖子
- 需求链接：`business-function-requirements.md#func-post-create`；状态：closed；证据级别：事实。
- 主链：`index.html` 的 `PostForm` → `main.index` → `langdetect.detect` → `Post(body, author, language)` → `db.session.commit()` → `post` 表。F37:5-11；F18:33-37；F19:25-40；F20:287-297
- 间接链：提交事件触发 `SearchableMixin.after_commit`，调用 `add_to_index('post', obj)`；Elasticsearch 未配置时不产生索引写入。F20:33-50；F21:4-10
- 结果：新增帖子、Flash 成功提示、首页重定向；语言检测异常仅使 `language=''`。F19:30-40
## FUNC-FEED-HOME - 首页关注流
- 需求链接：`business-function-requirements.md#func-feed-home`；状态：closed；证据级别：事实。
- 主链：`GET /` → `main.index` → `current_user.following_posts()` → `Post` 联结 `User` 与 `followers` → 分页读取 `post` → `index.html`。F19:25-51；F20:166-179
- 核心读取表：`post`；依赖读取表：`user`、`followers`；无直接写入，但 `before_request` 会更新当前用户 `last_seen`。F19:16-21；F20:98-119
## FUNC-FEED-EXPLORE - 探索全部帖子
- 需求链接：`business-function-requirements.md#func-feed-explore`；状态：closed；证据级别：事实。
- 主链：`GET /explore` → `sa.select(Post).order_by(Post.timestamp.desc())` → 分页 → `index.html`；读取 `post`，页面不提供 `PostForm`。F19:54-68；F37:5-11
## FUNC-PROFILE-VIEW / FUNC-PROFILE-POPUP - 用户资料
- 主链：用户链接 → `/user/<username>` 或 `/user/<username>/popup` → `User` 查询 → `user.html`/`user_popup.html`；读取 `user`、该用户的 `post`，并读取 `followers` 统计。F19:71-95；F41:4-56；F42:1-26
- 悬浮摘要由浏览器异步请求并缓存，关注按钮仍提交到独立 follow/unfollow 入口。F28:114-142；F42:10-26
## FUNC-PROFILE-EDIT - 修改资料
- 主链：`edit_profile.html` → `EditProfileForm` → `main.edit_profile` → 设置 `current_user.username/about_me` → 提交事务 → `user` 表。F18:11-27；F19:97-111
- 状态：closed；唯一性校验只针对用户名；`about_me` 的最大长度由 WTForms 校验，数据库字段也为 140。F18:21-27；F20:104-105
## FUNC-SOCIAL-FOLLOW / FUNC-SOCIAL-UNFOLLOW - 关注关系
- 主链：用户主页或悬浮摘要中的表单 → `POST /follow/<username>` 或 `/unfollow/<username>` → 查询目标 `User` → `User.follow/unfollow` → `followers` 表 → 提交事务。F41:19-32；F42:10-26；F19:114-153
- 读取关系影响 `following_posts()`、粉丝数、关注数和 API 分页查询；未见其他跨服务副作用。F20:144-179；F8:25-43
## FUNC-SEARCH-POST - 搜索帖子
- 主链：导航搜索框 → `GET /search?q=` → `SearchForm` → `Post.search` → `query_index('post',...)` → Elasticsearch 返回 ID → 数据库按 ID 顺序读取 `post` → `search.html`。F28:32-37；F19:165-178；F20:19-30；F21:19-28
- 状态：partial；索引服务和实际索引内容依赖环境，源码未提供重建或数据库回退路径。F21:4-28
## FUNC-POST-TRANSLATE - 翻译帖子文本
- 主链：帖子中的 Translate 链接 → JavaScript `translate()` → `POST /translate` → `translate()` → Microsoft Translator → JSON `text` → 页面目标元素。F23:17-27；F28:98-112；F43:6-21
- 状态：partial；外部服务可用性、密钥有效性和网络结果未知；配置缺失及非 200 有明确文本回退。F43:6-21
## FUNC-MESSAGE-SEND / FUNC-MESSAGE-LIST - 私信
- 发送链：用户主页 → `send_message.html` → `MessageForm` → `main.send_message` → `Message` + `User.add_notification` → `message`、`notification` → 收件人主页。F18:50-54；F19:181-196；F20:303-335
- 查看链：`GET /messages` → 更新 `user.last_message_read_time` 和通知 → 查询 `messages_received` → `messages.html`。F19:199-216；F20:123-128
- 状态：partial；消息列表查询和对象字段映射可由源码闭环，但模板分页链接固定为 `#`，导致上一页、下一页未使用 `messages()` 生成的分页地址。未运行验证实际页面渲染。F38:4-20；F19:199-216
## FUNC-NOTIFICATION-POLL - 通知轮询
- 主链：页面初始化 → 每 10 秒请求 `main.notifications` → 查询当前用户 `notification` → 解码 `payload_json` → 前端按名称更新消息计数或任务进度。F28:157-177；F19:230-241；F20:324-335
- 状态：closed；轮询没有持久化游标，游标只保存在当前页面 JavaScript 变量 `since` 中。F28:159-175
## FUNC-POST-EXPORT - 异步导出
- 主链：用户主页 → `main.export_posts` → `User.launch_task` → Redis/RQ `app.tasks.export_posts` → `Task` → worker 读取用户 `post` → 生成 JSON → SMTP 邮件附件。F41:14-18；F19:219-227；F20:209-215；F22:28-51
- 进度链：worker 更新 RQ job metadata、`Task.complete` 和 `Notification(task_progress)`；浏览器轮询后更新任务 DOM。F22:15-26；F28:144-175
- 状态：partial；源码未证明 worker、Redis、邮件服务器实际运行，且异常最终仍设置为 100%。F22:52-55；F47:15-25
# `interface-index.md`
## API-MAIN-TRANSLATE
- 类型：REST；方向：inbound；协议标识：`POST /translate`；消费者功能：`FUNC-POST-TRANSLATE`。
- 请求：JSON `text`、`source_language`、`dest_language`；响应：JSON `{"text": ...}`；认证：路由要求登录。F19:156-162
- 下游：Microsoft Translator `POST https://api.cognitive.microsofttranslator.com/translate?api-version=3.0...`；密钥缺失或响应非 200 时返回错误文本。F43:6-21
## API-MAIN-NOTIFICATIONS
- 类型：REST；方向：inbound；协议标识：`GET /notifications?since=<float>`；消费者功能：`FUNC-NOTIFICATION-POLL`。
- 认证：路由要求登录；查询当前用户 `Notification.timestamp > since` 的记录，返回 `name`、解析后的 `data` 和 `timestamp`。F19:230-241
- 调用方：`base.html` 中的浏览器定时器；调用周期为 10 秒，当前源码未见服务端推送或长连接。F28:157-177
## API-MAIN-EXPORT
- 类型：REST；方向：inbound；协议标识：`GET /export_posts`；消费者功能：`FUNC-POST-EXPORT`。
- 认证：登录；无请求体；已有同名未完成任务时不重复入队，否则入队 `app.tasks.export_posts` 并保存 `Task`。F19:219-227；F20:209-215
## JOB-EXPORT-POSTS
- 类型：RQ Job；方向：internal；任务标识：`app.tasks.export_posts`；消费者功能：`FUNC-POST-EXPORT`。
- 输入：`user_id`；读取该用户全部帖子并按时间升序生成 JSON；输出为同步邮件附件，不返回 HTTP 响应。F22:28-51
- 失败语义：捕获所有异常、记录日志、设置进度 100%；未见重试、死信、失败状态或人工补跑接口。F22:52-55
# `domain-model.md`
## OBJ-POST - Post
- 类别：实体、可搜索实体；身份：`id`；核心字段：`body`、`timestamp`、`user_id`、`language`。F20:287-297
- 业务用途：保存用户帖子；`body` 最大 140，`timestamp` 默认当前 UTC 时间，`language` 最长 5 字符且可空。F20:287-295；F55:21-32
- 外部表示：帖子模板显示作者、发布时间、正文；语言与当前 locale 不同且非空时显示翻译入口。F23:4-27
## OBJ-MESSAGE - Message
- 类别：实体；身份：`id`；字段：`sender_id`、`recipient_id`、`body`、`timestamp`。F20:303-319
- 业务用途：保存用户间私信；发送者关系名为 `author`，接收者关系挂载到 `messages_received`。F20:123-128；F20:303-319
- 约束：发送者、接收者均外键指向 `user.id`；正文最大 140，时间默认当前 UTC。F20:303-311；F59:21-38
## OBJ-NOTIFICATION - Notification
- 类别：实体、轮询传输来源；字段：`id`、`name`、`user_id`、`timestamp`、`payload_json`。F20:324-335
- `payload_json` 以 JSON 字符串存储，读取时通过 `json.loads` 转为数据；同一用户同名通知在新增前会被删除。F20:202-207；F20:334-335
## OBJ-TASK - Task
- 类别：实体、异步任务记录；身份：RQ job ID；字段：`name`、`description`、`user_id`、`complete`。F20:338-355
- `complete` 默认 false；任务进度实际从 Redis/RQ job metadata 读取，找不到 RQ job 时返回 100。F20:338-355
# `database-model.md`
## TBL-POST - post
- 对象类型：table；所有者：内容域；主写功能：`FUNC-POST-CREATE`；读取功能：首页、探索、用户主页、搜索、导出。F20:287-297；F19:25-86；F22:34-40
- `Post` 的新增、修改、删除会由 `SearchableMixin` 分别触发索引新增或删除；该索引是 Elasticsearch 中名为 `post` 的外部数据对象。F20:33-60；F21:4-16
## TBL-MESSAGE - message
- 对象类型：table；所有者：私信功能；主写功能：`FUNC-MESSAGE-SEND`；读取功能：`FUNC-MESSAGE-LIST`。F19:181-216；F20:303-319
- 通过 `sender_id`、`recipient_id` 分别关联发送者和收件人；两列均有索引，`timestamp` 也有索引。F59:21-38
## TBL-NOTIFICATION - notification
- 对象类型：table；所有者：通知公共能力；主写功能：私信发送、异步任务进度；读取功能：消息计数和任务进度轮询。F19:187-192；F22:20-26；F61:21-35
- `name`、`timestamp`、`user_id` 均有索引；载荷存放于 `payload_json`。F20:324-335；F61:21-35
## TBL-TASK - task
- 对象类型：table；所有者：异步任务能力；主写功能：导出任务；读取功能：页面进度和重复任务检查。F19:219-227；F20:209-224
- 主键是 RQ job ID 字符串；`name` 有索引；`complete` 为布尔完成标记。F58:21-30；F20:338-345
# `database-schema.md`
## TBL-POST - post
| 物理字段 | 类型 | 可空 | 键/索引 | 业务含义 | 写入来源 | 读取用途 | 证据 |
|---|---|---|---|---|---|---|---|
| `id` | Integer | 否 | PK | 帖子身份 | 数据库 | 所有帖子读取 | F20:289；F55:21-27 |
| `body` | String(140) | 否 | unknown | 帖子正文 | 发布帖子 | 展示、搜索、导出 | F20:290；F18:33-37 |
| `timestamp` | DateTime | 否 | 索引 | 发布时间 | 模型默认值 | 排序、分页、导出 | F20:291-292；F55:23-31 |
| `user_id` | Integer | 否 | FK → `user.id`、索引 | 作者身份 | 发布帖子 | 作者及关注流 | F20:293-297；F55:24-31 |
| `language` | String(5) | 是 | unknown | 检测出的语言 | `langdetect` | 翻译入口判断 | F20:295；F53:19-23；F23:17-27 |
## TBL-MESSAGE - message
| 物理字段 | 类型 | 可空 | 键/索引 | 业务含义 | 写入来源 | 读取用途 | 证据 |
|---|---|---|---|---|---|---|---|
| `id` | Integer | 否 | PK | 私信身份 | 数据库 | 收件箱 | F20:304；F59:21-29 |
| `sender_id` | Integer | 否 | FK、索引 | 发送者 | `Message(author=...)` | 发送者关系 | F20:305；F59:22-35 |
| `recipient_id` | Integer | 否 | FK、索引 | 接收者 | `Message(recipient=...)` | 收件人过滤 | F20:306；F59:23-35 |
| `body` | String(140) | 否 | unknown | 私信正文 | `MessageForm` | 收件箱展示 | F20:309；F18:50-54 |
| `timestamp` | DateTime | 否 | 索引 | 发送时间 | 模型默认值 | 倒序和未读判断 | F20:310-311；F19:206-210 |
## TBL-NOTIFICATION - notification
| 物理字段 | 类型 | 可空 | 键/索引 | 业务含义 | 写入来源 | 读取用途 | 证据 |
|---|---|---|---|---|---|---|---|
| `id` | Integer | 否 | PK | 通知身份 | 数据库 | 轮询 | F20:325；F61:21-29 |
| `name` | String(128) | 否 | 索引 | 通知类型 | 私信/任务 | 前端分支 | F20:326；F28:163-171 |
| `user_id` | Integer | 否 | FK、索引 | 接收用户 | `User.add_notification` | 当前用户过滤 | F20:327-332；F61:25-34 |
| `timestamp` | Float | 否 | 索引 | 通知游标时间 | 模型默认 `time` | `since` 查询 | F20:329；F19:233-241 |
| `payload_json` | Text | 否 | unknown | 通知数据 | JSON 序列化 | 前端消息数/进度 | F20:330-335；F22:20-26 |
## TBL-TASK - task
| 物理字段 | 类型 | 可空 | 键/索引 | 业务含义 | 写入来源 | 读取用途 | 证据 |
|---|---|---|---|---|---|---|---|
| `id` | String(36) | 否 | PK | RQ 任务 ID | `rq_job.get_id()` | 进度关联 | F20:338-343；F58:21-29 |
| `name` | String(128) | 否 | 索引 | 任务名称 | `launch_task` | 防重复 | F20:209-224；F58:22-31 |
| `description` | String(128) | 是 | unknown | 页面任务提示 | `launch_task` | 页面展示 | F20:212-214；F28:69-75 |
| `user_id` | Integer | 否 | FK → `user.id` | 任务所有者 | `launch_task` | 当前用户任务 | F20:212-215；F58:24-29 |
| `complete` | Boolean | 否 | unknown | 是否完成 | worker 进度更新 | 未完成任务筛选 | F20:217-224；F22:20-24 |
# `database-relations.md`
- `post.user_id → user.id` 是作者关系；`User.posts` 供主页、首页关注流和导出读取。F20:113-114；F20:293-297
- `message.sender_id → user.id` 与 `message.recipient_id → user.id` 分别形成发送者和收件人关系；私信列表只读取当前用户的 `messages_received`。F20:123-126；F19:205-210
- `notification.user_id → user.id` 表示通知所有者；通知不是独立业务对象的状态替代，而是消息计数和任务进度的传输记录。F20:127-128；F20:202-207；F22:20-26
- `task.user_id → user.id` 表示异步任务所有者；RQ 的外部 job ID 与 `task.id` 共享同一身份。F20:209-215；F20:338-355
- `Post` 与 Elasticsearch `post` 索引通过 `Post.id` 对应；索引只保存 `__searchable__` 指定的 `body` 字段，搜索结果再回数据库读取实体。F20:19-30；F21:4-28
# `database-access-matrix.md`
| 功能 | 物理对象 | R | C | U | D | 作用 |
|---|---|---:|---:|---:|---:|---|
| `FUNC-POST-CREATE` | `post` |  | ✓ |  |  | 创建帖子；F19:35-37 |
| `FUNC-FEED-HOME` | `post`、`user`、`followers` | ✓ |  |  |  | 读取关注流；F20:166-179 |
| `FUNC-FEED-EXPLORE` | `post` | ✓ |  |  |  | 全部帖子分页；F19:57-60 |
| `FUNC-SOCIAL-FOLLOW` | `user`、`followers` | ✓ | ✓ |  |  | 校验用户并建立关系；F19:119-128 |
| `FUNC-SOCIAL-UNFOLLOW` | `user`、`followers` | ✓ |  |  | ✓ | 校验用户并删除关系；F19:140-149 |
| `FUNC-MESSAGE-SEND` | `user`、`message`、`notification` | ✓ | ✓ |  | ✓ | 读取用户并创建私信；删除同名旧通知后创建未读计数通知 | F19:184-192；F20:202-207
| `FUNC-MESSAGE-LIST` | `user`、`message`、`notification` | ✓ | ✓ | ✓ | ✓ | 更新已读时间，删除并重建未读计数通知，读取收件箱 | F19:202-210；F20:202-207
| `FUNC-POST-EXPORT` | `user`、`post`、`task`、`notification` | ✓ | ✓ | ✓ |  | 创建任务、读取帖子、写进度；F20:209-224；F22:20-40 |
| `FUNC-NOTIFICATION-POLL` | `notification` | ✓ |  |  |  | 按时间游标读取通知；F19:233-241 |
# `common-capability-index.md`
## COMMON-SEARCH - 帖子搜索
- `CAPI-SEARCH-INDEX-WRITE`：`Post` 提交后新增或更新 Elasticsearch 文档，删除时移除文档；消费者为 `FUNC-POST-CREATE` 及所有改变 `Post` 的路径。F20:33-60；F21:4-16
- `CAPI-SEARCH-QUERY`：按全文表达式分页返回帖子 ID，再由数据库恢复实体；消费者为 `FUNC-SEARCH-POST`。F20:19-30；F21:19-28
- 失败影响：未配置 Elasticsearch 时查询为空，索引写入直接跳过；源码未提供数据库回退。F21:4-28
## COMMON-NOTIFICATION - 通知记录与轮询
- `CAPI-USER-NOTIFICATION`：按用户和名称删除旧通知后创建新通知；私信发送和任务进度使用该能力。F20:202-207；F22:20-26
- `CAPI-NOTIFICATION-POLL`：按 `since` 查询当前用户通知并返回解码数据；浏览器负责每 10 秒消费。F19:230-241；F28:157-177
- 该能力写入 `notification` 表；它不等同于 WebSocket 或消息队列，源码只证明数据库轮询。F19:230-241
## COMMON-TASK - Redis/RQ 异步任务
- `CAPI-TASK-ENQUEUE`：把任务名和用户 ID 放入 `microblog-tasks` 队列，并创建 `Task` 记录。F20:209-215；F3:41-44
- `CAPI-TASK-PROGRESS`：worker 将进度写入 RQ metadata、`Task.complete` 和用户通知。F22:15-26
- 失败影响：任务异常只记录日志并最终标记为完成；没有静态可见的失败状态、重试或补偿接口。F22:52-55
## COMMON-TRANSLATION - 国际化与外部翻译
- `CAPI-LOCALE`：按请求 `Accept-Language` 与 `LANGUAGES` 匹配 locale；当前配置语言为 `en`、`es`。F3:17-18；F47:20-22
- `CAPI-EXTERNAL-TRANSLATION`：调用 Microsoft Translator；密钥缺失和非 200 响应分别回退为错误文本。F43:6-21
- 翻译资源编译由 CLI `translate compile` 调用，部署入口和 Procfile 都会执行该命令。F13:36-40；F1:12-14；F2:1
# `flow-index.md`
## FLW-SOCIAL-CONTENT
登录用户从首页发帖，帖子保存后进入个人主页、关注流和探索页；若配置 Elasticsearch，提交后的帖子同步进入 `post` 索引，搜索再通过索引 ID 回查数据库。F19:25-68；F20:33-50；F21:19-28
关注或取消关注从用户主页或悬浮摘要提交，关系改变后会影响首页 `following_posts()` 的结果以及粉丝/关注统计。F41:19-32；F42:10-26；F20:144-179
## FLW-MESSAGE-NOTIFICATION
用户从他人主页进入私信页面，提交后创建 `Message` 并替换收件人的未读计数通知；收件人访问消息页时推进已读时间并清零通知。F19:181-216；F20:195-207
页面后台每 10 秒查询通知；通知名称决定更新导航栏未读数字或异步任务进度。F28:157-177
## FLW-EXPORT-ASYNC
用户从本人主页启动导出，系统先检查是否已有未完成任务，再将 RQ job 和 `Task` 记录建立关联；worker 读取帖子并生成 JSON 邮件附件。F41:14-18；F19:219-227；F20:209-215；F22:28-51
任务进度经 `Notification` 传递给浏览器；worker 异常没有独立失败出口，最终进度仍可能显示为 100%。F22:15-26；F22:52-55
# `source-asset-inventory.md`
| 资产类型 | 来源 | 稳定 ID | 归属 | 状态 |
|---|---|---|---|---|
| Web route | `main.index` | `FUNC-POST-CREATE` / `FUNC-FEED-HOME` | 内容与首页 | active |
| Web route | `main.explore` | `FUNC-FEED-EXPLORE` | 内容浏览 | active |
| Web route | `main.user` | `FUNC-PROFILE-VIEW` | 用户资料 | active |
| Web route | `main.user_popup` | `FUNC-PROFILE-POPUP` | 用户资料 | active |
| Web route | `main.edit_profile` | `FUNC-PROFILE-EDIT` | 用户资料 | active |
| Web route | `main.follow` | `FUNC-SOCIAL-FOLLOW` | 社交关系 | active |
| Web route | `main.unfollow` | `FUNC-SOCIAL-UNFOLLOW` | 社交关系 | active |
| Web route | `main.translate_text` | `API-MAIN-TRANSLATE` | 翻译 | active |
| Web route | `main.search` | `FUNC-SEARCH-POST` | 搜索 | partial |
| Web route | `main.send_message` | `FUNC-MESSAGE-SEND` | 私信 | active |
| Web route | `main.messages` | `FUNC-MESSAGE-LIST` | 私信 | partial |
| Web route | `main.notifications` | `API-MAIN-NOTIFICATIONS` | 通知 | active |
| Web route | `main.export_posts` | `API-MAIN-EXPORT` | 异步导出 | active |
| RQ Job | `app.tasks.export_posts` | `JOB-EXPORT-POSTS` | 异步导出 | partial |
| Model | `Post` | `OBJ-POST` | 内容 | active |
| Model | `Message` | `OBJ-MESSAGE` | 私信 | active |
| Model | `Notification` | `OBJ-NOTIFICATION` | 通知 | active |
| Model | `Task` | `OBJ-TASK` | 异步任务 | active |
| External index | Elasticsearch `post` | `STORE-SEARCH-POST` | 搜索 | environment-dependent |
| Form | `PostForm` | `OBJ-POST-FORM` | 内容 | active |
| Form | `EditProfileForm` | `OBJ-EDIT-PROFILE-FORM` | 用户资料 | active |
| Form | `MessageForm` | `OBJ-MESSAGE-FORM` | 私信 | active |
| Form | `SearchForm` | `OBJ-SEARCH-FORM` | 搜索 | active |
# `consistency-report.md`
- 本批新增 15 个业务功能节点、3 个 HTTP 接口节点、1 个 RQ 任务节点、4 个实体对象节点和 4 张物理数据对象节点；均已建立需求、实现或数据引用。F18:11-54；F19:25-241；F20:287-355
- `FUNC-MESSAGE-LIST` 的对象字段映射可由源码静态闭环，但消息页上一页、下一页链接固定为 `#`，属于已发现的页面分页缺陷；实际模板渲染仍未运行验证。F38:4-20；F19:199-216
- `FUNC-SEARCH-POST` 与 `FUNC-POST-TRANSLATE` 标记为 partial，原因是分别依赖 Elasticsearch 和 Microsoft Translator；源码只证明调用与回退，不证明外部服务可用。F21:4-28；F43:6-21
- `FUNC-POST-EXPORT` 标记为 partial，原因是 Redis、RQ worker、SMTP 服务和任务失败语义均未通过运行确认；源码仅证明静态调用链。F3:41-44；F22:28-55；F47:15-25
- 未发现独立定时任务、MQ 消费者、Webhook、CDC 或补偿入口；本批异步行为仅包括浏览器轮询和 RQ 导出任务。F2:1-2；F22:11-55；F28:157-177
- 本批未运行应用、数据库、RQ、Elasticsearch、邮件服务或验证脚本；环境依赖、模板实际渲染和外部接口可达性保持 unknown。 F47:11-25；F49:1-11; F50:1-7
# `technical-architecture.md`
## SYS-MICROBLOG - 产品与运行边界
- Flask 应用通过 `create_app()` 装配 SQLAlchemy、Flask-Migrate、Flask-Login、Flask-Mail、Flask-Moment、Babel、Elasticsearch、Redis 和 RQ，并注册错误、认证、主页、CLI、API 五个 Blueprint。F3:31-60
- Web 运行定义存在差异：Docker 的 `boot.sh` 启动 Gunicorn 绑定 5000 端口，Supervisor 配置启动 Gunicorn 绑定 8000 端口，Nginx 代理到 8000；Dockerfile 和 Procfile 还显式执行翻译编译，Supervisor 配置未显示该步骤。实际采用哪套取决于部署环境，源码未证明当前生效配置。F1:12-16；F2:1-2；F46:3-12；F49:1-11；F50:1-7
- Nginx 将 HTTP 重定向到 HTTPS，把 HTTPS 请求代理至 `localhost:8000`，静态文件由 Nginx 直接从 `app/static`提供。F48:1-35
- 数据库连接由 `DATABASE_URL`决定；未设置时回退到应用目录下的 SQLite 文件，`postgres://`会被改写为 `postgresql://`。F47:8-13
- 迁移使用 Flask-Migrate/Alembic 的应用元数据；迁移启动前会读取当前配置中的数据库 URI。F52:7-24
## SYS-REQUEST-FLOW - 请求处理
- Web 登录态由 Flask-Login 管理，匿名访问受保护页面时跳转至 `auth.login`；API 使用独立的 HTTP Basic Auth 或 HTTP Token Auth。F3:21-27；F5:7-30
- 每个已登录 Web 请求在 `before_request`中更新当前用户的 `last_seen`，并创建搜索表单；因此浏览行为会写入 `user.last_seen`。F19:16-23
- API HTTP 异常被转换为包含 `error` 的 JSON；全局 404/500 根据 `Accept`头选择 HTML 或 JSON，500 处理先回滚数据库会话。F6:6-18；F16:7-24
- 应用非 debug、非 testing 时可启用 SMTP 错误日志、标准输出日志或轮转文件日志；是否启用取决于配置和运行环境。F3:61-95
## 技术组件能力
| ID | 组件/能力 | 调用位置与作用 | 失败或边界 |
|---|---|---|---|
| `COMP-FLASK` / `TCAP-WEB-ROUTING` | Flask 路由、Blueprint、模板 | F3:46-60；F9:1-5；F17:1-5 | 实际监听和代理由部署定义决定。F46:12；F50:2
| `COMP-SQLALCHEMY` / `TCAP-ORM-TRANSACTION` | ORM 查询、关系映射、事务提交 | F3:35-36；F20:98-355 | 数据库可用性和方言未在源码中验证。F47:11-13 |
| `COMP-ELASTICSEARCH` / `TCAP-POST-INDEX` | 帖子索引增删与检索 | F21:4-28 | 未配置时写入跳过、查询为空，无数据库搜索回退。F21:4-28 |
| `COMP-REDIS-RQ` / `TCAP-ASYNC-JOB` | 排队、任务元数据、进度 | F3:41-44；F20:209-224；F22:15-26 | Worker、Redis 连接和任务完成情况未知。F47:24-25；F49:1-10
| `COMP-FLASK-MAIL` / `TCAP-MAIL-SEND` | 密码重置和导出邮件 | F10:6-16；F14:7-24 | 邮件服务配置或投递成功未知。F3:61-76 |
| `COMP-BABEL-MOMENT` / `TCAP-I18N` | locale 选择、文本翻译、相对时间 | F3:17-18、40；F13:8-40；F28:95-97 | 当前配置仅声明 `en`、`es`。F47:20-22 |
| `COMP-NGINX-GUNICORN` / `TCAP-HTTP-DELIVERY` | HTTPS、反向代理、WSGI 进程 | F48:1-35；F50:1-7 | 证书和进程运行状态未知。F48:15-17 |
# `module-index.md`
| ID | 模块/服务 | 所有者与入口 | 主要资产 |
|---|---|---|---|
| `MOD-APP-BOOT` | 应用装配 | `create_app` | 扩展初始化、Blueprint 注册、日志。F3:31-96 |
| `MOD-AUTH` | 账户认证 | `/auth/*` | 登录、注册、退出、密码重置。F9:1-5；F12:14-85 |
| `MOD-MAIN` | 社交内容 | `/`、`/user/*`、`/messages` | 发帖、浏览、关注、私信、搜索、导出。F17:1-5；F19:25-241 |
| `MOD-API` | 用户 API | `/api/*` | Token 和用户资源。F4:1-5；F7:6-17；F8:10-80 |
| `MOD-PLATFORM` | 平台工具 | `flask translate`、错误处理 | 翻译资源、错误响应、邮件、搜索、任务。F13:8-40；F15:1-5；F16:7-24 |
| `MOD-DATA` | 持久化 | SQLAlchemy/Alembic | 六张关系表及其关系。F20:88-355；F53:19-23；F54:21-24；F55:21-32；F56:21-23；F57:21-26；F58:21-30；F59:21-39；F60:21-30；F61:21-35 |
# `source-asset-inventory.md`
## 新增及跨批补齐资产
| 类型 | 来源/符号 | 稳定 ID | 归属 | 状态 | 证据 |
|---|---|---|---|---|---|
| 应用工厂 | `create_app` | `ENTRY-APP-FACTORY` | 应用装配 | active | F3:31-60 |
| WSGI 入口 | `microblog:app` | `ENTRY-WEB-WSGI` | Web 部署 | active | F1:12-16；F50:1-7 |
| Worker 入口 | `rq worker microblog-tasks` | `ENTRY-RQ-WORKER` | 异步任务 | active | F2:1-2；F49:1-10
| CLI 组 | `translate` | `FUNC-CLI-TRANSLATE` | 国际化 | active | F13:8-40 |
| CLI 命令 | `translate init` | `ENTRY-CLI-TRANSLATE-INIT` | 国际化 | active | F13:14-23 |
| CLI 命令 | `translate update` | `ENTRY-CLI-TRANSLATE-UPDATE` | 国际化 | active | F13:26-33 |
| CLI 命令 | `translate compile` | `ENTRY-CLI-TRANSLATE-COMPILE` | 国际化 | active | F13:36-40 |
| Shell 扩展 | `make_shell_context` | `ENTRY-APP-SHELL` | 运维/开发 | active | F51:9-12 |
| 错误处理器 | 404/500 handlers | `COMMON-ERROR` | 公共能力 | active | F16:7-24 |
| 数据迁移入口 | Alembic `run_migrations_*` | `ENTRY-DB-MIGRATION` | 数据库 | active | F52:31-87 |
| 外部索引 | Elasticsearch index `post` | `STORE-SEARCH-POST` | 搜索 | environment-dependent | F21:4-28 |
| 外部队列 | Redis/RQ `microblog-tasks` | `STORE-RQ-QUEUE` | 异步任务 | environment-dependent | F3:41-44；F2:1-2 |
| 静态资源 | `app/static` | `STORE-STATIC-FILES` | Web 部署 | active | F48:32-35 |
| 翻译资源 | `app/translations/es/LC_MESSAGES/messages.po` | `STORE-I18N-ES` | 国际化 | active | F44:6-19 |
| 配置集合 | `Config` | `CFG-APP-CONFIG` | 应用装配 | active | F47:8-25 |
| 部署代理 | Nginx server blocks | `COMP-NGINX` | Web 部署 | active | F48:1-35 |
| 进程管理 | Supervisor programs | `COMP-SUPERVISOR` | 部署 | active | F49:1-10；F50:1-7
## 范围说明
- F1-F62 的源码资产均已在本快照的功能、模块、组件、配置、数据或部署节点中归属；模板、迁移、翻译文件和依赖清单属于已登记支持资产。F1:1-16；F24:1-15；F44:1-319；F62:1-54
- 未提供测试目录、OpenAPI 文件、完整独立 DDL、运行日志和环境变量实际值，因此这些内容不能作为当前产品行为事实。F47:8-25；F52:21-24
- `requirements.txt`中出现的依赖只能证明锁定声明，不能单凭依赖文件证明每个包在运行时被使用；已结合源码调用点登记核心组件。F62:1-54
# `database-inventory.md` 与 `database-model.md`
| ID | 物理对象 | 类型 | 主写功能/所有者 | 证据 |
|---|---|---|---|---|
| `TBL-USER` | `user` | table | 账户、资料、Token、访问时间 | F20:98-111；F60:21-30 |
| `TBL-FOLLOWERS` | `followers` | association table | 关注关系 | F20:88-95；F57:21-26 |
| `TBL-POST` | `post` | table | 发帖/内容域 | F20:287-297；F55:21-32 |
| `TBL-MESSAGE` | `message` | table | 私信 | F20:303-319；F59:21-38 |
| `TBL-NOTIFICATION` | `notification` | table | 通知与任务进度 | F20:324-335；F61:21-35 |
| `TBL-TASK` | `task` | table | RQ 任务记录 | F20:338-355；F58:21-30 |
- 未发现独立视图、存储过程、触发器或数据库函数定义；当前数据结构由 SQLAlchemy 模型和 Alembic 迁移可见。F20:88-355；F52:21-24
- Elasticsearch `post` 是数据库外的索引对象，不是关系表；索引文档只写入 `Post.__searchable__`中的 `body`，搜索返回 ID 后再回数据库取实体。F20:19-30；F21:4-28
# `database-schema.md`
## `TBL-USER - user`
| 字段 | 类型/长度 | 可空 | 键/默认 | 业务含义 | 写入/读取 | 证据 |
|---|---|---|---|---|---|---|
| `id` | Integer | 否 | PK | 用户身份 | 全功能 | F60:21-26 |
| `username` | String(64) | 否 | 唯一索引 | 登录名/展示名 | 注册、资料、登录 | F20:99-101；F60:22-30 |
| `email` | String(120) | 否 | 唯一索引 | 邮箱 | 注册、资料、恢复 | F20:102-103；F60:23-30 |
| `password_hash` | String(256) | 是 | unknown | 密码哈希 | 注册、重置、认证 | F20:104；F60:24-25 |
| `about_me` | String(140) | 是 | unknown | 个人简介 | 资料修改 | F20:105；F54:21-24 |
| `last_seen` | DateTime | 是 | 当前 UTC 默认 | 最近访问时间 | Web 请求更新 | F20:106-108；F19:16-21 |
| `last_message_read_time` | DateTime | 是 | unknown | 私信已读游标 | 收件箱 | F20:108；F59:37-39 |
| `token` | String(32) | 是 | 唯一索引 | API Token | Token 签发 | F20:109-110；F56:21-23 |
| `token_expiration` | DateTime | 是 | unknown | Token 过期时间 | 签发、撤销、校验 | F20:111；F56:21-23 |
## `TBL-FOLLOWERS - followers`
| 字段 | 类型 | 可空 | 键/关系 | 业务含义 | 证据 |
|---|---|---|---|---|---|
| `follower_id` | Integer | 否 | 复合 PK、FK → `user.id` | 发起关注者 | F20:91-94；F57:21-26 |
| `followed_id` | Integer | 否 | 复合 PK、FK → `user.id` | 被关注者 | F20:92-94；F57:21-26 |
## `TBL-POST - post`
| 字段 | 类型/长度 | 可空 | 键/关系 | 业务含义 | 证据 |
|---|---|---|---|---|---|
| `id` | Integer | 否 | PK | 帖子身份 | F20:289；F55:21-27 |
| `body` | String(140) | 否 | unknown | 帖子正文 | F20:290；F55:22-27 |
| `timestamp` | DateTime | 否 | 索引、当前 UTC 默认 | 发布时间 | F20:291-292；F55:23-31 |
| `user_id` | Integer | 否 | FK、索引 → `user.id` | 作者 | F20:293-297；F55:24-31 |
| `language` | String(5) | 是 | unknown | 检测语言 | F20:295；F53:19-23 |
## `TBL-MESSAGE - message`
| 字段 | 类型/长度 | 可空 | 键/关系 | 业务含义 | 证据 |
|---|---|---|---|---|---|
| `id` | Integer | 否 | PK | 私信身份 | F20:304；F59:21-29 |
| `sender_id` | Integer | 否 | FK、索引 → `user.id` | 发送者 | F20:305；F59:22-35 |
| `recipient_id` | Integer | 否 | FK、索引 → `user.id` | 接收者 | F20:306；F59:23-35 |
| `body` | String(140) | 否 | unknown | 私信正文 | F20:309；F59:24-29 |
| `timestamp` | DateTime | 否 | 索引、当前 UTC 默认 | 发送时间 | F20:310-311；F59:25-35 |
## `TBL-NOTIFICATION - notification`
| 字段 | 类型/长度 | 可空 | 键/关系 | 业务含义 | 证据 |
|---|---|---|---|---|---|
| `id` | Integer | 否 | PK | 通知身份 | F20:325；F61:21-29 |
| `name` | String(128) | 否 | 索引 | 通知类型 | F20:326；F61:22-34 |
| `user_id` | Integer | 否 | FK、索引 → `user.id` | 接收人 | F20:327-332；F61:25-34 |
| `timestamp` | Float | 否 | 索引、`time()`默认 | 轮询游标 | F20:329；F61:23-34 |
| `payload_json` | Text | 否 | unknown | JSON 载荷 | F20:330-335；F22:20-26 |
## `TBL-TASK - task`
| 字段 | 类型/长度 | 可空 | 键/关系 | 业务含义 | 证据 |
|---|---|---|---|---|---|
| `id` | String(36) | 否 | PK、RQ job ID | 任务身份 | F20:338-343；F58:21-29 |
| `name` | String(128) | 否 | 索引 | 任务名 | F20:209-224；F58:22-31 |
| `description` | String(128) | 是 | unknown | 页面提示 | F20:212-214；F28:69-75 |
| `user_id` | Integer | 否 | FK → `user.id` | 任务所有者 | F20:212-215；F58:24-29 |
| `complete` | Boolean | 否 | unknown，默认 false | 完成标记 | F20:217-224；F22:20-24 |
# `database-relations.md` 与 `data-ownership.md`
- `post.user_id → user.id`表示作者关系；帖子被首页、探索、个人主页、搜索和导出读取。F20:113-114、293-297；F19:25-86；F22:34-40
- `followers.follower_id/followed_id → user.id`形成用户关注关系；该关系同时影响首页内容、统计以及用户 API。F20:88-95、144-179；F8:25-43
- `message.sender_id`和`recipient_id`分别关联发送者与接收者；收件箱只按当前用户的 `messages_received`读取。F20:123-126；F19:205-210
- `notification.user_id → user.id`表示通知归属；同一用户同名通知在创建前被删除，因此它承担“当前值”传递，而不是不可变消息历史。F20:202-207
- `task.id`与 RQ job ID 共享身份，`task.user_id`表示任务归属。F20:209-215；F20:338-355
- `user`由账户/认证功能主写；`followers`由关注功能主写；`post`由发帖功能主写；`message`由私信发送功能主写；`notification`由通知能力代表私信和任务进度写入；`task`由异步任务能力写入。F19:114-153、181-227；F22:15-55
# `database-access-matrix.md`
| 功能/入口 | 物理对象 | R | C | U | D | 作用 | 证据 |
|---|---|---:|---:|---:|---:|---|---|
| 账户注册/资料/Token | `user` | ✓ | ✓ | ✓ |  | 身份、资料和凭据 | F7:6-17；F12:39-85 |
| 首页/探索/主页 | `post`、`user`、`followers` | ✓ |  |  |  | 内容和关系读取 | F19:41-86；F20:166-179 |
| 发布帖子 | `post` |  | ✓ |  |  | 新增帖子 | F19:35-37 |
| 关注/取消关注 | `user`、`followers` | ✓ | ✓ |  | ✓ | 建立/删除关系 | F19:114-153 |
| 搜索 | `post`、Elasticsearch `post` | ✓ |  |  |  | 索引查 ID、数据库回查 | F20:19-30；F21:19-28 |
| 搜索 | `post`、Elasticsearch `post` | ✓ |  |  |  | 索引查 ID、数据库回查 | F20:19-30；F21:19-28
| 发送私信 | `user`、`message`、`notification` | ✓ | ✓ |  | ✓ | 消息和未读计数通知；同名旧通知先删除 | F19:181-192；F20:202-207
| 查看收件箱 | `user`、`message`、`notification` | ✓ | ✓ | ✓ | ✓ | 更新已读游标，删除并重建未读计数通知，读取收件箱 | F19:199-216；F20:202-207
| 通知轮询 | `notification` | ✓ |  |  |  | `since`增量读取 | F19:230-241 |
# `config-index.md`
| 配置键 | 默认/来源 | 消费者与控制行为 | 环境依赖 | 证据 |
|---|---|---|---|---|
| `SECRET_KEY` | 环境变量；否则固定回退值 | Flask 会话、JWT 密码重置 | 生产安全性依赖外部注入 | F47:8-10；F20:181-193 |
| `DATABASE_URL` | 环境变量；否则 SQLite | SQLAlchemy 数据库 | 数据库实例和方言未知 | F47:11-13 |
| `SERVER_NAME` | 环境变量；无源码默认值 | Flask 主机配置 | unknown | F47:10-11 |
| `LOG_TO_STDOUT` | 环境变量 | 选择标准输出或文件日志 | 仅非 debug/testing 生效 | F47:14；F3:61-95 |
| `MAIL_SERVER`、`MAIL_PORT`、`MAIL_USE_TLS`、`MAIL_USERNAME`、`MAIL_PASSWORD` | 环境变量；端口默认 25 | 密码重置、导出、错误邮件 | SMTP 可用性未知 | F47:15-19；F3:61-76 |
| `ADMINS` | 固定 `your-email@example.com` | 发件人/错误收件人 | 产品现状未见环境覆盖 | F47:20；F10:8-10 |
| `LANGUAGES` | `['en', 'es']` | Babel locale 匹配 | 受翻译资源完整性影响 | F47:21-22；F3:17-18 |
| `MS_TRANSLATOR_KEY` | 环境变量；无默认值 | `/translate` 外部翻译 | 密钥、网络和第三方状态未知 | F47:23；F43:6-21 |
| `ELASTICSEARCH_URL` | 环境变量；无默认值 | 帖子索引和搜索 | 未配置时搜索为空 | F47:23；F21:4-28 |
| `REDIS_URL` | 环境变量；默认 `redis://` | RQ 队列和任务元数据 | Redis 实例未知 | F47:24；F3:41-44 |
| `POSTS_PER_PAGE` | 固定 25 | 首页、探索、主页、消息、搜索分页 | 无环境差异 | F47:25；F19:41-68 |
# `common-capability-index.md`
## `COMMON-AUTH`
- 提供 Web Session、Basic Auth、Token Auth、密码哈希和 JWT 重置能力；Web 与 API 是两套不同认证路径。F3:21-27；F5:7-30；F20:134-138、181-193、259-279
- 消费者包括登录、退出、密码恢复、所有 `login_required` 页面及 Token API；权限主要体现为登录态、Token 有效期和本人 ID 校验。F12:14-85；F8:64-80
## `COMMON-MAIL`
- 默认邮件通过后台线程发送，`sync=True`时同步发送；密码恢复使用默认异步方式，导出任务使用同步附件邮件。F14:7-24；F10:6-16；F22:44-51
- 真实 SMTP 投递、超时和失败重试均未由源码确认。F3:61-76；F47:15-19
## `COMMON-SEARCH`
- `SearchableMixin`在提交后为新增/更新对象写索引、删除对象删索引；帖子搜索先取 Elasticsearch ID，再从关系库恢复对象。F20:33-60；F21:4-28
- 未配置 Elasticsearch 时索引写入和查询均直接返回空结果，未发现本地回退搜索。F21:4-28
## `COMMON-TASK`
- 通过 Redis/RQ 入队 `app.tasks.<name>`，同时创建 `Task`；worker 将进度写入 RQ metadata、数据库任务和通知记录。F20:209-224；F22:15-26
- 异常会记录日志并最终执行进度 100%，没有独立失败状态、死信或补偿入口。F22:52-55
## `COMMON-I18N`
- locale 由请求 `Accept-Language`与配置语言匹配；CLI 提供翻译资源初始化、更新和编译。F3:17-18；F13:8-40
- Dockerfile 和 Procfile 启动流程都会调用 `flask translate compile`；实际命令是否成功依赖运行环境。F1:12-14；F2:1
# `flow-index.md`
## FLW-BOOT-DEPLOY - 启动与部署链
- Docker 或 Supervisor 启动 Gunicorn；Docker 的 `boot.sh` 先循环执行 `flask db upgrade`，失败时每 5 秒重试，成功后启动绑定 5000 端口的 Gunicorn。Supervisor 直接启动绑定 8000 端口的 Gunicorn；Nginx 配置代理到 8000。F1:12-16；F46:3-12；F49:1-10；F50:1-7
- Nginx 接收外部 HTTP/HTTPS 请求，HTTPS 请求转发到 Gunicorn 监听的 `localhost:8000`，静态文件不进入 Flask。F48:1-35
- 数据库迁移属于 Docker 启动前置步骤；翻译编译由 Dockerfile 和 Procfile 的 web 定义执行，`boot.sh` 与 Supervisor 配置未显示翻译编译。源码未证明迁移、编译或外部服务在当前环境已成功。F1:12-16；F2:1-2；F46:3-12
## FLW-I18N-CLI - 翻译资源流程
- `translate init`提取源码和模板中的翻译字符串并创建语言目录；`update`更新资源；`compile`编译消息文件。F13:8-40；F45:1-2
- 当前快照包含西班牙语 `.po`资源，但部分翻译项为空，不能推断所有界面均已完成西班牙语翻译。F44:226-236
## FLW-PLATFORM-ERROR - 错误反馈链
- API HTTP 异常进入 JSON 错误处理器；普通 HTML 客户端的 404/500 进入错误模板，JSON 客户端获得 JSON，500 同时回滚会话。F6:6-18；F16:7-24
- 非 debug/testing 且配置邮件服务时，ERROR 日志可通过 SMTP Handler 发送给 `ADMINS`；这属于日志副作用，不是业务通知。F3:61-76
# `source-coverage-report.md`
| 资产类型 | 已发现 | 已归属/建模 | 明确排除 | 未知或待补证 |
|---|---:|---:|---:|---:|
| Blueprint/模块 | 6 | 6 | 0 | 0 |
| Web/API 入口 | 24+ | 24+ | 0 | 运行可达性 |
| CLI/启动/Worker | 8 | 8 | 0 | 外部执行状态 |
| 业务模型/表单 | 12+ | 12+ | 0 | 无 |
| 物理表 | 6 | 6 | 0 | 运行方言差异 |
| 外部组件/数据对象 | 6 | 6 | 0 | 服务可用性 |
| 配置键 | 15 | 15 | 0 | 实际环境值 |
| 迁移/翻译/模板 | 全部已登记 | 全部已归属 | 0 | 完整编译结果 |
- 入口到功能的静态归属已覆盖认证、主页、API、CLI、RQ Job、错误处理、应用工厂、迁移和部署入口；一个入口对应多个业务结果时已在前序功能清单中拆分。F3:46-60；F7:6-17；F8:10-80；F12:14-85；F19:25-241；F22:28-55
- DAO/Repository 形式的独立类未出现，数据访问直接由 SQLAlchemy `db.session`、模型关系和查询表达式完成；该结论基于给定源码，不代表运行时不存在框架内部实现。F8:13-23；F19:41-241；F20:19-30
- 未归属核心业务资产暂未发现；仍缺少真实环境变量、运行日志、测试断言和本机验证结果，因此不能将静态覆盖等同于运行通过。F47:8-25；F62:1-54
# `consistency-report.md`
## 跨批整合结论
- 账户、内容、社交、私信、通知、搜索、翻译、异步导出和平台启动资产已经使用同一套功能、对象、接口、组件和物理表标识交叉引用。F3:31-60；F19:25-241；F20:88-355
- `user`是跨功能共享主体：认证建立身份，资料维护修改资料，关注关系通过 `followers`关联，私信、通知和任务均以其作为所有者或参与者。F20:98-129
- `followers`改变首页 `following_posts()`的读取范围，也改变主页统计和 API 粉丝/关注结果，形成关注功能到内容和 API 的明确下游传播。F20:144-179；F8:25-43
- `post`提交后的关系库写入与 Elasticsearch 索引写入由提交事件串联；索引未配置时关系库内容仍可写入，但搜索结果为空。F20:33-60；F21:4-28
- `message`写入会更新收件人通知，收件箱访问会更新已读游标并清零通知；通知轮询只传递当前用户的增量记录。F19:181-241；F20:195-207
## 静态缺口与风险
- 未运行应用、数据库迁移、Gunicorn、RQ、Elasticsearch、SMTP、翻译编译或浏览器，因此 API 可达性、模板实际渲染、外部调用成功和部署状态均为未知，不应表述为已验证。F1:12-16；F2:1-2；F47:11-25
- 收件箱复用 `_post.html`，模板循环变量名为 `post`，而消息对象字段和关系虽部分同名，实际渲染结果未经过运行确认。F38:4-7；F23:4-18；F20:303-319
- Token 校验直接对 `token_expiration`调用 `replace()`；该字段模型允许空值，空值路径的运行反馈需要运行或测试证据。F20:109-111、273-279
- 异步导出异常后仍将进度设为 100%，没有失败状态和补偿入口；用户可能看到完成进度但未获得邮件，属于现状语义风险。F22:44-55
- `SECRET_KEY`存在固定回退值，`ADMINS`固定为示例邮箱；生产安全性和通知收件人依赖环境或后续配置。F47:8-10、20
- 迁移文件声明的链路从 `e517276bb1c2` 起，经 `780739b227a7`、`37f06a334dbf`、`ae346256b650`、`2b017edaa91f`、`d049de007ccf`、`f7ac3d27bb1d`、`c81bac34faab`、`834b1a697901` 延续；这只能证明源码中的 revision 声明，未运行 Alembic，不能据此确认当前数据库已完成迁移。F53:3-5；F54:3-5；F55:3-5；F56:3-5；F57:3-5；F58:3-5；F59:3-5；F60:3-5；F61:3-5
- 交付状态：静态逆向已覆盖给定源码快照，但不能标记为 Skill 所要求的自动验证 `PASS`；自动脚本、运行验证和 ERROR=0 结果均未执行。 F47:8-25; F52:68-87
`FUNC-API-USER-CREATE` 还允许 `about_me` 进入 `from_dict()`，但该 API 路径未使用 Web 表单的邮箱格式校验；字段类型、空 JSON 和未知字段的具体错误反馈未由源码统一定义。F8:45-59；F20:252-258
`FUNC-POST-EXPORT` 的导出内容按用户帖子时间升序生成 JSON；邮件发送使用 `sync=True`，因此 worker 在邮件发送完成前不会结束该任务。异常路径记录日志并最终把进度置为 100%，但没有失败状态。F22:28-55
`FUNC-NOTIFICATION-POLL` 返回的是数据库中 `timestamp > since` 的通知；前端游标只保存在当前页面的 JavaScript 变量中，页面刷新后重新从 `0` 开始。F19:230-241；F28:157-177
`FUNC-SOCIAL-FOLLOW` 和 `FUNC-SOCIAL-UNFOLLOW` 的目标不存在、自己操作和表单校验失败分别走不同出口；校验失败直接回首页，目标不存在或自己操作会显示提示并跳转。F19:114-153
