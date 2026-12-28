对象 User，标识依据 数据库 user.id，Web 以 username 定位，API 以整数 id 定位，状态列表 未注册、已注册、Web 已认证、API token 有效、API token 过期、API token 已撤销，属性和归属 username、email、password_hash、about_me、last_seen、last_message_read_time、token、token_expiration；关注关系、帖子、私信、通知和任务均归属 User F20:98-129 F20:273-284 F60:19-41
对象 followers，标识依据 follower_id 与 followed_id 的 User 复合主键，状态列表 不存在、已建立、已移除，属性和归属 follower_id 是发起关注者，followed_id 是被关注者，双方均为 User F20:88-95 F57:19-33
对象 token，标识依据 User.token 唯一值及 User.token_expiration，状态列表 未签发、有效、过期、撤销，属性和归属 归属单个 User；由 Basic Auth 换取，供 Token Auth 使用 F20:109-111 F20:259-279 F56:19-31
对象 password reset token，标识依据 JWT 中的 reset_password 与 exp，签名使用 SECRET_KEY，状态列表 未生成、有效、过期或无效，属性和归属 载荷指向 User.id；有效期默认 600 秒，不单独持久化 F20:181-193
对象 Web 会话，标识依据 Flask-Login 当前认证状态及登录用户 id，状态列表 匿名、已登录、已登出，属性和归属 归属浏览器会话；源码使用 login_user、logout_user 和 user_loader 恢复 User F12:14-30 F12:33-37 F20:282-284
对象 API 响应，标识依据 JSON 对象或状态码响应，状态列表 成功、创建、无内容、错误，属性和归属 用户 API 返回 User 表示及分页链接，认证和 HTTP 异常返回 error 字段 F6:6-18 F8:10-80
领域/特性 身份/注册，能力 创建 Web 用户，入口 /auth/register，GET 显示表单，POST 提交 F12:39-52 F25:1-7
领域/特性 身份/登录，能力 建立 Web 登录会话，入口 /auth/login，导航 Login F12:14-30 F28:40-44
领域/特性 身份/登出，能力 结束 Web 登录会话，入口 /auth/logout，导航 Logout F12:33-37 F28:59-61
领域/特性 身份/密码重置，能力 请求邮件并用链接修改密码，入口 登录页的 Click to Reset It，/auth/reset_password_request，邮件链接 F24:8-11 F12:55-85
领域/特性 社交/关注关系，能力 关注或取消关注用户，入口 用户页、用户弹窗中的 Follow 或 Unfollow F41:19-35 F42:10-25
领域/特性 接口/API 用户，能力 创建、查询、分页查询和更新 User，入口 /api/users 及 /api/users/<id> F8:10-80
领域/特性 接口/API 认证，能力 用用户名密码换取或撤销 token，入口 POST 或 DELETE /api/tokens F7:6-18
领域/特性 接口/API 错误，能力 返回统一 JSON 错误，入口 /api 下认证失败、HTTP 异常和不存在资源 F5:18-29 F6:6-18
领域/特性 身份/注册，动作名 注册用户，主体 匿名访客，对象 User，入口 /auth/register 的注册表单，前提和来源 当前用户未认证；输入来自 RegistrationForm 的 username、email、password、password2，操作与输入 填写用户名、邮箱、密码和重复密码并提交；表单要求非空、邮箱格式正确且两次密码相等，后果 创建 User，密码写入 password_hash，提交数据库，提示 Congratulations, you are now a registered user! 并跳转登录页 F11:17-37 F12:39-52 F20:134-138
动作 注册用户，字段或主题 username、email、password、password2，生效处 RegistrationForm 与数据库查询，条件 提交注册表单时，规则及边界 username 和 email 必填且分别查重；password 必填；password2 必填并 EqualTo password；重复用户名或邮箱显示表单验证错误 F11:17-37
动作 注册用户，字段或主题 密码，生效处 User.set_password，条件 创建 User 时，规则及边界 不保存明文密码，使用 generate_password_hash 写入 password_hash；哈希算法和参数未在源码中说明 F12:45-48 F20:134-138
动作 注册用户，结果类型 success，反馈位置 注册页面提交后重定向的登录页，条件 表单验证成功并提交成功，实际反馈 闪现 Congratulations, you are now a registered user!，随后打开 Sign In 页面 F12:45-52 F24:5-7
动作 注册用户，结果类型 invalid，反馈位置 注册表单字段旁，条件 缺少字段、邮箱格式错误、密码不一致、用户名或邮箱已存在，实际反馈 保留注册表单并显示 WTForms 校验错误；具体重复提示分别为 Please use a different username. 和 Please use a different email address. F11:17-37 F29:33-43
领域/特性 身份/登出，动作名 登出，主体 已登录用户，对象 Web 会话，入口 /auth/logout，导航 Logout，前提和来源 当前会话由 Flask-Login 维护，操作与输入 调用 logout_user 清除登录状态，后果 跳转首页；User 数据不删除 F12:33-37 F28:59-61
领域/特性 用户/资料，动作名 修改个人资料，主体 已登录用户，对象 User，入口 自己的 /edit_profile，前提和来源 current_user 是待修改主体；GET 时表单预填当前 username 和 about_me，操作与输入 提交 username 和 about_me；校验通过后写回 User 并提交，后果 闪现 Your changes have been saved. 并回到编辑资料页 F18:11-27 F19:97-111
动作 修改个人资料，字段或主题 about_me，生效处 EditProfileForm，条件 表单校验，规则及边界 允许空值，最大 140 字符；限制在 WTForms 表单侧，数据库列为 String(140) F18:11-15 F20:104-105
动作 修改个人资料，字段或主题 username，生效处 EditProfileForm，条件 新值不同于原用户名时，规则及边界 必填；仅检查是否已有其他 User 使用该值；数据库列同时声明唯一 F18:17-27 F20:99-100
动作 修改个人资料，结果类型 invalid，反馈位置 编辑资料表单，条件 username 为空、超过 about_me 长度或新用户名冲突，实际反馈 不提交 User，页面显示对应校验错误 F18:11-27 F19:100-111
领域/特性 接口/API 认证，动作名 获取 API token，主体 已注册 User，对象 token，入口 POST /api/tokens，前提和来源 请求必须以 HTTP Basic Auth 提供 username 和 password，操作与输入 通过校验后复用仍有超过60秒有效期的 token，否则生成 token 并设置默认3600秒有效期后提交，后果 返回 JSON 对象 token F5:11-16 F7:6-11 F20:259-267
动作 获取 API token，字段或主题 token 复用窗口，生效处 User.get_token，条件 Basic Auth 已通过，规则及边界 token_expiration 大于当前 UTC 时间加 60 秒时复用；否则重新生成 token 并把过期时间设为当前时间加 3600 秒 F20:259-267
动作 获取 API token，结果类型 success，反馈位置 API 响应体，条件 Basic Auth 凭据有效，实际反馈 返回 JSON 对象 token；源码未声明额外过期字段 F7:6-11
动作 获取 API token，结果类型 denied，反馈位置 API 响应，条件 用户名不存在或密码不匹配，实际反馈 HTTPBasicAuth 调用 error_response，返回对应 HTTP 状态和 error 文本 F5:11-20 F6:6-11
领域/特性 接口/API 认证，动作名 撤销 API token，主体 拥有有效 token 的 User，对象 token，入口 DELETE /api/tokens，前提和来源 请求必须通过 Token Auth；token 必须匹配 User 且未过期，操作与输入 将 token_expiration 设为当前 UTC 时间减1秒并提交，后果 返回空响应，HTTP 204；原 token 随后校验失败 F7:14-18 F20:269-279
动作 撤销 API token，结果类型 denied，反馈位置 API 响应，条件 缺少 token、token 不存在或已过期，实际反馈 Token Auth 返回统一错误响应；不会撤销其他 User 的 token F5:23-29 F20:273-279
领域/特性 接口/API 用户，动作名 公开创建 User，主体 匿名 API 客户端，对象 User，入口 POST /api/users，前提和来源 无 Token Auth 装饰器；JSON 必须包含 username、email、password，操作与输入 检查必填项和重复值，调用 from_dict(new_user=True) 写入 User 并提交，后果 返回 User.to_dict()、HTTP 201 及指向 /api/users/<id> 的 Location F8:45-61 F20:231-257
动作 公开创建 User，字段或主题 username、email，生效处 API create_user，条件 收到 JSON 后，规则及边界 两者均以数据库查询查重；模型列还声明 unique；重复时返回 400 及 please use a different username 或 please use a different email address F8:48-57 F20:98-105
动作 公开创建 User，字段或主题 API 输入字段，生效处 User.from_dict，条件 创建时，规则及边界 只从 username、email、about_me 取值；password 仅在 new_user 为真时用于 set_password；其他输入字段不进入 User F20:252-257
动作 公开创建 User，结果类型 invalid，反馈位置 API 响应，条件 JSON 缺 username、email 或 password，或用户名邮箱重复，实际反馈 返回 HTTP 400，JSON error 为 Bad Request，并带具体 message F8:45-55 F6:6-11
动作 获取 API token，读写方式 create，对象 token，变化或使用细节 有效 Basic Auth 后创建或复用 token，提交 User.token 与 token_expiration F7:6-11 F20:259-267
动作 撤销 API token，读写方式 update，对象 token，变化或使用细节 把 token_expiration 更新为当前时间前一秒；token 字符串保留但校验失败 F7:14-18 F20:269-279
动作 修改个人资料，读写方式 update，对象 User，变化或使用细节 将表单 username、about_me 写入 current_user 并提交，email 和 password 不在该 Web 动作中修改 F19:97-111
动作 公开创建 User，读写方式 create，对象 User，变化或使用细节 从 API JSON 创建 User，password 转为 password_hash，提交后由 API 返回公开表示 F8:45-61 F20:252-257
对象 Post，标识依据 数据库 post.id，状态列表 已创建、已发布、可展示、可检索，属性和归属 body、timestamp、user_id、language，归属 author User，正文最长140字符 F20:287-297 F55:19-32
对象 Message，标识依据 数据库 message.id，状态列表 已发送、已接收、已读或未读，属性和归属 sender_id、recipient_id、body、timestamp，发送者和接收者均为 User F20:303-318 F59:19-39
对象 Notification，标识依据 数据库 notification.id，状态列表 已产生、待轮询、被轮询，属性和归属 name、user_id、timestamp、payload_json，归属 User；同名通知新增时替换该用户旧通知 F20:324-335 F19:230-241
对象 Task，标识依据 数据库 task.id 与 RQ job.id，状态列表 未完成、进行中、完成、异常后完成，属性和归属 name、description、user_id、complete，归属 User；进度另存于 RQ job.meta F20:338-355 F22:15-26
领域/特性 社交/私信，能力 发送私信，入口 用户页 Send private message 和 /send_message/<recipient> F19:181-196 F41:34-36
对象 配置，标识依据 环境变量与默认配置，状态列表 未设置、已设置、配置缺失、配置启用，属性和归属 SECRET_KEY、SERVER_NAME、数据库、日志、邮件、语言、翻译、搜索、Redis、分页等运行参数 F47:8-25
领域/特性 身份/访问控制，能力 访问受保护页面，入口 需要登录的 Web 路由 F3:21-25 F19:25-28
