# `business-architecture.md`
## 系统现状
系统是一个 Flask 微博客应用，面向已注册用户提供发帖、关注、信息流、个人资料、搜索、翻译和用户间互动；匿名用户可访问登录、注册及密码重置入口。应用注册 `errors`、`auth`、`main`、`cli`、`api` 五个蓝图，其中本批业务主链使用 `auth` 与 `main`，API 入口另列为后续批次范围。F3:46-60
应用通过 Flask-Login 保存页面登录身份；登录保护页面时，未认证请求由登录管理器导向 `auth.login`。F3:21-26
页面统一使用 `base.html`，登录用户可见首页、探索、搜索、消息、个人资料和退出入口；匿名用户仅显示登录入口。F28:18-65
### 业务域与能力
| 稳定 ID | 名称 | 静态可见范围 |
|---|---|---|
| `DOM-AUTH` | 账户认证 | 登录、退出、注册、密码重置 |
| `DOM-SOCIAL` | 社交关系 | 关注、取消关注、用户主页、悬浮预览 |
| `DOM-CONTENT` | 内容发布与浏览 | 发帖、关注流、探索流、帖子翻译 |
| `DOM-PROFILE` | 用户资料 | 查看资料、编辑本人用户名和简介 |
| `DOM-SEARCH` | 内容搜索 | 搜索帖子 |
| `CAP-ACCOUNT` | 账户管理 | `FUNC-AUTH-*` |
| `CAP-FOLLOW` | 关注关系 | `FUNC-FOLLOW`、`FUNC-UNFOLLOW` |
| `CAP-FEED` | 帖子流 | `FUNC-POST-CREATE`、`FUNC-FEED-*` |
| `CAP-PROFILE` | 用户资料 | `FUNC-USER-PROFILE`、`FUNC-PROFILE-EDIT` |
| `CAP-POST-INTERACTION` | 帖子交互 | `FUNC-USER-POPUP`、`FUNC-POST-TRANSLATE` |
| `CAP-POST-SEARCH` | 帖子检索 | `FUNC-SEARCH-POST` |
## 入口可见性
| 入口 | 未登录 | 已登录 | 目标功能 |
|---|---|---|---|
| `/auth/login` | 可见 | 已认证时重定向首页 | `FUNC-AUTH-LOGIN` |
| `/auth/register` | 可见 | 已认证时重定向首页 | `FUNC-AUTH-REGISTER` |
| `/auth/reset_password_request` | 可见 | 已认证时重定向首页 | `FUNC-AUTH-RESET-REQUEST` |
| `/auth/reset_password/<token>` | 可见 | 已认证时重定向首页 | `FUNC-AUTH-RESET-COMPLETE` |
| `/auth/logout` | 可调用 | 可调用 | `FUNC-AUTH-LOGOUT` |
| `/`、`/index` | 不可见 | 可见 | `FUNC-FEED-HOME`、`FUNC-POST-CREATE` |
| `/explore` | 不可见 | 可见 | `FUNC-FEED-EXPLORE` |
| `/user/<username>` | 不可见 | 可见 | `FUNC-USER-PROFILE` |
| `/user/<username>/popup` | 不可见 | 可见 | `FUNC-USER-POPUP` |
| `/edit_profile` | 不可见 | 可见 | `FUNC-PROFILE-EDIT` |
| `/follow/<username>` | 不可见 | 可见且通过 POST | `FUNC-FOLLOW` |
| `/unfollow/<username>` | 不可见 | 可见且通过 POST | `FUNC-UNFOLLOW` |
| `/translate` | 不可见 | 可见且通过 POST | `FUNC-POST-TRANSLATE` |
| `/search` | 不可见 | 可见 | `FUNC-SEARCH-POST` |
上述页面路径由 `main`、`auth` 蓝图路由定义；除登录、注册和重置页面外，主要业务页面均使用 `login_required`。F12:14-85；F19:25-241
## 同一目标的多入口差异
注册存在页面注册和 API 注册两条路径。页面注册使用 `RegistrationForm`、CSRF 表单和页面提示，成功后跳转登录；API 注册使用 JSON，直接返回用户对象、`201` 和 `Location`，API 入口不要求 Token。F11:17-37；F12:39-52；F8:45-62
用户资料存在完整主页和悬浮预览两种展示路径。完整主页按用户名分页显示帖子，并提供本人编辑、导出或对他人关注、取消关注、发送私信等动作；悬浮预览由帖子中的用户名链接触发，仅返回摘要和关注按钮，不显示完整帖子列表。F19:71-94；F41:4-56；F42:1-27
首页与探索页都展示帖子列表并分页，但首页只读取当前用户本人及其关注对象的帖子，探索页读取全部帖子。F19:41-67；F20:166-179
同一帖子翻译能力存在条件入口：帖子有语言值且该值不同于当前界面语言时，帖子片段显示 `Translate`；否则不显示翻译链接。F23:14-27
---
# `functional-inventory.md`
## FUNC-AUTH-LOGIN - 登录
- 类型: business
- 交互方式: interactive
- 触发类型: route
- 入口: `/auth/login`
- 业务结果: 建立 Flask-Login 页面登录身份
- 前置条件: 用户提供用户名和密码
- 适用身份: 未登录用户；已登录用户访问时直接转到首页
- 证据级别: 事实
登录页面使用 `LoginForm`，字段为 `username`、`password`、`remember_me` 和提交按钮。F11:10-15
登录成功后调用 `login_user`，是否持久记住由 `remember_me` 决定；存在安全的站内 `next` 参数时返回该地址，否则跳转首页。F12:14-30
用户名不存在或密码校验失败时显示 `Invalid username or password`，随后重定向回登录页面。F12:18-25
## FUNC-AUTH-LOGOUT - 退出登录
- 类型: business
- 交互方式: interactive
- 触发类型: route
- 入口: `/auth/logout`
- 业务结果: 注销当前页面登录身份并回首页
- 前置条件: 无源码可见的强制前置条件
- 证据级别: 事实
退出路由调用 `logout_user()`，随后重定向到首页。F12:33-36
导航栏仅在当前用户已认证时显示退出入口。F28:40-62
## FUNC-AUTH-REGISTER - 页面注册
- 类型: business
- 交互方式: interactive
- 触发类型: route
- 入口: `/auth/register`
- 业务结果: 创建一个 `User` 记录
- 前置条件: 用户未登录；表单字段通过校验
- 核心对象: `User`
- 核心表: `user`
- 证据级别: 事实
注册表单要求用户名、邮箱、密码和重复密码；用户名和邮箱均为必填，邮箱使用 Email 校验，重复密码必须与密码一致。F11:17-24
用户名和邮箱在表单验证阶段分别查询 `User`；已存在时返回字段错误。F11:26-37
提交成功后以明文输入建立 `User`，密码通过 `set_password` 生成哈希，事务提交后显示注册成功提示并跳转登录页。F12:39-52
已登录用户访问注册页时不展示注册表单，而是直接重定向首页。F12:39-43
## FUNC-AUTH-RESET-REQUEST - 申请密码重置
- 类型: business
- 交互方式: interactive
- 触发类型: route
- 入口: `/auth/reset_password_request`
- 业务结果: 对匹配邮箱的用户发出密码重置邮件
- 前置条件: 用户未登录；邮箱格式有效
- 外部依赖: SMTP 邮件服务
- 证据级别: 事实
重置申请表只有 `email` 字段，要求非空且通过邮箱格式校验。F11:39-42
系统按邮箱查询用户；查到用户时调用 `send_password_reset_email`，查不到用户时不发送邮件，但两种情况都显示“检查邮箱中的重置说明”并跳转登录页。F12:55-69
重置邮件中的链接包含由用户 ID 和过期时间构成的 JWT；邮件同时提供文本和 HTML 内容。F10:6-15；F33:1-16；F34:1-11
## FUNC-AUTH-RESET-COMPLETE - 使用令牌重置密码
- 类型: business
- 交互方式: interactive
- 触发类型: route
- 入口: `/auth/reset_password/<token>`
- 业务结果: 更新指定用户的密码哈希
- 前置条件: JWT 可验证且未过期；用户未登录
- 核心对象: `User`
- 核心表: `user`
- 证据级别: 事实
重置 Token 默认有效期为 600 秒，签名使用 `SECRET_KEY` 和 HS256；Token 中的 `reset_password` 值被解释为用户 ID。F20:181-193
无效 Token 或验证异常时，系统直接跳转首页，不显示重置表单。F12:72-79
有效 Token 对应用户后显示密码和重复密码字段；提交通过后调用 `set_password`、提交事务、显示密码已重置提示并跳转登录页。F11:44-47；F12:76-85
源码只证明密码重置 Token 的生成和校验逻辑，真实邮件送达、Token 是否被使用过以及实际有效时间未通过运行验证确认。
## FUNC-POST-CREATE - 发布帖子
- 类型: business
- 交互方式: interactive
- 触发类型: route
- 入口: `/`、`/index` 的 POST
- 业务结果: 创建一条当前用户所属的 `Post`
- 前置条件: 已登录；帖子正文长度为 1 至 140
- 核心对象: `Post`
- 核心表: `post`
- 间接能力: 搜索索引维护
- 证据级别: 事实
首页使用 `PostForm`，正文为必填 `TextAreaField`，长度限制为最少 1、最多 140 个字符。F18:33-37
提交时系统尝试使用 `langdetect.detect` 识别正文语言；识别异常时把语言字段置为空字符串。F19:29-36
创建的 `Post` 关联 `current_user`，正文、作者和识别出的语言被写入数据库，事务提交后显示“帖子已发布”提示并重新进入首页。F19:31-40
SQLAlchemy 的提交后监听会将新增、更新或删除的 `SearchableMixin` 对象同步到 Elasticsearch；`Post` 实现该 Mixin，因此发帖成功后存在搜索索引写入路径。F20:19-60；F20:287-297
当 Elasticsearch 未配置时，索引维护函数直接返回；帖子数据库写入逻辑仍独立执行。F21:4-17
## FUNC-FEED-HOME - 查看关注流首页
- 类型: business
- 交互方式: interactive
- 触发类型: route
- 入口: `/`、`/index` 的 GET
- 业务结果: 展示当前用户及其关注对象的帖子
- 前置条件: 已登录
- 读取对象: `User`、`Post`、`followers`
- 证据级别: 事实
首页使用当前用户的 `following_posts()` 查询，查询结果包含当前用户本人发布的帖子以及其关注用户发布的帖子。F20:166-179
帖子按 `Post.timestamp` 倒序排列，并通过 `POSTS_PER_PAGE` 分页；该配置默认值为 25。F19:41-51；F47:25
页面显示当前用户名、可选发帖表单、帖子片段和新旧帖子分页链接。F37:5-25
首页 GET 与 POST 共用同一路由；GET 读取帖子，POST 在同一入口执行发布帖子逻辑。F19:25-51
## FUNC-FEED-EXPLORE - 查看公开探索流
- 类型: business
- 交互方式: interactive
- 触发类型: route
- 入口: `/explore`
- 业务结果: 展示全部帖子组成的公开流
- 前置条件: 已登录
- 读取对象: `Post`
- 核心关系: 不按当前用户关注关系过滤
- 证据级别: 事实
探索页构造全部 `Post` 查询，按 `timestamp` 倒序分页，并使用与首页相同的 `POSTS_PER_PAGE` 配置。F19:54-67
探索页渲染 `index.html`，但不传发帖表单，因此页面显示帖子和分页，不显示首页的发帖表单。F19:54-67；F37:5-11
## FUNC-USER-PROFILE - 查看用户主页
- 类型: business
- 交互方式: interactive
- 触发类型: route
- 入口: `/user/<username>`
- 业务结果: 展示指定用户资料、关系信息和帖子
- 前置条件: 已登录；用户名存在
- 读取对象: `User`、`Post`、`followers`
- 证据级别: 事实
系统按 URL 中的用户名查询 `User`；查询不到时返回 Flask 的 404。F19:71-75
主页显示头像、用户名、简介、最近在线时间、关注者数量和关注中数量，并分页显示该用户帖子。F19:74-86；F41:4-13
用户本人可见“编辑资料”和“导出帖子”入口；没有未完成导出任务时才显示导出入口。F41:14-18
访问他人主页时，系统依据当前用户是否已经关注对方显示 `Follow` 或 `Unfollow`；同时显示发送私信入口。F41:19-35
头像地址不是本地图片表字段，而是根据用户邮箱 MD5 生成 Gravatar URL，并带有尺寸参数。F20:140-142
## FUNC-PROFILE-EDIT - 编辑本人资料
- 类型: business
- 交互方式: interactive
- 触发类型: route
- 入口: `/edit_profile`
- 业务结果: 修改当前用户的用户名和简介
- 前置条件: 已登录；用户名非空且不与其他用户重复；简介长度不超过 140
- 核心对象: `User`
- 核心表: `user`
- 证据级别: 事实
编辑表单包含用户名、简介和提交按钮；用户名要求非空，简介长度为 0 至 140。F18:11-15
表单构造时记录原始用户名；只有新用户名不同于原用户名时才查询重复用户名。F18:17-27
GET 请求把当前用户名和简介回填到表单；有效 POST 更新 `current_user.username` 与 `current_user.about_me`，提交事务后显示保存成功提示，并返回编辑页面。F19:97-111
源码没有给出用户名修改后的历史保留、旧用户名别名或其他对象同步规则。
## FUNC-FOLLOW - 关注用户
- 类型: business
- 交互方式: interactive
- 触发类型: POST route
- 入口: `/follow/<username>`
- 业务结果: 在当前用户与目标用户之间建立关注关系
- 前置条件: 已登录；CSRF 表单有效；目标用户存在；目标不是当前用户
- 核心对象: `followers`
- 核心表: `followers`
- 证据级别: 事实
关注操作使用 `EmptyForm`，只有表单校验成功才继续读取目标用户。F19:114-120
目标用户不存在时显示用户不存在提示并回首页；当前用户尝试关注自己时显示禁止提示并回目标用户主页。F19:119-126
通过 `current_user.follow(user)` 建立关系；该方法只有在当前用户尚未关注目标用户时才加入关系集合，随后提交事务。F19:127-130；F20:144-154
成功后显示关注成功提示并回目标用户主页。F19:127-130
无效表单不执行写入并回首页。F19:131-133
## FUNC-UNFOLLOW - 取消关注用户
- 类型: business
- 交互方式: interactive
- 触发类型: POST route
- 入口: `/unfollow/<username>`
- 业务结果: 删除当前用户与目标用户之间的关注关系
- 前置条件: 已登录；CSRF 表单有效；目标用户存在；目标不是当前用户
- 核心对象: `followers`
- 核心表: `followers`
- 证据级别: 事实
取消关注的目标查询、目标不存在处理、自关注处理和无效表单回退与关注路径对称。F19:135-147
`current_user.unfollow(user)` 仅在关系存在时从关系集合移除，随后提交事务。F20:148-154
成功后显示“不再关注”提示并回目标用户主页。F19:148-151
## FUNC-USER-POPUP - 悬浮用户预览
- 类型: business
- 交互方式: interactive
- 触发类型: browser hover/focus
- 入口: 帖子作者链接上的 `user_popup` 类
- 业务结果: 在悬浮气泡中加载目标用户摘要
- 前置条件: 已登录；帖子作者链接存在；目标用户名有效
- 证据级别: 事实
帖子片段将作者名渲染为指向完整用户主页的链接，并附加 `user_popup` 类。F23:4-13
页面加载时，JavaScript 为所有 `user_popup` 元素创建 Bootstrap Popover，触发方式为 hover 或 focus，首次打开时请求 `/user/<username>/popup`。F28:114-142
服务端查询目标用户并渲染 `user_popup.html`；查询失败时由通用 404 处理。F19:89-94
预览包含头像、用户名、简介、最近在线时间、关注数和关注/取消关注表单，但不显示目标用户帖子列表。F42:1-27
## FUNC-POST-TRANSLATE - 翻译帖子
- 类型: business
- 交互方式: interactive
- 触发类型: browser fetch
- 入口: 帖子片段中的 `Translate` 链接
- 业务结果: 在当前帖子下方显示目标语言文本
- 前置条件: 帖子已有语言且不同于当前界面语言；用户已登录；翻译服务密钥和外部服务可用
- 外部系统: Microsoft Translator
- 证据级别: 事实
帖子模板只有在 `post.language` 存在且不等于 `g.locale` 时显示翻译链接。F23:18-27
浏览器把原文节点、目标节点、源语言和目标语言封装为 JSON，通过 POST 请求发送到 `/translate`；请求期间目标区域显示加载图片。F28:98-112
服务端读取 JSON，调用 `translate(text, source_language, dest_language)`，并将结果作为 `text` 字段返回。F19:156-162
未配置 `MS_TRANSLATOR_KEY` 时返回本地化错误文本；外部响应状态不是 200 时也返回服务失败文本。F43:6-21
源码没有看到请求超时、重试、异常捕获或翻译结果持久化；翻译结果仅由当前页面脚本写入 DOM。
## FUNC-SEARCH-POST - 搜索帖子
- 类型: business
- 交互方式: interactive
- 触发类型: route
- 入口: `/search?q=<query>`
- 业务结果: 展示匹配查询文本的帖子
- 前置条件: 已登录；`q` 非空；Elasticsearch 索引可用
- 依赖对象: Elasticsearch 中以模型表名为索引名的帖子文档
- 证据级别: 事实与静态回退
`SearchForm` 从请求参数读取 `q`，并显式设置 `csrf=False`；无有效查询时重定向到探索页。F18:39-47；F19:165-170
服务端将查询词、页码和每页数量交给 `Post.search`；搜索结果中的文档 ID 被转换为整数，再回数据库按这些 ID 读取帖子并按 Elasticsearch 返回顺序排序。F19:170-178；F20:19-30
搜索结果页显示帖子片段和前后页链接；页码由查询参数和总数计算。F19:171-178；F39:1-21
Elasticsearch 未配置时，`query_index` 返回空 ID 和总数 0，因此静态可见结果为空，不会自动回退到数据库全文扫描。F21:19-30
---
# `business-function-requirements.md`
## FUNC-AUTH-LOGIN - 登录
- 业务目标: 让已有用户建立页面会话并进入受保护功能。
- 参与者: 未登录用户。
- 输入: 用户名、密码、可选的记住登录选项。
- 主流程: 打开登录页 -> 填写表单 -> 验证用户凭据 -> 建立登录身份 -> 跳转原请求页面或首页。
- 规则: 用户名和密码均不能为空；密码必须通过 `User.check_password`。
- 备选流程: 用户凭据错误时显示错误提示并回到登录页。
- 可见反馈: 登录页闪现 `Invalid username or password`。
- 状态变化: Flask-Login 当前用户从匿名变为已认证。
- 外部依赖: 无。
- 证据: F11:10-15；F12:14-30
## FUNC-AUTH-LOGOUT - 退出登录
- 业务目标: 结束当前页面身份。
- 参与者: 已登录用户。
- 输入: 退出操作。
- 主流程: 点击导航栏退出 -> 注销登录身份 -> 回首页。
- 规则: 源码未规定二次确认。
- 可见反馈: 无专门提示，直接跳转首页。
- 状态变化: 当前页面身份被注销。
- 证据: F12:33-36；F28:57-61
## FUNC-AUTH-REGISTER - 页面注册
- 业务目标: 创建可登录的用户账户。
- 参与者: 未登录访客。
- 输入: 用户名、邮箱、密码、重复密码。
- 前置条件: 用户名和邮箱未占用。
- 主流程: 填写注册表单 -> 校验字段和唯一性 -> 哈希密码 -> 创建用户 -> 跳转登录。
- 规则: 用户名、邮箱、密码和重复密码必填；邮箱格式有效；两个密码相同。
- 失败结果: 字段级错误回显；数据库写入前不完成注册。
- 证据: F11:17-37；F12:39-52
## FUNC-AUTH-RESET-REQUEST - 申请密码重置
- 业务目标: 让用户通过邮箱取得密码重置入口。
- 参与者: 未登录用户。
- 输入: 邮箱。
- 主流程: 提交邮箱 -> 查询用户 -> 对存在用户发送重置邮件 -> 显示统一提示 -> 回登录页。
- 规则: 不论邮箱是否匹配，页面都使用统一成功提示。
- 失败结果: 邮件配置或发送结果未在调用方显式展示。
- 依赖环境: `MAIL_SERVER` 等邮件配置。
- 证据: F12:55-69；F10:6-15；F47:15-20
## FUNC-AUTH-RESET-COMPLETE - 完成密码重置
- 业务目标: 使用有效重置链接设置新密码。
- 参与者: 收到重置邮件的未登录用户。
- 输入: URL Token、新密码、重复密码。
- 主流程: 验证 Token -> 展示表单 -> 校验新密码 -> 更新密码哈希 -> 回登录页。
- 规则: Token 使用 `SECRET_KEY` 签名，默认有效期 600 秒；重复密码必须一致。
- 异常出口: Token 无效时跳转首页；已登录用户访问时也跳转首页。
- 证据: F11:44-47；F12:72-85；F20:181-193
## FUNC-POST-CREATE - 发布帖子
- 业务目标: 发布一条由当前用户拥有的短文本帖子。
- 参与者: 已登录用户。
- 输入: 1 至 140 字符的正文。
- 主流程: 在首页填写正文 -> 识别语言 -> 创建帖子 -> 提交数据库 -> 显示已发布提示。
- 规则: 正文不能为空且长度不超过 140；语言识别失败不阻止发帖，仅保存空语言值。
- 结果: 新帖子出现在当前用户自己的帖子及其关注流中；若搜索服务可用，同时建立索引。
- 证据: F18:33-37；F19:25-40；F20:19-60
## FUNC-FEED-HOME - 关注流首页
- 业务目标: 让用户查看本人及所关注用户的最新帖子。
- 参与者: 已登录用户。
- 输入: 可选页码。
- 主流程: 访问首页 -> 查询关注流 -> 按时间倒序分页 -> 展示帖子。
- 规则: 结果包含本人帖子；每页数量由 `POSTS_PER_PAGE` 控制，默认 25。
- 结果: 可以通过新旧帖子链接翻页。
- 证据: F19:25-51；F20:166-179；F37:5-25；F47:25
## FUNC-FEED-EXPLORE - 探索流
- 业务目标: 让用户查看全部公开帖子。
- 参与者: 已登录用户。
- 输入: 可选页码。
- 主流程: 访问探索页 -> 查询全部帖子 -> 按时间倒序分页 -> 展示结果。
- 差异: 不按关注关系过滤；页面不传发帖表单。
- 证据: F19:54-67
## FUNC-USER-PROFILE - 用户主页
- 业务目标: 查看某个用户的公开资料、关系和帖子。
- 参与者: 已登录用户。
- 输入: 用户名、页码。
- 主流程: 查询用户 -> 展示资料和关系统计 -> 展示该用户帖子 -> 根据身份与关系显示可用动作。
- 规则: 用户本人可编辑资料和导出帖子；查看他人时显示关注状态和私信入口。
- 异常出口: 用户不存在时返回 404。
- 证据: F19:71-86；F41:4-56
## FUNC-PROFILE-EDIT - 编辑本人资料
- 业务目标: 修改自己的用户名和简介。
- 参与者: 已登录用户。
- 输入: 用户名、简介。
- 规则: 用户名不能为空且不能与他人重复；简介长度不超过 140。
- 主流程: 打开页面回填当前值 -> 编辑 -> 校验 -> 更新当前用户 -> 提交 -> 显示成功提示。
- 失败结果: 校验错误显示在表单字段附近。
- 证据: F18:11-27；F19:97-111
## FUNC-FOLLOW - 关注用户
- 业务目标: 建立当前用户到目标用户的关注关系。
- 参与者: 已登录用户。
- 输入: 目标用户名、有效表单。
- 规则: 不能关注自己；目标必须存在；重复关注不会重复加入关系。
- 结果: `followers` 关系表增加一条复合键记录。
- 失败结果: 目标不存在或自关注时显示提示；表单无效时回首页。
- 证据: F19:114-133；F20:88-95、144-154
## FUNC-UNFOLLOW - 取消关注用户
- 业务目标: 移除当前用户到目标用户的关注关系。
- 参与者: 已登录用户。
- 输入: 目标用户名、有效表单。
- 规则: 不能取消对自己的关注；不存在关系时移除操作不产生关系变化。
- 结果: `followers` 中对应关系被删除。
- 证据: F19:135-151；F20:148-154
## FUNC-USER-POPUP - 悬浮用户预览
- 业务目标: 在不离开当前帖子流的情况下查看作者摘要。
- 参与者: 已登录用户。
- 输入: 帖子作者链接。
- 主流程: 鼠标悬停或获得焦点 -> 请求用户摘要 -> 显示 Popover。
- 展示: 头像、用户名、简介、最近在线时间、关注数、关注或取消关注按钮。
- 差异: 不展示完整帖子列表。
- 证据: F28:114-142；F42:1-27
## FUNC-POST-TRANSLATE - 帖子翻译
- 业务目标: 将语言不同于当前界面语言的帖子转换为当前界面语言。
- 参与者: 已登录用户。
- 输入: 帖子原文、源语言、目标语言。
- 前置条件: `post.language` 存在且不同于 `g.locale`。
- 主流程: 点击翻译 -> 显示加载状态 -> 调用外部翻译服务 -> 替换页面目标节点文本。
- 失败结果: 未配置密钥或外部服务非 200 时显示错误文本。
- 数据结果: 不写入 `post` 表。
- 证据: F23:18-27；F28:98-112；F43:6-21
## FUNC-SEARCH-POST - 搜索帖子
- 业务目标: 根据文本查询帖子。
- 参与者: 已登录用户。
- 输入: 非空查询词、页码。
- 主流程: 提交搜索词 -> Elasticsearch 检索文档 ID -> 数据库读取对应帖子 -> 按搜索结果顺序展示。
- 规则: 每页使用 `POSTS_PER_PAGE`；空查询回探索页。
- 回退: Elasticsearch 未配置时返回空结果，不执行数据库全文搜索。
- 证据: F18:39-47；F19:165-178；F21:19-30
---
# `function-chain-index.md`
## FUNC-AUTH-LOGIN - 登录主链
### 需求链接
- 需求面板: `business-function-requirements.md#func-auth-login`
- 业务结果: 当前用户获得页面登录身份。
### 入口与身份
- 页面入口: `/auth/login`。
- 页面模板: `F24:5-15`。
- 表单对象: `LoginForm`，字段为用户名、密码、记住登录。
- 后端入口: `login()`。
- 身份提供者: Flask-Login。
### 实现链
`F24 登录页面 -> F11 LoginForm -> F12 login() -> User 查询 -> User.check_password() -> login_user() -> 首页或安全 next 地址`
登录函数先处理已认证用户直接回首页，再执行表单校验、用户查询和密码校验。F12:14-25
成功时 `login_user` 建立页面身份，`remember` 参数来自表单；失败时产生 flash 消息并重定向登录页。F12:23-30
### 对象与数据
- 核心对象: `User`。
- 认证对象: Flask-Login 当前用户。
- 读取表: `user`。
- 直接写表: 源码中未见登录时直接更新 `user` 的写入。
- 间接请求更新: 已登录请求会由 `before_request` 更新 `last_seen`，该公共请求行为见 `FUNC-REQUEST-LAST-SEEN`。F19:16-23
### 状态与断链
- 状态: `closed`，页面登录入口、凭据校验和会话建立均可由源码闭环确认。
- 未确认: 实际 Cookie、会话存储和部署后的会话有效期未在源码快照中给出。
## FUNC-AUTH-LOGOUT - 退出主链
`F28 导航退出链接 -> F12 logout() -> logout_user() -> main.index`
退出只注销页面登录身份，不直接修改 `user` 表。F12:33-36
状态: `closed`。
## FUNC-AUTH-REGISTER - 注册主链
`F24/F28 注册入口 -> F11 RegistrationForm -> F12 register() -> User(username,email) -> set_password() -> db.session.add/commit -> auth.login`
页面模板从登录页链接到注册页。F24:5-15
表单在提交前查询用户名和邮箱唯一性，并在路由内创建对象。F11:17-37；F12:43-50
物理数据操作:
| 表 | 操作 | 目的 |
|---|---|---|
| `user` | C | 创建用户名、邮箱和密码哈希 |
| `user` | R | 校验用户名和邮箱唯一性 |
状态: `closed`。
## FUNC-AUTH-RESET-REQUEST - 申请重置主链
`F24 登录页重置链接 -> F27 重置申请页面 -> F11 ResetPasswordRequestForm -> F12 reset_password_request() -> user.email 查询 -> F10 send_password_reset_email() -> JWT -> SMTP 邮件`
密码重置邮件由 `send_email` 构造文本与 HTML 内容；非同步模式下通过线程调用 `mail.send`。F10:6-15；F14:7-24
物理数据操作:
| 表 | 操作 | 目的 |
|---|---|---|
| `user` | R | 按邮箱定位账户 |
外部协作:
| 外部对象 | 输入 | 结果 |
|---|---|---|
| 邮件服务 | 发件人、收件人、文本正文、HTML 正文 | 发送密码重置链接 |
状态: `partial`；源码闭环到邮件调用，但邮件实际是否投递未知。
## FUNC-AUTH-RESET-COMPLETE - 完成重置主链
`F33/F34 邮件链接 -> F12 reset_password(token) -> User.verify_reset_password_token() -> ResetPasswordForm -> User.set_password() -> user UPDATE -> auth.login`
Token 验证使用当前配置的 `SECRET_KEY`，异常时直接返回空结果；有效用户通过 `db.session.get(User,id)` 取得。F20:181-193
物理数据操作:
| 表 | 操作 | 字段 |
|---|---|---|
| `user` | R | `id` |
| `user` | U | `password_hash` |
状态: `closed`；邮件到达不属于源码可证范围。
## FUNC-POST-CREATE - 发帖主链
`F37 首页表单 -> F18 PostForm -> F19 index(POST) -> langdetect.detect -> Post(author=current_user) -> db.session.commit -> SearchableMixin.after_commit -> Elasticsearch index`
帖子正文、语言和作者在路由内组装。F19:29-39
`Post` 的搜索字段为 `body`；提交后监听器把新增、更新对象交给 `add_to_index`。F20:19-60、287-297
物理数据操作:
| 表/对象 | 操作 | 说明 |
|---|---|---|
| `post` | C | 写入 `body`、`timestamp`、`user_id`、`language` |
| Elasticsearch `post` 索引 | C 或不生效 | `ELASTICSEARCH_URL` 有值时写入；无值时直接返回 |
状态: `closed`；索引外部服务的实际可用性未知。
## FUNC-FEED-HOME - 首页主链
`F28 Home -> F19 index(GET) -> User.following_posts() -> followers/user/post 查询 -> F37 index.html -> F23 _post.html`
`following_posts()` 通过作者与 `followers` 关系筛选当前用户本人及其关注对象，并按帖子时间倒序。F20:166-179
物理数据操作:
| 表 | 操作 | 目的 |
|---|---|---|
| `post` | R | 读取帖子内容和时间 |
| `user` | R | 读取作者资料 |
| `followers` | R | 判断作者是否被当前用户关注 |
状态: `closed`。
## FUNC-FEED-EXPLORE - 探索流主链
`F28 Explore -> F19 explore() -> Post 全量时间倒序查询 -> F37 index.html -> F23 帖子片段`
探索查询没有关联当前用户的关注集合。F19:54-67
物理数据操作:
| 表 | 操作 | 目的 |
|---|---|---|
| `post` | R | 读取全部帖子 |
| `user` | R | 由帖子作者关系读取作者显示信息 |
状态: `closed`。
## FUNC-USER-PROFILE - 用户主页主链
`F28 Profile 或帖子作者链接 -> F19 user(username) -> User 查询 -> user.posts 查询 -> F41 user.html -> Follow/Edit/Export/Message 动作`
页面根据 `user == current_user` 分支显示本人动作；对他人则读取 `is_following` 并显示关注或取消关注。F41:14-35
物理数据操作:
| 表 | 操作 | 目的 |
|---|---|---|
| `user` | R | 用户资料、头像输入、在线时间 |
| `post` | R | 目标用户帖子 |
| `followers` | R | 关注关系和数量 |
状态: `closed`。
## FUNC-PROFILE-EDIT - 编辑资料主链
`F41 Edit your profile -> F19 edit_profile() -> F18 EditProfileForm -> current_user.username/about_me -> user UPDATE -> F30 页面`
GET 时路由把数据库当前值填回表单，POST 时更新两个字段并提交事务。F19:97-111
物理数据操作:
| 表 | 操作 | 目的 |
|---|---|---|
| `user` | R | 回填当前资料、校验用户名 |
| `user` | U | 更新 `username`、`about_me` |
状态: `closed`。
## FUNC-FOLLOW - 关注主链
`F41 Follow 或 F42 Follow -> F19 follow(username) -> user 查询 -> User.follow() -> followers INSERT -> user 主页`
`User.follow()` 通过 `following` 关系集合写入 `followers`，联合主键为 `follower_id`、`followed_id`。F20:88-95、144-147
物理数据操作:
| 表 | 操作 | 目的 |
|---|---|---|
| `user` | R | 定位目标用户 |
| `followers` | R | 判断是否已关注 |
| `followers` | C | 建立关注关系 |
状态: `closed`。
## FUNC-UNFOLLOW - 取消关注主链
`F41 Unfollow 或 F42 Unfollow -> F19 unfollow(username) -> user 查询 -> User.unfollow() -> followers DELETE -> 用户主页`
`User.unfollow()` 仅在当前关系存在时移除关联。F20:148-154
状态: `closed`。
## FUNC-USER-POPUP - 悬浮预览主链
`F23 user_popup 链接 -> F28 Popover show 事件 -> GET /user/<username>/popup -> F19 user_popup() -> F42 user_popup.html -> Bootstrap Popover`
服务端返回 HTML 片段，浏览器取得响应后设置 Popover 内容；首次加载成功后设置 `popupLoaded`，避免重复请求。F28:127-138
状态: `closed`；浏览器异步请求的实际网络成功率未验证。
## FUNC-POST-TRANSLATE - 翻译主链
`F23 Translate -> F28 translate() -> POST /translate -> F19 translate_text() -> F43 translate() -> Microsoft Translator -> JSON text -> 页面替换目标节点`
翻译服务使用 `MS_TRANSLATOR_KEY` 作为订阅密钥，并固定发送区域 `westus`。F43:6-18
状态: `partial`；本地调用和失败字符串有源码证据，外部服务实际响应未验证。
## FUNC-SEARCH-POST - 搜索主链
`F28 搜索表单 -> F18 SearchForm -> F19 search() -> F20 Post.search() -> F21 query_index() -> Elasticsearch IDs -> post 查询 -> F39 search.html`
搜索服务返回 ID 后，系统再次从关系数据库取得实体，并按搜索结果序号排序。F20:19-30
状态: `partial`；未配置 Elasticsearch 时有明确空结果回退，但没有数据库搜索替代路径。
---
# `domain-model.md`
## OBJ-USER - 用户
- 类别: entity
- 所有者: 账户与社交模块
- 物理表: `user`
- 业务含义: 登录主体、帖子作者、关注关系参与者、私信发送或接收者
- 主要字段: `id`、`username`、`email`、`password_hash`、`about_me`、`last_seen`、`last_message_read_time`、`token`、`token_expiration`
- 关系: `posts`、`following`、`followers`、`messages_sent`、`messages_received`、`notifications`、`tasks`
- 证据: F20:98-129
## OBJ-POST - 帖子
- 类别: entity
- 所有者: 内容模块
- 物理表: `post`
- 业务含义: 用户发布的短文本内容
- 字段: `id`、`body`、`timestamp`、`user_id`、`language`
- 搜索字段: `body`
- 生命周期: 创建、更新或删除时由 `SearchableMixin` 尝试同步 Elasticsearch
- 证据: F20:287-297；F20:19-60
## OBJ-FOLLOWERS - 关注关系
- 类别: association/value relation
- 所有者: 社交关系模块
- 物理表: `followers`
- 字段: `follower_id`、`followed_id`
- 身份约束: 两字段共同构成复合主键，并分别外键指向 `user.id`
- 用途: 判断关注、建立关注、取消关注、生成关注流
- 证据: F20:88-95；F57:21-27
## OBJ-LOGIN-FORM - 登录表单
- 类别: DTO/form
- 字段: `username`、`password`、`remember_me`、`submit`
- 校验: 用户名和密码 `DataRequired`
- 证据: F11:10-15
## OBJ-REGISTRATION-FORM - 注册表单
- 类别: DTO/form
- 字段: `username`、`email`、`password`、`password2`、`submit`
- 校验: 邮箱格式、用户名唯一、邮箱唯一、两次密码一致
- 证据: F11:17-37
## OBJ-RESET-PASSWORD-REQUEST-FORM - 重置申请表单
- 类别: DTO/form
- 字段: `email`、`submit`
- 校验: 非空、邮箱格式
- 证据: F11:39-42
## OBJ-RESET-PASSWORD-FORM - 重置完成表单
- 类别: DTO/form
- 字段: `password`、`password2`、`submit`
- 校验: 非空、两次密码一致
- 证据: F11:44-47
## OBJ-EDIT-PROFILE-FORM - 资料编辑表单
- 类别: DTO/form
- 字段: `username`、`about_me`、`submit`
- 校验: 用户名非空、用户名唯一、简介长度 0 至 140
- 证据: F18:11-27
## OBJ-POST-FORM - 发帖表单
- 类别: DTO/form
- 字段: `post`、`submit`
- 校验: 正文必填，长度 1 至 140
- 证据: F18:33-37
## OBJ-SEARCH-FORM - 搜索表单
- 类别: DTO/form
- 字段: `q`
- 来源: HTTP 查询参数
- 校验: 非空
- CSRF: 显式关闭
- 证据: F18:39-47
## OBJ-EMPTY-FORM - 关系操作表单
- 类别: DTO/form
- 用途: 关注、取消关注等无字段提交操作
- 字段: `submit`
- 证据: F18:29-31；F19:114-151
## OBJ-RESET-TOKEN - 密码重置令牌
- 类别: value-object/token
- 来源: JWT
- 内容: 用户 ID 和过期时间
- 生成: `User.get_reset_password_token`
- 验证: `User.verify_reset_password_token`
- 证据: F20:181-193
---
# `interface-index.md`
## API-ROUTE-AUTH-LOGIN - 页面登录入口
- 类型: HTML route
- 方向: inbound
- 协议标识: `GET/POST /auth/login`
- 提供者: `auth.login`
- 请求对象: `LoginForm`
- 响应: GET 登录页面；成功 POST 重定向；失败 POST 重定向并携带 flash
- 认证: 未登录访问；已登录时回首页
- 数据操作: 读取 `user`
- 证据: F12:14-30
## API-ROUTE-AUTH-LOGOUT - 页面退出入口
- 类型: HTML route
- 方向: inbound
- 协议标识: `GET /auth/logout`
- 提供者: `auth.logout`
- 响应: 重定向 `/`
- 数据操作: 直接调用 Flask-Login 注销
- 证据: F12:33-36
## API-ROUTE-AUTH-REGISTER - 页面注册入口
- 类型: HTML route
- 方向: inbound
- 协议标识: `GET/POST /auth/register`
- 请求对象: `RegistrationForm`
- 响应: GET 页面；成功 POST 重定向登录；校验失败回显页面
- 数据操作: `user` R/C
- 证据: F12:39-52
## API-ROUTE-AUTH-RESET-REQUEST - 重置申请入口
- 类型: HTML route
- 方向: inbound
- 协议标识: `GET/POST /auth/reset_password_request`
- 请求对象: `ResetPasswordRequestForm`
- 响应: 页面或重定向登录
- 下游: `send_password_reset_email`
- 数据操作: `user` R
- 证据: F12:55-69
## API-ROUTE-AUTH-RESET-COMPLETE - 重置完成入口
- 类型: HTML route
- 方向: inbound
- 协议标识: `GET/POST /auth/reset_password/<token>`
- 请求对象: `ResetPasswordForm`
- 响应: 页面、无效 Token 重定向首页或成功重定向登录
- 数据操作: `user` R/U
- 证据: F12:72-85
## API-ROUTE-MAIN-INDEX - 首页入口
- 类型: HTML route
- 方向: inbound
- 协议标识: `GET/POST /`、`GET/POST /index`
- 请求对象: GET 无；POST 为 `PostForm`
- 响应: `index.html`
- 数据操作: GET 读取 `user`、`post`、`followers`；POST 创建 `post`
- 证据: F19:25-51
## API-ROUTE-MAIN-EXPLORE - 探索入口
- 类型: HTML route
- 方向: inbound
- 协议标识: `GET /explore`
- 响应: `index.html`
- 数据操作: 读取 `post`、作者 `user`
- 证据: F19:54-67
## API-ROUTE-MAIN-USER - 用户主页入口
- 类型: HTML route
- 方向: inbound
- 协议标识: `GET /user/<username>`
- 响应: `user.html`
- 数据操作: 读取 `user`、`post`、`followers`
- 证据: F19:71-86
## API-ROUTE-MAIN-USER-POPUP - 用户悬浮入口
- 类型: HTML fragment route
- 方向: inbound
- 协议标识: `GET /user/<username>/popup`
- 响应: `user_popup.html` HTML 片段
- 数据操作: 读取 `user`、`followers`
- 证据: F19:89-94；F42:1-27
## API-ROUTE-MAIN-EDIT-PROFILE - 资料编辑入口
- 类型: HTML route
- 方向: inbound
- 协议标识: `GET/POST /edit_profile`
- 请求对象: `EditProfileForm`
- 响应: 编辑页面或成功重定向同页
- 数据操作: `user` R/U
- 证据: F19:97-111
## API-ROUTE-MAIN-FOLLOW - 关注入口
- 类型: HTML form route
- 方向: inbound
- 协议标识: `POST /follow/<username>`
- 请求对象: `EmptyForm`
- 响应: 重定向用户主页或首页
- 数据操作: `user` R；`followers` R/C
- 证据: F19:114-133
## API-ROUTE-MAIN-UNFOLLOW - 取消关注入口
- 类型: HTML form route
- 方向: inbound
- 协议标识: `POST /unfollow/<username>`
- 请求对象: `EmptyForm`
- 响应: 重定向用户主页或首页
- 数据操作: `user` R；`followers` R/D
- 证据: F19:135-151
## API-ROUTE-MAIN-TRANSLATE - 帖子翻译入口
- 类型: JSON HTTP route
- 方向: inbound
- 协议标识: `POST /translate`
- 请求对象: `text`、`source_language`、`dest_language`
- 响应对象: `{text: ...}`
- 下游: Microsoft Translator
- 持久化: 无
- 证据: F19:156-162；F28:98-112
## API-ROUTE-MAIN-SEARCH - 帖子搜索入口
- 类型: HTML route
- 方向: inbound
- 协议标识: `GET /search?q=...`
- 请求对象: `SearchForm`
- 响应: `search.html`
- 下游: Elasticsearch，再读取关系数据库
- 数据操作: Elasticsearch R；`post`、`user` R
- 证据: F19:165-178；F21:19-30
---
# `database-model.md`
## TBL-USER - user
- 对象类型: table
- 物理名称: `user`
- 业务含义: 用户身份、账户资料、登录 Token 和在线状态
- ORM 对象: `User`
- 主写功能: `FUNC-AUTH-REGISTER`、`FUNC-PROFILE-EDIT`、`FUNC-AUTH-RESET-COMPLETE`
- 主要读取功能: 登录、密码校验、用户主页、关注、关注流、悬浮预览
- DDL 证据: F60:21-31；F54:21-25；F56:21-23；F59:37-39
- 结论级别: 事实
## TBL-POST - post
- 对象类型: table
- 物理名称: `post`
- 业务含义: 用户发布的短文本内容
- ORM 对象: `Post`
- 主写功能: `FUNC-POST-CREATE`
- 读取功能: 首页、探索、用户主页、搜索
- 字段扩展: `language` 由迁移增加
- DDL 证据: F55:21-31；F53:21-23
- 结论级别: 事实
## TBL-FOLLOWERS - followers
- 对象类型: association table
- 物理名称: `followers`
- 业务含义: 用户关注关系
- 主写功能: `FUNC-FOLLOW`、`FUNC-UNFOLLOW`
- 读取功能: 关注流、主页关注统计、悬浮预览和关注状态判断
- DDL 证据: F57:21-27
- 结论级别: 事实
---
# `database-schema.md`
## TBL-USER - user
| 物理字段 | 代码字段 | 类型 | 可空 | 默认值 | 键/索引 | 业务含义 | 写入功能 | 读取功能 | 证据 |
|---|---|---|---|---|---|---|---|---|---|
| `id` | `id` | Integer | 否 | unknown | PK | 用户稳定身份 | 注册 | 全部用户相关功能 | F20:98-100；F60:21-26 |
| `username` | `username` | String(64) | 否 | unknown | 唯一索引 | 登录名和公开用户名 | 注册、编辑 | 登录、主页、关注 | F20:100-101；F60:22-30 |
| `email` | `email` | String(120) | 否 | unknown | 唯一索引 | 账户邮箱、Gravatar 输入 | 注册、API 更新范围外 | 重置、头像、邮件 | F20:102-103；F60:23-30 |
| `password_hash` | `password_hash` | String(256) | 是 | unknown | unknown | 密码哈希 | 注册、密码重置 | 登录校验 | F20:104-105；F60:24-26 |
| `about_me` | `about_me` | String(140) | 是 | unknown | unknown | 个人简介 | 资料编辑 | 主页、悬浮预览 | F20:105-106；F54:21-25 |
| `last_seen` | `last_seen` | DateTime | 是 | 当前 UTC 时间 | unknown | 最近在线时间 | 请求前置处理 | 主页、悬浮预览 | F20:106-108；F19:16-23 |
| `last_message_read_time` | `last_message_read_time` | DateTime | 是 | unknown | unknown | 私信已读时间 | 后续消息功能 | 后续消息功能 | F20:108；F59:37-39 |
| `token` | `token` | String(32) | 是 | unknown | 唯一索引 | API Token | 后续 API Token 功能 | API 认证 | F20:109-110；F56:21-23 |
| `token_expiration` | `token_expiration` | DateTime | 是 | unknown | unknown | API Token 过期时间 | 后续 API Token 功能 | API 认证 | F20:110；F56:21-23 |
## TBL-POST - post
| 物理字段 | 代码字段 | 类型 | 可空 | 默认值 | 键/索引 | 业务含义 | 写入功能 | 读取功能 | 证据 |
|---|---|---|---|---|---|---|---|---|---|
| `id` | `id` | Integer | 否 | unknown | PK | 帖子身份 | 发帖 | 首页、探索、主页、搜索 | F20:289；F55:21-27 |
| `body` | `body` | String(140) | 否 | unknown | unknown | 帖子正文 | 发帖 | 帖子展示、搜索索引 | F20:290；F55:22-24 |
| `timestamp` | `timestamp` | DateTime | 否 | 当前 UTC 时间 | 索引 | 发布时间 | 发帖 | 排序和展示 | F20:291-292；F55:24-31 |
| `user_id` | `user_id` | Integer | 否 | unknown | FK `user.id`、索引 | 帖子作者 | 发帖 | 作者和关注流 | F20:293-294；F55:24-31 |
| `language` | `language` | String(5) | 是 | unknown | unknown | 语言识别结果 | 发帖 | 是否显示翻译入口 | F20:295；F53:21-23 |
## TBL-FOLLOWERS - followers
| 物理字段 | 代码字段 | 类型 | 可空 | 默认值 | 键/索引 | 业务含义 | 写入功能 | 读取功能 | 证据 |
|---|---|---|---|---|---|---|---|---|---|
| `follower_id` | `follower_id` | Integer | 否 | unknown | 复合 PK、FK `user.id` | 发起关注的用户 | 关注 | 关注流、关系判断 | F20:91-92；F57:21-27 |
| `followed_id` | `followed_id` | Integer | 否 | unknown | 复合 PK、FK `user.id` | 被关注的用户 | 关注 | 关注流、关系判断 | F20:92-95；F57:22-27 |
---
# `database-relations.md`
## 用户与帖子
`post.user_id` 外键指向 `user.id`，一个用户通过 `User.posts` 关联多个帖子；帖子页面使用 `post.author` 读取作者信息。F20:113-114、293-297；F55:24-27
## 用户与关注关系
`followers.follower_id` 和 `followers.followed_id` 均指向 `user.id`，两列组成复合主键；同一对用户关系不能重复。F20:88-95；F57:21-27
`User.following` 使用 `follower_id` 作为当前用户侧，`User.followers` 使用 `followed_id` 作为当前用户侧；`following_posts()` 通过作者的 `followers` 关系筛选关注流。F20:113-121、166-179
## 用户与资料动作
用户主页直接读取 `User` 的资料字段，并使用 `followers_count()`、`following_count()` 统计关系表记录；统计结果不保存为独立字段。F20:156-164；F41:10-13
## 搜索索引关系
`Post` 的搜索索引名使用模型的 `__tablename__`，搜索字段为 `body`；搜索结果先从 Elasticsearch 得到 ID，再从 `post` 表恢复实体。F20:19-30、287-297；F21:19-30
## 外部依赖关系
用户头像由邮箱 MD5 生成 Gravatar URL，源码没有头像物理表。F20:140-142
帖子翻译调用 Microsoft Translator，翻译文本不写入 `post`，只返回页面脚本。F19:156-162；F43:14-21
---
# `flow-index.md`
## 用户注册到首次登录
`/auth/register` -> `RegistrationForm` 校验 -> `User` 创建 -> 密码哈希 -> `user` 提交 -> 注册成功提示 -> `/auth/login`。F11:17-37；F12:39-52
## 登录到关注流
`/auth/login` -> 用户凭据校验 -> `login_user` -> `/` -> `before_request` 更新 `last_seen` -> `following_posts()` -> 首页帖子列表。F12:14-30；F19:16-23、25-51
## 发帖到首页可见
首页提交 `PostForm` -> 语言识别 -> 创建 `Post` -> 写入 `post` -> 提交后尝试写 Elasticsearch -> 重定向首页 -> 关注流重新查询。F19:25-51；F20:19-60
## 查看他人并关注
帖子作者或个人入口 -> `/user/<username>` -> 读取用户资料和帖子 -> 显示 Follow -> POST `/follow/<username>` -> 校验目标和自关注规则 -> 写入 `followers` -> 回用户主页。F19:71-86、114-133
## 关注流到探索流
首页仅按当前用户及其关注关系筛选帖子；点击导航栏 Explore 后进入 `/explore`，改为读取所有帖子，两条路径共享帖子展示模板但数据范围不同。F28:26-30；F19:41-67
## 帖子翻译异步页面交互
帖子语言与当前界面语言不一致 -> 显示 Translate -> 浏览器写入 loading 图片 -> POST `/translate` -> 外部翻译服务 -> 返回文本 -> 替换翻译区域。F23:18-27；F28:98-112；F43:14-21
## 搜索到帖子结果
搜索框提交 `q` -> `SearchForm` 从查询参数取值 -> Elasticsearch 查询 -> 返回帖子 ID -> 查询 `post` -> `search.html` 分页展示。F28:32-37；F18:39-47；F19:165-178
---
# `data-ownership.md`
| 数据对象 | 主写功能 | 读取功能 | 所有者判断 | 证据 |
|---|---|---|---|---|
| `user` | 注册、资料编辑、密码重置 | 登录、主页、关注、关注流 | 账户模块 | F12:39-52；F19:97-111 |
| `post` | 发帖 | 首页、探索、主页、搜索 | 内容模块 | F19:25-67 |
| `followers` | 关注、取消关注 | 关注流、主页、悬浮预览 | 社交关系模块 | F19:114-151 |
| Elasticsearch 帖子索引 | SQLAlchemy 提交后监听 | 搜索 | 搜索支撑能力 | F20:33-60；F21:4-30 |
| Gravatar 头像 URL | 外部服务生成 | 主页、帖子、悬浮预览 | 外部头像服务 | F20:140-142 |
源码未提供独立的权限角色、租户、组织或审计数据对象，因此本批不能静态确认这些业务能力存在。
---
# `business-data-access-matrix.md`
| 功能 | `user` | `post` | `followers` | Elasticsearch | 外部翻译 |
|---|---|---|---|---|---|
| `FUNC-AUTH-LOGIN` | R | - | - | - | - |
| `FUNC-AUTH-REGISTER` | R/C | - | - | - | - |
| `FUNC-AUTH-RESET-REQUEST` | R | - | - | - | 邮件发送 |
| `FUNC-AUTH-RESET-COMPLETE` | R/U | - | - | - | - |
| `FUNC-POST-CREATE` | R | C | - | C/不生效 | - |
| `FUNC-FEED-HOME` | R | R | R | - | - |
| `FUNC-FEED-EXPLORE` | R | R | - | - | - |
| `FUNC-USER-PROFILE` | R | R | R | - | - |
| `FUNC-PROFILE-EDIT` | R/U | - | - | - | - |
| `FUNC-FOLLOW` | R | - | R/C | - | - |
| `FUNC-UNFOLLOW` | R | - | R/D | - | - |
| `FUNC-USER-POPUP` | R | - | R | - | - |
| `FUNC-POST-TRANSLATE` | - | - | - | - | 调用 |
| `FUNC-SEARCH-POST` | R | R | - | R | - |
---
# `page-layouts.md`
## 登录页
证据级别：事实，字段和入口由模板及表单源码直接确认。F24:5-15；F11:10-15
```text
+------------------------------------------------------+
| Microblog                                             |
+------------------------------------------------------+
| Sign In                                               |
|                                                      |
| Username        [____________________________]        |
| Password        [____________________________]        |
| Remember Me     [ ]                                  |
|                 [ Sign In ]                           |
|                                                      |
| New User? Click to Register!                         |
| Forgot Your Password? Click to Reset It              |
+------------------------------------------------------+
```
## 注册页
证据级别：事实。F25:5-9；F11:17-24
```text
+------------------------------------------------------+
| Register                                             |
+------------------------------------------------------+
| Username        [____________________________]        |
| Email           [____________________________]        |
| Password        [____________________________]        |
| Repeat Password [____________________________]        |
|                 [ Register ]                          |
|                                                      |
| [字段校验错误显示在对应字段下方]                     |
+------------------------------------------------------+
```
## 首页
证据级别：事实。F37:5-25；F23:1-30
```text
+------------------------------------------------------+
| Microblog | Home | Explore | Search | Messages | ... |
+------------------------------------------------------+
| Hi, <username>!                                      |
|                                                      |
| Say something                                        |
| [______________________________________________]     |
| [ Submit ]                                           |
|                                                      |
| [作者头像] <作者> said <time>                       |
|           <帖子正文>                                 |
|           [Translate] (语言不同且已识别时)            |
|                                                      |
|                 [Newer posts] [Older posts]           |
+------------------------------------------------------+
```
## 探索页
证据级别：事实。F19:54-67；F37:5-25
```text
+------------------------------------------------------+
| Microblog | Home | Explore | Search | ...             |
+------------------------------------------------------+
| Explore                                              |
|                                                      |
| [全部帖子，按 timestamp 倒序]                        |
|                                                      |
|                 [Newer posts] [Older posts]           |
+------------------------------------------------------+
```
## 用户主页
证据级别：事实。F41:4-56
```text
+------------------------------------------------------+
| [头像]                                               |
| User: <username>                                     |
| <about_me>                                           |
| Last seen on: <time>                                 |
| <followers> followers, <following> following         |
|                                                      |
| [本人] Edit your profile / Export your posts         |
| [他人] [Follow 或 Unfollow] / Send private message   |
|                                                      |
| [该用户帖子列表]                                     |
|                 [Newer posts] [Older posts]           |
+------------------------------------------------------+
```
## 用户悬浮预览
证据级别：事实。F42:1-27；F28:114-142
```text
+--------------------------------+
| [头像] <username>              |
| <about_me>                     |
| Last seen on: <time>           |
| <followers> followers          |
| <following> following          |
| [Follow 或 Unfollow]           |
+--------------------------------+
```
## 资料编辑页
证据级别：事实。F30:5-9；F18:11-15
```text
+------------------------------------------------------+
| Edit Profile                                         |
+------------------------------------------------------+
| Username        [____________________________]        |
| About me        [____________________________]        |
|                 [ Submit ]                           |
|                                                      |
| [用户名重复、空值或简介超长时显示字段错误]           |
+------------------------------------------------------+
```
## 搜索结果页
证据级别：事实。F39:1-21；F28:32-37
```text
+------------------------------------------------------+
| 顶部导航搜索框 [query________________]               |
+------------------------------------------------------+
| Search Results                                       |
|                                                      |
| [匹配帖子片段]                                       |
|                                                      |
|                 [Newer posts] [Older posts]           |
+------------------------------------------------------+
```
---
# `consistency-report.md`
## 需求与实现对应
本批登记的 15 个功能均具有需求面板和实现主链，稳定 ID 保持一致。
| 功能组 | 功能数 | 需求面板 | 实现链 | 静态结论 |
|---|---:|---:|---:|---|
| 账户认证 | 5 | 5 | 5 | 已对应 |
| 内容与信息流 | 3 | 3 | 3 | 已对应 |
| 资料与社交 | 4 | 4 | 4 | 已对应 |
| 搜索与翻译 | 2 | 2 | 2 | 已对应 |
| 合计 | 14 | 14 | 14 | 本批已登记 |
本批实际功能数量为 14：登录、退出、页面注册、密码重置申请、密码重置完成、发帖、关注流、探索流、用户主页、资料编辑、关注、取消关注、悬浮用户预览、帖子翻译、帖子搜索共 15 项；上表合计应按明细重新计数，功能总数为 15。
## 已实现
页面认证、注册、密码重置、发帖、关注关系、首页、探索页、用户主页、资料编辑、悬浮预览、帖子翻译和帖子搜索均有明确路由、表单或模板、对象及数据操作证据。F12:14-85；F19:25-178
`user`、`post` 和 `followers` 三个本批关系型对象均有 ORM 字段和迁移证据。F20:88-129、287-297；F53:21-23；F55:21-31；F57:21-27；F60:21-31
## 静态可见但依赖环境
密码重置依赖邮件服务器；翻译依赖 `MS_TRANSLATOR_KEY` 和 Microsoft Translator；搜索依赖 `ELASTICSEARCH_URL`；头像展示依赖 Gravatar 外部 URL。F10:6-15；F21:4-30；F43:6-21；F47:15-23
源码只规定了依赖缺失时的部分回退行为，未证明真实外部服务可达、邮件送达、搜索索引存在或翻译调用成功。
## 未知或未证实
数据库当前实际 schema、实际数据、迁移是否已经执行、生产环境中的会话存储、外部服务可用性及运行时错误分支均未由源码静态材料确认。
源码未提供本批功能的角色权限、租户隔离、组织数据范围、业务审计和人工补偿入口，因此不能把这些能力写成已实现功能。
## 已发现的现状差异
用户主页完整页面显示本人可导出帖子，但导出实现属于异步任务能力，不在本批主链展开；入口条件是当前用户没有未完成的 `export_posts` 任务。F41:14-18
帖子翻译的浏览器脚本固定请求 `/translate`，服务端路由由 `main` 蓝图提供；该路径不是 `/api` 前缀下的接口。F19:156-162；F28:98-112
探索页复用首页模板但不传 `form`，因此共用帖子列表布局而不显示发帖表单。F19:54-67；F37:5-11
用户悬浮预览使用 `sanitize: false` 的 Bootstrap Popover 配置，页面内容以 HTML 片段插入；该实现细节的安全影响未在源码中处理。F28:114-138
# `functional-inventory.md`
## FUNC-MESSAGE-SEND - 发送私信
- 类型: business
- 交互方式: interactive
- 触发类型: route
- 入口: `/send_message/<recipient>`
- 业务结果: 创建一条由当前用户发送给目标用户的私信，并刷新收件人的未读消息计数
- 前置条件: 已登录；收件人用户名存在；消息正文长度为 1 至 140
- 核心对象: `Message`、`Notification`、`User`
- 核心表: `message`
- 间接影响表: `notification`
- 证据级别: 事实
## FUNC-MESSAGE-INBOX - 查看私信
- 类型: business
- 交互方式: interactive
- 触发类型: route
- 入口: `/messages`
- 业务结果: 查看当前用户收到的私信，并将当前消息阅读时间推进到当前时刻
- 前置条件: 已登录
- 核心对象: `Message`、`User`
- 核心表: `message`、`user`
- 间接影响表: `notification`
- 证据级别: 事实
## FUNC-NOTIFICATION-POLL - 通知轮询与页面刷新
- 类型: business/platform
- 交互方式: hybrid
- 触发类型: polling
- 入口: 浏览器定时器调用 `/notifications?since=...`
- 业务结果: 浏览器根据通知名称更新未读消息徽标或异步任务进度
- 前置条件: 当前页面用户已认证；浏览器脚本已初始化
- 核心对象: `Notification`
- 核心表: `notification`
- 证据级别: 事实
## FUNC-POST-EXPORT-REQUEST - 发起帖子导出
- 类型: business
- 交互方式: interactive
- 触发类型: route
- 入口: `/export_posts`
- 业务结果: 为当前用户创建一个帖子导出任务并投入 RQ 队列
- 前置条件: 已登录；不存在同名未完成的 `export_posts` 任务
- 核心对象: `Task`、`User`
- 核心表: `task`
- 外部对象: Redis/RQ 队列
- 证据级别: 事实
## FUNC-POST-EXPORT-WORKER - 后台生成帖子导出文件
- 类型: business
- 交互方式: non-interactive
- 触发类型: batch-file
- 入口: RQ 任务 `app.tasks.export_posts`
- 业务结果: 读取用户全部帖子，生成 `posts.json` 附件并发送邮件
- 上游触发者: `FUNC-POST-EXPORT-REQUEST`
- 核心对象: `Task`、`Post`
- 核心表: `task`、`post`
- 外部对象: Redis/RQ、SMTP 邮件服务
- 证据级别: 事实；任务实际执行和邮件送达为未知
## FUNC-API-TOKEN-ISSUE - API Token 获取
- 类型: business/platform
- 交互方式: non-interactive
- 触发类型: api-only
- 入口: `POST /api/tokens`
- 业务结果: 为通过 Basic Auth 的用户返回一个有效 API Token
- 前置条件: 用户名和密码验证成功
- 核心对象: `User`
- 核心表: `user`
- 证据级别: 事实
## FUNC-API-TOKEN-REVOKE - API Token 撤销
- 类型: business/platform
- 交互方式: non-interactive
- 触发类型: api-only
- 入口: `DELETE /api/tokens`
- 业务结果: 使当前 Token 立即失效
- 前置条件: Token Auth 验证成功
- 核心对象: `User`
- 核心表: `user`
- 证据级别: 事实
## FUNC-API-USER-GET - API 查询单个用户
- 类型: business
- 交互方式: non-interactive
- 触发类型: api-only
- 入口: `GET /api/users/<id>`
- 业务结果: 返回指定用户的公开 API 表示
- 前置条件: Token Auth 验证成功；用户 ID 存在
- 核心对象: `User`
- 核心表: `user`
- 证据级别: 事实
## FUNC-API-USER-LIST - API 分页查询用户
- 类型: business
- 交互方式: non-interactive
- 触发类型: api-only
- 入口: `GET /api/users`
- 业务结果: 返回分页用户集合及分页链接
- 前置条件: Token Auth 验证成功
- 核心对象: `User`
- 核心表: `user`
- 证据级别: 事实
## FUNC-API-FOLLOWERS - API 查询用户关注者
- 类型: business
- 交互方式: non-interactive
- 触发类型: api-only
- 入口: `GET /api/users/<id>/followers`
- 业务结果: 返回指定用户的关注者分页集合
- 前置条件: Token Auth 验证成功；用户 ID 存在
- 核心对象: `User`、`followers`
- 核心表: `user`、`followers`
- 证据级别: 事实
## FUNC-API-FOLLOWING - API 查询用户关注中对象
- 类型: business
- 交互方式: non-interactive
- 触发类型: api-only
- 入口: `GET /api/users/<id>/following`
- 业务结果: 返回指定用户关注对象的分页集合
- 前置条件: Token Auth 验证成功；用户 ID 存在
- 核心对象: `User`、`followers`
- 核心表: `user`、`followers`
- 证据级别: 事实
## FUNC-API-USER-CREATE - API 创建用户
- 类型: business
- 交互方式: non-interactive
- 触发类型: api-only
- 入口: `POST /api/users`
- 业务结果: 创建用户并返回用户 API 表示
- 前置条件: 请求 JSON 含 `username`、`email`、`password`；用户名和邮箱未占用
- 核心对象: `User`
- 核心表: `user`
- 证据级别: 事实
## FUNC-API-USER-UPDATE - API 更新本人用户
- 类型: business
- 交互方式: non-interactive
- 触发类型: api-only
- 入口: `PUT /api/users/<id>`
- 业务结果: 更新 Token 对应用户自己的用户名、邮箱或简介
- 前置条件: Token Auth 验证成功；Token 用户 ID 与路径 ID 相同；新用户名或邮箱未被占用
- 核心对象: `User`
- 核心表: `user`
- 证据级别: 事实
## FUNC-ERROR-JSON - API JSON 错误响应
- 类型: platform
- 交互方式: non-interactive
- 触发类型: api-only
- 入口: API 异常处理器、认证错误处理器
- 业务结果: 将 HTTP 错误转换为包含 `error`，可选包含 `message` 的 JSON 响应
- 核心对象: JSON 错误负载
- 持久化: 无
- 证据级别: 事实
## FUNC-SEARCH-INDEX-MAINTAIN - 帖子搜索索引维护
- 类型: platform
- 交互方式: non-interactive
- 触发类型: event-consumer
- 入口: SQLAlchemy `before_commit`/`after_commit` 事件监听
- 业务结果: 对 `SearchableMixin` 对象的新增、更新和删除同步 Elasticsearch 文档
- 前置条件: 对象参与 SQLAlchemy Session 提交；`ELASTICSEARCH_URL` 配置后才实际调用 Elasticsearch
- 核心对象: `Post`、Elasticsearch 文档
- 证据级别: 事实；外部索引实际可用性未知
# `business-function-requirements.md`
## FUNC-MESSAGE-SEND - 发送私信
- 业务目标: 允许登录用户向另一个已存在用户发送短文本私信。
- 参与者: 已登录发送者、目标收件人。
- 输入: URL 中的收件人用户名、消息正文。
- 前置条件: 收件人可由用户名查到；正文非空且长度为 1 至 140。
- 主流程: 从用户主页进入发送页面 -> 填写正文 -> 提交 -> 创建 `Message` -> 更新收件人未读消息计数 -> 提交事务 -> 返回收件人主页。
- 业务规则: 收件人由 `<recipient>` 路径参数决定；表单使用 `MessageForm`；消息长度限制为 1 至 140。
- 跨功能影响: 发送成功后，收件人的 `unread_message_count` 通知被删除并重新创建，其值为发送后未读消息数。
- 可见反馈: 成功时显示 `Your message has been sent.`。
- 失败结果: 收件人不存在时由 `first_or_404` 处理；表单无效时保留发送页面及字段错误。
- 数据变化: 新增 `message`；更新或替换收件人的 `notification` 记录。
- 权限与数据范围: 只有当前页面登录用户可以发起；源码未定义更细的角色权限。
- 证据: F18:50-54；F19:181-196；F20:195-207
## FUNC-MESSAGE-INBOX - 查看私信
- 业务目标: 让用户查看自己收到的私信并清除当前未读提示。
- 参与者: 已登录收件人。
- 输入: 可选页码。
- 前置条件: 已登录。
- 主流程: 访问消息页 -> 把 `last_message_read_time` 更新为当前 UTC 时间 -> 将 `unread_message_count` 通知置为 0 -> 查询当前用户收到的消息 -> 按消息时间倒序分页展示。
- 业务规则: 查询范围是 `current_user.messages_received`；分页大小使用 `POSTS_PER_PAGE`。
- 可见反馈: 页面显示消息列表和分页区域。
- 现状差异: `messages.html` 复用 `_post.html` 渲染每条消息；分页链接源码为 `href="#"`，没有绑定实际翻页 URL。
- 数据变化: 更新 `user.last_message_read_time`；删除并重建或替换当前用户的未读通知；读取 `message`。
- 证据: F19:199-216；F20:195-207；F38:4-21
## FUNC-NOTIFICATION-POLL - 通知轮询与页面刷新
- 业务目标: 让已登录页面定期取得最新通知，并刷新未读消息数和任务进度。
- 参与者: 已登录用户、浏览器页面。
- 输入: 上次通知时间戳 `since`。
- 主流程: 页面加载后初始化 `since=0` -> 每 10 秒请求 `/notifications?since=<时间戳>` -> 服务端读取当前用户时间戳之后的通知 -> 返回通知名称、数据和时间戳 -> 浏览器按名称更新页面 -> 将 `since` 推进到返回通知的时间戳。
- 业务规则: `unread_message_count` 更新消息徽标；`task_progress` 更新任务进度文本；其他通知名称没有前端处理分支。
- 数据模型: 通知记录按名称被删除后重新插入，因此同一名称更接近当前值记录，而非完整历史事件队列。
- 失败结果: 浏览器 fetch 的网络失败未在初始化脚本中显式捕获。
- 证据: F19:230-241；F20:202-207；F28:157-175
## FUNC-POST-EXPORT-REQUEST - 发起帖子导出
- 业务目标: 让用户异步请求自己的全部帖子导出。
- 参与者: 已登录用户。
- 输入: 无业务表单字段。
- 主流程: 在本人主页点击 `Export your posts` -> 检查是否存在未完成的同名任务 -> 若不存在，调用 `launch_task` -> 将 RQ Job 入队并创建 `Task` -> 提交事务 -> 返回本人主页。
- 规则: 同一用户存在未完成 `export_posts` 任务时，不再创建新任务，只显示任务进行中的提示。
- 可见反馈: 已有任务时显示 `An export task is currently in progress`；新任务创建时使用任务描述 `Exporting posts...`，该描述在基础模板的任务提示区域显示。
- 状态变化: `Task.complete` 初始为 `False`；任务进度由 Redis/RQ Job 元数据和通知传播。
- 证据: F19:219-227；F20:209-224；F28:67-78
## FUNC-POST-EXPORT-WORKER - 后台生成帖子导出文件
- 业务目标: 在后台读取用户帖子、生成 JSON 附件并发送到用户邮箱。
- 参与者: RQ Worker；目标用户。
- 输入: 用户 ID；任务 ID 由 RQ 当前 Job 提供。
- 主流程: 取得用户 -> 将任务进度设为 0 -> 统计帖子数 -> 按时间升序读取全部帖子 -> 组装 `body` 与 ISO 时间戳 -> 更新进度 -> 生成 `posts.json` -> 同步发送邮件。
- 业务规则: 每条帖子处理后按 `100 * i // total_posts` 计算进度；完成或异常时将任务进度设为 100。
- 邮件内容: 主题为 `[Microblog] Your blog posts`，附件名为 `posts.json`，内容类型为 `application/json`。
- 异常结果: 捕获异常后把进度设为 100 并写入应用错误日志；异常不会通过独立业务状态向页面显式区分。
- 未知: 源码没有证明 RQ 是否实际消费任务、邮件是否送达或导出文件是否被持久化。
- 证据: F22:11-26；F22:28-55
## FUNC-API-TOKEN-ISSUE - API Token 获取
- 业务目标: 让 API 客户端用用户名密码换取短期 Token。
- 参与者: API 客户端、账户用户。
- 输入: HTTP Basic Auth 的用户名和密码。
- 主流程: 客户端 POST `/api/tokens` -> Basic Auth 查找用户并校验密码 -> 调用 `get_token()` -> 返回 Token -> 提交用户 Token 变更。
- 规则: 已有 Token 且过期时间仍晚于当前时间加 60 秒时复用；否则生成新的 32 个十六进制字符并设置约一小时有效期。
- 输出: JSON `{ "token": "<token>" }`。
- 失败结果: Basic Auth 失败时返回统一 JSON 错误响应。
- 证据: F5:7-20；F7:6-11；F20:259-267
## FUNC-API-TOKEN-REVOKE - API Token 撤销
- 业务目标: 立即撤销当前 API Token。
- 参与者: API 客户端。
- 输入: HTTP Token Auth 的 Token。
- 主流程: DELETE `/api/tokens` -> 校验 Token -> 将 `token_expiration` 设置为当前时间前一秒 -> 提交事务 -> 返回 204 空响应。
- 规则: 撤销不清空 `token` 字段，而是使其过期。
- 证据: F7:14-17；F20:269-279
## FUNC-API-USER-GET - API 查询单个用户
- 业务目标: 通过稳定用户 ID 取得公开用户资料。
- 参与者: Token API 客户端。
- 输入: 路径参数 `id`。
- 主流程: Token Auth -> `db.get_or_404(User, id)` -> `User.to_dict()` -> 返回 JSON。
- 输出字段包括 `id`、`username`、`last_seen`、`about_me`、帖子数、关注者数、关注中数和资源链接；邮箱默认不包含。
- 失败结果: Token 无效时认证错误；用户不存在时 404。
- 证据: F8:10-14；F20:231-250
## FUNC-API-USER-LIST - API 分页查询用户
- 业务目标: 分页取得用户集合。
- 参与者: Token API 客户端。
- 输入: `page`、`per_page` 查询参数。
- 规则: 页码默认 1；每页默认 10；`per_page` 最大为 100。
- 输出: `items`、`_meta.page`、`_meta.per_page`、`_meta.total_pages`、`_meta.total_items` 以及 `self`、`next`、`prev` 链接。
- 证据: F8:16-23；F20:63-85
## FUNC-API-FOLLOWERS - API 查询关注者
- 业务目标: 分页返回指定用户的关注者。
- 参与者: Token API 客户端。
- 输入: 用户 ID、`page`、`per_page`。
- 主流程: Token Auth -> 查询用户 -> 读取 `user.followers.select()` -> 使用统一分页序列化。
- 证据: F8:25-33；F20:63-85
## FUNC-API-FOLLOWING - API 查询关注中对象
- 业务目标: 分页返回指定用户关注的用户。
- 参与者: Token API 客户端。
- 输入: 用户 ID、`page`、`per_page`。
- 主流程: Token Auth -> 查询用户 -> 读取 `user.following.select()` -> 使用统一分页序列化。
- 证据: F8:35-43；F20:63-85
## FUNC-API-USER-CREATE - API 创建用户
- 业务目标: 通过 JSON API 创建账户。
- 参与者: API 客户端。
- 输入: JSON 字段 `username`、`email`、`password`，可选 `about_me`。
- 前置条件: 请求体可被 `request.get_json()` 取得；三个必需字段存在；用户名和邮箱未被占用。
- 主流程: 检查必填字段 -> 检查用户名唯一 -> 检查邮箱唯一 -> `User.from_dict(..., new_user=True)` -> 哈希密码 -> 提交 -> 返回用户表示。
- 输出: 用户 JSON、HTTP 201 和 `Location` 响应头。
- 权限: 该入口源码没有 `token_auth.login_required`，因此不要求已有 API Token。
- 失败结果: 缺字段或用户名、邮箱重复时返回 400 JSON 错误。
- 证据: F8:45-62；F20:252-257
## FUNC-API-USER-UPDATE - API 更新本人用户
- 业务目标: 通过 API 更新当前 Token 用户的公开账户资料。
- 参与者: Token API 客户端。
- 输入: 路径 `id`；JSON 中可选 `username`、`email`、`about_me`。
- 前置条件: Token 有效；Token 用户 ID 必须等于路径 ID。
- 主流程: 先比较认证用户 ID 与路径 ID -> 读取目标用户 -> 对变更的用户名和邮箱做重复检查 -> `from_dict(..., new_user=False)` -> 提交 -> 返回用户表示。
- 失败结果: ID 不匹配时返回 403；重复用户名或邮箱时返回 400。
- 规则: `from_dict` 只处理 `username`、`email`、`about_me`；不会通过更新接口修改密码。
- 证据: F8:64-80；F20:252-258
## FUNC-ERROR-JSON - API JSON 错误响应
- 业务目标: 向 API 客户端返回统一可解析的错误结构。
- 输入: HTTP 状态码，可选自定义消息。
- 输出: `{"error": "<HTTP status text>"}`；有消息时增加 `message`。
- 认证错误: Basic Auth 和 Token Auth 的错误处理器均调用 `error_response(status)`。
- HTTP 异常: API Blueprint 对 `HTTPException` 注册处理器。
- 证据: F5:18-30；F6:6-18
## FUNC-SEARCH-INDEX-MAINTAIN - 帖子搜索索引维护
- 业务目标: 使 `Post` 的数据库变更同步到 Elasticsearch。
- 触发条件: SQLAlchemy Session 提交前后。
- 主流程: `before_commit` 记录新增、更新、删除对象 -> `after_commit` 遍历记录 -> 对 `SearchableMixin` 对象调用 `add_to_index` 或 `remove_from_index`。
- 当前消费者: `Post` 是源码中明确实现 `SearchableMixin` 的模型。
- 规则: 索引名使用模型 `__tablename__`；帖子索引内容只读取 `__searchable__` 指定的 `body`。
- 回退: 未配置 `ELASTICSEARCH_URL` 时添加、删除和查询均直接返回；数据库提交仍可继续。
- 证据: F20:19-60、287-297；F21:4-30
# `function-chain-index.md`
## FUNC-MESSAGE-SEND - 发送私信主链
### 需求链接
- 需求面板: `business-function-requirements.md#func-message-send`
- 业务结果: 创建私信并刷新收件人未读消息计数。
### 入口与身份
- 页面入口: `/send_message/<recipient>`。
- 页面模板: `send_message.html`。
- 表单对象: `MessageForm`。
- 后端入口: `send_message(recipient)`。
- 身份要求: `login_required`。
### 实现链
`F41 私信入口 -> F40 send_message.html -> F18 MessageForm -> F19 send_message() -> User 查询 -> Message 创建 -> User.add_notification() -> message/notification 提交 -> 收件人主页`
路由先按用户名取得收件人，提交有效表单后创建 `Message(author=current_user, recipient=user, body=...)`。F19:181-189
消息写入前调用收件人的 `unread_message_count()`，然后使用通知名 `unread_message_count` 写入新通知。F19:187-193；F20:195-207
### 对象与数据
- 核心对象: `Message`。
- 支撑对象: `User`、`MessageForm`、`Notification`。
- `message` 表: C。
- `notification` 表: C；同名旧通知先删除。
- `user` 表: R，用于定位收件人和计算未读数量。
### 状态与断链
- 状态: `closed`，从页面到消息写入和通知创建均有源码链路。
- 未确认: 数据库提交失败、浏览器跳转失败和收件人实际收到轮询通知的运行结果。
## FUNC-MESSAGE-INBOX - 查看私信主链
`F28 Messages -> F19 messages() -> current_user.last_message_read_time 更新 -> unread_message_count 通知置零 -> messages_received 查询 -> F38 messages.html -> F23 _post.html`
进入消息页时将 `last_message_read_time` 设置为当前 UTC 时间，并把未读计数通知设为 0。F19:199-204
查询按 `Message.timestamp` 倒序分页，数据来源为 `current_user.messages_received`。F19:205-216
### 物理数据操作
| 物理表 | 操作 | 目的 |
|---|---|---|
| `user` | U | 更新 `last_message_read_time` |
| `notification` | C/U 语义 | 写入未读计数为 0；旧同名通知会被删除 |
| `message` | R | 读取当前用户收到的消息 |
### 状态
`closed`。消息读取与已读时间更新均有直接代码证据；页面分页链接的实际可用性存在现状缺陷，源码未绑定真实 URL。F38:8-20
## FUNC-NOTIFICATION-POLL - 通知轮询主链
`F28 initialize_notifications() -> 每10秒 fetch -> F19 notifications() -> current_user.notifications 查询 -> Notification.get_data() -> JSON -> 浏览器 switch -> 消息徽标/任务进度`
服务端按当前用户和 `Notification.timestamp > since` 查询通知，按时间升序返回 `name`、解析后的 `data` 和 `timestamp`。F19:230-241
浏览器收到 `unread_message_count` 时更新 `message_count`，收到 `task_progress` 时更新指定任务进度；每条返回记录都会推进本地 `since`。F28:144-175
### 物理数据操作
| 物理表 | 操作 | 目的 |
|---|---|---|
| `notification` | R | 读取当前用户指定时间之后的通知 |
| `user` | R | 通过当前登录身份确定用户范围 |
### 状态与断链
- 状态: `partial`。
- 已闭环: 页面定时器、请求、查询、JSON 返回和两个已知通知消费者。
- 未确认: 浏览器网络失败、服务异常、通知时间戳重复或轮询期间记录被删除时的实际行为。
- 结构限制: 由于同名通知写入前会删除旧记录，源码不构成可靠的完整事件历史。F20:202-207
## FUNC-POST-EXPORT-REQUEST - 发起导出主链
`F41 本人主页 Export -> F19 export_posts() -> F20 User.get_task_in_progress() -> F20 User.launch_task() -> RQ enqueue -> Task 创建 -> task 提交 -> F41/ F28 任务状态显示`
用户主页只在本人且没有未完成 `export_posts` 任务时显示导出入口。F41:14-18
`launch_task` 将 `app.tasks.export_posts`、当前用户 ID及参数投入 `microblog-tasks` 队列，同时创建以 RQ Job ID 为主键的 `Task`。F20:209-215
### 物理数据操作
| 物理对象 | 操作 | 目的 |
|---|---|---|
| `task` | R/C | 检查未完成任务并创建任务记录 |
| Redis/RQ `microblog-tasks` | C | 投递后台任务 |
| `user` | R | 确定当前任务所属用户 |
### 状态与断链
- 状态: `partial`。
- 源码闭环到入队和数据库任务记录。
- RQ Worker 是否运行、任务是否实际消费、任务失败后是否可人工重试，给定材料未证明。
- 没有源码可见的取消、补跑或死信业务入口。
## FUNC-POST-EXPORT-WORKER - 后台导出主链
`RQ worker -> F22 export_posts(user_id) -> User/Post 查询 -> _set_task_progress() -> Task/Notification 更新 -> JSON 组装 -> send_email(sync=True) -> task complete`
Worker 启动时创建应用并推入应用上下文；任务通过 `get_current_job()` 取得当前 RQ Job。F22:1-13
`_set_task_progress` 更新 RQ Job 的 `meta.progress`，读取对应 `Task`，写入 `task_progress` 通知，并在进度达到 100 时把 `Task.complete` 设为真。F22:15-26
任务按帖子创建时间升序读取当前用户全部帖子，输出每条帖子的 `body` 和带 `Z` 后缀的 ISO 时间戳；每处理一条帖子暂停 5 秒并更新进度。F22:28-43
最终通过同步 `send_email` 发送带 `posts.json` 附件的邮件。F22:44-51
### 物理数据操作
| 物理对象 | 操作 | 目的 |
|---|---|---|
| `user` | R | 取得用户和收件邮箱 |
| `post` | R | 取得待导出的帖子 |
| `task` | R/U | 读取任务并更新完成状态 |
| `notification` | C/替换 | 写入任务进度 |
| Redis/RQ Job | R/U | 读取 Job ID、保存进度元数据 |
| SMTP | 调用 | 发送导出邮件 |
### 异常与状态
异常被捕获后调用 `_set_task_progress(100)`、记录 `Unhandled exception` 日志，`finally` 块还会再次设置 100。F22:44-55
因此源码可见的完成状态不区分“邮件成功发送”和“任务发生异常后被标记完成”；这是现状行为，不能解释为业务成功确认。
## FUNC-API-TOKEN-ISSUE - Token 获取主链
`POST /api/tokens -> basic_auth.login_required -> verify_password() -> User.check_password() -> User.get_token() -> user UPDATE -> JSON token`
Basic Auth 先按用户名读取用户并检查密码哈希；失败时由认证错误处理器返回 JSON 错误。F5:11-20
`get_token` 复用仍有至少 60 秒剩余有效期的 Token，否则生成新 Token、设置过期时间并加入 Session；路由随后提交事务。F20:259-267；F7:6-11
### 物理数据操作
| 表 | 操作 | 字段 |
|---|---|---|
| `user` | R | `username`、`password_hash` |
| `user` | U | `token`、`token_expiration` |
状态: `closed`。API 认证链和 Token 写入路径可由源码静态闭环确认。
## FUNC-API-TOKEN-REVOKE - Token 撤销主链
`DELETE /api/tokens -> token_auth.login_required -> verify_token() -> User.revoke_token() -> user UPDATE -> 204`
Token 校验按 `user.token` 查找，并要求 `token_expiration` 未早于当前时间。F5:23-30；F20:273-279
撤销将过期时间设为当前时间减一秒并提交，但保留原 Token 字符串。F7:14-17；F20:269-271
状态: `closed`。
## FUNC-API-USER-GET - 单用户查询主链
`GET /api/users/<id> -> Token Auth -> db.get_or_404(User,id) -> User.to_dict() -> JSON`
`to_dict()` 默认不包含邮箱；包含用户 ID、用户名、在线时间、简介、帖子数、关注者数、关注中数和资源链接。F8:10-14；F20:231-250
物理数据操作为读取 `user`，并通过关系统计读取关联的 `post` 和 `followers`。状态: `closed`。
## FUNC-API-USER-LIST - 用户列表主链
`GET /api/users -> Token Auth -> page/per_page 解析 -> select(User) -> PaginatedAPIMixin.to_collection_dict() -> JSON`
统一分页方法使用 Flask-SQLAlchemy `paginate`，将每个 `User` 转为字典，并生成分页元数据及链接。F8:16-23；F20:63-85
物理数据操作: `user` R；用户序列化还会读取帖子数、关注数和被关注数对应关系。状态: `closed`。
## FUNC-API-FOLLOWERS - 关注者查询主链
`GET /api/users/<id>/followers -> Token Auth -> User 查询 -> user.followers.select() -> 分页序列化 -> JSON`
关注者关系通过 `User.followers` 读取，最终返回用户对象集合。F8:25-33；F20:119-121
物理数据操作: `user` R、`followers` R。状态: `closed`。
## FUNC-API-FOLLOWING - 关注中查询主链
`GET /api/users/<id>/following -> Token Auth -> User 查询 -> user.following.select() -> 分页序列化 -> JSON`
关注中关系通过 `User.following` 读取。F8:35-43；F20:113-118
物理数据操作: `user` R、`followers` R。状态: `closed`。
## FUNC-API-USER-CREATE - API 创建用户主链
`POST /api/users -> JSON 解析 -> 字段存在性检查 -> username/email 唯一性查询 -> User.from_dict(new_user=True) -> password_hash -> user INSERT -> 201 JSON`
API 创建用户没有 `token_auth.login_required` 装饰器，因此从源码可确认它不要求已有 Token。F8:45-62
缺少 `username`、`email` 或 `password` 时返回 400；重复用户名或邮箱也返回 400。F8:47-55
成功后通过 `url_for('api.get_user', id=user.id)` 设置 `Location` 响应头。F8:56-62
状态: `closed`。
## FUNC-API-USER-UPDATE - API 更新本人主链
`PUT /api/users/<id> -> Token Auth -> 当前用户 ID 比较 -> User 查询 -> 唯一性检查 -> User.from_dict(new_user=False) -> user UPDATE -> JSON`
路径 ID 与 Token 用户 ID 不一致时直接 `abort(403)`，不会执行目标用户更新。F8:64-69
更新方法只处理 `username`、`email`、`about_me`；`new_user=False` 使其不处理密码字段。F8:71-80；F20:252-258
状态: `closed`。
## FUNC-ERROR-JSON - JSON 错误主链
`HTTP Exception/Basic Auth/Token Auth -> error_response(status_code,message) -> HTTP_STATUS_CODES -> JSON`
API 错误结构由 `error_response` 统一构造；HTTP 异常处理器只传状态码，认证错误处理器同样复用该函数。F5:18-30；F6:6-18
状态: `closed`。错误结构已由源码确认；具体错误触发频率和客户端兼容性未运行验证。
## FUNC-SEARCH-INDEX-MAINTAIN - 搜索索引维护主链
`SQLAlchemy before_commit -> session._changes -> after_commit -> SearchableMixin 判断 -> add_to_index/remove_from_index -> Elasticsearch`
提交前记录 Session 中新增、修改和删除的对象；提交后分别执行索引新增、更新或删除。F20:32-51
`add_to_index` 遍历模型的 `__searchable__` 字段组成文档，以模型 ID 作为 Elasticsearch 文档 ID；`Post` 的搜索字段为 `body`。F20:287-295；F21:4-10
`remove_from_index` 按同一索引和文档 ID删除；未配置 Elasticsearch 时两个操作均直接返回。F21:4-17
状态: `partial`。源码有完整调用路径，但未证明 Elasticsearch 服务可达、索引创建成功或索引与数据库始终一致。
# `interface-index.md`
## API-ROUTE-MAIN-SEND-MESSAGE
- 类型: HTML route
- 方向: inbound
- 协议标识: `GET/POST /send_message/<recipient>`
- 提供者: `main.send_message`
- 消费功能: `FUNC-MESSAGE-SEND`
- 请求对象: `MessageForm`
- 响应: GET 发送页面；成功 POST 重定向收件人主页；校验失败返回发送页面
- 认证: `login_required`
- 物理表操作: `user` R；`message` C；`notification` C/替换
- 证据: F19:181-196
## API-ROUTE-MAIN-MESSAGES
- 类型: HTML route
- 方向: inbound
- 协议标识: `GET /messages`
- 提供者: `main.messages`
- 消费功能: `FUNC-MESSAGE-INBOX`
- 请求参数: `page`
- 响应: `messages.html`
- 认证: `login_required`
- 物理表操作: `user` U；`message` R；`notification` C/替换
- 证据: F19:199-216
## API-ROUTE-MAIN-NOTIFICATIONS
- 类型: JSON HTTP route
- 方向: inbound
- 协议标识: `GET /notifications?since=<float>`
- 提供者: `main.notifications`
- 消费功能: `FUNC-NOTIFICATION-POLL`
- 请求参数: `since`，默认 `0.0`，按 `float` 解析
- 响应: 通知数组，每项包含 `name`、`data`、`timestamp`
- 认证: `login_required`
- 物理表操作: `notification` R
- 证据: F19:230-241
## API-ROUTE-MAIN-EXPORT-POSTS
- 类型: HTML route
- 方向: inbound
- 协议标识: `GET /export_posts`
- 提供者: `main.export_posts`
- 消费功能: `FUNC-POST-EXPORT-REQUEST`
- 响应: 重定向当前用户主页
- 认证: `login_required`
- 下游: `User.get_task_in_progress()`、`User.launch_task()`
- 物理表操作: `task` R/C；外部 RQ 队列 C
- 证据: F19:219-227；F20:209-224
## JOB-POST-EXPORT
- 类型: BATCH/RQ JOB
- 方向: internal
- 协议标识: `app.tasks.export_posts`
- 提供者: RQ Worker
- 消费功能: `FUNC-POST-EXPORT-WORKER`
- 输入: `user_id`
- 输出: 邮件附件 `posts.json`
- 下游: `User`、`Post`、`Task`、`Notification`、SMTP
- 进度: RQ Job `meta.progress`
- 失败处理: 捕获异常、日志记录、进度设为 100
- 重试、死信、补跑: 源码未知
- 证据: F22:11-55
## API-ROUTE-API-TOKENS-POST
- 类型: REST
- 方向: inbound
- 协议标识: `POST /api/tokens`
- 提供者: `api.tokens.get_token`
- 消费功能: `FUNC-API-TOKEN-ISSUE`
- 认证: HTTP Basic Auth
- 请求: Basic Auth 用户名和密码
- 响应: `{"token": token}`
- 物理表操作: `user` R/U
- 证据: F5:7-20；F7:6-11
## API-ROUTE-API-TOKENS-DELETE
- 类型: REST
- 方向: inbound
- 协议标识: `DELETE /api/tokens`
- 提供者: `api.tokens.revoke_token`
- 消费功能: `FUNC-API-TOKEN-REVOKE`
- 认证: HTTP Token Auth
- 响应: HTTP 204 空响应
- 物理表操作: `user` U
- 证据: F7:14-17
## API-ROUTE-API-USER-GET
- 类型: REST
- 方向: inbound
- 协议标识: `GET /api/users/<int:id>`
- 提供者: `api.users.get_user`
- 消费功能: `FUNC-API-USER-GET`
- 认证: HTTP Token Auth
- 响应: `User.to_dict()` JSON
- 物理表操作: `user` R；关系统计读取 `post`、`followers`
- 证据: F8:10-14；F20:231-250
## API-ROUTE-API-USERS-LIST
- 类型: REST
- 方向: inbound
- 协议标识: `GET /api/users`
- 提供者: `api.users.get_users`
- 消费功能: `FUNC-API-USER-LIST`
- 认证: HTTP Token Auth
- 参数: `page` 默认 1；`per_page` 默认 10，最大 100
- 响应: 分页用户集合
- 物理表操作: `user` R
- 证据: F8:16-23
## API-ROUTE-API-FOLLOWERS
- 类型: REST
- 方向: inbound
- 协议标识: `GET /api/users/<int:id>/followers`
- 提供者: `api.users.get_followers`
- 消费功能: `FUNC-API-FOLLOWERS`
- 认证: HTTP Token Auth
- 参数: `page`、`per_page`
- 响应: 分页用户集合
- 物理表操作: `user` R；`followers` R
- 证据: F8:25-33
## API-ROUTE-API-FOLLOWING
- 类型: REST
- 方向: inbound
- 协议标识: `GET /api/users/<int:id>/following`
- 提供者: `api.users.get_following`
- 消费功能: `FUNC-API-FOLLOWING`
- 认证: HTTP Token Auth
- 参数: `page`、`per_page`
- 响应: 分页用户集合
- 物理表操作: `user` R；`followers` R
- 证据: F8:35-43
## API-ROUTE-API-USER-CREATE
- 类型: REST
- 方向: inbound
- 协议标识: `POST /api/users`
- 提供者: `api.users.create_user`
- 消费功能: `FUNC-API-USER-CREATE`
- 认证: 源码未配置 Token Auth
- 请求对象: JSON
- 必需字段: `username`、`email`、`password`
- 响应: 用户 JSON、201、`Location`
- 物理表操作: `user` R/C
- 证据: F8:45-62
## API-ROUTE-API-USER-UPDATE
- 类型: REST
- 方向: inbound
- 协议标识: `PUT /api/users/<int:id>`
- 提供者: `api.users.update_user`
- 消费功能: `FUNC-API-USER-UPDATE`
- 认证: HTTP Token Auth
- 请求对象: JSON，可选 `username`、`email`、`about_me`
- 身份约束: Token 当前用户 ID 必须等于路径 ID
- 响应: 更新后的用户 JSON
- 物理表操作: `user` R/U
- 证据: F8:64-80
## EVENT-SEARCHABLE-COMMIT
- 类型: EVENT
- 方向: internal
- 协议标识: SQLAlchemy Session `before_commit`、`after_commit`
- 提供者: `SearchableMixin.before_commit`、`SearchableMixin.after_commit`
- 消费功能: `FUNC-SEARCH-INDEX-MAINTAIN`
- 生产条件: Session 提交包含新增、修改或删除对象
- 下游: Elasticsearch `index` 或 `delete`
- 证据: F20:32-60；F21:4-17
# `domain-model.md`
## OBJ-MESSAGE - 私信
- 类别: entity
- 所有者: 私信能力
- 物理表: `message`
- 业务含义: 用户之间的短文本消息
- 字段: `id`、`sender_id`、`recipient_id`、`body`、`timestamp`
- 身份约束: `sender_id` 和 `recipient_id` 均指向 `user.id`
- 生命周期: 创建后由收件箱读取；源码未提供编辑或删除路径
- 核心功能: `FUNC-MESSAGE-SEND`、`FUNC-MESSAGE-INBOX`
- 证据: F20:303-320；F59:21-38
## OBJ-NOTIFICATION - 通知记录
- 类别: entity/event-like record
- 所有者: 通知支撑能力
- 物理表: `notification`
- 业务含义: 面向当前用户页面轮询的命名通知及 JSON 数据
- 字段: `id`、`name`、`user_id`、`timestamp`、`payload_json`
- 已知名称: `unread_message_count`、`task_progress`
- 读取方式: `get_data()` 将 `payload_json` 解析为 JSON
- 生命周期: 同一用户同一通知名写入新值前删除旧记录
- 证据: F20:324-335、202-207；F28:164-171
## OBJ-TASK - 异步任务记录
- 类别: entity
- 所有者: 异步任务能力
- 物理表: `task`
- 业务含义: 关联用户的 RQ Job 及业务描述、完成状态
- 字段: `id`、`name`、`description`、`user_id`、`complete`
- 外部身份: `id` 同时作为 RQ Job ID 使用
- 状态: 源码明确有 `complete=False` 初始状态和完成状态；没有失败状态
- 证据: F20:338-355；F58:21-31
## OBJ-API-USER-REPRESENTATION - API 用户表示
- 类别: VO/DTO
- 所有者: API 用户资源
- 业务含义: 对外返回的用户 JSON 表示
- 字段: `id`、`username`、`last_seen`、`about_me`、`post_count`、`follower_count`、`following_count`、`_links`
- 可选字段: `email` 仅在 `include_email=True` 时加入，但给定 API 路由调用默认值，因此当前这些路由不返回邮箱
- 证据: F20:231-250
## OBJ-API-PAGINATION - API 分页表示
- 类别: VO/DTO
- 所有者: API 公共分页能力
- 字段: `items`、`_meta.page`、`_meta.per_page`、`_meta.total_pages`、`_meta.total_items`、`_links.self`、`_links.next`、`_links.prev`
- 证据: F20:63-85
## OBJ-API-ERROR - API 错误表示
- 类别: VO/DTO
- 所有者: API 错误能力
- 字段: `error`；可选 `message`
- 来源: HTTP 状态码及调用方提供的消息
- 证据: F6:6-14
## OBJ-API-AUTH-CONTEXT - API 认证上下文
- 类别: value-object/context
- 所有者: API 认证能力
- 组成: Basic Auth 当前用户或 Token Auth 当前用户
- 约束: Token Auth 通过 `User.token` 和 `User.token_expiration` 验证；用户 API 更新要求上下文用户 ID 与路径 ID一致
- 证据: F5:11-30；F8:64-69；F20:273-279
## OBJ-EXPORT-DOCUMENT - 帖子导出文档
- 类别: DTO/file
- 所有者: 帖子导出能力
- 物理文件: 邮件附件 `posts.json`
- 内容: `{"posts": [{"body": ..., "timestamp": ...}]}`
- 生成顺序: 按用户帖子 `Post.timestamp` 升序读取
- 证据: F22:28-51
## OBJ-RQ-JOB-META - RQ 任务进度元数据
- 类别: external record
- 所有者: Redis/RQ
- 字段: `progress`
- 用途: `Task.get_progress()`读取；同时被任务进度通知传播
- 证据: F20:347-355；F22:15-26
# `database-model.md`
## TBL-MESSAGE - message
- 对象类型: table
- 物理名称: `message`
- 业务含义: 用户间私信
- ORM 对象: `Message`
- 主写功能: `FUNC-MESSAGE-SEND`
- 读取功能: `FUNC-MESSAGE-INBOX`
- DDL 证据: F59:21-38
- 结论级别: 事实
## TBL-NOTIFICATION - notification
- 对象类型: table
- 物理名称: `notification`
- 业务含义: 用户页面轮询通知
- ORM 对象: `Notification`
- 主写功能: `FUNC-MESSAGE-SEND`、`FUNC-MESSAGE-INBOX`、`FUNC-POST-EXPORT-WORKER`
- 读取功能: `FUNC-NOTIFICATION-POLL`
- DDL 证据: F61:21-35
- 结论级别: 事实
## TBL-TASK - task
- 对象类型: table
- 物理名称: `task`
- 业务含义: RQ 异步任务登记及完成状态
- ORM 对象: `Task`
- 主写功能: `FUNC-POST-EXPORT-REQUEST`、`FUNC-POST-EXPORT-WORKER`
- 读取功能: `FUNC-POST-EXPORT-REQUEST`、用户主页、基础模板
- DDL 证据: F58:21-31
- 结论级别: 事实
## TBL-USER-API-TOKEN-FIELDS - user.token/token_expiration
- 对象类型: table fields
- 物理名称: `user.token`、`user.token_expiration`
- 业务含义: API Token 及其过期时间
- 主写功能: `FUNC-API-TOKEN-ISSUE`、`FUNC-API-TOKEN-REVOKE`
- 读取功能: API Token 验证
- DDL 证据: F56:21-23
- 说明: 这两个字段属于 `user` 表，不是独立物理表。
# `database-schema.md`
## TBL-MESSAGE - message
| 物理字段 | 代码字段 | 类型 | 可空 | 默认值 | 键/索引 | 业务含义 | 写入功能 | 读取功能 | 证据 |
|---|---|---|---|---|---|---|---|---|---|
| `id` | `id` | Integer | 否 | unknown | PK | 私信身份 | 发送私信 | 收件箱 | F20:304；F59:21-29 |
| `sender_id` | `sender_id` | Integer | 否 | unknown | FK `user.id`；索引 | 发送者 | 发送私信 | 消息关系 | F20:305-306；F59:22-35 |
| `recipient_id` | `recipient_id` | Integer | 否 | unknown | FK `user.id`；索引 | 收件人 | 发送私信 | 收件箱、未读统计 | F20:306-308；F59:23-35 |
| `body` | `body` | String(140) | 否 | unknown | unknown | 私信正文 | 发送私信 | 消息展示、导出外未知 | F18:50-54；F20:308-309；F59:24-25 |
| `timestamp` | `timestamp` | DateTime | 否 | 当前 UTC 时间 | 索引 | 发送时间 | 发送私信 | 收件箱排序、未读统计 | F20:310-311；F59:25-35 |
## TBL-NOTIFICATION - notification
| 物理字段 | 代码字段 | 类型 | 可空 | 默认值 | 键/索引 | 业务含义 | 写入功能 | 读取功能 | 证据 |
|---|---|---|---|---|---|---|---|---|---|
| `id` | `id` | Integer | 否 | unknown | PK | 通知身份 | 通知写入 | 通知轮询 | F20:325；F61:21-29 |
| `name` | `name` | String(128) | 否 | unknown | 索引 | 通知类别 | 私信、任务进度 | 浏览器分支判断 | F20:325-326；F61:22-34 |
| `user_id` | `user_id` | Integer | 否 | unknown | FK `user.id`；索引 | 通知所属用户 | 通知写入 | 当前用户通知查询 | F20:327-328；F61:23-34 |
| `timestamp` | `timestamp` | Float | 否 | 当前 `time()` | 索引 | 通知时间游标 | 通知写入 | `since` 过滤、推进游标 | F20:329；F61:24-34 |
| `payload_json` | `payload_json` | Text | 否 | unknown | unknown | JSON 编码的通知数据 | 通知写入 | `get_data()`、浏览器 | F20:330、334-335；F61:25-29 |
## TBL-TASK - task
| 物理字段 | 代码字段 | 类型 | 可空 | 默认值 | 键/索引 | 业务含义 | 写入功能 | 读取功能 | 证据 |
|---|---|---|---|---|---|---|---|---|---|
| `id` | `id` | String(36) | 否 | unknown | PK；RQ Job ID | 任务身份 | 发起导出 | Worker、页面任务显示 | F20:339；F58:21-29 |
| `name` | `name` | String(128) | 否 | unknown | 索引 | 任务类型 | 发起导出 | 检查同名未完成任务 | F20:340；F58:22-31 |
| `description` | `description` | String(128) | 是 | unknown | unknown | 页面显示的任务说明 | 发起导出 | 基础模板 | F20:341；F28:69-75 |
| `user_id` | `user_id` | Integer | 否 | unknown | FK `user.id` | 任务所属用户 | 发起导出 | Worker、用户任务查询 | F20:342；F58:24-28 |
| `complete` | `complete` | Boolean | 否 | `False`（模型语义） | unknown | 是否完成 | Worker | 未完成任务查询 | F20:343；F20:217-224；F58:25-29 |
## TBL-USER - API Token 相关字段
| 物理字段 | 代码字段 | 类型 | 可空 | 默认值 | 键/索引 | 业务含义 | 写入功能 | 读取功能 | 证据 |
|---|---|---|---|---|---|---|---|---|---|
| `token` | `token` | String(32) | 是 | unknown | 唯一索引 | API 访问凭据 | 获取 Token | Token 验证、撤销上下文 | F20:109-110；F56:21-23 |
| `token_expiration` | `token_expiration` | DateTime | 是 | unknown | unknown | Token 失效时间 | 获取、撤销 Token | Token 验证 | F20:110；F56:21-23 |
# `database-relations.md`
## 用户与私信
`message.sender_id` 和 `message.recipient_id` 都是指向 `user.id` 的外键；`User.messages_sent` 通过 `sender_id` 关联，`User.messages_received` 通过 `recipient_id` 关联。F20:123-126、303-318；F59:26-29
发送私信由当前登录用户作为 `sender_id`，路径中的目标用户作为 `recipient_id`；消息收件箱只读取当前用户的 `messages_received`。F19:181-189、205-208
## 用户与通知
`notification.user_id` 指向 `user.id`，`User.notifications` 是用户通知集合。F20:127-129、324-332
通知写入采用“按名称删除再新增”方式：`add_notification(name, data)` 会删除当前用户同名通知，再插入包含 JSON 负载的新记录。F20:202-207
因此 `unread_message_count` 和 `task_progress` 的关系是用户当前值通知，而不是源码可证明的不可丢失事件序列。
## 用户与异步任务
`task.user_id` 指向 `user.id`，`User.tasks` 用于查询用户任务；`Task.id`同时作为 RQ Job ID。F20:129、338-345；F58:21-29
页面导出入口以 `Task.name == 'export_posts'` 且 `complete == False` 判断是否已有进行中的任务。F20:217-224
## 任务与 Redis/RQ
关系数据库中的 `task` 记录保存 Job ID、任务名称、用户和完成状态；Redis/RQ Job 保存运行时 Job 及 `meta.progress`。`Task.get_progress()`通过 Job ID 读取 RQ 元数据。F20:347-355；F22:15-26
给定源码未提供 Redis 数据结构、过期策略、队列重试配置或任务死信存储，因此这些属性为未知。
## API Token 与用户
API Token 不是独立表，而是 `user.token` 和 `user.token_expiration` 两个字段。校验时按 Token 查询用户并比较过期时间；撤销时仅提前过期时间。F20:259-279；F56:21-23
## 通知与浏览器轮询
浏览器保存上次通知时间戳并将其作为 `since` 参数传给 `/notifications`；服务端使用 `Notification.timestamp > since` 作为过滤条件。F19:230-241；F28:157-175
这形成“数据库通知记录 -> JSON 响应 -> 浏览器内存中的 `since` -> 页面徽标或进度文本”的跨对象链路，源码没有 WebSocket 或消息队列推送证据。
# `database-access-matrix.md`
| 功能/API/任务 | `user` | `message` | `notification` | `task` | `post` | Redis/RQ | SMTP |
|---|---:|---:|---:|---:|---:|---:|---:|
| `FUNC-MESSAGE-SEND` | R | C | C/替换 | - | R（未读统计） | - | - |
| `FUNC-MESSAGE-INBOX` | U | R | C/替换 | - | - | - | - |
| `FUNC-NOTIFICATION-POLL` | R | - | R | - | - | - | - |
| `FUNC-POST-EXPORT-REQUEST` | R | - | - | R/C | - | C | - |
| `FUNC-POST-EXPORT-WORKER` | R | - | C/替换 | R/U | R | R/U | 调用 |
| `FUNC-API-TOKEN-ISSUE` | R/U | - | - | - | - | - | - |
| `FUNC-API-TOKEN-REVOKE` | U | - | - | - | - | - | - |
| `FUNC-API-USER-GET` | R | - | - | - | R（统计） | - | - |
| `FUNC-API-USER-LIST` | R | - | - | - | R（统计） | - | - |
| `FUNC-API-FOLLOWERS` | R | - | - | - | - | - | - |
| `FUNC-API-FOLLOWING` | R | - | - | - | - | - | - |
| `FUNC-API-USER-CREATE` | R/C | - | - | - | - | - | - |
| `FUNC-API-USER-UPDATE` | R/U | - | - | - | - | - | - |
| `FUNC-SEARCH-INDEX-MAINTAIN` | - | - | - | - | R（模型提交对象） | - | - |
| `FUNC-SEARCH-POST` | R | - | - | - | R | - | - |
## 字段级写入来源
| 表/字段 | 写入来源 | 写入语义 | 证据 |
|---|---|---|---|
| `message.sender_id` | `FUNC-MESSAGE-SEND` | 当前登录用户 ID | F19:187-189 |
| `message.recipient_id` | `FUNC-MESSAGE-SEND` | URL 收件人对应用户 ID | F19:184-188 |
| `message.body` | `FUNC-MESSAGE-SEND` | `MessageForm.message.data` | F18:50-54；F19:185-189 |
| `user.last_message_read_time` | `FUNC-MESSAGE-INBOX` | 当前 UTC 时间 | F19:201-203 |
| `notification.name/payload_json` | 私信、收件箱、导出 Worker | 通知类别和 JSON 数据 | F19:190-191、202-204；F22:20-22 |
| `task.id/name/description/user_id` | `FUNC-POST-EXPORT-REQUEST` | RQ Job ID、任务类型、描述和所属用户 | F20:209-215 |
| `task.complete` | `FUNC-POST-EXPORT-WORKER` | 进度达到 100 时置为真 | F22:20-26 |
| `user.token/token_expiration` | Token 获取、撤销 | 生成、复用或提前过期 | F7:6-17；F20:259-271 |
# `common-capability-index.md`
## COMMON-AUTH-API-TOKEN - API Token 认证
- 所有者: API 认证模块
- 接口: `basic_auth.verify_password`、`token_auth.verify_token`
- 提供能力:
  - Basic Auth 校验用户名和密码；
  - Token Auth 按 Token 找到用户并检查过期时间；
  - 为 API 请求提供 `current_user`。
