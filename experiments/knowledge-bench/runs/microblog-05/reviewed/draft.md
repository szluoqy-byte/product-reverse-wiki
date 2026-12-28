对象 User，标识依据 数据库 user.id，Web 以 username 定位，API 以整数 id 定位，状态列表 未注册、已注册、Web 已认证、API token 有效、API token 过期、API token 已撤销，属性和归属 username、email、password_hash、about_me、last_seen、last_message_read_time、token、token_expiration；关注关系、帖子、私信、通知和任务均归属 User F20:98-129 F20:273-284 F60:19-41
对象 followers，标识依据 follower_id 与 followed_id 的 User 复合主键，状态列表 不存在、已建立、已移除，属性和归属 follower_id 是发起关注者，followed_id 是被关注者，双方均为 User F20:88-95 F57:19-33
对象 token，标识依据 User.token 唯一值及 User.token_expiration，状态列表 未签发、有效、过期、撤销，属性和归属 归属单个 User；由 Basic Auth 换取，供 Token Auth 使用 F20:109-111 F20:259-279 F56:19-31
对象 password reset token，标识依据 JWT 中的 reset_password 与 exp，签名使用 SECRET_KEY，状态列表 未生成、有效、过期或无效，属性和归属 载荷指向 User.id；有效期默认 600 秒，不单独持久化 F20:181-193
对象 Web 会话，标识依据 Flask-Login 当前认证状态及登录用户 id，状态列表 匿名、已登录、已登出，属性和归属 归属浏览器会话；源码使用 login_user、logout_user 和 user_loader 恢复 User F12:14-30 F12:33-37 F20:282-284
对象 API 响应，标识依据 JSON 对象或状态码响应，状态列表 成功、创建、无内容、错误，属性和归属 用户 API 返回 User 表示及分页链接，认证和 HTTP 异常返回 error 字段 F6:6-18 F8:10-80
领域/特性 身份/注册，能力 创建 Web 用户，入口 /auth/register，GET 显示表单，POST 提交 F12:39-52 F25:1-8
领域/特性 身份/登录，能力 建立 Web 登录会话，入口 /auth/login，导航 Login F12:14-30 F28:40-44
领域/特性 身份/登出，能力 结束 Web 登录会话，入口 /auth/logout，导航 Logout F12:33-37 F28:59-61
领域/特性 身份/密码重置，能力 请求邮件并用链接修改密码，入口 登录页的 Click to Reset It，/auth/reset_password_request，邮件链接 F24:8-11 F12:55-85
领域/特性 用户资料，能力 查看和修改个人资料，入口 /user/<username>，Profile，Edit your profile，/edit_profile F19:71-86 F28:55-58 F30:1-8
领域/特性 社交关系，能力 关注或取消关注用户，入口 用户页、用户弹窗中的 Follow 或 Unfollow F41:19-35 F42:10-25
领域/特性 API 用户，能力 创建、查询、分页查询和更新 User，入口 /api/users 及 /api/users/<id> F8:10-80
领域/特性 API 认证，能力 用用户名密码换取或撤销 token，入口 POST 或 DELETE /api/tokens F7:6-18
领域/特性 API 错误，能力 返回统一 JSON 错误，入口 /api 下认证失败、HTTP 异常和不存在资源 F5:18-29 F6:6-18
领域/特性 身份/注册，动作名 注册用户，主体 匿名访客，对象 User，入口 /auth/register 的注册表单，前提和来源 当前用户未认证；输入来自 RegistrationForm 的 username、email、password、password2，操作与输入 填写用户名、邮箱、密码和重复密码并提交；表单要求非空、邮箱格式正确且两次密码相等，后果 创建 User，密码写入 password_hash，提交数据库，提示 Congratulations, you are now a registered user! 并跳转登录页 F11:17-37 F12:39-52 F20:134-138
动作 注册用户，字段或主题 username、email、password、password2，生效处 RegistrationForm 与数据库查询，条件 提交注册表单时，规则及边界 username 和 email 必填且分别查重；password 必填；password2 必填并 EqualTo password；重复用户名或邮箱显示表单验证错误 F11:17-37
动作 注册用户，字段或主题 密码，生效处 User.set_password，条件 创建 User 时，规则及边界 不保存明文密码，使用 generate_password_hash 写入 password_hash；哈希算法和参数未在源码中说明 F12:45-48 F20:134-138
动作 注册用户，结果类型 success，反馈位置 注册页面提交后重定向的登录页，条件 表单验证成功并提交成功，实际反馈 闪现 Congratulations, you are now a registered user!，随后打开 Sign In 页面 F12:45-52 F24:5-7
动作 注册用户，结果类型 invalid，反馈位置 注册表单字段旁，条件 缺少字段、邮箱格式错误、密码不一致、用户名或邮箱已存在，实际反馈 保留注册表单并显示 WTForms 校验错误；具体重复提示分别为 Please use a different username. 和 Please use a different email address. F11:17-37 F29:33-43
领域/特性 身份/登录，动作名 登录，主体 匿名访客，对象 Web 会话、User，入口 /auth/login，导航 Login，前提和来源 当前未认证；用户名和密码来自 LoginForm，remember_me 来自复选框，操作与输入 按 username 查询 User，校验 password_hash；成功调用 login_user，remember 参数取 remember_me.data，后果 建立已认证 Web 会话并跳转 next 参数或首页；失败闪现 Invalid username or password 并回到登录页 F11:10-15 F12:14-30
动作 登录，字段或主题 next，生效处 登录路由，条件 登录成功时，规则及边界 只有 next 不为空且 urlsplit(next).netloc 为空才保留；否则改跳 main.index，避免跳到外部主机 F12:25-30
动作 登录，来源类型 session，业务数据 认证主体，具体来源 登录表单 LoginForm 的 username、password、remember_me F11:10-15 F12:18-25
动作 登录，结果类型 success，反馈位置 登录后的目标页面，条件 用户凭据有效，实际反馈 建立会话；有安全的 next 则跳该地址，否则跳首页 F12:20-30
动作 登录，结果类型 invalid，反馈位置 登录页，条件 User 不存在或 check_password 返回假，实际反馈 闪现 Invalid username or password 并重定向到 /auth/login F12:20-24
动作 访问受保护页面，结果类型 denied，反馈位置 被访问页面的登录拦截，条件 未登录访问 login_required 路由，实际反馈 Flask-Login 使用 auth.login 作为 login_view，显示或处理 Please log in to access this page. 的登录引导；具体响应页面由框架配置决定 F3:21-25 F19:25-28
领域/特性 身份/登出，动作名 登出，主体 已登录用户，对象 Web 会话，入口 /auth/logout，导航 Logout，前提和来源 当前会话由 Flask-Login 维护，操作与结果 调用 logout_user 清除登录状态并跳转首页；User 数据不删除 F12:33-37 F28:59-61
领域/特性 身份/会话，动作名 刷新登录用户，主体 已登录用户，对象 Web 会话、User，入口 每次应用请求的 before_request，前提和来源 Flask-Login 载入的 id 交给 load_user；认证用户的 last_seen 同时更新为当前 UTC 时间并提交，操作与结果 后续页面继续以同一 User 作为 current_user；last_seen 变化可在用户页看到 F19:16-23 F20:282-284 F41:10-12
领域/特性 身份/密码重置，动作名 请求重置密码，主体 匿名访客，对象 password reset token、邮件，入口 登录页 Click to Reset It，/auth/reset_password_request，前提和来源 当前用户未认证；邮箱来自 ResetPasswordRequestForm，要求非空且格式正确，操作与结果 按邮箱查询 User；若存在生成 JWT 并调用密码重置邮件发送；无论是否找到用户都闪现 Check your email for the instructions to reset your password 并跳登录页 F11:39-42 F12:55-70 F10:6-15 F20:181-193
动作 请求重置密码，来源类型 existing，业务数据 User，具体来源 提交表单中的 email F12:59-64
动作 请求重置密码，结果类型 success，反馈位置 登录页，条件 表单合法且流程完成，实际反馈 统一闪现 Check your email for the instructions to reset your password；找到用户时邮件包含外部重置 URL F12:61-70 F10:6-15
动作 请求重置密码，结果类型 invalid，反馈位置 重置请求表单，条件 邮箱缺失或格式错误，实际反馈 停留表单并显示字段校验错误；未找到邮箱时源码仍给统一成功提示，不暴露是否存在 F11:39-42 F12:59-70
动作 请求重置密码，发起方 应用，接收方 邮件系统，操作 构造重置邮件，模式 async，映射 映射 subject 为 [Microblog] Reset Your Password，sender 为 ADMINS[0]，recipient 为 User.email，正文和 HTML 均带 token URL，结果和消费 默认启动线程发送；邮件实际投递取决于 MAIL_SERVER 等环境配置，源码未确认投递完成 F10:6-15 F14:12-24 F47:15-20
领域/特性 身份/密码重置，动作名 提交新密码，主体 匿名访客，对象 User、password reset token，入口 邮件中的 /auth/reset_password/<token>，前提和来源 用户必须未认证；token 经 JWT 解码、签名和 exp 校验，并取出 User.id，操作与结果 填写 password 和 password2；成功后写入新 password_hash、提交数据库、闪现 Your password has been reset. 并跳登录页 F11:44-47 F12:72-85 F20:186-193
动作 提交新密码，字段或主题 token，生效处 verify_reset_password_token，条件 访问重置 URL 时，规则及边界 SECRET_KEY 不匹配、过期、缺少 reset_password 或其他解码异常均返回无 User；无效 token 直接跳首页，不显示密码表单 F12:72-79 F20:186-193
动作 提交新密码，结果类型 expired，反馈位置 首页，条件 token 无效或已过期，实际反馈 不修改 User，直接重定向 main.index F12:72-79 F20:186-193
动作 提交新密码，结果类型 success，反馈位置 登录页，条件 token 有效且两次新密码一致，实际反馈 更新 password_hash，提交后闪现 Your password has been reset. F11:44-47 F12:79-85
领域/特性 用户资料，动作名 查看用户资料，主体 已登录用户，对象 User、Post，入口 /user/<username>，帖子用户名链接或 Profile，前提和来源 当前用户必须已登录；username 来自 URL，用户不存在时触发 404，操作与输入 查询目标 User，按 Post.timestamp 倒序分页展示头像、用户名、简介、最近在线时间、关注数、被关注数及其帖子，后果 目标用户页显示其资料和帖子；查看自己的页面还显示 Edit your profile 和 Export your posts F19:71-86 F41:4-18
领域/特性 用户资料，动作名 修改个人资料，主体 已登录用户，对象 User，入口 自己的 /edit_profile，前提和来源 当前用户是 Flask-Login 的 current_user；GET 时表单预填当前 username 和 about_me，操作与输入 提交 username 和 about_me；username 非空且变更时查重，成功写回 User 并提交，后果 闪现 Your changes have been saved. 并回到编辑资料页 F18:11-27 F19:97-111
动作 修改个人资料，字段或主题 about_me，生效处 EditProfileForm，条件 表单校验，规则及边界 允许空值，最大 140 字符；限制在 WTForms 表单侧，数据库列为 String(140) F18:11-15 F20:104-105
动作 修改个人资料，字段或主题 username，生效处 EditProfileForm，条件 新值不同于原用户名时，规则及边界 必填；仅检查是否已有其他 User 使用该值；数据库列同时声明唯一 F18:17-27 F20:99-100
动作 修改个人资料，结果类型 invalid，反馈位置 编辑资料表单，条件 username 为空、超过 about_me 长度或新用户名冲突，实际反馈 不提交 User，页面显示对应校验错误 F18:11-27 F19:100-111
领域/特性 社交关系，动作名 关注用户，主体 已登录用户，对象 followers、User，入口 目标用户页或用户弹窗的 Follow 按钮，POST /follow/<username>，前提和来源 EmptyForm 通过校验；username 来自目标页面 URL；目标 User 必须存在且不能是 current_user，操作与输入 调用 current_user.follow，只有尚未关注时写入 follower_id 与 followed_id，提交数据库，后果 回到目标用户页，闪现 You are following <username>!；关注数及首页信息流后续受影响 F19:114-133 F20:144-154 F41:19-25
领域/特性 社交关系，动作名 取消关注用户，主体 已登录用户，对象 followers、User，入口 目标用户页或用户弹窗的 Unfollow 按钮，POST /unfollow/<username>，前提和来源 EmptyForm 通过校验；目标 User 必须存在且不能是 current_user，操作与输入 调用 current_user.unfollow，只有已关注时移除关系，提交数据库，后果 回到目标用户页，闪现 You are not following <username>.；关注数及首页信息流后续受影响 F19:135-153 F20:144-154 F41:19-32
动作 关注用户，结果类型 invalid，反馈位置 首页或目标用户页，条件 表单校验失败、目标用户不存在或目标为自己，实际反馈 失败时通常重定向首页；不存在提示 User <username> not found.，自关注提示 You cannot follow yourself! F19:114-133
动作 取消关注用户，结果类型 invalid，反馈位置 首页或目标用户页，条件 表单校验失败、目标用户不存在或目标为自己，实际反馈 失败时通常重定向首页；不存在提示 User <username> not found.，自取消提示 You cannot unfollow yourself! F19:135-153
领域/特性 API 认证，动作名 获取 API token，主体 已注册 User，对象 token，入口 POST /api/tokens，前提和来源 请求必须以 HTTP Basic Auth 提供 username 和 password；按 username 查询 User 并校验密码，操作与结果 调用 get_token；已有 token 且剩余有效期超过 60 秒则复用，否则生成 32 个十六进制字符并设置默认 3600 秒有效期，提交后返回 token F5:11-16 F7:6-11 F20:259-267
动作 获取 API token，字段或主题 token 复用窗口，生效处 User.get_token，条件 Basic Auth 已通过，规则及边界 token_expiration 大于当前 UTC 时间加 60 秒时复用；否则重新生成 token 并把过期时间设为当前时间加 3600 秒 F20:259-267
动作 获取 API token，结果类型 success，反馈位置 API 响应体，条件 Basic Auth 凭据有效，实际反馈 返回 JSON 对象 token；源码未声明额外过期字段 F7:6-11
动作 获取 API token，结果类型 denied，反馈位置 API 响应，条件 用户名不存在或密码不匹配，实际反馈 HTTPBasicAuth 调用 error_response，返回对应 HTTP 状态和 error 文本 F5:11-20 F6:6-11
领域/特性 API 认证，动作名 撤销 API token，主体 拥有有效 token 的 User，对象 token，入口 DELETE /api/tokens，前提和来源 请求必须通过 Token Auth；token 必须匹配 User 且未过期，操作与输入 将 token_expiration 设为当前 UTC 时间减 1 秒并提交，后果 返回空响应，HTTP 204；原 token 随后不再通过有效期检查 F7:14-18 F20:269-279
动作 撤销 API token，结果类型 denied，反馈位置 API 响应，条件 缺少 token、token 不存在或已过期，实际反馈 Token Auth 返回统一错误响应；不会撤销其他 User 的 token F5:23-29 F20:273-279
领域/特性 API 用户，动作名 公开创建 User，主体 匿名 API 客户端，对象 User，入口 POST /api/users，前提和来源 无 Token Auth 装饰器；JSON 必须包含 username、email、password，操作与输入 检查必填项、username 和 email 重复；调用 from_dict(new_user=True)，写入 User 并提交，后果 返回 User.to_dict()、HTTP 201 及 Location 指向 /api/users/<id> F8:45-61 F20:231-257
动作 公开创建 User，字段或主题 username、email，生效处 API create_user，条件 收到 JSON 后，规则及边界 两者均以数据库查询查重；模型列还声明 unique；重复时返回 400 及 please use a different username 或 please use a different email address F8:48-57 F20:98-105
动作 公开创建 User，字段或主题 API 输入字段，生效处 User.from_dict，条件 创建时，规则及边界 只从 username、email、about_me 取值；password 仅在 new_user 为真时用于 set_password；其他输入字段不进入 User F20:252-257
动作 公开创建 User，结果类型 invalid，反馈位置 API 响应，条件 JSON 缺 username、email 或 password，或用户名邮箱重复，实际反馈 返回 HTTP 400，JSON error 为 Bad Request，并带具体 message F8:45-55 F6:6-11
领域/特性 API 用户，动作名 获取单个用户，主体 有效 token 的 User，对象 User，入口 GET /api/users/<int:id>，前提和来源 Token Auth 必须通过；id 来自 URL 整数，操作与输入 db.get_or_404 查询 User 并返回 to_dict；调用者身份不要求等于被查询用户，后果 返回公开 User 表示，不包含 email F8:10-14 F20:231-250
领域/特性 API 用户，动作名 分页获取用户，主体 有效 token 的 User，对象 User 集合，入口 GET /api/users?page=&per_page=，前提和来源 Token Auth 必须通过；page 默认 1，per_page 默认 10，最大限制为 100，操作与结果 按 User 查询分页，返回 items、_meta 和 _links；分页链接带 page 和 per_page F8:16-23 F20:63-85
领域/特性 API 用户，动作名 获取关注者，主体 有效 token 的 User，对象 followers、User 集合，入口 GET /api/users/<id>/followers，前提和来源 Token Auth 必须通过；id 先查询 User，page 默认 1，per_page 默认 10，最大 100，操作与结果 分页读取目标 User.followers，返回 User 集合及 self、next、prev 链接 F8:25-33 F20:63-85
领域/特性 API 用户，动作名 获取关注对象，主体 有效 token 的 User，对象 followers、User 集合，入口 GET /api/users/<id>/following，前提和来源 Token Auth 必须通过；id 先查询 User，page 默认 1，per_page 默认 10，最大 100，操作与结果 分页读取目标 User.following，返回 User 集合及 self、next、prev 链接 F8:35-43 F20:63-85
领域/特性 API 用户，动作名 更新本人用户，主体 有效 token 的 User，对象 User，入口 PUT /api/users/<int:id>，前提和来源 Token Auth 必须通过，认证 User.id 必须等于 URL id；JSON 可包含 username、email、about_me，操作与输入 先检查变更后的 username 和 email 是否被其他 User 使用，再调用 from_dict(new_user=False) 并提交，后果 返回更新后的 to_dict；password 字段不会更新密码，email 也不出现在默认返回体 F8:64-80 F20:231-257
动作 更新本人用户，结果类型 denied，反馈位置 API 响应，条件 认证 User.id 与 URL id 不同，实际反馈 abort(403)，不读取或修改目标 User F8:64-69
动作 更新本人用户，结果类型 conflict，反馈位置 API 响应，条件 变更后的 username 或 email 已被其他 User 使用，实际反馈 HTTP 400，返回对应重复字段 message；User 不提交更新 F8:71-79
动作 API User 表示，字段或主题 公开字段，生效处 User.to_dict，条件 单个用户、集合和创建更新响应，规则及边界 包含 id、username、last_seen、about_me、post_count、follower_count、following_count 及 self、followers、following、avatar 链接 F20:231-247
动作 API User 表示，字段或主题 email，生效处 User.to_dict，条件 调用未提供 include_email 时，规则及边界 默认不返回 email；to_dict 虽支持 include_email，但本快照的 API 路由均未传 true F8:13-13 F8:21-22 F8:57-60 F8:79-80 F20:231-250
动作 API 分页，字段或主题 page、per_page，生效处 PaginatedAPIMixin，条件 分页 API 请求，规则及边界 page 默认 1；用户集合和关注集合的 per_page 默认 10，路由将其上限限制为 100；返回 total_pages 和 total_items F8:18-21 F8:28-31 F8:38-41 F20:63-85
领域/特性 错误处理，动作名 返回 Web 或 API 404，主体 访客或已登录请求方，对象 API 响应或 HTML 错误页，入口 不存在的 Web 资源或 API 资源，前提和来源 按 Accept 中 application/json 与 text/html 的优先关系选择响应；API 偏好时返回 JSON error，否则渲染 404 页面，操作与结果 Web 分支显示 Not Found 和 Back；API 分支返回 HTTP 404 JSON F16:7-16 F35:1-6
领域/特性 错误处理，动作名 返回 Web 或 API 500，主体 请求方，对象 API 响应或 HTML 错误页，入口 发生未处理异常，前提和来源 先回滚数据库；按 Accept 选择统一 JSON 或 HTML 页面，操作与结果 HTML 显示 An unexpected error has occurred 和管理员已通知；JSON 含 error；管理员通知行为仅由页面文案表达，实际发送未在源码实现 F16:19-23 F36:1-7
动作 API 用户调用，发起方 API 客户端，接收方 Flask API 蓝图，操作 提交或查询用户，模式 sync，映射 Basic Auth 映射 username、password；Token Auth 映射 Authorization token；用户路径映射整数 id，分页映射 page、per_page，结果和消费 Flask 同步完成数据库读写并返回 JSON、201、204 或错误状态 F5:11-29 F7:6-18 F8:10-80
动作 获取 API token，读写方式 create，对象 token，变化或使用细节 有效 Basic Auth 后创建或复用 token，提交 User.token 与 token_expiration F7:6-11 F20:259-267
动作 撤销 API token，读写方式 update，对象 token，变化或使用细节 把 token_expiration 更新为当前时间前一秒；token 字符串保留但校验失败 F7:14-18 F20:269-279
动作 修改个人资料，读写方式 update，对象 User，变化或使用细节 将表单 username、about_me 写入 current_user 并提交，email 和 password 不在该 Web 动作中修改 F19:97-111
动作 公开创建 User，读写方式 create，对象 User，变化或使用细节 从 API JSON 创建 User，password 转为 password_hash，提交后由 API 返回公开表示 F8:45-61 F20:252-257
起始动作 登录，目标动作 访问受保护页面，有方向的影响及其范围 成功登录建立的 Web 会话使后续 login_required Web 路由可访问；匿名请求被导向 auth.login F3:21-25 F12:14-30 F19:25-28
起始动作 关注用户，目标动作 查看首页，有方向的影响及其范围 followers，current_user.following_posts 读取当前 User 自己及其关注对象的 Post；取消关注后不再通过关注关系进入首页，但自己的帖子仍保留 F19:41-51 F20:166-179
起始动作 关注用户，目标动作 查看用户资料，有方向的影响及其范围 User 关系状态，目标页根据 current_user.is_following(user) 在 Follow 与 Unfollow 之间切换，并展示关注计数 F19:84-86 F20:144-160 F41:19-32
起始动作 请求重置密码，目标动作 提交新密码，有方向的影响及其范围 password reset token，邮件携带 token URL；只有 JWT 验证成功并能取得对应 User 才进入新密码表单，过期或无效 token 直接回首页 F10:11-15 F12:72-85 F20:181-193
起始动作 获取 API token，目标动作 查询 API 用户，有方向的影响及其范围 token，客户端须把返回 token 作为 Token Auth 凭据；token 过期或被撤销后，用户查询、更新和关系查询均不能通过认证 F5:23-29 F7:6-11 F8:10-80 F20:273-279
目标 注册用户，起点 注册用户，动作 注册用户，交接条件 提交合法 RegistrationForm 后创建 User {username、email、password_hash}，动作 登录，终点 使用新 User 的 username、password 登录 F11:17-37 F12:39-52 F20:134-138
目标 登录，起点 查看首页，动作 登录，交接条件 凭据有效且建立 Web 会话 {User.id、remember_me}，动作 访问受保护首页，终点 以 current_user 读取自己的及关注对象的内容；未认证则结束于登录拦截 F12:20-30 F19:25-51 F3:21-25
目标 查看用户资料，起点 关注用户，动作 查看目标 User，交接条件 目标 URL 的 username 能查到 User {username、current_user.is_following}，动作 用户页 Follow 按钮提交 EmptyForm，终点 写入 followers {follower_id=current_user.id、followed_id=target.id} 并回目标页 F19:71-86 F19:114-133 F20:88-95
目标 查看用户资料，起点 发送私信，动作 查看目标 User，交接条件 目标不是 current_user 时用户页提供 Send private message；目标 username 交给 /send_message/<recipient>，动作 打开发送入口，终点 本批仅确认入口和身份条件；消息创建属于其他功能，目标不存在时由 first_or_404 结束 F19:181-196 F41:34-36
目标 获取 API token，起点 获取单个用户，动作 API 认证，交接条件 Basic Auth 成功返回 token {token}，动作 客户端以 Token Auth 调用 GET /api/users/<id>，终点 返回公开 User 表示 {id、username、统计字段、资源链接}；email 默认不随响应交接 F7:6-11 F8:10-14 F20:231-250
对象 Post，标识依据 数据库 post.id，状态列表 已创建、已发布、可展示、可检索，属性和归属 body、timestamp、user_id、language，归属 author User，正文最长140字符 F20:287-297 F55:19-32
对象 Message，标识依据 数据库 message.id，状态列表 已发送、已接收、已读或未读，属性和归属 sender_id、recipient_id、body、timestamp，发送者和接收者均为 User F20:303-318 F59:19-39
对象 Notification，标识依据 数据库 notification.id，状态列表 已产生、待轮询、被轮询，属性和归属 name、user_id、timestamp、payload_json，归属 User；同名通知新增时替换该用户旧通知 F20:324-335 F19:230-241
对象 Task，标识依据 数据库 task.id 与 RQ job.id，状态列表 未完成、进行中、完成、异常后完成，属性和归属 name、description、user_id、complete，归属 User；进度另存于 RQ job.meta F20:338-355 F22:15-26
领域/特性 主页/信息流，能力 查看首页信息流，入口 /、/index，导航 Home F19:25-51 F28:25-29
领域/特性 内容/发帖，能力 发布帖子，入口 登录后的首页表单 F18:33-37 F19:25-40
领域/特性 内容/探索，能力 浏览全站帖子，入口 /explore，导航 Explore F19:54-68 F28:25-29
领域/特性 内容/个人主页，能力 查看用户帖子与资料，入口 /user/<username>、帖子作者链接、导航 Profile F19:71-86 F23:3-11 F28:55-58
领域/特性 内容/搜索，能力 搜索帖子，入口 导航栏 Search 表单和 /search F18:39-48 F19:165-179 F28:32-37
领域/特性 社交/私信，能力 发送私信，入口 用户页 Send private message 和 /send_message/<recipient> F19:181-196 F41:34-36
领域/特性 社交/消息，能力 查看收到的私信，入口 导航 Messages 和 /messages F19:199-216 F28:46-54
领域/特性 内容/翻译，能力 翻译帖子正文，入口 帖子卡片中的 Translate F23:17-27
领域/特性 内容/导出，能力 导出自己的帖子，入口 自己的用户页 Export your posts F19:219-227 F41:14-18
领域/特性 用户交互/弹窗，能力 加载用户弹窗，入口 帖子用户名的悬停或聚焦 F23:9-15 F28:114-142
领域/特性 内容/发帖，动作名 发布帖子，主体 已登录用户，对象 Post，入口 首页 / 或 /index 的 Say something 表单，前提和来源 current_user 已认证；正文来自 PostForm，必须非空，长度限制在表单侧为1至140字符，操作与输入 提交正文，尝试用 langdetect.detect 识别语言；失败时语言写为空字符串；创建 Post，作者为 current_user，提交数据库，后果 闪现 Your post is now live!，重定向首页；帖子随后可进入该用户首页流、探索、个人页和搜索索引 F18:33-37 F19:25-40 F20:287-297
动作 发布帖子，字段或主题 post，生效处 PostForm，条件 提交首页表单时，规则及边界 DataRequired 要求非空，Length 在表单侧限制最短1、最长140；数据库 body 为 String(140) F18:33-37 F20:289-292
动作 发布帖子，字段或主题 language，生效处 发帖路由，条件 正文提交后，规则及边界 由 langdetect.detect 从正文推断；LangDetectException 时回退为空字符串；没有源码说明其他检测异常的处理 F19:29-35 F20:295-295
动作 发布帖子，来源类型 session，业务数据 作者，具体来源 当前登录状态，作者直接取 current_user，不由表单或请求体传入 F19:35-36
动作 发布帖子，来源类型 input，业务数据 正文，具体来源 PostForm.post.data，输入来自首页表单，校验通过后写入 Post.body F18:33-37 F19:29-35
动作 发布帖子，结果类型 success，反馈位置 首页闪现消息，条件 正文校验和数据库提交成功，实际反馈 显示 Your post is now live! 并回到首页，首页重新按信息流查询帖子 F19:35-51
动作 发布帖子，结果类型 invalid，反馈位置 首页表单，条件 正文为空或超过140字符，实际反馈 不创建帖子，继续渲染首页并保留表单校验反馈 F18:33-37 F19:29-51
动作 发布帖子，读写方式 create，对象 Post，变化或使用细节 正文发布，创建 body、author、language；timestamp 由模型默认取当前 UTC 时间；提交后搜索事件监听器将新增可检索对象交给索引同步 F19:35-38 F20:287-297 F20:33-51
领域/特性 主页/信息流，动作名 查看首页信息流，主体 已登录用户，对象 Post，入口 导航 Home 或访问 /、/index，前提和来源 current_user 由 Web 会话提供；页面分页参数来自 query string，默认 page 为1；每页大小来自 POSTS_PER_PAGE，配置默认25，操作与输入 查询 current_user.following_posts，按帖子时间倒序；返回首页模板和前后页链接，后果 展示当前用户自己的帖子及其关注对象的帖子，不展示未关注用户的帖子；页面标题为 Home F19:25-51 F20:166-179 F47:21-25
领域/特性 内容/探索，动作名 浏览全站帖子，主体 已登录用户，对象 Post，入口 导航 Explore 或 /explore，前提和来源 必须登录；page 来自 query string，默认1；每页使用 POSTS_PER_PAGE，默认25，操作与输入 不使用关注关系，查询全部 Post 并按 timestamp 倒序分页，后果 页面标题为 Explore，展示全站帖子；有下一页或上一页时生成分页链接 F19:54-68 F37:9-23 F47:21-25
动作 查看首页信息流，字段或主题 范围，生效处 following_posts，条件 每次读取首页时，规则及边界 查询条件为作者是当前用户，或作者的 followers 中包含当前用户；按时间倒序并按 Post 分组 F20:166-179
起始动作 关注用户，目标动作 查看首页信息流，有方向的影响及其范围 关注关系写入后，目标用户新旧帖子都能通过 following_posts 进入当前用户首页；取消关系后目标帖子不再因关注关系进入，但当前用户自己的帖子仍进入 F19:127-130 F19:147-150 F20:166-179
起始动作 发布帖子，目标动作 查看首页信息流，有方向的影响及其范围 新 Post 以作者和 timestamp 参与首页查询；作者本人可见，作者的关注者也可见 F19:35-42 F20:166-179
领域/特性 内容/个人主页，动作名 查看用户帖子与资料，主体 已登录用户，对象 User、Post，入口 访问 /user/<username>、帖子作者链接或 Profile，前提和来源 username 来自路径；目标 User 不存在时 first_or_404；page 默认1，每页使用 POSTS_PER_PAGE，操作与输入 按目标 User 的 posts 查询并按 timestamp 倒序；展示头像、用户名、about_me、最近在线、关注数、被关注数和帖子，后果 自己的页面显示 Edit your profile 和 Export your posts；他人页面根据关系显示 Follow 或 Unfollow，并提供私信入口 F19:71-86 F41:4-37
领域/特性 用户交互/弹窗，动作名 加载用户弹窗，主体 已登录用户，对象 User，入口 帖子卡片中带 user_popup class 的用户名链接，前提和来源 浏览器在悬停或聚焦时延迟500毫秒发起 /user/<username>/popup；目标 username 来自链接文字，操作与输入 请求返回用户弹窗 HTML，客户端写入 Bootstrap popover；已加载的同一弹窗不重复请求，后果 弹窗显示头像、用户名、简介、最近在线、关注数和被关注数；他人弹窗带 Follow 或 Unfollow F23:9-15 F28:114-142 F42:1-27
领域/特性 内容/搜索，动作名 搜索帖子，主体 已登录用户，对象 Post，入口 导航栏 GET 表单 action /search，前提和来源 搜索词来自 query string q；SearchForm 要求非空，并主动以 request.args 作为 formdata，同时关闭该表单的 CSRF 校验，操作与输入 以 q、page 和 POSTS_PER_PAGE 调用 Post.search；搜索成功时渲染搜索结果并生成上一页或下一页链接，后果 结果按搜索服务返回的命中顺序重新读取 Post；搜索页面标题为 Search Results F18:39-48 F19:165-179 F39:1-17 F20:19-30
动作 搜索帖子，字段或主题 q，生效处 SearchForm，条件 访问 /search 时，规则及边界 q 必须通过 DataRequired；缺失或空值时重定向 Explore，不进入搜索查询 F18:39-48 F19:165-170
动作 搜索帖子，字段或主题 page，生效处 搜索路由，条件 存在有效 q 时，规则及边界 page 默认1；下一页以 total 是否大于 page 乘 POSTS_PER_PAGE 判断，上一页仅在 page 大于1时提供 F19:170-178
动作 搜索帖子，来源类型 configuration，业务数据 每页数量，具体来源 Config.POSTS_PER_PAGE，搜索、首页、探索、个人页和消息页共用配置，默认值为25 F19:171-176 F47:21-25
动作 搜索帖子，读写方式 read，对象 Post，变化或使用细节 查询结果，Post.search 先由 ElasticSearch 返回 id 和 total，再按这些 id 读取数据库 Post 并保持命中顺序 F20:19-30
动作 搜索帖子，结果类型 invalid，反馈位置 Explore 页面，条件 SearchForm.q 缺失或为空，实际反馈 不显示搜索结果，重定向到 Explore F19:165-170
动作 搜索帖子，结果类型 empty，反馈位置 搜索结果页面，条件 搜索服务返回 total 为0，实际反馈 Post.search 返回空列表和0，搜索页仍按模板渲染，页面无帖子卡片 F20:21-24 F39:1-7
动作 搜索帖子，结果类型 failure，反馈位置 搜索查询，条件 ELASTICSEARCH_URL 未配置，实际反馈 应用不创建 Elasticsearch 客户端，query_index 返回空列表和0；源码未提供其他错误提示 F3:41-43 F21:19-28
动作 发布帖子，发起方 应用提交事件，接收方 ElasticSearch，操作 写入 Post 后的 SearchableMixin after_commit，模式 async，映射 Post 的 searchable 字段为 body，索引名为 post，文档 id 映射为 Post.id，结果和消费 新增或更新对象调用 Elasticsearch.index；删除对象调用 delete；调用是否成功依赖外部服务 F20:19-22 F20:33-51 F21:4-16
领域/特性 社交/私信，动作名 发送私信，主体 已登录用户，对象 Message、Notification，入口 目标用户页的 Send private message 或 /send_message/<recipient>，前提和来源 recipient 来自 URL 并通过 User 查询；目标不存在时 first_or_404；正文来自 MessageForm，要求非空且长度为1至140字符，操作与输入 创建 Message，sender 为 current_user，recipient 为目标 User；为目标用户写入 unread_message_count 通知并提交，后果 发送者闪现 Your message has been sent! 并回到目标用户页；接收者的导航未读数和轮询通知可更新 F18:50-54 F19:181-196 F20:303-318
动作 发送私信，字段或主题 message，生效处 MessageForm，条件 提交私信时，规则及边界 DataRequired 要求非空，Length 在表单侧限制1至140；Message.body 数据库列为 String(140) F18:50-54 F20:307-311
动作 发送私信，来源类型 session，业务数据 发送者，具体来源 current_user，发送者不是表单字段，直接取当前 Web 登录用户 F19:187-188
动作 发送私信，来源类型 input，业务数据 接收者，具体来源 URL recipient，recipient 先按 User.username 查询，得到 Message.recipient 对象 F19:181-188
动作 发送私信，读写方式 create，对象 Message，变化或使用细节 正文提交成功，创建 sender_id、recipient_id、body、timestamp；timestamp 使用模型默认当前 UTC 时间 F19:187-190 F20:303-318
动作 发送私信，读写方式 create，对象 Notification，变化或使用细节 消息提交成功，调用接收者 add_notification，name 为 unread_message_count，payload 为当前未读数量；同名旧通知先删除 F19:190-192 F20:195-207
动作 发送私信，结果类型 success，反馈位置 发送者目标用户页，条件 表单校验和数据库提交成功，实际反馈 闪现 Your message has been sent! 并重定向 /user/<recipient> F19:193-196
动作 发送私信，结果类型 invalid，反馈位置 发送私信表单，条件 正文为空或超出1至140字符，实际反馈 不创建 Message，继续渲染 send_message.html 并显示表单错误 F18:50-54 F19:183-196
动作 发送私信，结果类型 failure，反馈位置 目标用户查询，条件 recipient 不存在，实际反馈 first_or_404 结束请求，具体 Web 或 JSON 错误形式取决于 Accept F19:181-185 F16:7-16
领域/特性 社交/消息，动作名 查看收到的私信，主体 已登录用户，对象 Message，入口 导航 Messages 或 /messages，前提和来源 进入页面时 current_user.last_message_read_time 更新为当前 UTC 时间，并写入 unread_message_count 为0；page 默认1，操作与输入 读取 current_user.messages_received，按 Message.timestamp 倒序分页并渲染 messages.html，后果 当前用户看到收到的消息；导航未读数清零，前端后续轮询可见为隐藏或0 F19:199-216 F20:123-126 F20:195-200 F28:46-54
动作 查看收到的私信，字段或主题 未读判定，生效处 User.last_message_read_time，条件 计算未读数时，规则及边界 last_message_read_time 为空按1900年1月1日处理，统计 recipient 为当前用户且 timestamp 晚于该时间的 Message F20:195-200
动作 查看收到的私信，字段或主题 分页链接，生效处 messages.html，条件 消息列表有前后页时，规则及边界 路由计算 next_url 和 prev_url，但模板中的两个链接固定为 #，没有使用传入 URL F19:205-216 F38:8-20
动作 查看收到的私信，结果类型 success，反馈位置 消息页面及导航，条件 进入 /messages，实际反馈 消息按时间倒序展示；last_message_read_time 和 unread_message_count 已更新为已读状态 F19:199-216
动作 查看收到的私信，结果类型 partial，反馈位置 消息分页，条件 消息超过一页，实际反馈 路由计算分页状态，但页面按钮 href 为 #，源码未实现可用的分页跳转 F19:205-216 F38:8-20
起始动作 发送私信，目标动作 查看收到的私信，有方向的影响及其范围 Message 以 recipient 归属接收者；发送成功后进入该接收者的 received 关系，消息页可按时间读取 F19:187-190 F20:123-126 F19:205-208
起始动作 发送私信，目标动作 刷新未读通知，有方向的影响及其范围 消息发送完成，接收者的 unread_message_count 通知携带新的数量；浏览器轮询后更新导航徽标，通知本身不是消息读取完成 F19:190-192 F28:144-175
起始动作 查看收到的私信，目标动作 刷新未读通知，有方向的影响及其范围 进入消息页后将未读计数置0；后续轮询收到的通知可把导航徽标设为0或隐藏 F19:201-204 F28:144-175
领域/特性 内容/翻译，动作名 翻译帖子正文，主体 已登录用户，对象 翻译结果，入口 帖子卡片上的 Translate 链接，前提和来源 仅当 Post.language 存在且不等于 g.locale 时显示；语言来自帖子发布时的检测结果，目标语言来自当前请求选定的 locale，操作与输入 浏览器读取帖子原文，POST /translate 发送 text、source_language、dest_language；服务端调用 translate 并返回 text，后果 先在卡片翻译区域显示 loading.gif；完成后用返回 text 替换该区域内容 F19:156-162 F23:17-27 F28:98-112
动作 翻译帖子正文，来源类型 session，业务数据 目标语言，具体来源 g.locale，before_request 为每次请求设置 g.locale，来源是 Accept-Language 与 Config.LANGUAGES 的最佳匹配 F3:17-19 F19:16-23
动作 翻译帖子正文，来源类型 existing，业务数据 源语言，具体来源 Post.language，帖子卡片仅在已有 language 且不同于当前 locale 时提供入口 F23:17-27
动作 翻译帖子正文，发起方 浏览器，接收方 Flask /translate，操作 翻译请求，模式 sync，映射 JSON 字段 text 映射原文，source_language 映射 Post.language，dest_language 映射 g.locale，结果和消费 路由返回 JSON text，浏览器异步等待后写入 translation 元素；源码未处理浏览器网络异常 F19:156-162 F28:98-112
动作 翻译帖子正文，结果类型 success，反馈位置 帖子翻译区域，条件 外部翻译服务返回HTTP 200，实际反馈 返回译文，浏览器将译文写入 translation 区域 F43:14-21 F28:109-112
动作 翻译帖子正文，结果类型 failure，反馈位置 帖子翻译区域，条件 未配置 MS_TRANSLATOR_KEY 或外部服务返回非200，实际反馈 服务端返回可翻译为当前语言的 Error: the translation service is not configured. 或 Error: the translation service failed.；仍以 text 返回 F43:6-21
动作 翻译帖子正文，结果类型 denied，反馈位置 翻译入口，条件 帖子语言为空或已等于当前 locale，实际反馈 卡片不显示 Translate 链接；路由本身没有额外语言校验 F23:17-27 F19:156-162
领域/特性 内容/导出，动作名 导出自己的帖子，主体 已登录用户，对象 Task、Post、邮件附件，入口 自己的用户页 Export your posts，前提和来源 仅自己的用户页显示入口；若当前用户已有未完成的 export_posts 任务则不显示链接，直接访问路由会产生进行中提示，操作与输入 无进行中任务时创建 export_posts RQ 任务和 Task，提交后重定向自己的用户页；任务完成范围由异步 worker 决定，后果 页面显示 Exporting posts... 和任务进度；完成时向用户邮箱发送 posts.json 附件 F19:219-227 F41:14-18 F20:209-224 F22:28-55
动作 导出自己的帖子，字段或主题 进行中条件，生效处 Task，条件 导出入口和路由，规则及边界 get_task_in_progress 按 name 为 export_posts 且 complete 为False判断；同一用户已有此状态时不重复入队 F19:222-226 F20:217-224
动作 导出自己的帖子，读写方式 create，对象 Task，变化或使用细节 路由受理导出，enqueue app.tasks.export_posts，传入 current_user.id；以 RQ job id 创建 Task，description 为 Exporting posts...，complete 默认False F19:222-227 F20:209-215 F20:338-345
动作 导出自己的帖子，发起方 Flask 路由，接收方 Redis/RQ worker，操作 创建异步导出任务，模式 async，映射 current_user.id 映射任务参数；Task.id 映射 RQ job id，任务名映射 app.tasks.export_posts，结果和消费 任务立即入队并返回用户页；实际遍历、进度、附件和邮件由 worker 完成 F19:222-227 F20:209-215 F2:1-2 F22:28-55
动作 导出自己的帖子，读写方式 read，对象 Post，变化或使用细节 worker 导出数据，按 user.posts 查询并按 Post.timestamp 正序读取；每项只写 body 和 timestamp，时间追加 Z F22:28-42
动作 导出自己的帖子，结果类型 pending，反馈位置 自己的用户页，条件 任务已创建但尚未完成，实际反馈 显示任务 description Exporting posts... 和从 RQ job.meta 读取的进度，初始进度可为0 F20:347-355 F28:67-76 F22:15-25
动作 导出自己的帖子，结果类型 success，反馈位置 用户邮箱，条件 worker 遍历完成且邮件发送成功，实际反馈 同步发送主题 [Microblog] Your blog posts，附件名 posts.json，类型 application/json，内容为包含 posts 数组的格式化 JSON F22:34-51 F31:1-4 F32:1-7
动作 导出自己的帖子，结果类型 failure，反馈位置 任务状态和日志，条件 worker 任意异常，实际反馈 捕获异常后将进度设为100并记录 Unhandled exception；finally 再设为100并完成 Task，源码未向用户页提供失败提示或重试结果 F22:44-55
动作 发送私信，发起方 应用，接收方 通知轮询接口，操作 接收者浏览器轮询，模式 sync，映射 GET /notifications?since=时间戳；返回 name、data、timestamp，查询当前用户且 timestamp 大于 since 的通知，结果和消费 浏览器按 name 消费 unread_message_count 和 task_progress，并把每条 timestamp 作为下一次 since；默认每10秒轮询 F19:230-241 F28:157-175
动作 查看收到的私信，发起方 浏览器，接收方 导航消息徽标，操作 消费 unread_message_count，模式 sync，映射 Notification.data 为未读数量，映射到 message_count 元素，结果和消费 设置数字并按是否为零切换 visible 或 hidden F20:202-207 F28:144-148 F28:165-167
动作 导出自己的帖子，发起方 任务 worker，接收方 通知轮询接口，操作 发布 task_progress，模式 async，映射 payload 为 task_id 和 progress；name 为 task_progress，结果和消费 浏览器按 task_id 找到任务进度元素并更新百分比；进度达到100时 Task.complete 设为True F22:15-26 F28:150-154 F28:168-173
目标 发布帖子，起点 登录，动作 发布帖子，交接条件 首页提供 PostForm {post}，动作 发布帖子，终点 首页显示新 Post，并按当前用户和关注关系进入相应信息流 F12:20-30 F19:25-51 F20:166-179
目标 发布帖子，起点 查看首页信息流，动作 查看用户资料，交接条件 用户点击帖子作者链接 {post.author.username}，动作 查看用户资料，终点 目标 username 交给 /user/<username>，看到该作者资料和按时间倒序的帖子 F23:3-5 F19:71-86
目标 发布帖子，起点 搜索帖子，动作 搜索帖子，交接条件 提交正文后由提交事件同步索引 {Post.id、body}，动作 搜索帖子，终点 搜索服务返回命中 id，再从数据库读取对应 Post；未配置搜索服务时结果为空 F20:33-51 F20:19-30 F21:19-28
目标 发布帖子，起点 翻译帖子正文，动作 翻译帖子正文，交接条件 帖子保留语言 {Post.language} 且与当前 locale 不同，动作 翻译帖子正文，终点 卡片出现 Translate，浏览器交接 {text、source_language、dest_language}，结果写回翻译区域 F19:29-38 F23:17-27 F28:98-112
目标 查看用户资料，起点 关注用户，动作 关注用户，交接条件 目标页面确认 User 存在且目标不是 current_user，动作 关注用户，终点 提交 {follower_id=current_user.id、followed_id=target.id} 后返回目标页，后续目标帖子可进入首页流 F19:71-86 F19:114-133 F20:88-95 F20:166-179
目标 查看用户资料，起点 发送私信，动作 发送私信，交接条件 目标页提供入口且 recipient username 能查到 User {recipient}，动作 发送私信，终点 打开 MessageForm，提交 {body、sender=current_user、recipient=target} 后形成接收者消息和未读通知 F41:34-36 F19:181-196 F20:303-318
目标 发送私信，起点 刷新未读通知，动作 查看收到的私信，交接条件 接收者收到 Notification {name=unread_message_count、data=数量}，动作 查看收到的私信，终点 进入 /messages，更新时间边界并将 unread_message_count 置0，再读取 recipient 的 Message 集合 F19:190-216 F20:195-207
目标 导出自己的帖子，起点 发送导出任务，动作 导出自己的帖子，交接条件 用户页没有未完成 export_posts Task，动作 发送导出任务，终点 创建 {Task.id=RQ job id、user_id=current_user.id、name=export_posts} 并交给 worker F19:219-227 F20:209-224
目标 发送导出任务，起点 任务完成，动作 接收导出邮件，交接条件 worker 以 User.id 读取本人帖子并生成 {posts:[{body、timestamp}]}，动作 任务完成，终点 同步邮件交接到 user.email，附件为 posts.json；异常出口仍将任务标记完成但不保证邮件到达 F22:28-55 F20:338-355
领域/特性 运行/应用，能力 启动应用服务，入口 Docker ENTRYPOINT、Procfile web、Supervisor microblog 进程 F1:7-16 F2:1-2 F46:1-12 F50:1-8
领域/特性 运行/应用，动作名 创建应用实例，主体 应用进程，对象 Flask 应用、数据库、认证、邮件、时间、国际化、Redis、任务队列、可选 ElasticSearch，业务说明 应用工厂从 Config 读取配置并初始化扩展，注册错误、认证、主页、CLI 和 API 蓝图，后续与边界 创建 Flask 应用并提供 Web、API、CLI 路由；ElasticSearch 仅在 ELASTICSEARCH_URL 非空时创建，Redis 队列始终按 REDIS_URL 创建 F3:31-60
动作 启动应用服务，发起方 Gunicorn，接收方 Flask 应用，操作 启动，模式 sync，映射 Gunicorn 加载 microblog:app；容器启动脚本绑定 :5000，Supervisor 绑定 localhost:8000，结果和消费 Web 请求进入 Flask 应用；实际进程数和端口分别由启动配置决定 F46:11-12 F50:1-8
动作 Nginx 反向代理，发起方 Gunicorn，接收方 浏览器，操作 HTTP 请求，模式 sync，映射 443 location 将请求 proxy_pass 到 http://localhost:8000，并转发 Host、真实地址和转发地址，结果和消费 应用请求由 Gunicorn 处理；80 端口请求按原 URI 重定向到 HTTPS F48:1-30
动作 Nginx 静态文件，发起方 静态文件目录，接收方 浏览器，操作 GET /static，模式 sync，映射 /static 由 alias /home/ubuntu/microblog/app/static 直接提供，不转发应用，结果和消费 静态资源命中时由 Nginx 返回；文件是否存在源码未确认 F48:23-37
领域/特性 运行/数据库，动作名 执行数据库迁移，主体 数据库 schema，对象 迁移文件、SQLAlchemy metadata，业务说明 应用启动脚本循环执行 flask db upgrade，失败每5秒重试；Procfile web 也先执行一次，后续与边界 迁移成功后才执行 Gunicorn；迁移是否在目标环境完成、数据库是否可连接依赖环境 F46:3-12 F2:1-2
动作 执行数据库迁移，字段或主题 失败重试，生效处 boot.sh，条件 flask db upgrade 返回非0，规则及边界 输出 Deploy command failed, retrying in 5 secs...，持续重试，不启动 Gunicorn F46:3-12
动作 执行数据库迁移，读写方式 update，对象 数据库 schema，变化或使用细节 按 Alembic revision 链执行升级；迁移环境从当前应用配置取得 SQLALCHEMY_DATABASE_URI 和 metadata，迁移文件定义表、字段、索引和外键；不会在本次静态阅读中声称已执行 F52:7-24 F52:68-87
对象 配置，标识依据 环境变量与默认配置，状态列表 未设置、已设置、配置缺失、配置启用，属性和归属 SECRET_KEY、SERVER_NAME、数据库、日志、邮件、语言、翻译、搜索、Redis、分页等运行参数 F47:8-25
领域/特性 运行/配置，动作名 选择数据库，主体 应用进程，对象 SQLAlchemy 数据库，业务说明 DATABASE_URL 来自环境变量，并把 postgres:// 替换为 postgresql://；缺失时回退到应用目录下 app.db SQLite，后续与边界 数据库连接和实际数据库内容依赖环境；源码只确认 URI 选择规则 F47:11-13
动作 选择数据库，来源类型 configuration，业务数据 数据库地址，具体来源 环境变量 DATABASE_URL 或默认路径 F47:11-13
领域/特性 运行/配置，动作名 选择语言环境，主体 每次请求，对象 当前请求 locale，业务说明 Accept-Language 与 Config.LANGUAGES 的最佳匹配；配置语言固定为 en、es，后续与边界 g.locale 供模板和翻译目标语言使用；实际编译产物和浏览器语言协商结果未确认 F3:17-19 F19:16-23 F47:21-21
动作 选择语言环境，字段或主题 LANGUAGES，生效处 configuration，条件 应用配置，规则及边界 可选语言仅为 en 和 es；源码快照可见西班牙语 messages.po，未提供中文语言资源 F44:13-15 F47:21-21
领域/特性 运行/日志，动作名 记录生产日志，主体 非 debug 且非 testing 的应用，对象 SMTPHandler、标准输出或日志文件，业务说明 应用创建时按 MAIL_SERVER 和 LOG_TO_STDOUT 条件配置错误邮件或日志处理器，后续与边界 MAIL_SERVER 存在时错误邮件目标为 ADMINS；LOG_TO_STDOUT 真值时写标准输出，否则创建 logs/microblog.log 并轮转；实际目录、SMTP 和管理员收件情况依赖环境 F3:61-95 F47:14-20
动作 记录生产日志，字段或主题 邮件错误通知，生效处 configuration，条件 MAIL_SERVER，规则及边界 MAIL_SERVER 非空时安装 SMTPHandler；MAIL_USERNAME 或 MAIL_PASSWORD 任一存在才设置认证；MAIL_USE_TLS 非空才启用 TLS，未配置 MAIL_SERVER 时不安装错误邮件处理器 F3:61-75 F47:15-20
领域/特性 运行/邮件，动作名 发送应用邮件，主体 应用动作，对象 密码重置邮件或导出邮件，业务说明 邮件调用默认在线程中发送，sync=True 时在当前调用中发送，后续与边界 邮件对象包含主题、发件人、收件人、纯文本和 HTML；实际投递依赖 MAIL_SERVER、端口、认证和网络 F14:7-24 F47:15-20
动作 发送应用邮件，字段或主题 异步邮件，生效处 send_email，条件 sync=False 或省略，规则及边界 启动 Thread，在新的应用上下文中调用 mail.send；密码重置使用该默认路径，请求已返回不代表邮件已投递，源码未处理线程发送结果 F10:6-15 F14:12-24
动作 发送应用邮件，字段或主题 同步邮件，生效处 send_email，条件 sync=True，规则及边界 直接调用 mail.send；导出任务使用同步方式发送带附件邮件，worker 的任务完成与邮件调用异常受同一异常处理包围 F14:19-24 F22:44-51
领域/特性 国际化/翻译，动作名 编译翻译资源，主体 部署构建或启动命令，对象 app/translations 下的编译消息，业务说明 Docker 构建执行 flask translate compile；Procfile web 迁移后再次编译，后续与边界 编译命令调用 pybabel compile；是否生成或保留 .mo 产物源码未确认 F1:12-14 F2:1-2 F13:36-40
领域/特性 国际化/翻译，能力 维护翻译资源，入口 CLI，translate init、translate update、translate compile F13:8-40 F45:1-2
领域/特性 国际化/翻译，动作名 更新语言资源，主体 维护者，对象 messages.pot、app/translations，业务说明 translate init 或 update 先从 Python 和 Jinja 文件抽取消息；init 初始化指定语言，update 更新所有语言，后续与边界 命令成功后删除 messages.pot；pybabel 命令失败抛出 RuntimeError，实际执行状态未知 F13:14-34 F45:1-2
动作 更新语言资源，字段或主题 可抽取范围，生效处 configuration，条件 babel.cfg，规则及边界 Python 来源为 app/**.py，Jinja 来源为 app/templates/**.html；抽取关键词为 _l F13:18-21 F45:1-2
领域/特性 运行/搜索，动作名 建立帖子搜索索引，主体 Post 提交或更新，对象 ElasticSearch post 索引，业务说明 SearchableMixin 的 after_commit 处理 session 新增、修改和删除对象；Post searchable 字段为 body，后续与边界 新增或修改 Post 调用 Elasticsearch.index，删除调用 delete；索引调用是否成功依赖 ElasticSearch F20:19-60 F21:4-16
动作 建立帖子搜索索引，发起方 SQLAlchemy 提交事件，接收方 ElasticSearch，操作 Post 数据，模式 sync，映射 Post.id 映射文档 id，body 映射字段，索引名为 post，结果和消费 提交完成后同步调用索引写入或删除；应用不会在代码中补偿失败 F20:33-51 F21:4-16
领域/特性 运行/搜索，动作名 查询帖子索引，主体 已登录搜索用户，对象 ElasticSearch、Post，业务说明 /search 将 q、page 和 POSTS_PER_PAGE 交给 Post.search，后续与边界 ElasticSearch 返回命中 id 和总数，应用再按命中顺序从数据库读取 Post；未配置客户端时返回空结果 F19:165-179 F20:19-30 F21:19-28
动作 查询帖子索引，结果类型 empty，反馈位置 搜索结果页面，条件 ELASTICSEARCH_URL 缺失或索引查询返回零命中，实际反馈 query_index 返回空列表和0，搜索页面正常渲染但没有帖子；源码没有额外的“搜索服务不可用”提示 F3:41-43 F21:19-28 F39:1-7
动作 查询帖子索引，字段或主题 搜索服务错误，生效处 external，条件 ElasticSearch 请求异常，规则及边界 源码仅明确未配置时的空结果；外部请求异常的处理和用户反馈未说明 F21:19-28 F20:19-30
领域/特性 异步任务/导出，动作名 运行导出任务，主体 RQ worker，对象 Task、RQ Job、Post、邮件，业务说明 worker 执行 app.tasks.export_posts，按 user_id 读取用户帖子并生成附件，后续与边界 任务按时间正序逐条处理，保存 body 和 timestamp；完成后同步发 posts.json 邮件；异常被捕获并记录日志 F2:1-2 F22:28-55
动作 运行导出任务，字段或主题 进度，生效处 RQ Job、Task、Notification，条件 每项帖子处理后，规则及边界 worker 将 progress 写入 job.meta，并创建 task_progress 通知；达到100时将 Task.complete 设为True，进度是整数百分比，数据量为0时循环内不会更新但 finally 仍设为100；任务状态和邮件结果不等同 F22:15-26 F22:34-55 F20:338-355
动作 运行导出任务，读写方式 read，对象 Post，变化或使用细节 user.posts 按 timestamp asc 读取，每条导出数据只有 body 和 timestamp，timestamp 为 ISO 字符串并追加 Z，最终形成 posts 数组 F22:28-42
动作 运行导出任务，读写方式 create，对象 邮件附件，变化或使用细节 任务遍历结果，附件名 posts.json，MIME 类型 application/json，内容为缩进格式化的 JSON F22:44-51
动作 运行导出任务，结果类型 success，反馈位置 用户邮箱，条件 帖子遍历完成且 mail.send 成功，实际反馈 收到主题 [Microblog] Your blog posts 的邮件，邮件正文说明包含请求的帖子归档，并附 posts.json F22:44-51 F31:1-4 F32:1-7
动作 运行导出任务，结果类型 failure，反馈位置 任务日志和用户任务状态，条件 遍历、读取或同步发邮件抛出异常，实际反馈 记录 Unhandled exception；异常路径和 finally 都将进度设为100并完成 Task，源码未向用户显示失败或重试结果 F22:44-55
领域/特性 异步任务/通知，动作名 轮询用户通知，主体 已认证 Web 用户，对象 Notification，业务说明 页面脚本每10秒请求 /notifications?since=时间戳，后续与边界 服务端按当前用户和 timestamp 大于 since 查询，返回 name、data、timestamp；浏览器逐条消费并把最新 timestamp 作为下一次 since F19:230-241 F28:157-177
动作 轮询用户通知，发起方 浏览器，接收方 通知接口，操作 通知查询，模式 sync，映射 当前用户会话映射请求主体，since 映射查询下界，结果和消费 返回通知数组；浏览器只处理 unread_message_count 和 task_progress 两类，其他 name 没有前端分支 F19:230-241 F28:157-175
动作 轮询用户通知，读写方式 consume，对象 Notification，变化或使用细节 浏览器消费后不删除通知；同名通知的写入时会删除该用户旧同名通知，浏览器只在内存中推进 since，下一次请求仍依赖数据库 timestamp F20:202-207 F19:230-241 F28:157-175
领域/特性 异步任务/导出，动作名 刷新导出进度，主体 已登录导出用户，对象 Task、Notification，入口 用户页渲染未完成任务，浏览器轮询 task_progress，前提和来源 Notification.data 携带 task_id 和 progress；前端按 task_id 找到对应进度元素并更新百分比，操作与结果 页面显示任务 description 和百分比；完成后 Task.complete 使任务不再作为进行中任务显示，具体下一次页面重读由请求触发 F20:217-224 F20:338-355 F28:67-76 F28:150-154
领域/特性 错误处理/响应，动作名 返回 HTTP 错误，主体 Web 或 API 请求，对象 404、500 响应，业务说明 全局处理器按 Accept 中 application/json 与 text/html 的比较选择 JSON 或 HTML，后续与边界 404 JSON 含 error 和状态码，HTML 显示 Not Found；500 先回滚数据库，HTML 显示异常文案，JSON 使用统一 error 结构 F16:7-23 F6:6-18 F35:1-6 F36:1-7
动作 返回 HTTP 错误，字段或主题 Accept 判断，生效处 wants_json_response，条件 application/json 的质量值不低于 text/html，规则及边界 偏向 JSON 时调用 api_error_response；否则渲染错误模板 F16:7-16
动作 返回 HTTP 错误，字段或主题 500 回滚，生效处 internal_error，条件 发生500，规则及边界 先执行 db.session.rollback()，随后才生成 JSON 或 HTML 响应 F16:19-23
动作 返回 HTTP 错误，结果类型 failure，反馈位置 HTML 500 页面，条件 非 JSON 偏好且发生500，实际反馈 显示 An unexpected error has occurred、The administrator has been notified. Sorry for the inconvenience! 和 Back；管理员实际收到通知未由该处理器实现 F16:19-23 F36:1-7
领域/特性 运行/部署，动作名 启动任务 worker，主体 Supervisor 或 Procfile worker，对象 Redis、RQ 队列 microblog-tasks，业务说明 worker 进程执行 rq worker microblog-tasks；任务路由把函数名和参数交给同名队列，后续与边界 导出任务由独立 worker 消费；worker 是否运行、Redis 是否可用依赖环境 F2:1-2 F20:209-215 F49:1-8
领域/特性 运行/配置，动作名 连接 Redis，主体 应用实例，对象 Redis、RQ Queue，业务说明 REDIS_URL 来自环境变量，缺失时默认 redis://；create_app 创建 Redis 连接和 microblog-tasks 队列，后续与边界 任务入队和 RQ Job 读取依赖可用 Redis；源码未确认连接成功 F3:41-44 F47:23-25
领域/特性 运行/配置，动作名 启用外部翻译，主体 已登录翻译用户，对象 Microsoft Translator，业务说明 POST /translate 将文本和源、目标语言交给 translate；translate 使用 MS_TRANSLATOR_KEY 和固定 westus 区域调用外部接口，后续与边界 HTTP 200 时取 translations[0].text；缺密钥或非200时返回本地化错误文本，浏览器仍接收 text 字段 F19:156-162 F43:6-21 F28:98-112
动作 启用外部翻译，发起方 Flask 应用，接收方 Microsoft Translator，操作 翻译请求，模式 sync，映射 JSON Text 映射为 text；查询参数 from、to 映射 source_language、dest_language；密钥和区域映射请求头，结果和消费 外部服务返回译文或非200；网络异常等未被源码单独处理 F43:10-21
起始动作 发布帖子，目标动作 建立帖子搜索索引，有方向的影响及其范围 帖子搜索，提交成功的 Post 进入 post 索引；ElasticSearch 未配置或写入不可用时，帖子数据库仍可能已提交但搜索不可见 F19:35-38 F20:33-51 F21:4-28
起始动作 发送导出任务，目标动作 运行导出任务，有方向的影响及其范围 异步导出，路由受理只创建 RQ Job 和 Task，不代表附件已生成；需 worker 消费同一队列，异常仍把 Task 标为完成 F19:219-227 F20:209-224 F22:28-55 F2:1-2
起始动作 运行导出任务，目标动作 刷新导出进度，有方向的影响及其范围 用户页，worker 的 progress 先进入 RQ meta，再进入用户 Notification，最后由浏览器轮询消费；轮询或页面未执行时用户看不到实时变化 F22:15-26 F19:230-241 F28:150-175
起始动作 发送密码重置邮件，目标动作 提交新密码，有方向的影响及其范围 身份/密码重置，邮件正文携带 JWT URL；只有签名、有效期和 User.id 校验成功才显示重置表单；邮件实际未投递时无法完成该自然交接 F10:6-15 F12:55-85 F20:181-193 F14:12-24
起始动作 发送私信，目标动作 查看收到的私信，有方向的影响及其范围 社交/消息，消息写入 recipient_id，并生成接收者的 unread_message_count 通知；进入 /messages 才更新读取时间并清零，发送者不因此读取消息 F19:187-216 F20:123-126 F20:195-207
目标 应用启动，起点 执行数据库迁移，动作 应用服务，交接条件 迁移成功{数据库 URI、当前 Alembic revision}，动作 启动数据库升级，终点 启动 Gunicorn F46:3-12 F52:21-24 F50:1-8
J|启动任务 worker|运行导出任务|RQ 队列可用{Task.id=RQ job.id、user_id=current_user.id}|worker 消费 app.tasks.export_posts|生成附件或异常完成{progress=100}|F20:209-215 F22:28-55 F49:1-8
目标 发布帖子，起点 查询帖子索引，动作 搜索帖子，交接条件 提交后索引同步{index=post、id=Post.id、body=Post.body}，动作 用户提供有效 q{q、page、POSTS_PER_PAGE}，终点 读取并展示命中的 Post；无 ElasticSearch 时{items=[]、total=0}到空结果页 F20:33-51 F19:165-179 F21:19-28
目标 导出自己的帖子，起点 接收导出邮件，动作 运行导出任务，交接条件 任务读取本人帖子{body、timestamp}，动作 遍历完成且 mail.send 成功，终点 用户邮箱收到 posts.json；异常出口{Task.complete=True、邮件未保证}仍结束任务 F22:28-55 F31:1-4
目标 发送应用邮件，起点 提交新密码，动作 身份/密码重置，交接条件 邮件交接{recipient=User.email、token URL}，动作 用户打开有效 token URL，终点 写入新 password_hash 并跳登录页；邮件线程投递结果源码未知 F10:6-15 F12:72-85 F14:12-24
目标 启动应用服务，起点 访问 Web 页面，动作 浏览器，交接条件 HTTPS 请求经 Nginx 转发{Host、X-Real-IP、X-Forwarded-For}，动作 Gunicorn 监听 localhost:8000，终点 Flask 返回页面或全局错误响应；证书、路径和进程实际运行状态未由源码确认 F48:1-30 F50:1-8 F3:46-60
