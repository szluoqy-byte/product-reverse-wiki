# 第一批 part1：账户、身份与用户关系
## 1. 能力与入口
### 1.1 应用与身份入口
这是一个以浏览器页面为主的 Microblog 应用，注册、登录、退出、资料管理、用户关系、个人主页和密码重置均通过 Flask Web 路由提供；应用注册了 `auth`、`main`、`api` 等蓝图，其中 `auth` 路由前缀为 `/auth`，其余主站路由直接挂在根路径下。`F3:46-60`
> “app.register_blueprint(auth_bp, url_prefix='/auth')”
> “app.register_blueprint(main_bp)”
> “app.register_blueprint(api_bp, url_prefix='/api')”
应用的浏览器登录状态由 Flask-Login 管理，登录管理器把未登录访问受保护页面时的登录入口固定为 `auth.login`，登录提示语为“Please log in to access this page.”。`F3:21-28`
> “login = LoginManager()”
> “login.login_view = 'auth.login'”
应用启动时注册了用户加载函数；后续请求中的会话用户通过其用户 ID 从数据库重新取得 `User` 记录。`F20:282-285`
> “@login.user_loader”
> “return db.session.get(User, int(id))”
### 1.2 匿名用户可见入口
匿名用户访问基础页面时，导航栏显示品牌链接和登录链接；注册入口不在主导航中，而是位于登录页面的“New User? / Click to Register!”链接。`F28:18-44`
> “<a class="navbar-brand" href="{{ url_for('main.index') }}">Microblog</a>”
> “{% if current_user.is_anonymous %}”
> “{{ _('Login') }}”
> “New User?”、注册链接位于登录页的 `auth.register` 链接。`F24:7-7`
> “New User?”
> “Click to Register!”
登录页的直接入口是 `/auth/login`，同时接受 `GET` 和 `POST`；未登录时返回登录模板，已登录用户访问该地址则被送回首页。`F12:14-30`
> “@bp.route('/login', methods=['GET', 'POST'])”
> “if current_user.is_authenticated: return redirect(url_for('main.index'))”
注册页的直接入口是 `/auth/register`，同样接受 `GET` 和 `POST`；已登录用户不能通过该页面再次注册，路由会将其重定向到首页。`F12:39-52`
> “@bp.route('/register', methods=['GET', 'POST'])”
> “if current_user.is_authenticated: return redirect(url_for('main.index'))”
匿名用户可以从登录页进入密码重置申请页面；登录页提供“Forgot Your Password?”和“Click to Reset It”链接。`F24:8-15`
> “Forgot Your Password?”
> “url_for('auth.reset_password_request')”
密码重置申请入口是 `/auth/reset_password_request`，支持 `GET` 和 `POST`；已登录用户访问时不会继续执行重置申请，而是返回首页。`F12:55-69`
> “@bp.route('/reset_password_request', methods=['GET', 'POST'])”
> “if current_user.is_authenticated: return redirect(url_for('main.index'))”
带重置令牌的最终设置页面是 `/auth/reset_password/<token>`，支持 `GET` 和 `POST`；该页面同样只面向未登录用户。`F12:72-85`
> “@bp.route('/reset_password/<token>', methods=['GET', 'POST'])”
> “if current_user.is_authenticated: return redirect(url_for('main.index'))”
### 1.3 已登录用户的主导航
登录成功后，主导航显示消息、个人资料和退出入口；匿名状态下的登录入口被替换为这些已登录功能。`F28:40-62`
> “{% else %}”
> “{{ _('Messages') }}”
> “{{ _('Profile') }}”
> “{{ _('Logout') }}”
“Messages”导航链接指向 `/messages`，并在链接内显示当前用户的未读消息数；数量为零时徽标通过 `visibility:hidden` 隐藏，数量非零时显示。`F28:46-55`
> “href="{{ url_for('main.messages') }}"”
> “{% set unread_message_count = current_user.unread_message_count() %}”
> “style="visibility: {% if unread_message_count %}visible {% else %}hidden{% endif %};"”
“Profile”导航链接使用当前用户名生成 `/user/<username>`，因此登录用户的个人主页入口依赖当前会话中的 `current_user.username`。`F28:56-58`
> “href="{{ url_for('main.user', username=current_user.username) }}"”
“Logout”导航链接指向 `/auth/logout`；退出路由调用 Flask-Login 的 `logout_user()`，随后重定向到首页。`F28:59-61`
> “href="{{ url_for('auth.logout') }}"”
> `F12:33-36`
> “@bp.route('/logout')”
> “logout_user()”
> “return redirect(url_for('main.index'))”
### 1.4 首页和登录后的基本出口
首页有两个等价路由：`/`和`/index`；两者都接受 `GET`、`POST`，且都要求登录。未登录访问时由 Flask-Login 的登录视图机制接管。`F19:25-29`
> “@bp.route('/', methods=['GET', 'POST'])”
> “@bp.route('/index', methods=['GET', 'POST'])”
> “@login_required”
登录成功后，若请求中携带了安全的站内 `next` 参数，用户会被送往该目标；没有 `next`，或 `next` 的 URL 具有非空外部 `netloc`，则回到首页。`F12:25-30`
> “next_page = request.args.get('next')”
> “if not next_page or urlsplit(next_page).netloc != '':”
> “next_page = url_for('main.index')”
> “return redirect(next_page)”
源码明确限制了外部 `next` 目标，但未说明其他 URL 规范化、代理头处理或部署环境下的重定向行为。`F12:26-29`
## 2. 注册、登录与退出
### 2.1 注册字段和前端表单
注册表单要求用户名、邮箱、密码和重复密码；用户名和邮箱为字符串字段，邮箱有 `Email()` 校验，密码和重复密码均不能为空，重复密码必须与密码相等。`F11:17-24`
> “username = StringField(..., validators=[DataRequired()])”
> “email = StringField(..., validators=[DataRequired(), Email()])”
> “password = PasswordField(..., validators=[DataRequired()])”
> “EqualTo('password')”
注册页使用通用表单宏渲染表单；宏默认以 POST 提交并输出隐藏字段。`F25:1-8`、`F29:47-69`
> “{{ wtf.quick_form(form) }}”
> `F29:47-69`
> “method="post"”
> “{{ form.hidden_tag() }}”
注册时，路由先通过 WTForms 校验表单，再创建 `User(username=..., email=...)`，用 `set_password()` 设置密码，加入数据库并提交。`F12:43-49`
> “user = User(username=form.username.data, email=form.email.data)”
> “user.set_password(form.password.data)”
> “db.session.add(user)”
> “db.session.commit()”
注册用户名在表单校验阶段查询数据库；只要已经存在同名用户，就返回“Please use a different username.”校验错误。`F11:26-30`
> “user = db.session.scalar(sa.select(User).where(User.username == username.data))”
> “if user is not None: raise ValidationError(_('Please use a different username.'))”
注册邮箱也在表单校验阶段查询数据库；已经存在的邮箱会产生“Please use a different email address.”校验错误。`F11:32-37`
> “User.email == email.data”
> “raise ValidationError(_('Please use a different email address.'))”
数据库层面还为 `username` 和 `email` 建立了唯一索引，因此源码同时表现出表单级重复检查和数据库级唯一约束。`F20:98-105`
> “username ... unique=True”
> “email ... unique=True”
> `F60:21-31`
> “create_index(... ['email'], unique=True)”
> “create_index(... ['username'], unique=True)”
注册成功后，系统写入用户记录，闪现“Congratulations, you are now a registered user!”，然后重定向到登录页；源码没有自动登录新用户。`F12:45-51`
> “flash(_('Congratulations, you are now a registered user!'))”
> “return redirect(url_for('auth.login'))”
注册校验失败时，路由重新渲染注册页面并把表单传给模板；具体字段错误由通用表单宏逐项显示在字段下方。`F12:43-52`
> “return render_template('auth/register.html', title=_('Register'), form=form)”
> `F29:26-28`
> “{% for error in field.errors %}”
> “<div class="invalid-feedback">{{ error }}</div>”
### 2.2 登录字段和认证过程
登录表单包含用户名、密码、“Remember Me”复选框和提交按钮；用户名和密码均要求非空。`F11:10-15`
> “username = StringField(_l('Username'), validators=[DataRequired()])”
> “password = PasswordField(_l('Password'), validators=[DataRequired()])”
> “remember_me = BooleanField(_l('Remember Me'))”
提交登录表单后，路由按用户名查询 `User`；用户不存在，或密码哈希校验失败，均视为同一认证失败分支。`F12:19-24`
> “user = db.session.scalar(sa.select(User).where(User.username == form.username.data))”
> “if user is None or not user.check_password(form.password.data):”
认证失败时，系统闪现“Invalid username or password”，并重定向回 `/auth/login`；源码不区分“用户名不存在”和“密码错误”的用户可见反馈。`F12:22-24`
> “flash(_('Invalid username or password'))”
> “return redirect(url_for('auth.login'))”
密码校验使用数据库中的 `password_hash`，而不是将明文密码直接比较；哈希由 Werkzeug 的 `generate_password_hash()`生成，校验由 `check_password_hash()`完成。`F20:104-105`
> “password_hash ... sa.String(256)”
> `F20:134-138`
> “self.password_hash = generate_password_hash(password)”
> “return check_password_hash(self.password_hash, password)”
登录成功后调用 `login_user(user, remember=form.remember_me.data)`，因此登录身份进入 Flask-Login 会话，且“Remember Me”值传递给会话登录机制。`F12:25-25`
> “login_user(user, remember=form.remember_me.data)”
登录成功后，路由根据 `next` 或默认首页完成跳转；成功页面本身没有额外的成功 flash。`F12:25-30`
### 2.3 退出登录
退出路由没有声明 `login_required`，因此代码层面直接调用 `logout_user()`并重定向首页。`F12:33-36`
> “@bp.route('/logout')”
> “logout_user()”
退出后的页面导航依据 `current_user.is_anonymous`重新渲染，匿名用户重新看到登录入口，而不会看到消息、资料或退出入口。`F28:40-62`
## 3. 用户对象、身份与资料字段
### 3.1 User 的持久化身份
`User`对象的主身份字段是整数 `id`；用户名是最多 64 个字符的字符串、建立索引且唯一，邮箱是最多 120 个字符的字符串、建立索引且唯一。`F20:98-104`
> “id ... primary_key=True”
> “username ... sa.String(64), index=True, unique=True”
> “email ... sa.String(120), index=True, unique=True”
用户还保存密码哈希、可选简介、最后在线时间、最后阅读私信时间、API token 和 token 过期时间。`F20:104-111`
> “password_hash ... sa.String(256)”
> “about_me ... sa.String(140)”
> “last_seen ... datetime”
> “last_message_read_time”
> “token ... sa.String(32)”
> “token_expiration”
用户记录通过 `UserMixin`参与 Flask-Login 的登录身份模型；数据库加载函数接收会话中的 ID 并转换为整数后读取用户。`F20:98-99`
> “class User(PaginatedAPIMixin, UserMixin, db.Model)”
> `F20:282-285`
用户名是页面路径中的主要外部身份标识：用户主页、关注、取消关注和私信接收者都使用用户名构造 URL；API 用户资源则使用整数 ID。`F19:71-74`
> “@bp.route('/user/<username>')”
> `F19:114-120`
> “@bp.route('/follow/<username>', methods=['POST'])”
> `F19:181-184`
> “@bp.route('/send_message/<recipient>', methods=['GET', 'POST'])”
> `F8:10-13`
> “@bp.route('/users/<int:id>', methods=['GET'])”
### 3.2 简介、在线时间和头像
简介 `about_me` 的数据库长度为最多 140 个字符，可为空；资料编辑表单对该字段使用 `Length(min=0, max=140)`。`F20:104-105`
> “about_me ... sa.String(140)”
> `F18:11-15`
> “about_me = TextAreaField(... validators=[Length(min=0, max=140)])”
`last_seen`是可选日期时间字段，默认值为创建对象时的当前 UTC 时间。`F20:106-108`
> “last_seen ... default=lambda: datetime.now(timezone.utc)”
每次已认证用户发起应用请求时，`before_request`会把 `current_user.last_seen`更新为当前 UTC 时间并提交数据库；同一钩子还为已登录用户创建全局搜索表单。`F19:16-23`
> “if current_user.is_authenticated:”
> “current_user.last_seen = datetime.now(timezone.utc)”
> “db.session.commit()”
> “g.search_form = SearchForm()”
用户主页显示头像、用户名、可选简介、最后在线时间、粉丝数和关注数；只有存在 `about_me`时才渲染简介，只有存在 `last_seen`时才渲染最后在线时间。`F41:4-13`
> “<img src="{{ user.avatar(256) }}">”
> “{% if user.about_me %}<p>{{ user.about_me }}</p>{% endif %}”
> “{% if user.last_seen %}”
> “Last seen on”
> “followers ... following”
用户弹窗显示较小尺寸的头像、用户名、简介、最后在线时间以及关注和粉丝数量。`F42:1-9`
> “user.avatar(64)”
> “{{ user.username }}”
> “{{ user.about_me }}”
> “user.followers_count()”
> “user.following_count()”
头像不是数据库字段，而是由邮箱的小写形式计算 MD5，再拼接到 Gravatar URL；调用方通过 size 参数生成 64、70、128 或 256 等不同尺寸。`F20:140-142`
> “digest = md5(self.email.lower().encode('utf-8')).hexdigest()”
> “return f'https://www.gravatar.com/avatar/{digest}?d=identicon&s={size}'”
> `F23:3-5`
> “post.author.avatar(70)”
> `F41:6-6`
> “user.avatar(256)”
头像实际可见效果依赖浏览器访问 Gravatar 地址及其外部服务响应；源码只定义了 URL 生成逻辑，未证明外部头像服务当前可访问。`F20:140-142`【环境依赖】
### 3.3 用户主页和帖子作者入口
已登录用户可以访问 `/user/<username>`查看指定用户的主页；路由按用户名查询用户，查不到时触发 404，然后分页查询该用户的帖子。`F19:71-86`
> “user = db.first_or_404(sa.select(User).where(User.username == username))”
> “query = user.posts.select().order_by(Post.timestamp.desc())”
> “return render_template('user.html', user=user, posts=posts.items, ...)”
用户主页可以由顶栏个人资料链接进入，也可以由帖子中的作者头像和用户名链接进入。`F28:56-58`
> “url_for('main.user', username=current_user.username)”
> `F23:3-11`
> “url_for('main.user', username=post.author.username)”
> “class="user_popup" href="{{ url_for('main.user', username=post.author.username) }}”`
帖子作者用户名还具有悬浮弹窗行为；浏览器在鼠标悬停或获得焦点时请求 `/user/<username>/popup`，取得 HTML 后填入 Bootstrap popover。`F28:114-139`
> “trigger: 'hover focus'”
> “fetch('/user/' + ev.target.innerText.trim() + '/popup')”
> “popover.setContent({'.popover-body': data})”
弹窗路由也要求登录，按用户名读取用户，使用 `EmptyForm`渲染弹窗内容；源码未提供独立的未登录弹窗内容。`F19:89-94`
> “@bp.route('/user/<username>/popup')”
> “@login_required”
> “return render_template('user_popup.html', user=user, form=form)”
用户主页和弹窗中的用户名、头像、简介、统计数字来自同一个 `User`记录；主页显示头像尺寸 256，弹窗显示尺寸 64，帖子作者缩略头像显示尺寸 70。`F41:4-13`、`F42:1-9`、`F23:1-17`
## 4. 资料编辑
资料编辑入口为 `/edit_profile`，接受 `GET` 和 `POST`并要求登录；该入口只用于当前会话用户，不接受 URL 中的用户 ID 或用户名参数。`F19:97-101`
> “@bp.route('/edit_profile', methods=['GET', 'POST'])”
> “@login_required”
> “form = EditProfileForm(current_user.username)”
编辑表单包含用户名、简介和提交按钮；没有邮箱字段、密码字段或头像字段。`F18:11-15`
> “username = StringField(...)”
> “about_me = TextAreaField(...)”
> “submit = SubmitField(...)”
`EditProfileForm`保存原始用户名；只有提交的新用户名与原用户名不同，才会查询其他用户并执行重复用户名校验。保持原用户名不变时不会因为自身记录而触发重复错误。`F18:17-27`
> “self.original_username = original_username”
> “if username.data != self.original_username:”
> “User.username == username.data”
编辑成功时，路由只更新当前用户的 `username` 和 `about_me`，提交数据库，闪现“Your changes have been saved.”，然后重新定向到编辑页。`F19:100-106`
> “current_user.username = form.username.data”
> “current_user.about_me = form.about_me.data”
> “db.session.commit()”
> “return redirect(url_for('main.edit_profile'))”
初次以 `GET`访问编辑页时，表单的用户名和简介由当前数据库值填入；提交失败时保留表单处理结果并重新渲染页面。`F19:107-111`
> “elif request.method == 'GET':”
> “form.username.data = current_user.username”
> “form.about_me.data = current_user.about_me”
> “return render_template('edit_profile.html', ...)”
个人主页只在 `user == current_user`时显示“Edit your profile”入口；他人主页不显示该编辑入口。`F41:14-18`
> “{% if user == current_user %}”
> “url_for('main.edit_profile')”
用户名变化后，后续个人主页、导航、作者链接和关注/私信 URL都会基于新用户名生成；源码未单独提供用户名变更后的旧 URL 兼容机制。`F19:71-74`、`F28:56-58`、`F23:3-11`
## 5. 关注关系
### 5.1 关系对象和身份方向
关注关系保存在 `followers` 关联表中；每条关系由 `follower_id` 和 `followed_id`两个用户外键组成，二者共同构成复合主键。`F20:88-95`
> “sa.Column('follower_id', ... ForeignKey('user.id'), primary_key=True)”
> “sa.Column('followed_id', ... ForeignKey('user.id'), primary_key=True)”
在 `User`模型中，`following`表示当前用户关注的用户集合，`followers`表示关注当前用户的用户集合；两个关系都通过同一张关联表的不同连接方向定义。`F20:113-122`
> “following ... primaryjoin=(followers.c.follower_id == id)”
> “secondaryjoin=(followers.c.followed_id == id)”
> “followers ... primaryjoin=(followers.c.followed_id == id)”
> “secondaryjoin=(followers.c.follower_id == id)”
当前用户调用 `follow(user)`时，只有在 `is_following(user)`为假时才加入关系；因此对已经存在的关注关系重复调用不会再次加入。`F20:144-147`
> “if not self.is_following(user):”
> “self.following.add(user)”
调用 `unfollow(user)`时，只有在当前确实关注目标用户时才移除；对不存在的关系调用不会新增或报出业务层反馈。`F20:148-150`
> “if self.is_following(user):”
> “self.following.remove(user)”
`is_following()`通过当前用户的 `following` 查询目标用户 ID，查询到记录即返回真，否则返回假。`F20:152-155`
> “self.following.select().where(User.id == user.id)”
> “return db.session.scalar(query) is not None”
### 5.2 用户主页中的关注入口
用户主页对当前用户和目标用户分别展示不同操作：查看自己的主页时显示编辑资料和导出入口；查看他人主页时，根据关注状态显示 Follow 或 Unfollow。`F41:14-33`
> “{% if user == current_user %}”
> “Edit your profile”
> “{% elif not current_user.is_following(user) %}”
> “Follow”
> “{% else %}”
> “Unfollow”
关注和取消关注表单都以 `POST`提交到带目标用户名的 URL，并使用隐藏字段；该隐藏字段来自 `EmptyForm`，因此表单提交包含 Flask-WTF 的 CSRF 字段。`F41:19-31`
> “<form action="{{ url_for('main.follow', username=user.username) }}" method="post">”
> “{{ form.hidden_tag() }}”
> “<form action="{{ url_for('main.unfollow', username=user.username) }}" method="post">”
用户弹窗也提供关注和取消关注操作；弹窗中的操作与完整用户主页使用同一目标用户名和同一两个后端路由，但按钮样式更小。`F42:10-25`
> “url_for('main.follow', username=user.username)”
> “url_for('main.unfollow', username=user.username)”
> “btn btn-outline-primary btn-sm”
因此，同一关注目标至少有两条页面入口：完整用户主页中的按钮，以及帖子作者悬浮弹窗中的按钮；二者的业务处理逻辑相同，主要差异是显示位置和按钮样式。`F41:19-31`、`F42:10-25`
### 5.3 关注成功、失败和边界
关注路由是 `/follow/<username>`，仅接受 `POST`并要求登录；路由首先验证 `EmptyForm`，验证成功后按 URL 中的用户名查找目标用户。`F19:114-121`
> “@bp.route('/follow/<username>', methods=['POST'])”
> “@login_required”
> “form = EmptyForm()”
> “if form.validate_on_submit():”
> “User.username == username”
目标用户名不存在时，系统闪现“User <username> not found.”，并返回首页；此分支不会建立关注关系。`F19:119-124`
> “if user is None:”
> “flash(_('User %(username)s not found.', username=username))”
> “return redirect(url_for('main.index'))”
目标用户与当前用户相同时，系统拒绝关注自己，闪现“You cannot follow yourself!”，并返回该用户主页；此分支不会调用 `follow()`。`F19:124-127`
> “if user == current_user:”
> “flash(_('You cannot follow yourself!'))”
> “return redirect(url_for('main.user', username=username))”
目标存在且不是当前用户时，系统调用 `current_user.follow(user)`、提交数据库、闪现“You are following <username>!”，并返回目标用户主页。`F19:127-130`
> “current_user.follow(user)”
> “db.session.commit()”
> “flash(_('You are following %(username)s!', username=username))”
> “return redirect(url_for('main.user', username=username))”
关注路由的表单校验失败分支直接返回首页，不显示专门的业务反馈。`F19:131-133`
> “else:”
> “return redirect(url_for('main.index'))”
取消关注路由是 `/unfollow/<username>`，仅接受 `POST`并要求登录；其目标查找和表单验证方式与关注路由相同。`F19:135-141`
> “@bp.route('/unfollow/<username>', methods=['POST'])”
> “if form.validate_on_submit():”
> “User.username == username”
取消关注时，目标用户不存在会闪现“User <username> not found.”并返回首页；目标是当前用户时会闪现“You cannot unfollow yourself!”并返回该用户主页。`F19:141-148`
> “if user is None:”
> “if user == current_user:”
> “flash(_('You cannot unfollow yourself!'))”
取消关注成功时，系统调用 `current_user.unfollow(user)`、提交数据库、闪现“You are not following <username>.”，并返回目标用户主页。`F19:148-150`
> “current_user.unfollow(user)”
> “db.session.commit()”
> “flash(_('You are not following %(username)s.', username=username))”
> “return redirect(url_for('main.user', username=username))”
取消关注表单验证失败时也直接返回首页。`F19:150-154`
> “else:”
> “return redirect(url_for('main.index'))”
源码没有在关注或取消关注路由中显式检查“已经关注”或“尚未关注”的状态；关系方法本身会按当前状态决定是否操作，而用户可见反馈仍按路由成功分支显示。`F19:127-150`、`F20:144-150`
## 6. 关注关系对用户内容的影响
当前用户的首页信息流通过 `following_posts()`构造：查询帖子作者及其 followers，保留作者的 follower ID等于当前用户 ID，或作者 ID就是当前用户的帖子。`F20:166-179`
> “.join(Author.followers.of_type(Follower), isouter=True)”
> “Follower.id == self.id”
> “Author.id == self.id”
因此，当前用户能在首页看到自己的帖子，以及其关注用户发布的帖子；没有关注关系的其他用户帖子不会因该查询进入首页。`F20:166-179`
首页路由调用 `current_user.following_posts()`并按分页配置取回结果，模板再逐条渲染帖子。`F19:41-51`
> “posts = db.paginate(current_user.following_posts(), page=page,”
> “per_page=current_app.config['POSTS_PER_PAGE']”
> “posts=posts.items”
关注关系创建或删除后，下一次首页查询会使用新的关系表状态；源码没有为首页保存独立的缓存或静态快照。`F20:144-179`、`F19:41-51`
用户主页的帖子列表不使用关注关系，而是直接查询指定用户自己的 `posts`关系；因此，即使当前用户没有关注该用户，也可以在登录后访问其公开用户主页并查看其帖子。`F19:71-86`
> “query = user.posts.select().order_by(Post.timestamp.desc())”
`/explore`也不使用当前用户的关注关系，而是直接按所有 `Post`的时间倒序查询；该页面要求登录，但内容范围不是“我关注的人”。`F19:54-69`
> “query = sa.select(Post).order_by(Post.timestamp.desc())”
> “@login_required”
## 7. 密码重置
### 7.1 重置申请
密码重置申请表单只有邮箱字段和提交按钮；邮箱要求非空且通过 `Email()`格式校验。`F11:39-42`
> “email = StringField(_l('Email'), validators=[DataRequired(), Email()])”
提交重置申请时，系统按邮箱查询用户；如果找到用户，就调用 `send_password_reset_email(user)`，如果没有找到用户，则跳过发送。`F12:59-65`
> “user = db.session.scalar(sa.select(User).where(User.email == form.email.data))”
> “if user:”
> “send_password_reset_email(user)”
无论邮箱是否对应已有用户，表单成功后都显示统一提示“Check your email for the instructions to reset your password”，然后回到登录页；源码没有向页面透露邮箱是否命中。`F12:63-69`
> “flash(_('Check your email for the instructions to reset your password'))”
> “return redirect(url_for('auth.login'))”
### 7.2 重置令牌和邮件
生成重置链接时调用 `get_reset_password_token()`；令牌载荷包含用户 ID 和过期时间，使用配置中的 `SECRET_KEY`及 HS256 签名，默认有效期为 600 秒。`F12:61-65`、`F20:181-184`
> “token = user.get_reset_password_token()”
> `F20:181-184`
> “def get_reset_password_token(self, expires_in=600):”
> “{'reset_password': self.id, 'exp': time() + expires_in}”
> “current_app.config['SECRET_KEY']”
> “algorithm='HS256'”
重置邮件包含 HTML 和纯文本正文，二者都放入带 token 的外部 URL；收件人是用户邮箱，发件人是 `ADMINS[0]`。`F12:61-65`、`F33:6-13`、`F34:3-7`
> “sender=current_app.config['ADMINS'][0]”
> “recipients=[user.email]”
> “html_body=render_template('email/reset_password.html', user=user, token=token)”
> `F33:6-13`
> “url_for('auth.reset_password', token=token, _external=True)”
> `F34:3-7`
普通 `send_email()`调用默认不是同步发送；它创建邮件消息后启动一个后台 `Thread`，在线程中建立应用上下文并调用 Flask-Mail 发送。`F14:7-24`
> “def send_async_email(app, msg):”
> “with app.app_context():”
> “mail.send(msg)”
> “if sync:”
> “mail.send(msg)”
> “else:”
> “Thread(target=send_async_email, ...).start()”
密码重置邮件的发送依赖 Flask-Mail 配置和可用邮件服务器；配置中的邮件服务器、端口、TLS、用户名、密码来自环境变量，源码未证明邮件线程已成功连接、发送或送达。`F47:14-20`、`F14:12-24`【环境依赖】
### 7.3 令牌验证和修改密码
访问 `/auth/reset_password/<token>`时，系统调用 `User.verify_reset_password_token(token)`；该方法使用当前 `SECRET_KEY`和 HS256解码令牌，读取其中的 `reset_password`用户 ID，再从数据库取得用户。`F12:72-78`
> “user = User.verify_reset_password_token(token)”
> `F20:186-193`
> “jwt.decode(token, current_app.config['SECRET_KEY'], algorithms=['HS256'])['reset_password']”
> “return db.session.get(User, id)”
令牌解码、签名校验、过期校验或载荷读取发生任何异常时，验证方法返回空值；重置路由遇到空用户时直接返回首页。`F20:187-193`
> “except Exception:”
> “return”
> `F12:76-78`
> “if not user:”
> “return redirect(url_for('main.index'))”
重置密码表单包含新密码和重复密码；两个字段都要求非空，且重复密码必须等于新密码。`F11:44-48`
> “password = PasswordField(_l('Password'), validators=[DataRequired()])”
> “password2 = PasswordField(... EqualTo('password'))”
有效令牌页面提交成功后，系统对令牌对应用户调用 `set_password()`，提交新的哈希值，闪现“Your password has been reset.”，然后返回登录页。`F12:79-85`
> “user.set_password(form.password.data)”
> “db.session.commit()”
> “flash(_('Your password has been reset.'))”
> “return redirect(url_for('auth.login'))”
重置页面标题是“Reset Your Password”，但 `ResetPasswordForm`提交按钮的标签仍是“Request Password Reset”，形成页面标题与按钮文案差异。`F26:5-8`、`F11:44-48`
令牌只用于在重置页面识别用户，重置成功后源码没有显式记录令牌已使用，也没有在 `User`模型中保存一次性使用状态；令牌是否仍可再次使用取决于其 JWT 有效期和密码重置路由的现有逻辑。`F20:181-193`、`F12:72-85`【源码未说明：未实现独立的一次性令牌状态】
## 8. 当前会话、请求数据和跨步骤交接
浏览器登录流程中的身份交接是：登录表单提交用户名和密码，服务端查询 `User`并验证密码，`login_user()`建立 Flask-Login 会话，后续受保护路由由 `current_user`取得该用户。`F12:19-30`、`F20:282-285`
访问受保护的首页、用户主页、资料编辑、关注、取消关注、私信和导出路径时，当前身份均来自会话中的 `current_user`，而目标对象通常来自 URL中的 `username`。`F19:25-29`、`F19:71-101`、`F19:114-150`、`F19:181-227`
资料编辑不信任 URL中的用户标识，而是直接修改 `current_user`；关注和取消关注则使用 URL中的目标用户名，但操作发起者仍由 `current_user`决定。`F19:97-105`、`F19:114-150`
用户主页的个人分支通过对象比较 `user == current_user`判断当前查看对象是否就是登录用户；该判断决定是否显示编辑和导出入口，或者显示关注、取消关注和私信入口。`F41:14-35`
密码重置流程不依赖已登录会话：匿名用户通过邮箱获得 JWT链接，带令牌页面根据令牌中的用户 ID重新读取 `User`；已登录用户访问重置请求或重置页面时会被送回首页。`F12:55-85`、`F20:181-193`
## 9. 头像、错误和页面反馈
用户不存在的主页、弹窗、关注目标和私信接收者查询分别通过 `first_or_404`、`first_or_404`、显式 `None`判断或 `first_or_404`处理；因此不同入口的不可用结果并不完全相同。`F19:71-94`、`F19:114-150`、`F19:181-185`
网页 404 和 500错误根据请求的 `Accept`媒体类型选择 HTML 或 JSON；当 `application/json`的优先级不低于 `text/html`时返回 API 风格的错误对象，否则渲染 HTML 错误模板。`F16:7-21`
> “request.accept_mimetypes['application/json'] >= request.accept_mimetypes['text/html']”
> “return api_error_response(404)”
> “return render_template('errors/404.html'), 404”
HTML 404页面显示“Not Found”和返回首页链接；HTML 500页面显示错误说明、管理员已获通知的文案和返回首页链接。`F35:1-7`、`F36:1-7`
API 风格的错误响应以 `error`字段返回 HTTP状态名称，可选地附加 `message`字段；这套格式主要由 `/api`蓝图使用，浏览器 Web 路由本身仍主要返回模板或重定向。`F6:6-14`、`F16:12-21`
## 10. 端到端使用路径
### 10.1 注册到首页
匿名用户从登录页点击注册链接，进入 `/auth/register`；填写唯一用户名、格式正确的邮箱、密码和匹配的重复密码后提交，服务端创建用户并保存密码哈希。`F24:7-7`、`F12:39-49`、`F20:134-138`
注册成功后页面显示注册成功提示并回到 `/auth/login`；用户随后输入用户名和密码，认证成功后建立 Flask-Login 会话并进入首页或安全的站内 `next`目标。`F12:45-51`、`F12:19-30`
### 10.2 登录失败后重试
用户提交空字段时，登录表单校验失败并重新显示登录页；提交非匹配用户名或密码时，页面闪现统一的认证失败消息并重定向到登录页。`F11:10-14`、`F12:18-30`
### 10.3 忘记密码到重新登录
匿名用户从登录页进入重置申请页面，填写邮箱并提交；命中用户时生成默认有效期 600 秒的 JWT，并通过后台线程发送带重置链接的邮件，未命中时不发送邮件但显示相同提示。`F24:8-15`、`F12:55-69`、`F12:61-65`、`F14:12-24`
用户打开邮件链接进入 `/auth/reset_password/<token>`；令牌有效时显示设置新密码的表单，无效或过期时直接回首页。`F12:72-80`、`F20:181-193`
用户提交匹配的新密码后，系统保存新的密码哈希，提示密码已重置并返回登录页；之后使用新密码重新建立登录会话。`F12:79-85`、`F20:134-138`
邮件服务器、发件人配置、后台线程调度和实际邮件送达属于环境依赖；源码只证明调用链，不能证明该路径在当前环境实际完成。`F47:14-20`、`F12:61-65`、`F14:12-24`【环境依赖】
### 10.4 从帖子进入他人主页并关注
已登录用户在帖子中点击作者头像或用户名，进入 `/user/<username>`；浏览器也可以先悬停作者链接，请求 `/user/<username>/popup`取得弹窗。`F23:3-11`、`F28:114-139`
在他人主页或弹窗中，如果当前用户尚未关注目标，页面显示 Follow；提交后端表单后，目标用户名被解析为 `User`，关系写入 `followers`表，随后回到目标用户主页并显示关注成功提示。`F41:19-25`、`F42:10-17`、`F19:114-130`
如果已经关注目标，页面显示 Unfollow；提交后移除关联表记录，回到目标主页并显示取消关注提示。`F41:26-31`、`F42:18-25`、`F19:135-150`
如果目标是当前用户，关注和取消关注都会被拒绝；如果目标不存在，操作返回首页并显示用户不存在提示。`F19:119-127`、`F19:141-148`
关注关系改变后，它会影响当前用户下一次首页信息流查询，因为首页按当前用户的关注关系和自己的用户 ID筛选帖子。`F20:166-179`、`F19:41-51`
### 10.5 进入个人主页并编辑资料
登录后，用户从导航进入 `/user/<current username>`；在自己的主页分支中看到 Edit your profile，点击进入 `/edit_profile`。`F28:56-58`、`F41:14-18`
编辑页首次加载时填入当前用户名和简介；提交后只更新这两个字段，保存成功后显示提示并重新回到编辑页。`F19:97-111`
若修改为已有用户名，表单拒绝提交并显示重复用户名错误；邮箱、密码、头像和其他用户资料不在此页面修改。`F18:11-27`、`F19:100-111`
### 10.6 会话活动更新时间
登录用户访问应用请求时，`before_request`会把当前用户的 `last_seen`更新为当前 UTC时间并提交；随后用户主页和弹窗可显示该时间。`F19:16-23`、`F41:10-12`、`F42:6-8`
该更新时间发生在应用请求处理前，源码没有单独区分页面访问、表单提交、轮询请求或其他已登录请求类型。`F19:16-23`【源码明确范围：所有进入该应用请求钩子的已认证请求】
## 11. 已实现、源码未知和环境依赖
### 11.1 源码明确已实现
已实现浏览器注册、登录、记住登录选项传递、退出、密码重置申请、带 JWT令牌的密码重置、用户主页、资料编辑、关注、取消关注、用户弹窗、最后在线时间更新和基于 Flask-Login 的受保护路由。`F12:14-85`、`F19:16-154`、`F20:98-193`
已实现用户名和邮箱的应用级及数据库级唯一性约束、密码哈希存储、简介长度限制、关注关系复合主键、不能关注自己、当前用户与他人主页的不同入口和不同操作展示。`F11:17-37`、`F18:11-27`、`F20:98-150`、`F57:19-27`、`F41:14-35`
已实现登录失败、注册成功、重置申请统一提示、密码重置成功、关注或取消关注成功、目标不存在、自己关注自己等页面反馈。`F12:22-24`、`F12:45-69`、`F12:79-85`、`F19:119-150`
### 11.2 源码未说明
源码未说明密码复杂度、最小长度、密码泄露检查或注册后的自动登录规则；注册和重置密码仅声明字段非空及确认密码相等。`F11:17-24`、`F11:44-48`
源码未说明用户名和邮箱的大小写规范化、前后空格清理、Unicode规范化或大小写是否视为相同；可静态确认的规则只有字段长度、表单格式校验和数据库唯一约束。`F11:17-37`、`F20:98-104`
源码未说明旧密码重置令牌是否在密码修改后立即失效，也未保存独立的令牌使用记录；验证仅依赖 JWT解码、签名、`exp`和用户 ID。`F20:181-193`
源码未说明用户删除、账号停用、改邮箱后的头像迁移、会话强制失效、多个浏览器会话管理或登录审计功能。给定 `User`模型和路由中没有对应字段或处理路径。`F20:98-129`、`F12:14-36`
源码未说明关注关系的通知、被关注提醒或关注事件历史；关注和取消关注只修改关联表并返回 flash消息。`F19:114-150`、`F20:144-155`
源码未说明在数据库提交失败、并发重复操作、外部邮件失败或浏览器丢失会话时的具体用户体验；给定代码只显式处理了部分业务分支。`F12:19-30`、`F19:114-150`、`F14:12-24`
### 11.3 环境依赖
浏览器登录页面、密码重置页面和用户关系页面依赖 Flask应用、数据库迁移后的用户及关联表结构；源码包含迁移脚本和启动时迁移命令，但本批未执行运行验证。`F46:3-10`、`F60:19-41`、`F54:19-32`、`F57:19-33`
头像显示依赖浏览器能够访问 Gravatar URL；密码重置邮件依赖 `MAIL_SERVER`、端口、TLS、账号密码和可用 SMTP服务；源码未给出当前实际环境值。`F20:140-142`、`F47:14-20`、`F3:61-76`【环境依赖】
登录会话的具体持久化和安全属性依赖 Flask-Login及应用部署配置；源码明确使用 Flask-Login，但未在给定文件中展开 cookie 生命周期、服务端会话存储或生产环境密钥管理细节。`F3:21-28`、`F12:25-29`、`F47:8-13`【源码未说明】
# 第二批：帖子、信息流、搜索、翻译、私信、通知与导出
## 1. 能力与入口
### 1.1 首页与发帖
已登录用户可从品牌链接、导航栏 Home 或登录后的默认跳转进入首页；首页同时提供 `/` 和 `/index` 两个路由，二者均接受 `GET`、`POST`，且要求 Flask-Login 登录。`F19:25-29`、`F28:18-29`
> “@bp.route('/', methods=['GET', 'POST'])”
> “@bp.route('/index', methods=['GET', 'POST'])”
> “@login_required”
首页模板在有表单时显示“Say something”发帖表单，并在表单下方逐条显示当前信息流中的帖子。`F19:29-39`、`F37:5-11`
> “form = PostForm()”
> “{{ wtf.quick_form(form) }}”
> “{% for post in posts %}”
首页是发帖和阅读关注信息流的合并入口；成功发帖后回到首页，并通过 flash 消息提示帖子已发布。`F19:29-40`
> “post = Post(body=form.post.data, author=current_user, language=language)”
> “flash(_('Your post is now live!'))”
> “return redirect(url_for('main.index'))”
### 1.2 Explore
已登录用户可以从主导航 Explore 进入 `/explore`；该页面只声明 `GET`，不传入 `PostForm`，因此模板虽然复用 `index.html`，但 `form` 参数缺失时不会显示发帖表单。`F19:54-69`、`F28:25-29`、`F37:5-8`
> “@bp.route('/explore')”
> “@login_required”
> “return render_template('index.html', title=_('Explore'), posts=posts.items, ...)”
> “{% if form %}”
Explore 的内容范围是数据库中的全部帖子，而不是当前用户关注的人；查询按 `Post.timestamp.desc()` 排序。`F19:54-60`
> “query = sa.select(Post).order_by(Post.timestamp.desc())”
### 1.3 用户帖子页与作者入口
已登录用户可访问 `/user/<username>`，查看指定用户的资料和该用户发布的帖子；该页面按目标用户的 `posts` 关系查询，不要求当前用户关注目标。`F19:71-86`
> “@bp.route('/user/<username>')”
> “query = user.posts.select().order_by(Post.timestamp.desc())”
帖子中的头像和用户名都链接到作者用户页；用户名同时带有 `user_popup` 类，浏览器可在悬停或获得焦点时加载用户弹窗。`F23:3-11`、`F28:114-139`
> “url_for('main.user', username=post.author.username)”
> “class="user_popup"”
> “trigger: 'hover focus'”
用户弹窗由 `/user/<username>/popup`提供 HTML；弹窗用于快速查看作者资料和关注状态，具体关注操作复用完整用户页中的关注和取消关注路由。`F19:89-94`、`F42:1-25`
### 1.4 搜索
登录后的顶部导航显示搜索框；搜索表单使用 `GET` 方法提交到 `/search`，查询文本通过 URL 查询参数 `q`传递。`F28:32-37`、`F18:39-47`
> “<form class="navbar-form navbar-left" method="get" action="{{ url_for('main.search') }}">”
> “{{ g.search_form.q(...) }}”
搜索入口只在已认证请求中准备，因为 `g.search_form`是在 `before_request`中为已登录用户创建的；未登录用户不会获得该全局搜索表单。`F19:16-23`、`F28:32-37`
> “if current_user.is_authenticated:”
> “g.search_form = SearchForm()”
> “{% if g.search_form %}”
`/search`要求登录；当搜索表单校验失败时，路由将用户送到 Explore，而不是渲染空的搜索结果页。`F19:165-170`
> “@bp.route('/search')”
> “@login_required”
> “if not g.search_form.validate():”
> “return redirect(url_for('main.explore'))”
### 1.5 帖子翻译
当帖子保存了语言且该语言不同于当前页面 locale 时，帖子正文下方显示 Translate 链接；语言相同或语言字段为空时不显示该入口。`F23:17-27`
> “{% if post.language and post.language != g.locale %}”
> “{{ _('Translate') }}”
翻译入口不是独立页面，而是帖子中的 JavaScript 操作；浏览器先将翻译区域替换为 loading 图片，再异步向 `/translate`发送 JSON。`F23:18-27`、`F28:98-111`
> “document.getElementById(destElem).innerHTML = '<img ... loading.gif ...>'”
> “fetch('/translate', { method: 'POST' ... })”
### 1.6 私信
他人用户主页显示 Send private message 链接；自己的用户主页不显示该入口。链接以目标用户名构造 `/send_message/<recipient>`。`F41:14-35`
> “{% if user != current_user %}”
> “url_for('main.send_message', recipient=user.username)”
> “{{ _('Send private message') }}”
私信页面显示目标用户名和 Message 文本域，表单默认由通用表单宏以 POST 提交。`F19:181-196`、`F29:47-69`
> “@bp.route('/send_message/<recipient>', methods=['GET', 'POST'])”
> “<h1>{{ _('Send Message to %(recipient)s', recipient=recipient) }}</h1>”
已登录用户还可以从顶部 Messages 入口进入 `/messages`；导航入口内显示根据消息时间计算的未读数量。`F28:46-55`、`F19:199-216`
### 1.7 通知轮询
登录用户的基础模板注册通知轮询脚本；浏览器在 DOM 加载后每 10 秒请求一次 `/notifications?since=...`，并按通知名称更新消息徽标或任务进度。`F28:157-177`
> “setInterval(async function() {”
> “fetch('{{ url_for('main.notifications') }}?since=' + since)”
> “}, 10000);”
通知轮询不是 WebSocket 或服务器推送；源码明确实现的是浏览器定时发起 HTTP 请求。`F28:157-177`
### 1.8 帖子导出
当前用户的个人主页显示 Export your posts 入口；只有查看自己的主页且没有同名未完成任务时才显示该链接。`F41:14-18`
> “{% if user == current_user %}”
> “{% if not current_user.get_task_in_progress('export_posts') %}”
> “url_for('main.export_posts')”
点击导出入口访问 `/export_posts`；该路由立即创建异步任务或提示已有任务正在执行，然后重定向到当前用户主页。`F19:219-227`
> “@bp.route('/export_posts')”
> “current_user.launch_task('export_posts', _('Exporting posts...'))”
> “return redirect(url_for('main.user', username=current_user.username))”
## 2. 适用条件、主体和数据来源
### 2.1 登录条件
首页、Explore、用户主页、用户弹窗、资料之外的帖子功能、关注后的信息流、翻译、搜索、私信、消息、导出和通知路由均通过 `login_required`限制为已登录用户。`F19:25-29`、`F19:54-58`、`F19:71-74`、`F19:89-94`、`F19:156-177`、`F19:181-227`
当前浏览器主体来自 Flask-Login 的 `current_user`；发帖作者、首页筛选主体、私信发送者、导出任务所属用户和通知读取用户均由当前会话决定，而不是由表单或普通 URL 参数决定。`F19:29-38`、`F19:166-179`、`F19:181-191`、`F19:219-227`、`F19:230-241`
### 2.2 帖子主体和来源
新帖正文来自 `PostForm.post.data`，作者来自 `current_user`，语言来自服务端对正文执行的 `langdetect.detect()`；三者在创建 `Post`对象时一起写入。`F19:29-38`
> “language = detect(form.post.data)”
> “post = Post(body=form.post.data, author=current_user, language=language)”
帖子显示中的作者用户名、头像、相对时间和正文都来自 `Post`及其 `author`关系；头像再由作者邮箱计算 URL。`F23:3-17`、`F20:140-142`
### 2.3 首页信息流的前态和组合条件
首页查询不是简单读取当前用户的帖子，而是调用 `current_user.following_posts()`；该查询保留作者是当前用户，或作者的 followers 中包含当前用户的帖子。`F19:41-43`、`F20:166-179`
因此，首页内容由两个条件合并形成：当前用户自己的帖子，以及当前用户已关注用户的帖子；没有关注关系的其他用户帖子不会进入首页查询。`F20:166-179`
关注关系改变后，下一次首页请求重新根据关联表查询；源码没有显示首页帖子被预先缓存或在关注操作时复制到其他表。`F19:41-51`、`F20:144-179`
### 2.4 Explore、用户页和搜索的数据来源
Explore 直接从 `Post`表查询，按时间倒序，不使用当前用户的关注关系。`F19:54-60`
用户页按目标 `User`的 `posts`关系查询，只读取该用户自己的帖子并按时间倒序。`F19:71-78`
搜索先把查询表达式、页码和每页数量交给 `Post.search()`，再由 Elasticsearch 返回帖子 ID；应用随后按这些 ID从数据库取回 `Post`对象。`F19:171-177`、`F20:19-30`
### 2.5 私信主体和对象来源
私信发送者始终是 `current_user`；接收者由 `/send_message/<recipient>`中的用户名查询数据库取得，正文来自 `MessageForm.message.data`。`F19:181-188`
> “user = db.first_or_404(sa.select(User).where(User.username == recipient))”
> “msg = Message(author=current_user, recipient=user, body=form.message.data)”
私信列表只查询当前用户的 `messages_received`关系，因此页面数据来源是接收者字段匹配当前用户的 Message 记录，而不是发送者自己的发件箱。`F19:205-216`、`F20:123-126`
### 2.6 通知主体和跨请求游标
通知查询主体是当前会话用户的 `notifications`关系；`since`来自请求查询参数，默认值为 `0.0`，并按 Notification 的浮点时间戳筛选和排序。`F19:230-241`
> “since = request.args.get('since', 0.0, type=float)”
> “current_user.notifications.select().where(Notification.timestamp > since)”
> “order_by(Notification.timestamp.asc())”
浏览器将每批返回的最后一个通知时间戳保存到本地 JavaScript 变量 `since`，后续轮询用该值请求更新；该游标只存在于当前页面脚本中，页面重新加载时又从 `0`开始。`F28:159-175`
### 2.7 导出主体和任务来源
导出路由把当前用户 ID传给 `User.launch_task()`；RQ job 的参数因此是用户数据库 ID，而不是浏览器传来的任意用户 ID。`F19:219-227`、`F20:209-215`
后台任务接收 `user_id`后重新从数据库读取 User，再通过该用户的 `posts`关系读取要导出的帖子。`F22:28-39`
## 3. 业务对象、字段与状态
### 3.1 Post 对象
`Post`具有整数主键 `id`、最多 140 字符的 `body`、带索引的 `timestamp`、指向 User 的 `user_id`以及最多 5 字符的可选 `language`。`F20:287-297`
> “body ... sa.String(140)”
> “timestamp ... default=lambda: datetime.now(timezone.utc)”
> “user_id ... sa.ForeignKey(User.id)”
> “language ... sa.String(5)”
`Post.author`是指向 User 的关系，User.posts 是该用户的帖子集合；作者身份通过数据库外键保存，不是仅存显示名称。`F20:113-114`、`F20:293-297`
帖子表在迁移中规定 `body`、`timestamp`和`user_id`不可为空，并为时间和用户 ID建立普通索引；语言字段后来作为可空列加入。`F55:19-32`、`F53:19-32`
帖子时间默认使用当前 UTC 时间；代码没有在发帖表单中提供可编辑时间字段，因此正常发帖路径中的时间由模型默认值生成。`F20:289-295`、`F19:29-38`
### 3.2 Message 对象
`Message`具有整数主键、发送者外键 `sender_id`、接收者外键 `recipient_id`、最多 140 字符的 `body`以及带索引的 `timestamp`。`F20:303-318`
> “sender_id ... sa.ForeignKey(User.id)”
> “recipient_id ... sa.ForeignKey(User.id)”
> “body ... sa.String(140)”
> “timestamp ... default=lambda: datetime.now(timezone.utc)”
Message 的 `author`关系实际对应发送者，`recipient`关系对应接收者；User 同时维护 `messages_sent`和`messages_received`两个方向。`F20:123-126`、`F20:313-318`
消息迁移为发送者、接收者和时间建立索引，并在 User 上增加可空的 `last_message_read_time`字段。`F59:21-39`
### 3.3 Notification 对象
`Notification`由整数主键、名称 `name`、用户外键 `user_id`、浮点时间戳 `timestamp`和 JSON 文本 `payload_json`组成。`F20:324-335`、`F61:21-34`
> “name ... sa.String(128)”
> “timestamp ... sa.Float(), default=time”
> “payload_json ... sa.Text”
`get_data()`将 `payload_json`解析为 JSON对象；通知接口返回的 `data`字段来自这个解析结果。`F20:332-335`、`F19:237-241`
通知名称在当前实现中至少包括 `unread_message_count`和`task_progress`；浏览器只对这两个名称执行更新动作，其他通知名称会被返回但没有对应的前端处理分支。`F19:190-192`、`F22:20-25`、`F28:164-172`
### 3.4 Task 对象
`Task`具有字符串主键 `id`、任务名 `name`、可选描述 `description`、用户外键 `user_id`和布尔完成标志 `complete`；数据库默认 `complete=False`。`F20:338-345`、`F58:21-30`
Task 的 `id`来自 RQ job ID；`User.launch_task()`先将函数名 `app.tasks.<name>`和用户 ID入队，再创建与该 job ID相同的 Task 记录。`F20:209-215`
Task 的进行中状态由 `complete == False`判断；个人主页以任务名 `export_posts`查询未完成任务，用来决定是否显示导出入口。`F20:217-224`、`F41:16-18`
### 3.5 关系状态
发帖后，Post 状态是数据库中已提交的帖子记录；搜索索引同步属于提交后的附加处理。`F19:35-39`、`F20:33-51`
私信创建后，Message 记录持久化，收件人同时获得一个表示当前未读数量的通知；消息是否未读不是 Message 自身的布尔字段，而是通过收件人的 `last_message_read_time`和消息时间计算。`F19:187-192`、`F20:195-200`
任务创建后，Task 初始为未完成；后台任务通过进度通知和 `complete=True`改变任务状态。`F20:209-215`、`F22:15-25`
## 4. 字段、校验和计算规则
### 4.1 发帖表单
发帖表单的正文是 TextAreaField，要求非空且长度在 1 到 140 之间；提交按钮标签为 Submit。`F18:33-37`
> “post = TextAreaField(_l('Say something'), validators=[DataRequired(), Length(min=1, max=140)])”
表单使用通用宏渲染，默认以 POST 提交并输出隐藏字段；源码未在本批相关路由中另行声明帖子正文的 HTML、敏感词、重复内容或频率限制。`F29:47-69`、`F19:25-39`
### 4.2 语言检测
发帖时调用 `detect(form.post.data)`推断语言；检测成功时将返回值写入 `Post.language`。`F19:29-37`
如果 `langdetect`抛出 `LangDetectException`，路由把语言设为空字符串后继续创建和提交帖子，不因为无法识别语言而拒绝发帖。`F19:31-36`
源码未说明语言检测的准确性、语言代码集合、短文本的判断规则或对其他异常类型的处理；显式捕获的只有 `LangDetectException`。`F19:31-36`
### 4.3 分页
首页、Explore、用户主页和消息页都从请求参数读取 `page`，默认值为 1，并使用配置中的 `POSTS_PER_PAGE`作为每页数量；配置源码值为 25。`F19:41-51`、`F19:57-69`、`F19:75-86`、`F19:205-216`、`F47:21-25`
> “POSTS_PER_PAGE = 25”
上述页面调用 `db.paginate(..., error_out=False)`；有下一页或上一页时生成对应 URL，没有时将 URL设为 `None`。`F19:41-51`、`F19:57-69`、`F19:75-86`、`F19:208-216`
用户搜索页的页码也来自查询参数，搜索函数接收当前页和同一 `POSTS_PER_PAGE`值，并根据 Elasticsearch 返回的总数计算下一页和上一页 URL。`F19:165-177`
### 4.4 搜索条件
`SearchForm.q`是必填字符串字段；表单初始化时默认使用 `request.args`作为输入，并显式关闭 CSRF。`F18:39-47`
> “q = StringField(_l('Search'), validators=[DataRequired()])”
> “kwargs['formdata'] = request.args”
> “kwargs['meta'] = {'csrf': False}”
搜索逻辑使用 `Post.search(g.search_form.q.data, page, POSTS_PER_PAGE)`；`Post`的可搜索字段声明只有 `body`。`F19:168-177`、`F20:287-288`
Elasticsearch 查询实际使用 `multi_match`，查询字段为 `*`；这表示查询请求的字段范围由 Elasticsearch 侧处理，但应用模型明确将 Post 的可索引字段限定为 body。`F20:287-288`、`F21:19-27`
### 4.5 翻译输入和输出
浏览器向 `/translate`发送的 JSON包含 `text`、`source_language`和`dest_language`三个字段；服务端直接从 JSON中读取这三个键。`F28:101-108`、`F19:156-162`
> “text: document.getElementById(sourceElem).innerText”
> “source_language: sourceLang”
> “dest_language: destLang”
翻译函数使用 Microsoft Translator 的 `api-version=3.0`接口，并将源语言和目标语言拼入查询字符串；请求体是包含 `Text`字段的数组。`F43:10-18`
成功时服务端取响应 JSON第一项的第一项翻译文本，包装为 `{'text': ...}`返回；浏览器把返回值写入目标翻译区域。`F43:19-21`、`F19:159-162`、`F28:109-111`
### 4.6 私信字段和未读计算
私信正文使用 `MessageForm`，要求非空且长度在 1 到 140 之间。`F18:50-53`
访问消息页时，系统把当前时间写入 `current_user.last_message_read_time`；未读数随后按消息接收者为当前用户、且消息时间晚于该时间的记录数量计算。`F19:199-204`、`F20:195-200`
如果 `last_message_read_time`为空，未读计算使用 `datetime(1900, 1, 1)`作为起点，因此历史上所有晚于该时间的接收消息都会被算入未读数量。`F20:195-200`
发送私信后，系统先创建 Message，再调用 `user.unread_message_count()`取得收件人当前未读数，并写入名为 `unread_message_count`的通知。`F19:187-192`
### 4.7 通知保留规则
`User.add_notification(name, data)`在新增通知前删除该用户已有的同名通知，然后创建新的 JSON payload；因此同一用户同一名称的通知不是逐事件累积，而是保留最新一条。`F20:202-207`
这一规则同时作用于未读消息数量和任务进度：新的未读数量会替换旧数量，新的任务进度会替换旧进度。`F19:187-192`、`F22:20-25`
通知筛选条件是 `Notification.timestamp > since`，不是大于等于；如果两个通知拥有相同浮点时间戳，后续游标可能不会再次取回等值时间戳的记录。源码未说明这种时间戳相同场景的额外处理。`F19:230-241`
## 5. 页面行为与用户反馈
### 5.1 发帖成功与失败
发帖表单校验成功时，系统识别语言、创建 Post、提交数据库，显示“Your post is now live!”并重定向到首页。`F19:29-40`
发帖表单校验失败时，路由不会创建 Post，而是继续渲染首页并把表单传给模板；字段错误由通用表单宏在输入框下方显示。`F19:29-51`、`F29:19-43`
数据库提交失败、语言检测抛出未捕获异常或搜索索引同步失败时的具体页面反馈，源码未为发帖路由提供专门分支。`F19:31-39`、`F20:33-51`
### 5.2 信息流展示
首页和 Explore 都复用 `index.html`；模板显示标题、可选发帖表单、帖子列表和分页导航。`F19:49-51`、`F19:66-69`、`F37:1-26`
每条帖子复用 `_post.html`，显示作者头像、作者用户名、相对时间和正文；作者用户名使用链接并可加载悬浮弹窗。`F23:1-17`
帖子时间由 Flask-Moment 的 `moment(post.timestamp).fromNow()`渲染为相对时间；页面基础模板同时加载 Moment 脚本并设置当前 locale。`F23:14-17`、`F28:90-96`
帖子语言与当前 locale 不同时，页面显示翻译链接；点击后翻译区域先显示 loading 图片，异步完成后显示翻译文本。`F23:17-27`、`F28:98-111`
### 5.3 Explore 的表现差异
Explore 使用首页模板但不传 `form`，因此具有同样的帖子卡片和分页结构，却不显示首页发帖框。`F19:54-69`、`F37:5-11`
Explore 的标题由路由传入“Explore”；首页标题由路由传入“Home”。`F19:49-50`、`F19:66-67`
### 5.4 用户帖子页
用户页按目标用户的帖子时间倒序显示帖子，并提供上一页、下一页链接。`F19:75-86`、`F41:40-57`
用户页除了帖子外还显示头像、用户名、简介、最后在线时间、关注数和被关注数；当前用户本人可见资料编辑和导出入口，他人页面可见关注、取消关注和私信入口。`F41:4-37`
### 5.5 搜索结果
搜索成功后渲染 `search.html`，显示“Search Results”、搜索返回的帖子以及分页链接。`F19:171-178`、`F39:1-21`
搜索结果中的帖子仍复用 `_post.html`，因此具有与首页、Explore相同的作者、时间、正文和翻译表现。`F39:4-7`、`F23:1-30`
当搜索表单校验失败时，用户被重定向到 Explore；源码未提供“未输入查询”“无结果”等单独的页面反馈文本。`F19:168-170`、`F39:1-4`
### 5.6 翻译失败和未完成结果
如果没有配置 `MS_TRANSLATOR_KEY`，翻译函数返回本地化文本“Error: the translation service is not configured.”；如果外部响应状态码不是 200，则返回“Error: the translation service failed.”。`F43:6-20`
浏览器端在 `fetch()`完成后直接调用 `response.json()`并读取 `data.text`；源码未提供网络异常、非 JSON响应、超时或 JavaScript 异常的专门显示分支。`F28:98-111`
翻译请求依赖当前登录状态，因为 `/translate`路由使用 `login_required`；未登录请求不会进入翻译服务调用逻辑。`F19:156-162`
### 5.7 私信发送与消息页面
私信表单校验成功时，系统创建 Message、写入收件人的未读消息通知、提交数据库，显示“Your message has been sent.”并回到收件人用户主页。`F19:185-196`
私信目标不存在时，`db.first_or_404()`触发 404；源码没有把不存在的收件人转为普通 flash反馈。`F19:181-185`
访问 `/messages`时，系统先将当前用户的消息阅读时间更新为当前时间，并将未读消息通知写为 0，然后分页查询接收消息。`F19:199-216`
消息模板命名为 `messages.html`，但循环变量命名为 `post`并包含 `_post.html`；`_post.html`读取 `post.author`、`post.timestamp`、`post.body`和可选 `post.language`，而 Message 的 `author`实际是发送者关系。`F38:1-7`、`F23:3-27`、`F20:303-318`
因此，静态可确认消息页会按帖子卡片模板展示 Message 的发送者、时间和正文；消息没有独立的消息卡片模板。`F38:5-7`、`F23:1-30`
消息页路由计算了 `next_url`和`prev_url`，但模板中的两个分页链接都写成 `href="#"`，没有使用传入的分页 URL；这是路由分页逻辑与页面实际入口之间的源码差异。`F19:205-216`、`F38:8-20`
消息页复用帖子模板后，若消息对象没有 `language`属性，Jinja条件 `post.language and ...`不会显示翻译入口；源码未提供消息翻译的独立处理。`F20:303-318`、`F23:17-27`
### 5.8 通知反馈
页面初次渲染时，顶部徽标通过 `current_user.unread_message_count()`计算未读数量；数量为零时隐藏徽标，非零时显示。`F28:46-54`
后续轮询收到 `unread_message_count`通知时，浏览器更新徽标文本和可见性；收到 `task_progress`通知时，浏览器更新对应任务元素的进度数字。`F28:144-173`
如果任务进度对应的 DOM 元素不存在，`set_task_progress()`不执行更新；源码没有为元素缺失提供用户可见提示。`F28:150-155`
轮询请求本身也属于已登录应用请求，会进入 `before_request`并更新当前用户的 `last_seen`。`F19:16-23`、`F28:157-177`
## 6. 搜索索引与系统协作
### 6.1 Post 提交后的索引同步
`Post`继承 `SearchableMixin`并声明 `__searchable__ = ['body']`；SQLAlchemy session 在 commit 前记录新增、更新和删除对象。`F20:19-38`、`F20:287-288`
commit 完成后，新增和更新的可搜索对象调用 `add_to_index()`，删除对象调用 `remove_from_index()`；这使数据库提交和搜索索引同步形成先后关系。`F20:33-51`
`add_to_index()`读取模型声明的可搜索字段，构造 payload，并调用 Elasticsearch 的 `index(index=表名, id=对象ID, document=payload)`。`F21:4-10`
对于 Post，索引名来自 `Post.__tablename__`，即数据库表名 `post`；索引文档至少包含 `body`字段。`F20:287-288`、`F21:4-10`
### 6.2 搜索查询和数据库回取
搜索端先调用 Elasticsearch 的 `search()`，将表达式作为 `multi_match.query`，使用 `from_`计算分页偏移，并以 `size=per_page`限制返回数量。`F21:19-27`
返回结果中的 `_id`被转换为整数，查询总数取自 `search['hits']['total']['value']`。`F21:26-28`
应用随后用这些 ID查询数据库，并构造 `CASE`排序，使数据库返回顺序与 Elasticsearch 的命中顺序保持一致。`F20:19-30`
因此，搜索结果的排序来源是 Elasticsearch 命中顺序，Post 数据正文和其他展示字段来源则是数据库回取对象。`F20:19-30`、`F23:3-17`
### 6.3 Elasticsearch 未配置时的回退
如果 `current_app.elasticsearch`为空，新增、更新时的索引函数直接返回，删除索引函数也直接返回；搜索查询返回空 ID列表和总数 0。`F21:4-16`、`F21:19-23`
在这种配置下，数据库中的 Post 仍可被首页、Explore和用户页读取，但 `/search`不会从数据库自行降级为全文扫描。`F19:54-86`、`F19:165-177`、`F21:19-23`
Elasticsearch URL来自 `ELASTICSEARCH_URL`环境变量；给定源码没有实际环境值，也没有证明索引服务已经连接或索引写入成功。`F47:21-24`、`F3:41-43`【环境依赖】
## 7. 翻译系统协作
### 7.1 浏览器到应用边界
浏览器从帖子正文元素读取 `innerText`，将源语言和页面 locale 一同放入 JSON，然后向同一应用的 `/translate`发送 POST。`F28:98-108`、`F23:18-27`
服务端路由没有持久化翻译结果，也没有更新 Post；它只把请求字段交给 `translate()`并直接返回文本结果。`F19:156-162`
### 7.2 应用到 Microsoft Translator 边界
`translate()`首先检查配置中是否有非空 `MS_TRANSLATOR_KEY`；没有 key 时不发外部请求，直接返回配置错误文本。`F43:6-10`
有 key 时，请求头携带订阅 key和固定区域 `westus`，请求地址是 `https://api.cognitive.microsofttranslator.com/translate`，并带有 API版本、源语言和目标语言参数。`F43:10-18`
外部响应状态码为 200 时，应用读取第一项翻译文本；其他状态码统一转为本地化失败文本。`F43:19-21`
源码没有设置请求超时、重试、异常捕获或服务端错误正文透传；网络不可达、请求异常或响应结构不符合预期的结果未被该函数显式处理。`F43:14-21`【源码未说明】
Microsoft Translator 的 key、网络、外部服务可用性和响应格式均是环境依赖；源码只证明调用和结果映射，不能证明翻译当前可用。`F43:6-21`【环境依赖】
## 8. 私信、未读和通知的跨功能关系
### 8.1 发送私信到未读徽标
发送者从他人主页打开私信页面，提交正文后，系统创建发送者到接收者的 Message 记录；随后以接收者为主体重新计算未读数，并写入接收者的 `unread_message_count`通知。`F41:34-35`、`F19:181-192`
接收者页面的顶部徽标初次渲染时直接查询数据库中的未读消息数；如果接收者页面已打开，浏览器轮询通知后会收到该通知并更新徽标。`F28:46-54`、`F28:157-168`
同名通知会被替换，因此未读徽标表现为当前未读总数，而不是一条消息对应一个通知事件。`F20:202-207`
### 8.2 打开消息页到已读状态
接收者访问 `/messages`时，当前时间被保存为最后阅读时间，并把 `unread_message_count`通知重置为 0。`F19:199-204`
之后的未读计算只统计时间晚于该阅读时间的接收消息；因此消息的已读边界是按用户级时间点保存，而不是为每条 Message保存独立已读标志。`F20:195-200`
消息页访问完成后，页面查询接收消息并按时间倒序分页；源码没有将每条 Message单独标记为已读。`F19:202-216`
### 8.3 任务进度到页面提示
导出任务在后台调用 `_set_task_progress(progress)`时，先更新 RQ job 的 `meta['progress']`，再读取数据库 Task，并向所属用户写入 `task_progress`通知。`F22:15-25`
当进度大于或等于 100 时，后台将 Task.complete 设置为 True；前台下一次正常页面渲染时，未完成任务列表不再包含该任务。`F22:20-25`、`F20:217-224`、`F28:67-77`
浏览器收到 `task_progress`通知时，只更新当前页面中 ID为 `<task_id>-progress`的数字；任务描述和任务容器的移除依赖后续页面重新渲染。`F28:150-155`、`F28:164-172`
### 8.4 关注关系到首页帖子
关注操作修改 User 之间的 followers 关联表；首页的 `following_posts()`在查询时使用该关系，因此关注或取消关注会改变后续首页的帖子集合。`F19:114-150`、`F20:144-179`
该关系不会直接生成 Notification，也不会改变 Explore、用户主页或已经生成的历史帖子记录。`F19:54-86`、`F20:144-179`【源码未实现：给定代码没有关注通知路径】
## 9. 异步导出与邮件交付
### 9.1 任务创建
个人主页点击导出后，路由检查当前用户是否存在 `name == 'export_posts'`且 `complete == False`的任务。`F19:219-227`、`F20:221-224`
已有进行中任务时，路由只显示“An export task is currently in progress”；没有进行中任务时，创建任务描述“Exporting posts...”并提交数据库。`F19:222-227`
创建任务时，`launch_task()`将 `app.tasks.export_posts`、当前用户 ID及其他参数入队到名为 `microblog-tasks`的 RQ 队列，并把 RQ job ID保存为 Task 主键。`F20:209-215`、`F3:41-44`
### 9.2 Worker 读取数据
`tasks.py`创建独立应用并推入应用上下文；RQ worker执行 `export_posts(user_id)`后，先按用户 ID取得 User，再将进度设为 0。`F22:1-16`、`F22:28-32`
任务统计当前用户帖子总数，然后按 `Post.timestamp.asc()`读取该用户全部帖子；每条导出记录包含 `body`和 ISO格式的 `timestamp`加 `Z`。`F22:33-40`
导出数据在内存中的结构是 `{'posts': data}`；附件文件名为 `posts.json`，MIME类型为 `application/json`。`F22:28-50`
### 9.3 进度和耗时
每处理一条帖子，任务源码等待 5 秒，增加计数，并按 `100 * i // total_posts`计算进度。`F22:34-43`
每次进度更新都会写入 RQ job 元数据、更新数据库通知；达到 100 时将 Task 标记为完成。`F22:15-25`
如果用户没有帖子，循环不会执行，随后仍会发送包含空 posts 数组的导出邮件；源码没有显示零帖子时的特殊页面文案。`F22:33-51`【静态可见行为】
### 9.4 邮件内容与发送方式
任务完成后，worker调用 `send_email()`，发件人使用 `ADMINS[0]`，收件人使用用户邮箱，正文使用导出邮件模板，并附加 `posts.json`。`F22:44-51`、`F14:12-21`、`F22:44-51`
导出邮件明确传入 `sync=True`，因此 worker线程中同步调用 Flask-Mail 发送，而不是再创建普通邮件后台线程。`F14:12-24`、`F22:44-51`
导出任务捕获任意异常后将进度设为 100并记录错误日志；`finally`块还会再次将进度设为 100。`F22:44-55`
这意味着源码明确安排了异常后的完成状态和日志记录，但没有向用户提供导出失败的独立业务状态或失败邮件。`F22:44-55`【源码未说明】
RQ worker、Redis连接、SMTP配置、邮件服务器和实际邮件送达均为环境依赖；源码没有证明任务已经被 worker执行或邮件已经送达。`F3:41-44`、`F22:7-12`、`F47:14-20`【环境依赖】
## 10. 端到端旅程
### 10.1 发帖并进入首页信息流
已登录用户从首页看到发帖表单，输入 1 至 140 字符的正文并提交；服务端校验表单、检测语言，以当前会话用户为作者创建 Post并提交。`F19:25-39`、`F18:33-37`
检测成功时，语言代码写入 Post；检测失败且属于 `LangDetectException`时保存空字符串，发帖仍继续。`F19:31-36`
成功后显示帖子已发布的 flash消息并返回首页；首页随后按当前用户本人和其关注用户重新查询帖子。`F19:35-51`、`F20:166-179`
数据库 commit 后，Post的 body还会通过 SearchableMixin同步到 Elasticsearch；如果搜索服务未配置，该索引步骤静默跳过。`F20:33-51`、`F21:4-10`【环境依赖】
### 10.2 关注后查看信息流
用户从帖子作者头像或用户名进入作者主页，也可以先加载作者弹窗；在未关注状态下页面显示 Follow。`F23:3-11`、`F41:19-25`、`F42:10-17`
提交关注表单后，关联表新增当前用户到目标用户的关系；成功返回目标主页并显示关注提示。`F19:114-130`、`F20:144-147`
用户随后回到首页时，`following_posts()`把该目标用户的帖子纳入当前信息流；取消关注后，后续首页查询不再纳入目标用户帖子。`F20:166-179`、`F19:135-150`
Explore不受这次关注变化影响，因为它直接读取全部 Post；目标用户主页也仍然读取目标用户自己的帖子。`F19:54-86`
### 10.3 阅读帖子并翻译
用户在首页、Explore、搜索结果或用户主页看到帖子；若帖子保存的语言与当前页面 locale不同，页面显示 Translate。`F23:17-27`
点击 Translate后，浏览器读取帖子正文，以帖子语言作为 source language、当前 locale作为 destination language，向 `/translate`发送 JSON。`F28:98-108`
服务端检查 Translator key并调用 Microsoft Translator；成功时返回翻译文本，缺 key或外部非 200时返回错误文本。`F43:6-21`
浏览器将返回的 `text`写入翻译区域；翻译结果没有写回 Post或缓存到数据库，因此再次加载页面仍需重新发起翻译请求。`F19:156-162`、`F28:109-111`【源码未实现：给定代码没有翻译结果持久化路径】
### 10.4 搜索帖子
登录用户在顶部搜索框输入非空 `q`并提交 GET请求；`SearchForm`从请求参数读取 q并关闭该表单的 CSRF校验。`F28:32-37`、`F18:39-47`
`/search`将 q、页码和每页数量交给 Post.search；Elasticsearch返回命中 ID和总数，应用再从数据库取回对应帖子并维持命中顺序。`F19:165-177`、`F20:19-30`、`F21:19-28`
结果页面显示搜索结果和帖子卡片；若 Elasticsearch未配置，查询返回空结果，源码没有数据库全文搜索回退。`F21:19-23`、`F39:1-21`
### 10.5 发送私信并产生未读提示
用户在他人主页点击 Send private message，进入带目标用户名的私信页面，输入 1 至 140 字符正文并提交。`F41:34-35`、`F19:181-196`、`F18:50-53`
服务端按 URL用户名取得收件人，以当前会话用户创建 Message，计算收件人的当前未读数并写入通知，然后回到收件人用户主页。`F19:184-196`
收件人下一次加载页面时，顶部消息徽标通过数据库计算未读数；若页面已经打开，最多等待下一次 10 秒轮询后收到通知并更新徽标。`F28:46-54`、`F28:157-168`
收件人进入 Messages后，系统记录当前时间为最后阅读时间并把未读通知置零，再读取接收消息。`F19:199-216`、`F20:195-200`
### 10.6 导出帖子到邮件
用户进入自己的主页，在没有同名未完成导出任务时点击 Export your posts；系统把当前用户 ID入队并创建 Task，随后立即返回个人主页。`F41:14-18`、`F19:219-227`、`F20:209-215`
页面可以显示进行中的任务描述和百分比；浏览器通过通知轮询获得进度变化，后台任务逐条读取用户帖子并生成 JSON附件。`F28:67-77`、`F28:157-175`、`F22:28-43`
任务完成后，worker同步发送带 `posts.json`附件的邮件；异常时记录日志并将任务进度设为 100，但源码未提供独立的失败通知。`F22:44-55`【环境依赖：RQ、Redis和SMTP】
## 11. 已实现、源码未知和环境依赖
### 11.1 源码明确已实现
已实现登录后的首页发帖、关注信息流、Explore全量帖子浏览、用户帖子列表、帖子作者链接和悬浮弹窗、按正文搜索、帖子语言检测、按当前 locale显示翻译入口、私信发送、收件消息列表、未读消息统计、通知轮询和异步帖子导出。`F19:25-241`、`F20:287-356`、`F23:1-30`、`F28:97-177`
已实现帖子正文 1 至 140 字符限制、消息正文 1 至 140 字符限制、语言检测异常时保存空语言、首页按本人和关注对象筛选、Explore按全部帖子倒序、用户页按单一用户倒序和统一分页配置。`F18:33-37`、`F18:50-53`、`F19:31-36`、`F20:166-179`、`F47:21-25`
已实现数据库提交后的 Post 搜索索引同步，以及 Elasticsearch 未配置时的静默退化；搜索结果会根据搜索引擎返回的 ID顺序从数据库回取。`F20:33-51`、`F20:19-30`、`F21:1-28`
已实现私信创建时更新收件人未读通知、打开消息页时按时间点重置未读状态、前端定时轮询通知、任务进度通知和任务完成标志。`F19:187-216`、`F20:195-207`、`F22:15-25`、`F28:144-177`
已实现导出任务读取当前用户帖子、生成 `posts.json`附件、按帖子更新进度、完成后同步发送导出邮件，以及异常时记录日志并设置完成进度。`F20:209-224`、`F22:15-55`
### 11.2 源码明确存在的差异或限制
消息页面路由计算了上一页和下一页 URL，但 `messages.html`的两个分页链接固定为 `#`，因此路由层的分页数据没有被模板实际用作链接。`F19:205-216`、`F38:8-20`
消息页面复用了帖子展示模板；Message没有独立的消息模板，页面使用发送者关系作为帖子卡片作者字段。`F38:5-7`、`F23:3-27`、`F20:303-318`
翻译结果只返回给当前浏览器，不保存到 Post或其他数据库对象；源码没有翻译缓存或历史记录。`F19:156-162`、`F28:98-111`【源码未实现】
同名通知在写入前被删除，因此通知存储的是每个名称的最新值，不是完整事件流；浏览器的 `since`轮询无法恢复已被替换的中间状态。`F20:202-207`、`F19:230-241`【静态可见行为】
搜索依赖 Elasticsearch；未配置时返回空结果，而不是查询 SQL数据库中的正文。`F21:19-23`
导出任务异常后仍被设置为完成进度，但 Task 只保存布尔完成状态和描述，没有独立失败状态、错误文本或下载结果记录。`F20:338-355`、`F22:44-55`【源码未说明：失败任务的业务状态】
### 11.3 源码未说明
源码未说明帖子编辑、删除、转发、点赞、评论、草稿、置顶或内容可见性控制；给定 Post模型和主站路由中没有对应路径。`F19:25-86`、`F20:287-297`
源码未说明私信线程、回复、发送者发件箱页面、删除消息、消息搜索或每条消息的独立已读状态；给定实现只有接收列表和用户级最后阅读时间。`F19:181-216`、`F20:195-200`
源码未说明搜索的分词、大小写、语言、相关性排序或 Elasticsearch索引生命周期；应用只定义了请求形式、ID回取和未配置时的空结果。`F21:19-28`、`F20:19-30`
源码未说明翻译请求的超时、重试、限流、异常响应处理、用户取消操作或脚本失败后的恢复；浏览器只处理正常 JSON响应。`F28:98-111`、`F43:14-21`
源码未说明通知轮询失败后的重试策略、并发标签、离开页面后的任务展示或跨页面游标持久化；给定脚本只在当前页面每 10 秒轮询。`F28:157-177`
源码未说明导出文件是否在邮件失败后保留、是否可下载、是否可重复下载或任务记录的清理策略；源码只生成内存中的附件并交给邮件发送函数。`F22:28-55`【源码未说明】
### 11.4 环境依赖
发帖、信息流、消息和通知依赖 Flask应用、数据库连接、已完成的数据库迁移以及 User、Post、Message、Notification、Task等表结构。`F46:3-10`、`F20:287-356`、`F55:19-42`、`F58:19-38`、`F59:19-52`、`F61:19-45`【环境依赖】
搜索索引依赖 `ELASTICSEARCH_URL`和可用 Elasticsearch服务；源码只静态证明初始化、写入、删除和查询调用，不能证明当前索引服务可用。`F3:41-43`、`F47:21-24`、`F21:1-28`【环境依赖】
翻译依赖 `MS_TRANSLATOR_KEY`、外部网络和 Microsoft Translator服务；没有 key时会有明确本地错误文本，但有 key也不等于外部调用一定成功。`F43:6-21`、`F47:21-24`【环境依赖】
异步导出依赖 Redis连接、RQ队列和正在运行的 `microblog-tasks` worker；网页进程只负责入队和创建 Task，源码未证明 worker已经执行任务。`F3:41-44`、`F20:209-215`、`F2:1-2`【环境依赖】
私信未读通知和任务进度通知依赖数据库持久化与浏览器后续轮询；轮询是应用请求，不是独立推送通道。`F19:230-241`、`F28:157-177`【环境依赖】
导出和密码重置邮件依赖 Flask-Mail配置、SMTP服务器和收件网络；导出使用同步邮件发送，重置邮件默认在线程中发送，源码未证明邮件已被服务器接收或用户收到。`F14:12-24`、`F22:44-51`、`F47:14-20`【环境依赖】
# 第三批 part3：API、数据持久化、系统协作、配置与运行边界
## 1. API 能力与入口
### 1.1 API 总体边界
应用将 API 蓝图注册在 `/api`前缀下；API 模块导入用户资源、错误处理和 token 路由。`F3:46-60`、`F4:1-6`
> “app.register_blueprint(api_bp, url_prefix='/api')”
> “from app.api import users, errors, tokens”
API 当前提供用户单体查询、用户集合查询、关注者查询、关注对象查询、公开创建用户、更新当前用户，以及 token 获取和撤销能力；没有给定帖子、消息、通知或任务的 REST API 路由。`F7:6-19`、`F8:10-80`
### 1.2 token 获取和撤销
`POST /api/tokens` 是 Basic Auth 换取 API token 的入口；该路由要求 HTTP Basic Auth，通过用户名和密码认证后，从认证用户对象取得 token，提交数据库并返回 JSON 对象。`F7:6-12`
> “@bp.route('/tokens', methods=['POST'])”
> “@basic_auth.login_required”
> “token = basic_auth.current_user().get_token()”
> “return {'token': token}”
`DELETE /api/tokens` 是撤销当前 token 的入口；该路由要求 Token Auth，将 token 对应用户的过期时间设置为当前时间之前，然后提交数据库并返回空响应和 204 状态码。`F7:14-19`、`F20:269-271`
> “@bp.route('/tokens', methods=['DELETE'])”
> “@token_auth.login_required”
> “token_auth.current_user().revoke_token()”
> “return '', 204”
Basic Auth 和 Token Auth 是两个连续但独立的请求阶段：客户端先用用户名和密码请求 token，之后可使用 token 访问受保护 API；浏览器的 Flask-Login 会话不被 API token 路由直接创建或替代。`F5:7-25`、`F7:6-19`、`F12:19-29`
### 1.3 用户资源 API
`GET /api/users/<int:id>` 要求 token 认证，按整数用户 ID取得 User，成功时返回该用户的 `to_dict()`结果；找不到用户时由 `db.get_or_404()`进入错误处理。`F8:10-14`
> “@bp.route('/users/<int:id>', methods=['GET'])”
> “@token_auth.login_required”
> “return db.get_or_404(User, id).to_dict()”
`GET /api/users` 要求 token 认证，支持 `page` 和 `per_page` 查询参数；默认页码为 1、每页为 10，`per_page`被限制为不超过 100，然后使用分页混入类生成集合响应。`F8:16-23`
> “page = request.args.get('page', 1, type=int)”
> “per_page = min(request.args.get('per_page', 10, type=int), 100)”
> “return User.to_collection_dict(...)”
`GET /api/users/<int:id>/followers` 和 `GET /api/users/<int:id>/following` 都要求 token 认证，先按 ID取得目标用户，再分别读取该用户的 `followers` 或 `following`关系；二者使用同样的页码默认值和每页上限。`F8:25-43`
> “return User.to_collection_dict(user.followers.select(), page, per_page, ...)”
> “return User.to_collection_dict(user.following.select(), page, per_page, ...)”
`POST /api/users` 不要求 token 认证，是公开的 API 注册入口；请求 JSON必须包含 `username`、`email`、`password`，否则返回 400 错误对象。`F8:45-50`
> “@bp.route('/users', methods=['POST'])”
> “if 'username' not in data or 'email' not in data or 'password' not in data:”
> “return bad_request('must include username, email and password fields')”
API 注册会分别查询用户名和邮箱是否已经存在；冲突时返回 400，并分别提示用户名或邮箱需要更换。`F8:50-55`
> “please use a different username”
> “please use a different email address”
通过检查后，API 使用 `User.from_dict(data, new_user=True)`写入允许字段，加入数据库并提交；成功响应状态为 201，并通过 `Location`头指向新用户的 `GET /api/users/<id>`资源。`F8:56-61`
> “user.from_dict(data, new_user=True)”
> “db.session.commit()”
> “return user.to_dict(), 201, {'Location': url_for('api.get_user', id=user.id)}”
`PUT /api/users/<int:id>`要求 token 认证，但没有开放任意用户修改权限；只有 token 对应用户的 ID 与路径 ID 相同才继续执行，否则返回 403。`F8:64-69`
> “@token_auth.login_required”
> “if token_auth.current_user().id != id:”
> “abort(403)”
更新接口再次检查修改后的用户名和邮箱是否与其他用户冲突，然后调用 `from_dict(data, new_user=False)`并提交；成功时返回更新后的用户字典。`F8:69-80`
> “if 'username' in data and data['username'] != user.username ...”
> “if 'email' in data and data['email'] != user.email ...”
> “user.from_dict(data, new_user=False)”
> “return user.to_dict()”
API 更新的可写字段由 `User.from_dict()`限定为 `username`、`email`和`about_me`；即使请求 JSON中包含其他字段，也不会由该方法写入。`F20:252-258`
> “for field in ['username', 'email', 'about_me']”
> “if field in data: setattr(self, field, data[field])”
`from_dict()`只有在 `new_user=True`且请求包含 `password`时才设置密码；更新用户时传入 `new_user=False`，因此给定的 PUT 路由不会通过该路径更新密码。`F20:252-258`、`F8:79-80`
### 1.4 API 用户序列化
用户默认 API 字典包含 `id`、`username`、格式化后的 `last_seen`、`about_me`、帖子数、粉丝数、关注数和多个链接。`F20:231-247`
> “'id': self.id”
> “'username': self.username”
> “'last_seen': ...isoformat()”
> “'post_count': self.posts_count()”
> “'follower_count': self.followers_count()”
> “'following_count': self.following_count()”
默认序列化不会包含邮箱；只有调用 `to_dict(include_email=True)`才会加入 `email`。给定 API 的用户路由均直接调用 `to_dict()`，没有传入 `include_email=True`，因此源码明确可见的这些 API 用户响应默认不返回邮箱。`F20:231-250`、`F8:10-23`、`F8:56-61`
用户响应的 `_links`包含自身资源、followers 资源、following 资源和 128 尺寸头像 URL；头像链接不是数据库字段，而是根据邮箱计算出的 Gravatar 地址。`F20:241-250`、`F20:140-142`
> “‘_links’: {‘self’: ..., ‘followers’: ..., ‘following’: ..., ‘avatar’: self.avatar(128)}”
API 集合响应包含 `items`、`_meta`和`_links`三部分；元数据包括当前页、每页数量、总页数和总条数，链接包括当前页、下一页和上一页。`F20:63-85`
> “‘items’: [item.to_dict() for item in resources.items]”
> “‘_meta’: {‘page’: page, ‘per_page’: per_page, ‘total_pages’: resources.pages, ‘total_items’: resources.total}”
> “‘_links’: {‘self’: ..., ‘next’: ..., ‘prev’: ...}”
当没有下一页或上一页时，集合响应中的对应链接为 `None`；分页由 SQLAlchemy/Flask-SQLAlchemy 的 `db.paginate()`完成，路由本身没有设置 `error_out=True`。`F20:65-83`
API 用户序列化中的 `post_count`、`follower_count`和`following_count`都是实时查询计算值，不是 User 表中的独立冗余字段；这些计算依赖当前数据库中的帖子和 followers 关系。`F20:226-245`
## 2. API 认证与错误反馈
### 2.1 Basic Auth
Basic Auth 验证函数从请求中的用户名查询 User，再调用 `check_password()`校验保存的密码哈希；用户名不存在或密码不匹配时返回空值，由 Flask-HTTPAuth 处理认证失败。`F5:7-20`
> “user = db.session.scalar(sa.select(User).where(User.username == username))”
> “if user and user.check_password(password):”
> “return user”
API token 获取因此复用了 Web 注册用户的用户名和密码数据；认证并不会建立 Flask-Login 浏览器会话。`F5:11-20`、`F12:19-29`
### 2.2 Token Auth
Token Auth 验证函数接收请求 token；有 token 时调用 `User.check_token(token)`，没有 token 时直接返回空值。`F5:23-29`
> “return User.check_token(token) if token else None”
`check_token()`按 token 字段查询用户，并检查 `token_expiration`是否早于当前 UTC 时间；用户不存在或已过期时返回空值，否则返回用户对象。`F20:273-279`
> “user = db.session.scalar(sa.select(User).where(User.token == token))”
> “if user is None or user.token_expiration.replace(tzinfo=timezone.utc) < datetime.now(timezone.utc):”
> “return user”
生成 token 时，如果用户已有 token，且其过期时间严格晚于“当前时间加 60 秒”，则复用原 token；否则生成新的 `secrets.token_hex(16)`结果，并设置新的过期时间。`F20:259-267`
> “if self.token and self.token_expiration.replace(tzinfo=timezone.utc) > now + timedelta(seconds=60):”
> “self.token = secrets.token_hex(16)”
> “self.token_expiration = now + timedelta(seconds=expires_in)”
`token_hex(16)`生成 16 字节的十六进制字符串，User 数据库字段长度为 32，因此源码将 token 表示为最多 32 个字符；默认 token 有效期为 3600 秒。`F20:109-111`、`F20:259-267`
撤销 token 并不清空 `token`字段，而是将 `token_expiration`设置为当前时间减去 1 秒；后续 `check_token()`会因过期判断拒绝该 token。`F20:269-279`
生成 token 的复用判断使用严格的 `>`，验证过期判断使用严格的 `<`；因此正好处于边界时间时，是否复用或是否失效取决于运行时比较结果，源码没有另设边界归一化。`F20:259-279`
`get_token()`和`check_token()`都假定已有 token 时 `token_expiration`可调用 `replace()`；User 字段本身允许为空，源码没有为“token 存在但过期时间为空”的异常状态提供专门分支。`F20:109-111`、`F20:259-279`【源码未说明：异常数据状态的具体响应】
### 2.3 API 错误格式
API 错误响应由 `error_response()`统一构造，至少包含 HTTP 状态码对应的 `error`文本；调用方提供 `message`时，还会增加 `message`字段。`F6:6-14`
> “payload = {'error': HTTP_STATUS_CODES.get(status_code, 'Unknown error')}”
> “if message: payload['message'] = message”
API 蓝图注册了 HTTPException 处理器，因此 API 路径中的 HTTP 异常会被转换为上述 JSON 风格错误对象。`F6:17-18`
`bad_request()`固定生成 400 响应；公开 API 注册和更新冲突使用该函数返回业务错误，缺失字段时会返回包含具体说明的 `message`。`F6:13-14`、`F8:45-80`
网页端的 404 和 500 处理器则根据 `Accept`头在 HTML 和 JSON 之间选择：当 `application/json`的优先级不低于 `text/html`时返回 API 风格错误，否则渲染 HTML 错误页。`F16:7-21`
> “request.accept_mimetypes['application/json'] >= request.accept_mimetypes['text/html']”
> “return api_error_response(404)”
> “return render_template('errors/404.html'), 404”
Web 端 500 处理还会先回滚数据库 session；HTML 错误页显示管理员已获通知的提示，但源码只显示了该文案，没有证明确实发送了管理员通知。`F16:19-21`、`F36:1-7`【源码未说明：500 页面文案对应的实际通知行为】
## 3. 数据对象与持久化结构
### 3.1 User 表
User 表的主键为整数 `id`；`username`最多 64 字符、`email`最多 120 字符，二者都建立索引且具有唯一约束；`password_hash`最多 256 字符，可为空。`F20:98-105`、`F60:19-31`
数据库迁移初始创建 User 表和 username/email 唯一索引；后续迁移依次增加简介、最后在线时间、followers 关系、token、消息阅读时间等字段或表。`F60:19-41`、`F54:19-32`、`F57:19-33`、`F56:19-32`、`F59:37-39`
### 3.2 followers 关联表
followers 是用户到用户的多对多关联表，包含 `follower_id`和`followed_id`两个 User 外键，并以二者共同组成复合主键；数据库层面不能保存同一方向的重复关联。`F20:88-95`、`F57:19-27`
模型中 `following`的方向是“当前用户作为 follower 指向被关注用户”，`followers`的方向是“其他用户作为 follower 指向当前用户”；该方向关系被首页信息流和用户主页统计共同使用。`F20:113-122`、`F20:144-179`
### 3.3 Post 表
Post 具有整数主键 `id`、不超过 140 字符的 `body`、带索引的 UTC `timestamp`、User 外键 `user_id`和可空的 `language`字段；`language`最长 5 字符。`F20:287-297`
初始迁移要求 `body`、`timestamp`和`user_id`不可为空，并为时间和用户 ID建立普通索引；语言字段由后续迁移增加。`F55:19-32`、`F53:19-32`
Post 通过 `author`关系关联 User，User 通过 `posts`关系反向访问自己的帖子；帖子作者身份因此由外键保存，用户名变化后，已保存帖子仍关联同一 User。`F20:113-114`、`F20:293-297`
### 3.4 Message 表
Message 具有整数主键、发送者 `sender_id`、接收者 `recipient_id`、不超过 140 字符的 `body`和 UTC `timestamp`；发送者和接收者都通过外键指向 User。`F20:303-318`
Message 表为 sender、recipient 和 timestamp 建立索引；消息迁移还在 User 表增加可空的 `last_message_read_time`，将已读边界放在用户级时间字段而非单条消息上。`F59:21-39`
模型中 `author`关系实际连接 `sender_id`，`recipient`关系实际连接 `recipient_id`；User 同时提供 `messages_sent`和`messages_received`两个方向。`F20:123-126`、`F20:313-318`
### 3.5 Notification 表
Notification 具有整数主键、最多 128 字符的名称、User 外键、浮点时间戳和 JSON 文本 payload；timestamp 默认取 `time()`。`F20:324-335`、`F61:19-34`
`get_data()`对 `payload_json`执行 JSON 解析；通知接口把解析结果作为 `data`字段返回，浏览器根据通知名称处理 `unread_message_count`和`task_progress`。`F20:332-335`、`F19:230-241`、`F28:164-172`
新增通知前，`add_notification()`会删除当前用户同名的既有通知，再插入一条新通知；因此该表对同一用户和同一名称保留的是最新状态，而非完整事件序列。`F20:202-207`
### 3.6 Task 表
Task 具有字符串主键 `id`、任务名 `name`、可选描述 `description`、User 外键 `user_id`和布尔 `complete`字段；数据库默认 `complete=False`。`F20:338-345`、`F58:19-31`
Task 的主键来自 RQ job ID；创建任务时，Web 进程先将函数路径和用户 ID入队，再创建以相同 job ID为主键的 Task 数据库记录。`F20:209-215`
任务是否进行中由 `complete == False`决定；模型没有独立的失败状态、失败原因、结果下载地址或重试次数字段。`F20:217-224`、`F20:338-355`
Task 可以从 Redis/RQ job 读取进度；如果 job 不存在或 Redis 查询抛出指定的 Redis/RQ 异常，`get_rq_job()`返回空，`get_progress()`在这种情况下返回 100。`F20:347-355`
## 4. 数据库迁移与启动关系
### 4.1 迁移版本链
给定迁移从 `e517276bb1c2`的 users 表开始，随后创建 posts 表、增加用户资料字段、创建 followers 表、增加 Post 语言字段、创建 Message 表、创建 Notification 表、创建 Task 表，并在中间加入 token 相关字段。`F60:1-41`、`F55:1-42`、`F54:1-32`、`F57:1-33`、`F53:1-32`、`F59:1-52`、`F61:1-45`、`F58:1-38`、`F56:1-32`
迁移文件通过 `revision`和`down_revision`表达依赖关系；源码包含升级和降级操作，但给定材料没有数据库当前 revision、实际执行结果或现有数据内容。`F53:12-32`、`F54:12-32`、`F55:12-42`、`F56:12-32`、`F57:12-33`、`F58:12-38`、`F59:12-52`、`F60:12-41`、`F61:12-45`【源码未说明：当前数据库是否已完成全部迁移】
应用的迁移环境从 Flask 当前配置读取数据库 URL，并以应用扩展中的 SQLAlchemy metadata 作为目标 metadata；在线迁移建立连接，执行迁移后关闭连接。`F52:20-23`、`F52:50-82`
### 4.2 启动时迁移
Docker 启动脚本进入循环，先执行 `flask db upgrade`；成功后跳出循环并用 Gunicorn 启动应用，失败时输出重试消息、等待 5 秒再执行。`F46:1-12`
Procfile 的 web 进程也在启动 Gunicorn 前执行数据库升级和翻译编译；worker 进程则启动名为 `microblog-tasks`的 RQ worker。`F2:1-2`
Dockerfile 在构建阶段复制迁移目录，并在构建时执行 `flask translate compile`；容器运行时的 `boot.sh`执行数据库迁移后启动 Gunicorn。`F1:7-16`、`F46:3-12`
这些命令只证明源码安排了迁移入口和重试策略，不能证明本快照对应的数据库升级已经实际完成，也不能证明翻译文件、数据库连接或 worker 已经可用。`F1:12-16`、`F2:1-2`、`F46:3-12`【环境依赖】
## 5. 搜索索引系统协作
### 5.1 数据库提交与索引同步
SearchableMixin 在 SQLAlchemy session 的 `before_commit`事件中记录新增、更新和删除对象；在 `after_commit`事件中，分别对可搜索对象执行索引写入或删除。`F20:19-60`
> “db.event.listen(db.session, 'before_commit', SearchableMixin.before_commit)”
> “db.event.listen(db.session, 'after_commit', SearchableMixin.after_commit)”
Post 继承 SearchableMixin，并将 `__searchable__`声明为只包含 `body`；因此帖子提交后同步到搜索索引的文档字段来源是正文，而不是作者、时间或语言字段。`F20:287-288`、`F21:4-10`
新增或更新对象调用 Elasticsearch `index()`，索引名使用模型的表名，文档 ID使用数据库对象 ID；删除对象则调用 Elasticsearch `delete()`。`F20:33-51`、`F21:4-16`
数据库 commit 已经完成后才进行索引同步；源码未提供事务回滚、索引重试、失败补偿或一致性修复分支。`F20:33-51`【源码未说明：数据库与 Elasticsearch 不一致时的自动修复】
### 5.2 搜索请求
搜索请求通过 Elasticsearch 的 `search()`执行，查询体使用 `multi_match`，查询表达式来自用户输入，字段设置为 `*`，并通过 `from_`和`size`实现分页。`F21:19-27`
> “query={'multi_match': {'query': query, 'fields': ['*']}}”
> “from_=(page - 1) * per_page”
> “size=per_page”
搜索结果中的命中 ID被转换为整数，并读取 `hits.total.value`作为总数；随后应用用这些 ID查询 SQL 数据库，并通过 CASE 顺序保持 Elasticsearch 命中顺序。`F21:26-28`、`F20:19-30`
因此，搜索排序和命中范围来自 Elasticsearch，Post 的完整展示数据来自 SQL 数据库；如果某个命中 ID无法在数据库中回取，给定代码没有专门的缺失对象处理。`F20:19-30`【源码未说明：索引与数据库记录不一致时的具体返回表现】
### 5.3 未配置 Elasticsearch 的退化
应用初始化时，只有 `ELASTICSEARCH_URL`为真时才创建 Elasticsearch 客户端，否则 `app.elasticsearch`为 `None`。`F3:41-43`、`F47:21-24`
写入和删除索引函数在客户端为空时直接返回；搜索函数在客户端为空时返回空 ID 列表和总数 0。`F21:4-23`
因此，未配置 Elasticsearch 时，发帖、Explore、用户主页等直接读 SQL 数据库的功能仍有源码路径，但 `/search`不会退化为 SQL 正文扫描，而是得到空结果。`F19:54-86`、`F19:165-177`、`F21:19-23`
Elasticsearch 地址和服务状态属于环境依赖；给定源码没有环境变量实际值，不能确认当前搜索索引是否存在、是否已经写入或是否能接受查询。`F3:41-43`、`F47:21-24`、`F21:1-28`【环境依赖】
## 6. 邮件系统协作
### 6.1 Flask-Mail 初始化与配置
应用创建时初始化 Flask-Mail；邮件服务器、端口、TLS、用户名和密码来自配置类，主要由环境变量提供。`F3:35-40`、`F47:14-20`
生产模式且非 testing 模式下，如果配置了 `MAIL_SERVER`，应用会创建 SMTPHandler；管理员地址使用固定的 `ADMINS`列表，当前源码中的默认值是 `your-email@example.com`。`F3:61-76`、`F47:14-20`
邮件日志处理器用于应用错误日志；HTML 500 页面中的“管理员已获通知”文案并不等同于源码中已经为每种异常成功发送邮件，SMTPHandler 是否启用取决于非调试、非测试状态以及 `MAIL_SERVER`配置。`F3:61-76`、`F16:19-21`【环境依赖】
### 6.2 普通邮件发送方式
`send_email()`创建 Flask-Mail Message，填充主题、发件人、收件人、纯文本正文、HTML 正文和可选附件；`sync=True`时直接调用 `mail.send()`。`F14:12-21`
默认 `sync=False`时，函数启动后台 Thread；线程接收当前应用对象，创建应用上下文后调用 `mail.send()`。`F14:7-24`
密码重置邮件使用默认异步线程发送，因此密码重置请求的 HTTP 响应不等待 SMTP 发送完成；源码未提供线程失败回传到原请求页面的机制。`F12:61-69`、`F14:12-24`【源码未说明：后台邮件线程失败后的用户可见反馈】
导出邮件明确传入 `sync=True`，因此在 RQ worker执行导出任务时同步发送，而不是再创建邮件线程。`F22:44-51`、`F14:12-24`
### 6.3 邮件功能的边界
邮件发送链路的应用侧参数映射是：`ADMINS[0]`作为发件人，用户记录中的 `email`作为收件人，模板渲染为正文；实际 SMTP 连接、邮件服务器接受、收件网络和最终送达不由给定源码保证。`F12:61-65`、`F22:44-51`、`F47:14-20`【环境依赖】
## 7. Redis、RQ 与异步任务
### 7.1 Redis 和队列初始化
应用创建时根据 `REDIS_URL`建立 Redis 客户端，并创建名为 `microblog-tasks`的 RQ Queue；未设置 `REDIS_URL`时，配置默认使用 `redis://`。`F3:41-44`、`F47:23-24`
> “app.redis = Redis.from_url(app.config['REDIS_URL'])”
> “app.task_queue = rq.Queue('microblog-tasks', connection=app.redis)”
`User.launch_task()`将 `app.tasks.<name>`作为任务函数路径、用户 ID作为首个参数入队，然后用 RQ job ID创建 Task 记录。`F20:209-215`
### 7.2 Worker 执行边界
`tasks.py`在导入时创建应用并推入应用上下文，使 RQ worker执行任务时能够访问数据库、配置、模板和邮件服务。`F22:1-12`
> “app = create_app()”
> “app.app_context().push()”
给定实现的任务名称是 `export_posts`；worker从数据库按用户 ID读取 User，查询其帖子，生成内存中的 JSON 数据，并在任务完成后把数据作为邮件附件发送。`F22:28-51`
Web 进程只负责入队和保存 Task；源码没有证明 Redis 已连接、job 已被 worker 取出、worker 已成功执行，或任务结果已到达邮件收件人。`F20:209-215`、`F2:1-2`、`F22:7-12`【环境依赖】
### 7.3 进度与通知
`_set_task_progress()`从当前 RQ job取得 job ID，将进度写入 `job.meta['progress']`并保存 metadata，再按 job ID取得数据库 Task；随后给所属用户写入 `task_progress`通知。`F22:15-25`
进度达到或超过 100 时，Task 的 `complete`被设置为 `True`；前端下一次正常渲染页面时，只会展示 `complete == False`的任务。`F22:20-25`、`F20:217-224`、`F28:67-77`
任务进度通知的 payload 包含 `task_id`和`progress`；浏览器只更新 ID 为 `<task_id>-progress`的现有 DOM 元素，任务完成后页面上原任务区域的移除依赖后续页面重新渲染。`F22:20-25`、`F28:150-155`、`F28:164-172`
任务异常被捕获后，代码调用 `_set_task_progress(100)`并写错误日志，`finally`块还会再次调用 `_set_task_progress(100)`；因此异常任务在数据库中仍可能表现为完成，而不是失败状态。`F22:44-55`
## 8. 翻译服务系统边界
浏览器翻译请求先在同一应用的 `/translate`路由中受理；路由从 JSON读取 `text`、`source_language`和`dest_language`，调用翻译函数并返回 `{'text': ...}`，不写入数据库。`F19:156-162`
翻译函数首先检查 `MS_TRANSLATOR_KEY`；配置项不存在或为空时不访问外部服务，直接返回本地化的“translation service is not configured”错误文本。`F43:6-10`
有 key 时，应用向 Microsoft Translator 的 HTTPS 地址发起 POST；请求头携带订阅 key 和固定区域 `westus`，查询字符串包含 API 版本、源语言和目标语言，请求体是包含 `Text`字段的数组。`F43:10-18`
外部响应状态码为 200 时，应用读取响应 JSON 的第一项 translations 数组中的第一项 text；非 200 状态统一返回“translation service failed”错误文本。`F43:19-21`
源码没有给该 requests 调用设置 timeout、重试或显式网络异常捕获，也没有验证响应数组和字段存在；网络异常、非预期 JSON结构和请求阻塞的具体结果由底层调用和框架异常决定。`F43:14-21`【源码未说明】
Microsoft Translator key、外部网络、服务可用性、区域权限和响应格式都是环境依赖；源码只证明了调用关系与结果映射，不能证明翻译服务当前可用。`F43:6-21`、`F47:21-24`【环境依赖】
## 9. 应用初始化与配置
### 9.1 Flask 扩展与服务对象
`create_app()`从配置类加载配置，并初始化 SQLAlchemy、Migrate、LoginManager、Mail、Moment 和 Babel；应用还根据配置创建 Elasticsearch 客户端、Redis 客户端和 RQ 队列。`F3:31-44`
应用注册 errors、auth、main、cli 和 api 五个蓝图；auth 使用 `/auth`前缀，api 使用 `/api`前缀，errors、main 和 cli 直接注册。`F3:46-60`
Babel 使用请求语言协商函数，根据 `Accept-Language`与配置中的 `LANGUAGES`选择最佳语言；配置中的语言列表是 `['en', 'es']`。`F3:17-18`、`F3:40`、`F47:21-21`
翻译命令由 cli 蓝图提供：`translate init <lang>`初始化语言，`translate update`更新语言目录，`translate compile`编译翻译文件；这些命令通过 `pybabel`执行。`F13:5-40`
### 9.2 配置来源
配置类从 `.env`文件加载环境变量，并以应用目录为基准计算默认路径。`F47:1-6`
`SECRET_KEY`来自环境变量，未设置时使用固定默认字符串；数据库优先使用 `DATABASE_URL`，并将旧式 `postgres://`前缀替换为 `postgresql://`，未设置时回退到应用目录下的 SQLite `app.db`。`F47:8-13`
邮件、翻译、Elasticsearch、Redis 和日志输出均受配置或环境变量影响：`MAIL_SERVER`等变量控制邮件，`MS_TRANSLATOR_KEY`控制翻译，`ELASTICSEARCH_URL`控制搜索，`REDIS_URL`控制队列和任务，`LOG_TO_STDOUT`控制日志输出。`F47:14-24`
管理员邮箱并非从环境变量读取，而是在配置类中固定为 `['your-email@example.com']`；密码重置和导出邮件都使用该列表第一个地址作为发件人。`F47:20-20`、`F10:8-10`、`F22:44-46`
配置设置 `POSTS_PER_PAGE = 25`；首页、Explore、用户主页和消息页使用该配置进行分页，API 用户集合使用自己的默认 10 和最大 100 规则。`F47:21-25`、`F19:41-51`、`F19:57-86`、`F19:205-216`、`F8:16-23`
### 9.3 日志
在非 debug、非 testing 模式下，应用会设置 INFO 级日志；有 `LOG_TO_STDOUT`时使用标准输出，否则创建 `logs/microblog.log`的滚动文件处理器，最大 10240 字节并保留 10 个备份。`F3:61-95`
应用启动时记录“Microblog startup”；异步导出任务捕获异常时记录未处理异常堆栈。`F3:93-95`、`F22:44-55`
源码未给出日志目录的持久卷、权限、轮转后的外部采集或生产日志保存策略。`F3:78-95`【源码未说明：日志文件在具体运行环境中的持久化和采集】
## 10. 容器、Gunicorn、Supervisor 与 Nginx
### 10.1 Docker 运行边界
Dockerfile 使用 `python:slim`基础镜像，复制 requirements 后安装依赖，再额外安装 Gunicorn、PyMySQL 和 cryptography；随后复制应用、迁移、入口脚本和配置文件。`F1:1-10`
容器设置 `FLASK_APP=microblog.py`，构建阶段执行翻译编译，暴露 5000 端口，入口是 `boot.sh`。`F1:11-16`
requirements 中包含 Flask、SQLAlchemy、Flask-Migrate、Flask-Login、Flask-Mail、Elasticsearch、Redis、RQ、requests、PyJWT、langdetect 等依赖；源码还单独安装了 Gunicorn、PyMySQL 和 cryptography。`F1:3-5`、`F62:1-54`
Dockerfile 显式安装了 PyMySQL，但配置类给出的数据库 URL处理主要覆盖 SQLite 和 PostgreSQL URL，给定源码未提供 MySQL URL构造或连接使用路径。`F1:3-5`、`F47:11-13`【源码未说明：额外数据库驱动的实际使用】
### 10.2 Gunicorn 与 Procfile
`boot.sh`成功完成迁移后执行 `gunicorn -b :5000`，并把访问日志和错误日志输出到标准输出；Docker入口因此期望应用监听容器内 5000 端口。`F46:3-12`
Procfile 的 web 进程执行迁移、翻译编译后启动 `gunicorn microblog:app`；Procfile 没有给 Gunicorn 指定绑定地址或 worker 数量。`F2:1-2`
Supervisor 的 web 配置明确使用 4 个 Gunicorn worker，绑定 `localhost:8000`；它与 Docker 入口的 5000 端口是两套不同运行配置。`F50:1-10`
源码没有给出这些运行方式是否互斥、是否在同一环境中同时使用，也没有提供端口映射配置；可静态确认的是 Docker/boot.sh 使用 5000，而 Supervisor/Nginx 配置链使用 8000。`F46:11-12`、`F48:23-29`、`F50:1-3`【源码明确存在的配置差异】
### 10.3 RQ Worker 部署
Supervisor 的任务配置使用一个 `microblog-tasks`程序，命令是虚拟环境中的 `rq worker microblog-tasks`，工作目录为 `/home/ubuntu/microblog`，运行用户为 `ubuntu`，并设置自动启动和自动重启。`F49:1-10`
Procfile 的 worker 定义同样启动 `rq worker microblog-tasks`；给定配置中没有多个任务 worker、并发数或任务优先级设置。`F2:1-2`、`F49:1-10`
RQ worker 是否能够访问同一个 Redis、数据库、应用代码和邮件配置依赖运行环境；源码只提供进程启动命令，不能证明队列实际消费成功。`F3:41-44`、`F2:1-2`、`F49:1-10`【环境依赖】
### 10.4 Nginx 边界
Nginx 配置的 80 端口将请求以 301 重定向到同一 host 的 HTTPS URL；443 端口使用自签名证书和私钥。`F48:1-17`
HTTPS 请求的根路径代理到 `http://localhost:8000`，并转发 Host、真实客户端地址和 X-Forwarded-For 头；因此该配置预期后端 Gunicorn 监听 8000。`F48:23-30`
`/static`路径由 Nginx 直接以 `/home/ubuntu/microblog/app/static`作为 alias 提供，并设置 30 天过期时间；这些静态文件请求不转发给 Flask 应用。`F48:32-37`
Nginx 使用的是自签名证书路径，源码未说明证书是否存在、浏览器是否信任该证书、后端 8000 端口是否已经监听或代理头是否被 Flask 进一步使用。`F48:15-29`【环境依赖】【源码未说明】
## 11. 跨系统端到端交接
### 11.1 API 客户端注册到受保护资源
客户端可以直接向公开的 `POST /api/users`提交用户名、邮箱和密码；服务端完成唯一性检查、写入密码哈希并返回 201 和资源 Location。`F8:45-61`、`F20:134-138`
客户端随后用相同用户名和密码向 `POST /api/tokens`发送 Basic Auth 请求；认证成功后服务端取得或生成 token、提交 User 并返回 token JSON。`F5:11-20`、`F7:6-12`、`F20:259-267`
客户端使用该 token 请求 `GET /api/users/<id>`或集合接口；Token Auth 根据数据库中的 token 和过期时间解析为 User，API 序列化层再从同一数据库读取资料、帖子数和关系统计。`F5:23-29`、`F20:273-279`、`F8:10-43`、`F20:231-247`
token 到期或撤销后，认证函数不再返回用户，API 进入认证错误处理；源码没有提供刷新 token、多个 token、token 列表或 token 设备信息能力。`F7:14-19`、`F20:259-279`【源码未实现：未提供独立刷新和多 token 管理路径】
### 11.2 浏览器身份与 API 身份的边界
浏览器登录通过 `/auth/login`和 Flask-Login 的 `login_user()`建立会话；主站路由使用 `current_user`和`login_required`。`F12:14-30`、`F3:21-28`
API 认证通过 Basic Auth 或数据库 token 完成；API 路由使用 Flask-HTTPAuth 的 `basic_auth.login_required`或`token_auth.login_required`。`F5:7-29`、`F7:6-19`、`F8:10-80`
源码没有把 Flask-Login 会话自动转换为 API token，也没有把 API token 自动建立浏览器会话；二者共享 User 数据，但认证凭证和受保护路由入口不同。`F5:11-29`、`F12:19-29`【源码明确边界】
### 11.3 发帖到搜索的跨系统链路
浏览器提交首页发帖表单后，应用以当前会话用户为作者写入 Post，数据库提交成功后触发 SearchableMixin 的 after-commit 处理，将正文写入 Elasticsearch。`F19:25-39`、`F20:33-51`、`F21:4-10`
登录用户从搜索框提交 GET 请求时，应用将 q、页码和每页数量交给 Elasticsearch；命中 ID再回到 SQL 数据库取得 Post，最终使用与首页相同的帖子模板显示。`F28:32-37`、`F19:165-178`、`F20:19-30`、`F23:1-30`
如果 Elasticsearch 未配置，第一段数据库写入仍有源码路径，但第二段查询返回空结果；如果外部索引写入失败，源码没有提供面向用户的补偿或回滚展示。`F21:4-23`、`F20:33-51`【环境依赖】【源码未说明】
### 11.4 私信到通知轮询的跨系统链路
浏览器从他人用户主页打开私信页面，应用把 URL 中的 recipient username 映射到 User，把当前会话用户映射为发送者，写入 Message。`F41:34-35`、`F19:181-188`
应用随后按收件人的消息时间计算未读数，删除该收件人同名旧通知并写入新的 `unread_message_count`通知；数据库事务提交后，浏览器通过每 10 秒轮询的 `/notifications`读取该状态。`F19:187-192`、`F20:195-207`、`F28:157-175`
通知接口只返回当前会话用户的通知；`since`游标来自浏览器页面脚本，页面刷新时重新从 0 开始。`F19:230-241`、`F28:159-175`
收件人访问 `/messages`时，应用将当前时间写入 User 的 `last_message_read_time`并把同名通知重置为 0，再读取接收消息；这条读取路径没有逐条更新 Message 的已读字段。`F19:199-216`、`F20:195-200`
### 11.5 导出到 Redis、worker 和 SMTP
当前用户在个人主页触发导出后，Web 进程以当前用户 ID入队 `app.tasks.export_posts`，创建未完成 Task，并立即重定向回用户主页。`F19:219-227`、`F20:209-215`
RQ worker 取得 job 后按用户 ID重新读取 User 和其帖子，逐条生成 JSON，向 Redis job metadata 和数据库 Notification 写进度，完成后使用 Flask-Mail 同步发送包含 `posts.json`的邮件。`F22:15-51`
浏览器不会直接下载导出文件；页面可见的结果是任务描述和进度，最终交付渠道是用户邮箱。源码未提供文件下载 URL、文件持久化、导出历史或邮件失败后的可重试页面。`F28:67-77`、`F22:28-55`【源码未说明】
### 11.6 密码重置到 SMTP
匿名用户提交邮箱后，应用根据 `User.email`查找用户；命中时生成由 `SECRET_KEY`和 HS256签名、默认 600 秒有效的 JWT，并调用普通异步邮件发送函数。`F12:55-69`、`F20:181-193`、`F14:12-24`
用户打开邮件中的外部 token URL后，应用验证 JWT并重新从数据库读取 User；令牌有效时提交新密码哈希，失效时直接返回首页。`F33:6-13`、`F12:72-85`、`F20:181-193`
这条链路的 HTTP 请求、JWT 验证和数据库更新由源码明确提供；邮件线程执行、SMTP 连接和实际收件属于环境依赖，源码未证明邮件已经送达。`F14:7-24`、`F47:14-20`【环境依赖】
## 12. 已实现、源码未知与环境依赖
### 12.1 源码明确已实现
已实现 `/api/tokens`的 Basic Auth 换 token、`DELETE /api/tokens`撤销 token、token 认证用户资源查询、用户集合分页、followers/following 集合查询、公开创建用户和同用户 PUT 更新。`F7:6-19`、`F8:10-80`
已实现 token 复用、默认 3600 秒有效期、过期判断、撤销过期、用户 API 字段序列化、集合分页元数据和资源链接。`F20:231-279`、`F20:63-85`
已实现 User、Post、followers、Message、Notification 和 Task 的 SQLAlchemy 模型、外键、唯一索引、普通索引、默认值和关联方向，并提供相应 Alembic 迁移。`F20:88-356`、`F53:19-32`、`F54:19-32`、`F55:19-42`、`F56:19-32`、`F57:19-33`、`F58:19-38`、`F59:19-52`、`F60:19-41`、`F61:19-45`
已实现 Post 提交后的 Elasticsearch 索引同步、搜索 ID 回取、未配置搜索服务时的空结果退化、密码重置邮件、导出任务邮件、Microsoft Translator 调用、Redis/RQ 任务入队和进度通知。`F20:19-60`、`F21:1-28`、`F12:61-69`、`F14:1-25`、`F22:1-55`、`F43:1-21`
已实现应用蓝图注册、配置加载、数据库迁移入口、翻译编译命令、Docker 启动脚本、Procfile、Supervisor 进程定义和 Nginx HTTPS 代理配置。`F3:31-60`、`F13:1-40`、`F1:1-16`、`F2:1-2`、`F46:1-12`、`F48:1-37`、`F49:1-10`、`F50:1-10`
### 12.2 源码明确存在的差异和限制
Docker/boot.sh 预期应用监听 5000 端口，而 Supervisor 和 Nginx 代理链预期 Gunicorn 监听 `localhost:8000`；给定源码没有统一端口配置或映射说明。`F46:11-12`、`F48:23-29`、`F50:1-3`
Procfile 的 web 进程启动命令会执行数据库迁移和翻译编译，Docker 的 boot.sh只执行数据库迁移后启动 Gunicorn；不同运行方式的初始化步骤并不完全相同。`F2:1-2`、`F46:3-12`【源码明确存在的运行配置差异】
API 默认 User 序列化函数支持 `include_email=True`，但给定用户 API 路由没有使用该参数，因此 API 响应默认不返回邮箱；邮箱仍可由公开创建和 PUT 输入路径参与数据库处理。`F20:231-258`、`F8:45-80`
API PUT 可以修改用户名、邮箱和简介，但 `from_dict(new_user=False)`不会修改密码；给定 API 没有独立的密码修改接口。`F8:64-80`、`F20:252-258`【源码未实现：API 密码修改】
搜索索引同步位于数据库 commit 之后；源码没有搜索索引失败补偿、事务联动或自动重建机制，尽管 `SearchableMixin.reindex()`提供了手动式类方法，但给定材料中没有对应 CLI 或 Web 入口。`F20:33-60`【源码明确存在的入口缺口】
导出任务异常时会被设置为 100%并标记完成，Task 模型没有失败字段；用户可能只能通过日志或邮件结果间接区分成功与异常，源码没有独立失败反馈路径。`F20:338-355`、`F22:44-55`
### 12.3 源码未说明
源码未说明 API 的版本控制、限流、分页参数的负数或零值规范、排序参数、字段过滤、批量用户操作、API CORS、客户端缓存和幂等策略。给定 API 路由只显式处理了认证、基本字段、唯一性和分页上限。`F7:6-19`、`F8:10-80`、`F20:63-85`
源码未说明缺失或非 JSON 请求体、请求 JSON 为 `None`、字段类型错误、过长字段、空字符串字段和数据库约束异常在 API 中的统一业务反馈；现有代码直接访问 `request.get_json()`和字段键。`F8:45-80`【源码未说明】
源码未说明 token 的客户端存储、传输要求、刷新流程、设备撤销、并发 token、泄露后的主动吊销机制和审计日志；模型只有一个 token 和一个过期时间字段。`F20:98-111`、`F20:259-279`
源码未说明数据库迁移在当前环境中的执行状态、数据库备份、迁移失败后的数据恢复、连接池配置、事务隔离级别和并发冲突策略。`F52:50-82`、`F46:3-10`、`F20:88-356`
源码未说明 Elasticsearch 索引的创建、mapping、分词器、生命周期、数据重建、删除失败处理、索引与数据库的一致性修复以及搜索服务不可用时的用户提示。`F20:33-60`、`F21:1-28`
源码未说明 Redis 的连接认证、连接失败重试、RQ job 保留期限、失败重试策略、任务清理、worker 并发和任务状态与 Redis 状态不一致时的修复。`F3:41-44`、`F20:209-224`、`F22:15-55`
源码未说明 SMTP 连接超时、重试、退信、邮件队列、邮件发送失败的持久记录、管理员通知实际发送和用户侧失败提示。`F14:7-24`、`F47:14-20`、`F22:44-55`
源码未说明 Nginx 自签名证书的部署、HTTPS 终止后的安全配置、Gunicorn 端口映射、静态文件目录是否存在、反向代理下的 scheme/host 处理和多进程 session 行为。`F48:1-37`、`F50:1-3`、`F3:21-28`
### 12.4 环境依赖
API、Web 页面和数据库模型依赖 Flask 应用能够加载配置、连接数据库并完成所需迁移；默认可以使用 SQLite，但生产数据库实际类型和连接可用性取决于 `DATABASE_URL`及运行环境。`F47:8-13`、`F52:20-23`、`F46:3-10`【环境依赖】
搜索依赖 `ELASTICSEARCH_URL`和可用 Elasticsearch 服务；未配置时搜索静默返回空结果，已配置但服务不可用时的具体异常表现没有由源码保证。`F3:41-43`、`F21:1-28`【环境依赖】
翻译依赖 `MS_TRANSLATOR_KEY`、外部网络和 Microsoft Translator；没有 key 时有明确本地错误文本，有 key 也不能静态证明外部请求成功。`F43:6-21`、`F47:21-24`【环境依赖】
异步导出依赖 Redis、RQ 队列和正在运行的 `microblog-tasks` worker；Web 进程入队成功不等于任务已执行或邮件已发送。`F3:41-44`、`F20:209-215`、`F2:1-2`、`F49:1-10`【环境依赖】
密码重置和导出邮件依赖 Flask-Mail配置、SMTP服务器、外部网络和收件服务；重置邮件默认由后台线程发送，导出邮件由 worker同步发送，源码未证明任一邮件实际送达。`F12:61-69`、`F14:12-24`、`F22:44-51`、`F47:14-20`【环境依赖】
Gravatar 头像依赖浏览器访问外部 Gravatar 地址；Nginx HTTPS、证书、静态文件直接服务和 Gunicorn 代理依赖部署文件所描述的路径、端口和文件实际存在。`F20:140-142`、`F48:15-37`、`F50:1-3`【环境依赖】
## 13. 跨批交接与新增需求前的系统边界
账户批次提供的浏览器主体是 Flask-Login 的 `current_user`，该主体贯穿首页发帖、关注关系、私信发送者、导出任务所属者和通知读取者；API 批次使用相同 User 数据，但通过 Basic Auth 和 token 取得主体。`F12:19-29`、`F19:25-38`、`F19:181-227`、`F5:11-29`
帖子批次提供的首页范围依赖 followers 关联表；账户批次中的关注或取消关注不会复制帖子，但会改变下一次 `following_posts()`查询的结果。`F19:114-150`、`F20:144-179`
帖子批次中的搜索不是数据库原生搜索，而是依赖本批所述的 Elasticsearch 索引写入和 ID 回取；因此发帖路径、commit 后事件监听、搜索服务配置和数据库对象读取共同决定搜索结果。`F19:29-39`、`F20:19-60`、`F21:1-28`
帖子批次中的导出不是同步页面下载，而是依赖本批所述的 RQ、Redis、Task 状态、Notification 轮询和 SMTP 邮件交付；页面可见进度不代表导出邮件已发送或已送达。`F19:219-227`、`F20:209-224`、`F22:15-55`、`F28:157-177`
产品当前可静态确认的主要用户旅程是：浏览器注册或登录建立会话；会话用户在首页发帖并按关注关系阅读；帖子提交后可选地进入 Elasticsearch；用户可通过 API 另行获取 token 并访问用户资源；私信和导出分别通过数据库通知轮询及 Redis/RQ/邮件完成跨系统交接。`F12:14-85`、`F19:25-241`、`F5:1-29`、`F7:1-19`、`F20:19-60`、`F22:1-55`
源码能够证明这些调用、字段映射、状态写入和页面分支存在，但不能证明数据库、Elasticsearch、Redis、RQ、SMTP、Microsoft Translator、Gravatar、Nginx 证书或实际部署进程在当前环境中已经运行或成功完成。`F3:31-44`、`F21:1-28`、`F22:1-55`、`F43:1-21`、`F47:1-25`、`F48:1-37`【环境依赖】
在 `/auth/logout`上源码未声明 HTTP 方法，因此 Flask 默认接受 GET；导航栏也以普通链接触发退出。`F12:33-36`、`F28:59-61`
注册表单的 `DataRequired`、`Email`和 `EqualTo`只表达非空、邮箱格式和两次密码一致；源码未声明密码长度、复杂度或用户名格式限制。`F11:17-24`
Web 表单由 `FlaskForm`提供隐藏字段，关注、取消关注和普通 POST 表单因此经过 Flask-WTF 的表单校验；搜索表单则显式关闭 CSRF。`F18:11-15`、`F18:39-47`、`F29:47-69`
`/translate`直接访问 JSON 中的 `text`、`source_language`和 `dest_language`键；源码未对缺键、非 JSON 请求或语言代码做业务校验。`F19:156-162`
翻译请求虽然由登录用户发起，但浏览器脚本使用固定路径 `/translate`；源码未提供独立的翻译结果存储、权限对象或历史记录。`F19:156-162`、`F28:98-111`
发送私信时，收件人由 URL 中的用户名解析，发送者由 `current_user`决定；源码未限制收件人必须是已关注用户，也未阻止用户向自己发送私信。`F19:181-192`、`F41:34-35`
`/messages`访问时先更新用户级 `last_message_read_time`并重置通知，再查询消息；因此这次访问会把此前所有较早消息一并越过已读边界，而不是只标记当前分页中的消息。`F19:199-216`、`F20:195-200`
导出任务的进度计算使用 `100 * i // total_posts`，但仅在循环处理帖子时计算；零帖子时循环不执行，因此不会触发除零，随后仍会发送空的 `posts`数组附件。`F22:33-51`
`Task.get_progress()`在 Redis/RQ job不存在或查询抛出指定异常时返回 100；这会让页面显示 100%，但不等同于源码确认任务成功。`F20:347-355`
`Notification.add_notification()`删除同名通知后再插入新记录；因此轮询游标基于浮点时间戳，只能读取当前仍保留且时间戳大于 `since`的通知，不能保证获得所有中间进度。`F20:202-207`、`F19:230-241`
API 公开创建用户路由直接使用 `request.get_json()`并访问字段键；源码未对空请求体、非 JSON请求、字段类型错误或数据库异常建立专门响应分支。`F8:45-60`
API 用户序列化中的 `last_seen.replace(...)`假定该字段非空；模型字段本身允许为空，源码未为历史数据缺少 `last_seen`的状态提供专门处理。`F20:106-108`、`F20:231-236`
token 校验对过期时间使用严格的 `<`，因此过期时间恰好等于当前时间时不会由该条件判定为过期；源码未另设等于边界的处理。`F20:273-279`
`get_token()`复用已有 token 时调用其 `token_expiration.replace(...)`；若数据库出现 token 存在但过期时间为空的异常组合，源码未提供专门回退。`F20:259-267`
API 更新接口只允许 token 对应用户修改自己的资源，但仍可修改用户名、邮箱和简介；没有 API 路由用于修改密码、关注关系、帖子、消息或任务。`F8:64-80`、`F20:252-258`
`SearchableMixin.after_commit()`在数据库提交完成后调用 Elasticsearch；外部索引失败时，源码没有把已经提交的数据库事务回滚，也没有在该路径提供重试或补偿。`F20:33-51`
`SearchableMixin.reindex()`虽然定义了遍历数据库对象并重新写索引的方法，但给定代码没有注册对应 CLI、Web 或启动入口，因此不能据此认定存在可用的重建操作。`F20:53-60`、`F13:8-40`
Dockerfile构建阶段执行翻译编译，Procfile web启动时再次编译，而 `boot.sh`只执行数据库升级；三种运行路径的初始化动作并不完全一致。`F1:12-16`、`F2:1-2`、`F46:3-12`
配置默认数据库为应用目录下的 SQLite `app.db`；若存在 `DATABASE_URL`则使用其值并仅替换 `postgres://`前缀，源码未提供 MySQL URL构造逻辑。`F47:8-13`
`REDIS_URL`未设置时默认值为 `redis://`；这只是客户端连接地址的配置默认值，不能证明 Redis 服务可连接或 RQ job 能被消费。`F3:41-44`、`F47:23-24`
`LOG_TO_STDOUT`只按环境变量是否为真值选择标准输出，否则创建 `logs/microblog.log`；源码未说明日志目录在容器或多进程部署中的持久化。`F3:78-95`
语言选择由请求的 `Accept-Language`与 `LANGUAGES=['en','es']`协商；给定快照只提供西班牙语翻译源文件，编译产物和实际当前 locale 未由源码材料证明。`F3:17-18`、`F47:21-21`、`F44:1-20`
`/api/users/<id>/followers`与 `/api/users/<id>/following`只读取关系集合并分页，不提供关注或取消关注的 API 写入接口；页面关注操作也不会通过 API 路由执行。`F8:25-43`、`F19:114-150`
页面 404/500 的 JSON选择依据是 `Accept`中 `application/json`与 `text/html`的质量比较；API 蓝图另有 HTTPException 处理器，不能据此推断所有 Web 异常都会统一走同一响应路径。`F16:7-21`、`F6:17-18`
Nginx 的 `/static`由文件系统 alias直接提供，而其他请求代理到 localhost:8000；应用本身的 Docker/boot.sh入口使用5000，实际能否连通取决于采用哪套部署配置及端口映射。`F48:23-37`、`F46:11-12`、`F50:1-3`