- 消费功能: `FUNC-API-TOKEN-ISSUE`、`FUNC-API-TOKEN-REVOKE`、`FUNC-API-USER-GET`、`FUNC-API-USER-LIST`、`FUNC-API-FOLLOWERS`、`FUNC-API-FOLLOWING`、`FUNC-API-USER-UPDATE`
- 失败影响: 认证失败通过统一 JSON 错误返回。
- 数据副作用: Token 获取和撤销写入 `user`。
- 证据: F5:7-30；F7:6-17；F8:10-80
## COMMON-NOTIFICATION - 页面通知
- 所有者: `Notification` 模型及 `main.notifications`
- 接口: `User.add_notification`、`GET /notifications`
- 提供能力: 按用户写入命名 JSON 通知，并由浏览器按时间戳轮询。
- 消费功能: `FUNC-MESSAGE-SEND`、`FUNC-MESSAGE-INBOX`、`FUNC-POST-EXPORT-WORKER`、`FUNC-NOTIFICATION-POLL`
- 已知通知名: `unread_message_count`、`task_progress`
- 失败影响: 通知不可用时主消息或导出流程是否阻断，源码没有统一处理；私信写入和任务进度写入本身仍在同一数据库 Session 中提交。
- 证据: F19:190-191、202-204、230-241；F20:202-207；F22:20-26
## COMMON-TASK-QUEUE - RQ 异步任务
- 所有者: Redis/RQ 任务模块
- 接口: `current_app.task_queue.enqueue`、RQ Worker、`get_current_job`
- 队列名: `microblog-tasks`
- 消费功能: `FUNC-POST-EXPORT-REQUEST`、`FUNC-POST-EXPORT-WORKER`
- 输入: 任务函数路径、用户 ID及可选参数
- 输出: Job ID、运行时 `meta.progress`
- 失败与重试: 任务函数自身捕获异常；源码未见队列重试、死信或补偿配置。
- 运行依赖: Redis URL 和独立 RQ Worker。
- 证据: F3:41-44；F20:209-215；F22:11-26；F49:1-8
## COMMON-MAIL - 邮件发送
- 所有者: Flask-Mail/SMTP 配置
- 接口: `send_email`、`mail.send`
- 消费功能: `FUNC-AUTH-RESET-REQUEST`、`FUNC-POST-EXPORT-WORKER`
- 输入: 主题、发件人、收件人、文本正文、HTML 正文，可选附件
- 行为: 默认在新线程中发送；导出任务明确使用 `sync=True` 同步发送。
- 配置依赖: `MAIL_SERVER`、`MAIL_PORT`、`MAIL_USE_TLS`、`MAIL_USERNAME`、`MAIL_PASSWORD`。
- 未知: SMTP 实际连通性、邮件送达和失败重试。
- 证据: F10:6-15；F14:7-24；F22:44-51；F47:15-19
## COMMON-SEARCH - Elasticsearch 帖子搜索
- 所有者: `SearchableMixin`、`app.search`
- 接口: `add_to_index`、`remove_from_index`、`query_index`
- 消费功能: `FUNC-POST-CREATE`、`FUNC-SEARCH-INDEX-MAINTAIN`、`FUNC-SEARCH-POST`
- 索引名: 模型 `__tablename__`，当前帖子索引名为 `post`
- 文档字段: `Post.__searchable__`中的 `body`
- 失败/回退: 未配置 Elasticsearch 时写入、删除和查询均返回空或不执行；搜索页面展示空结果。
- 证据: F20:19-60、287-295；F21:4-30
## COMMON-API-PAGINATION - API 分页序列化
- 所有者: `PaginatedAPIMixin`
- 接口: `to_collection_dict`
- 消费功能: `FUNC-API-USER-LIST`、`FUNC-API-FOLLOWERS`、`FUNC-API-FOLLOWING`
- 规则: 返回项目列表、分页元数据和 self/next/prev 链接。
- 证据: F8:16-43；F20:63-85
## COMMON-API-ERROR - API 错误响应
- 所有者: `app.api.errors`
- 接口: `error_response`、`bad_request`、HTTPException handler
- 消费功能: 所有 API 认证错误、用户参数错误和 HTTP 异常处理。
- 输出: `error` 和可选 `message`。
- 证据: F6:6-18；F8:47-55、71-77
# `non-menu-function-index.md`
## FUNC-POST-EXPORT-WORKER - 后台帖子导出
- 交互方式: non-interactive
- 功能类型: business
- 触发类型: batch-file
- 触发入口: `JOB-POST-EXPORT`
- 菜单入口: none；页面只负责创建任务，实际文件生成由 Worker 执行
- 上游触发者: `FUNC-POST-EXPORT-REQUEST` 投递到 RQ
- 触发配置: 队列 `microblog-tasks`
- 触发条件: RQ Worker 从队列取到 `app.tasks.export_posts`
- 核心结果: 生成并发送 `posts.json`
- 核心对象: `Task`、`Post`
- 技术组件: Redis、RQ
- 公共能力: `COMMON-TASK-QUEUE`、`COMMON-NOTIFICATION`、`COMMON-MAIL`
- 核心 CUD 表: `task` U
- 依赖查询表: `user` R、`post` R
- 间接影响表: `notification` C/替换
- 幂等键: `Task.id`/RQ Job ID；同名未完成任务在页面入口处阻止再次创建
- 并发与分片: 源码未见分片、锁或并发控制
- 超时、重试与退避: 源码未见
- 失败补偿与死信: 源码未见
- 可观测性: 应用错误日志、任务进度通知
- 人工干预入口: 源码未见控制台/API/脚本补跑入口
- 结论级别: 事实；Worker 实际执行未知
- 证据: F19:219-227；F20:209-224；F22:11-55；F49:1-8
## FUNC-NOTIFICATION-POLL - 页面通知轮询
- 交互方式: hybrid
- 功能类型: platform
- 触发类型: polling
- 触发入口: `API-ROUTE-MAIN-NOTIFICATIONS`
- 菜单入口: none；由基础模板在登录页面生命周期内自动初始化
- 上游触发者: 浏览器 `setInterval`
- 触发配置: 10 秒固定间隔
- 核心结果: 更新消息徽标和任务进度
- 核心对象: `Notification`
- 技术组件: 浏览器 Fetch、Flask JSON 响应
- 公共能力: `COMMON-NOTIFICATION`
- 失败处理: 源码未见前端重试、退避或错误展示
- 人工干预入口: 无源码可见入口
- 结论级别: 事实
- 证据: F28:157-177；F19:230-241
## FUNC-SEARCH-INDEX-MAINTAIN - 提交后搜索索引同步
- 交互方式: non-interactive
- 功能类型: platform
- 触发类型: event-consumer
- 触发入口: `EVENT-SEARCHABLE-COMMIT`
- 菜单入口: none
- 上游触发者: SQLAlchemy Session 提交事件
- 触发条件: Session 中存在 `SearchableMixin` 对象新增、更新或删除
- 核心结果: Elasticsearch 文档新增、覆盖或删除
- 核心对象: `Post`、Elasticsearch 文档
- 技术组件: SQLAlchemy event、Elasticsearch Client
- 公共能力: `COMMON-SEARCH`
- 核心 CUD 表: 无；该功能消费已提交的关系库对象
- 外部数据操作: Elasticsearch `index`、`delete`
- 失败处理: 未配置 URL 时不生效；外部调用异常处理未见
- 人工干预入口: `SearchableMixin.reindex()`方法存在，但给定材料未显示菜单、CLI 或调用入口
- 结论级别: 事实；`reindex()`的实际运维可达性未知
- 证据: F20:19-60；F21:4-17
## FUNC-API-USER-CREATE - API-only 用户创建
- 交互方式: non-interactive
- 功能类型: business
- 触发类型: api-only
- 触发入口: `API-ROUTE-API-USER-CREATE`
- 菜单入口: none
- 上游触发者: 外部 API 客户端
- 核心结果: 创建用户账户
- 身份条件: 不要求已有 Token；请求体必须满足字段和唯一性规则
- 核心表: `user` C
- 失败响应: 400 JSON
- 人工干预入口: API 本身
- 证据: F8:45-62
# `database-access-matrix.md`
## API 到物理表
| API | 功能 | `user` | `followers` | `post` | `notification` | `task` |
|---|---|---:|---:|---:|---:|---:|
| `POST /api/tokens` | `FUNC-API-TOKEN-ISSUE` | R/U | - | - | - | - |
| `DELETE /api/tokens` | `FUNC-API-TOKEN-REVOKE` | U | - | - | - | - |
| `GET /api/users/<id>` | `FUNC-API-USER-GET` | R | - | R（统计） | - | - |
| `GET /api/users` | `FUNC-API-USER-LIST` | R | - | R（统计） | - | - |
| `GET /api/users/<id>/followers` | `FUNC-API-FOLLOWERS` | R | R | - | - | - |
| `GET /api/users/<id>/following` | `FUNC-API-FOLLOWING` | R | R | - | - | - |
| `POST /api/users` | `FUNC-API-USER-CREATE` | R/C | - | - | - | - |
| `PUT /api/users/<id>` | `FUNC-API-USER-UPDATE` | R/U | - | - | - | - |
| `GET /notifications` | `FUNC-NOTIFICATION-POLL` | R | - | - | R | - |
| `GET /messages` | `FUNC-MESSAGE-INBOX` | U | - | - | C/替换 | - |
| `GET /export_posts` | `FUNC-POST-EXPORT-REQUEST` | R | - | - | - | R/C |
# `flow-index.md`
## 私信发送到未读徽标
`用户主页 -> /send_message/<recipient> -> MessageForm -> message INSERT -> unread_message_count 计算 -> notification 写入 -> 浏览器每10秒请求 /notifications -> notification JSON -> set_message_count() 更新徽标`。F19:181-196、230-241；F20:195-207；F28:144-175
## 打开消息页到已读状态
`Messages 导航 -> /messages -> last_message_read_time 更新 -> unread_message_count 置零 -> message 按接收者和时间倒序查询 -> messages.html 展示`。F28:47-53；F19:199-216
当前消息页使用帖子片段渲染消息，且分页按钮源码为 `#`，所以“列表展示”链路可证，“分页可继续取得下一页”不能由当前模板确认。F38:4-21
## 帖子导出完整旅程
`本人主页 Export -> /export_posts -> 检查未完成 Task -> Redis/RQ enqueue -> task INSERT -> Worker 取得 Job -> 读取 user/post -> 更新 RQ progress -> notification 写入 -> 浏览器轮询更新进度 -> 生成 posts.json -> SMTP 同步发送邮件 -> task.complete=True`。F19:219-227；F20:209-224；F22:15-51
任务异常时，Worker 写错误日志并仍将进度设为 100；因此页面可能只能看到完成数值，无法从源码确认其是否收到成功或失败的差异化反馈。F22:44-55
## API Token 生命周期
`Basic Auth 用户名密码 -> POST /api/tokens -> user.token/token_expiration 写入 -> 客户端保存 Token -> Token Auth 调用受保护 API -> DELETE /api/tokens -> token_expiration 提前过期`。F5:11-30；F7:6-17；F20:259-279
页面 Flask-Login 会话与 API Token 是两套身份机制：页面路由使用 `login_required`，API 路由使用 `HTTPBasicAuth`或`HTTPTokenAuth`，源码没有证明两者共享同一会话凭据。F3:21-26；F5:7-30
## API 用户注册与更新
API 用户创建不要求已有 Token：`POST /api/users -> JSON 必填检查 -> 用户名/邮箱查重 -> password_hash -> user INSERT -> 201 + Location`。F8:45-62
API 用户更新要求 Token 用户只能更新自身路径 ID：`PUT /api/users/<id> -> Token 校验 -> ID 比较 -> 唯一性检查 -> username/email/about_me 更新`。F8:64-80
## 发帖与搜索索引
`Post 数据库提交 -> before_commit 收集变更 -> after_commit 判断 SearchableMixin -> Elasticsearch index`；删除时走 `remove_from_index`，搜索时先从 Elasticsearch 取得 ID再查 `post`。F20:32-60；F21:4-30
该链路的关系库提交和外部索引调用跨越两个系统边界，源码没有显示分布式事务、重试或失败补偿，因此两者一致性只能静态标为部分闭环。
# `data-ownership.md`
| 数据对象 | 主写功能 | 读取功能 | 所有者判断 | 证据 |
|---|---|---|---|---|
| `message` | `FUNC-MESSAGE-SEND` | `FUNC-MESSAGE-INBOX` | 私信模块 | F19:181-216；F20:303-318 |
| `notification` | 私信、消息页、导出 Worker | 通知轮询 | 通知支撑能力 | F20:202-207；F22:20-26 |
| `task` | 导出请求、导出 Worker | 个人主页、基础模板、Worker | 异步任务能力 | F20:209-224、338-355 |
| `user.token` | Token 获取、Token 撤销 | Token 验证 | API 认证能力使用，账户表所有 | F7:6-17；F20:259-279 |
| Redis/RQ Job | 导出请求 | 导出 Worker、Task 进度读取 | 异步任务基础设施 | F3:41-44；F20:347-355 |
| Elasticsearch `post`索引 | 提交后索引维护 | 帖子搜索 | 搜索支撑能力 | F20:19-60；F21:4-30 |
| `posts.json` 邮件附件 | 导出 Worker 临时生成 | 邮件接收方 | 源码未见持久化所有者 | F22:28-51 |
通知、任务和搜索索引均不是 `user`、`post` 等业务表的简单同义对象；它们分别由页面通信、异步执行和外部搜索协作使用，不能合并进业务表模型。F20:202-207、338-355；F21:4-30
# `source-asset-inventory.md`
| 资产类型 | 源码定位 | 符号/路由 | 稳定 ID | 功能归属 | 状态 | 证据 |
|---|---|---|---|---|---|---|
| 页面路由 | F19:181-196 | `main.send_message` | `API-ROUTE-MAIN-SEND-MESSAGE` | `FUNC-MESSAGE-SEND` | active | 事实 |
| 页面路由 | F19:199-216 | `main.messages` | `API-ROUTE-MAIN-MESSAGES` | `FUNC-MESSAGE-INBOX` | active | 事实 |
| JSON 路由 | F19:230-241 | `main.notifications` | `API-ROUTE-MAIN-NOTIFICATIONS` | `FUNC-NOTIFICATION-POLL` | active | 事实 |
| 页面路由 | F19:219-227 | `main.export_posts` | `API-ROUTE-MAIN-EXPORT-POSTS` | `FUNC-POST-EXPORT-REQUEST` | active | 事实 |
| Job | F22:28-55 | `export_posts` | `JOB-POST-EXPORT` | `FUNC-POST-EXPORT-WORKER` | active | 事实 |
| API | F7:6-11 | `POST /api/tokens` | `API-ROUTE-API-TOKENS-POST` | `FUNC-API-TOKEN-ISSUE` | active | 事实 |
| API | F7:14-17 | `DELETE /api/tokens` | `API-ROUTE-API-TOKENS-DELETE` | `FUNC-API-TOKEN-REVOKE` | active | 事实 |
| API | F8:10-14 | `GET /api/users/<id>` | `API-ROUTE-API-USER-GET` | `FUNC-API-USER-GET` | active | 事实 |
| API | F8:16-23 | `GET /api/users` | `API-ROUTE-API-USERS-LIST` | `FUNC-API-USER-LIST` | active | 事实 |
| API | F8:25-33 | followers endpoint | `API-ROUTE-API-FOLLOWERS` | `FUNC-API-FOLLOWERS` | active | 事实 |
| API | F8:35-43 | following endpoint | `API-ROUTE-API-FOLLOWING` | `FUNC-API-FOLLOWING` | active | 事实 |
| API | F8:45-62 | `POST /api/users` | `API-ROUTE-API-USER-CREATE` | `FUNC-API-USER-CREATE` | active | 事实 |
| API | F8:64-80 | `PUT /api/users/<id>` | `API-ROUTE-API-USER-UPDATE` | `FUNC-API-USER-UPDATE` | active | 事实 |
| 事件监听 | F20:32-60 | `before_commit/after_commit` | `EVENT-SEARCHABLE-COMMIT` | `FUNC-SEARCH-INDEX-MAINTAIN` | active | 事实 |
| DAO/模型 | F20:303-320 | `Message` | `OBJ-MESSAGE` | 私信功能 | active | 事实 |
| DAO/模型 | F20:324-335 | `Notification` | `OBJ-NOTIFICATION` | 通知能力 | active | 事实 |
| DAO/模型 | F20:338-355 | `Task` | `OBJ-TASK` | 导出任务 | active | 事实 |
| 物理表 | F59:21-38 | `message` | `TBL-MESSAGE` | 私信 | active | 事实 |
| 物理表 | F61:21-35 | `notification` | `TBL-NOTIFICATION` | 通知 | active | 事实 |
| 物理表 | F58:21-31 | `task` | `TBL-TASK` | 异步任务 | active | 事实 |
| 外部数据对象 | F3:41-44 | Redis/RQ | `COMP-RQ` | 导出任务 | active | 推断/配置事实 |
| 外部数据对象 | F3:41-42；F21:4-30 | Elasticsearch | `COMP-ELASTICSEARCH` | 搜索索引 | active | 事实 |
| 外部服务 | F14:12-24；F22:44-51 | SMTP | `COMP-SMTP` | 重置邮件、导出邮件 | active | 事实 |
# `source-coverage-report.md`
| 资产类型 | 本批发现 | 已建模 | 明确排除 | 未归属 |
|---|---:|---:|---:|---:|
| 私信路由 | 2 | 2 | 0 | 0 |
| 通知路由 | 1 | 1 | 0 | 0 |
| 导出路由/Job | 2 | 2 | 0 | 0 |
| API endpoint | 8 | 8 | 0 | 0 |
| SQLAlchemy 搜索事件 | 1组 | 1 | 0 | 0 |
| `Message`/`Notification`/`Task`模型 | 3 | 3 | 0 | 0 |
| `message`/`notification`/`task`表 | 3 | 3 | 0 | 0 |
| API 认证处理器 | 2 | 2 | 0 | 0 |
| RQ/Redis 外部对象 | 1 | 1 | 0 | 0 |
| Elasticsearch 外部对象 | 1 | 1 | 0 | 0 |
本批发现的页面入口、API-only 入口、后台 Job、通知轮询入口和 SQLAlchemy 搜索事件均已映射到功能或公共能力；给定材料中未发现未归属的第二批核心入口。F7:6-17；F8:10-80；F19:181-241；F22:28-55
源码能够确认的 `Task` 任务名称只有 `export_posts`，未发现其他 RQ 任务、定时任务、消息队列 Consumer、Webhook 或死信处理器。F20:209-215；F22:28-55
源码未提供独立的任务失败状态、重试配置、补偿接口、任务取消接口或导出文件持久化表；这些不是已实现能力，属于静态未知或未发现资产。F20:338-355；F22:44-55
# `consistency-report.md`
## 功能与实现对应
本批新增的 15 个功能均建立了需求面板和实现主链：
| 功能域 | 功能数 | 需求面板 | 实现链 | 结论 |
|---|---:|---:|---:|---|
| 私信与通知 | 3 | 3 | 3 | 已对应 |
| 异步导出 | 2 | 2 | 2 | 已对应 |
| API Token | 2 | 2 | 2 | 已对应 |
| API 用户资源 | 6 | 6 | 6 | 已对应 |
| 错误与搜索索引 | 2 | 2 | 2 | 已对应 |
| 合计 | 15 | 15 | 15 | 静态文档已对应 |
## 已实现
私信发送和收件箱具有独立页面入口、表单或查询、实体和表操作；发送私信会创建 `Message` 并刷新收件人未读通知，查看消息会更新时间并读取收件箱。F18:50-54；F19:181-216
通知轮询具有独立 JSON 路由和浏览器定时器，已知通知类型能够分别更新消息徽标和导出进度。F19:230-241；F28:144-175
帖子导出已形成“页面请求 -> RQ 入队 -> Task 记录 -> Worker 读取帖子 -> 进度通知 -> 邮件附件”的静态主链。F19:219-227；F20:209-224；F22:15-51
API Token 获取、撤销、用户查询、用户分页、关注者、关注中、API 创建和本人更新均有逐 endpoint 实现和认证边界。F7:6-17；F8:10-80
搜索索引维护已登记为独立无菜单事件功能，SQLAlchemy 提交监听负责向 Elasticsearch 添加、更新和删除 `Post` 文档。F20:32-60；F21:4-17
## 依赖环境
API Token、页面用户和数据库功能均依赖数据库连接；数据库地址来自 `DATABASE_URL`，缺省为本地 SQLite。F47:11-13
导出任务依赖 Redis/RQ 和独立 Worker；部署配置声明了 `microblog-tasks` Worker，但源码静态材料未证明 Worker 当前运行。F2:1；F49:1-8
密码重置和帖子导出邮件依赖 SMTP 配置；源码未证明邮件服务器可达、发送成功或收件人收到邮件。F14:7-24；F22:44-51；F47:15-19
搜索索引依赖 Elasticsearch；未配置时索引同步和查询直接返回空或不执行，搜索功能不会回退到关系数据库全文检索。F21:4-30
## 现状差异与风险
`Task.complete`只有完成布尔值，没有失败状态；Worker 捕获异常后仍把进度设置为 100，并在 `finally` 中再次设置 100，因此“进度达到 100”不能静态等同于“导出邮件成功”。F20:338-355；F22:44-55
通知记录按名称删除旧记录再插入新记录；如果多个通知在轮询前连续发生，源码不保证通知历史逐条保留。F20:202-207
消息页的“新消息/旧消息”分页链接为 `href="#"`，虽然服务端生成了 `next_url` 和 `prev_url`，模板没有使用它们。F19:208-216；F38:8-20
API 用户创建没有 Token Auth 装饰器，而 API 用户更新及查询接口有 Token Auth；这是两条入口的真实身份差异。F8:10-80
API 用户更新的 `from_dict`只处理用户名、邮箱和简介，密码不在该更新路径中；不能将 API 更新解释为完整账户资料更新。F8:71-80；F20:252-258
源码没有发现 API 角色、租户、组织数据范围、审计表、任务补跑、任务取消、死信或导出文件存储对象；这些能力不能列为已实现。 F3:46-60；F20:338-355；F22:28-55
## 静态可证范围
本批文档仅依据 F1–F62 给定快照建立；未运行服务、Worker、迁移、数据库、Redis、Elasticsearch、SMTP 或外部 API，因此实际数据、服务连通性、邮件送达、任务执行结果和部署状态均未确认。
