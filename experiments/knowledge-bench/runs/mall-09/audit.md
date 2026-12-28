# 产品行为的得分来自哪里

[主要结果](README.md) · [八维对照](tables.md) · [75 项单方得分](differences.csv) · [逐票定位](facts.csv)

## 哪些变化会影响结论

正式结果继续使用上轮的逐事实评审。以下核查用于解释差异，未改票、重生成、补入知识或调整检索。比较的是两篇原稿能支持多少题内业务事实，不能据此估算所有陈述的准确率。每个题内事实的权重为 1 除以本题事实个数，再除以范围内题数。

134 道产品行为题中，新版有 44 项单方命中，通用 Agent 有 31 项。按题合计，28 道提高，18 道下降，88 道持平。新版多完整回答 25 道，也丢了 12 道此前可完整回答的问题。两轮初评各自都给新版更高的产品行为总分，但在字段、旅程两维两次初评的相对名次会交换。

| 计入的差异 | 新版减通用，百分点 |
| --- | ---: |
| 原始正式结果 | +4.28 |
| 仅抵消下表抽样中的必填、分页两项 | +3.80 |
| 再抵消同题密码必填、广告类型同义 | +3.06 |
| 单边压力测试，抵消新版 12 项有疑问的单方优势 | +1.53 |
| 两边同看，抵消新版 12 项和通用 5 项 | +2.45 |
| 原始票去掉能力与入口，余 114 题 | +2.28 |
| 原始票再去掉适用条件与数据来源，余 97 题 | +0.19 |

“抵消”只将单项分差置零，保留原题权重和分母。逐项核对双方的单方得分所用引文后，将限定不明、对象或时点不符、对方可能使用等义业务表述的案例列在差异表末列。12 和 5 是事后挑出的可疑项，包含刻意从严的判读，不能解释为已证实的误判率、误差上限或置信区间。例如 [F309 135–137](https://github.com/macrozheng/mall/blob/dcaa93b3150352e5044708d7211b5bed0af4509f/mall-search/src/main/java/com/macro/mall/search/service/impl/EsProductServiceImpl.java#L135-L137) 将按商品 ID 倒序定义为新品排序，[F447 263–265](https://github.com/macrozheng/mall-admin-web/blob/81fc17e5a19f452bd854b106a9d59fa1ed5c7eac/src/views/pms/product/index.vue#L263-L265) 将批量移入回收站落实为更改删除状态。这两处新稿的产品表述可能被低估。抵消得分差时不补任何原稿之外的事实。

## 预先确定的双向抽核

[抽样约定](sample-plan.json)在原稿判分完成前写入，样本在出分后按约定生成。每个维度、每个方向在单方命中事实内取 SHA256 最小的一个，序号从 1 开始。[14 项原始样本](sample.json)保留核对位置及摘要。接口与系统协作在本套题中不属于产品行为。样本为有差异项的定向核对，不能外推到未抽到的材料。下表的行号指匿名原稿，F 号指固定版本的源码。对照的是支持票实际引用的句子和独立参照来源。

| 仅得分方 | 题号与序号 | 原稿行 | 核查结果 |
| --- | --- | ---: | --- |
| 新版 | Q1B07.1 | 55 | 电脑网站支付入口明确，与 [F219 37–41](https://github.com/macrozheng/mall/blob/dcaa93b3150352e5044708d7211b5bed0af4509f/mall-portal/src/main/java/com/macro/mall/portal/controller/AlipayController.java#L37-L41) 一致。 |
| 通用 | Q1B09.3 | 67 | 底部包含购物车，有 [F507 297–300](https://github.com/macrozheng/mall-app-web/blob/b1eb3cde1d74fbf62e72195bafd9322c8149f4c8/src/pages.json#L297-L300) 支持。 |
| 新版 | Q2B07.1 | 158 | [F275 141–145](https://github.com/macrozheng/mall/blob/dcaa93b3150352e5044708d7211b5bed0af4509f/mall-portal/src/main/java/com/macro/mall/portal/service/impl/HomeServiceImpl.java#L141-L145) 有类型 1 限制。通用第 77 行写 APP，[F9 2027](https://github.com/macrozheng/mall/blob/dcaa93b3150352e5044708d7211b5bed0af4509f/document/sql/mall.sql#L2027) 说明两者等义，独占收益存疑。 |
| 通用 | Q2D07.1 | 94 | 按同一商品归组计算促销，见 [F282 29–36](https://github.com/macrozheng/mall/blob/dcaa93b3150352e5044708d7211b5bed0af4509f/mall-portal/src/main/java/com/macro/mall/portal/service/impl/OmsPromotionServiceImpl.java#L29-L36)。 |
| 新版 | Q3B10.5 | 75 | 明写详细地址，见 [F9 2840–2843](https://github.com/macrozheng/mall/blob/dcaa93b3150352e5044708d7211b5bed0af4509f/document/sql/mall.sql#L2840-L2843)。“地区”未分解为另三项省、市、区。 |
| 通用 | Q3B02.3 | 48 | 明列退货状态已完成，见 [F9 760](https://github.com/macrozheng/mall/blob/dcaa93b3150352e5044708d7211b5bed0af4509f/document/sql/mall.sql#L760)。 |
| 新版 | Q4B01.1 | 83 | [F96 15–21](https://github.com/macrozheng/mall/blob/dcaa93b3150352e5044708d7211b5bed0af4509f/mall-admin/src/main/java/com/macro/mall/dto/UmsAdminLoginParam.java#L15-L21) 要求用户名和密码均非空。新稿只说提交两者，未直接说明必填。 |
| 通用 | Q4B06.3 | 50 | 发货后自动确认时长明确，见 [F9 839](https://github.com/macrozheng/mall/blob/dcaa93b3150352e5044708d7211b5bed0af4509f/document/sql/mall.sql#L839)。 |
| 新版 | Q5B02.1 | 169 | [F22 27–35](https://github.com/macrozheng/mall/blob/dcaa93b3150352e5044708d7211b5bed0af4509f/mall-admin/src/main/java/com/macro/mall/controller/OmsOrderController.java#L27-L35) 有分页。新稿仅列筛选条件和未删除范围，不能证明分页。 |
| 通用 | Q5D06.2 | 86 | 主图和画册进入同一轮播，见 [F524 429–435](https://github.com/macrozheng/mall-app-web/blob/b1eb3cde1d74fbf62e72195bafd9322c8149f4c8/src/pages/product/product.vue#L429-L435)。 |
| 新版 | Q6D09.1 | 191 | 角色菜单替换，见 [F161 89–98](https://github.com/macrozheng/mall/blob/dcaa93b3150352e5044708d7211b5bed0af4509f/mall-admin/src/main/java/com/macro/mall/service/impl/UmsRoleServiceImpl.java#L89-L98)。 |
| 通用 | Q6D07.3 | 98 | 未匹配的订单项优惠为零，见 [F281 679–700](https://github.com/macrozheng/mall/blob/dcaa93b3150352e5044708d7211b5bed0af4509f/mall-portal/src/main/java/com/macro/mall/portal/service/impl/OmsPortalOrderServiceImpl.java#L679-L700)。 |
| 新版 | Q8D03.3 | 20 | 点击二级分类关闭面板，见 [F522 85–93](https://github.com/macrozheng/mall-app-web/blob/b1eb3cde1d74fbf62e72195bafd9322c8149f4c8/src/pages/product/list.vue#L85-L93)、[F522 280–294](https://github.com/macrozheng/mall-app-web/blob/b1eb3cde1d74fbf62e72195bafd9322c8149f4c8/src/pages/product/list.vue#L280-L294)。 |
| 通用 | Q8D10.6 | 80 | 不足一页标记无更多，见 [F522 180–186](https://github.com/macrozheng/mall-app-web/blob/b1eb3cde1d74fbf62e72195bafd9322c8149f4c8/src/pages/product/list.vue#L180-L186)。 |

字段规则领先通用仅 2.00 个百分点。若只撤去 Q4B01 两个必填得分，字段变为 69.33%，落后通用 3.00 个百分点。这一维的微弱优势对措辞很敏感。

## 两边同时得分也有风险

Q4D09 两边都得到 4/4，上版为 0/4。[F281 518–526](https://github.com/macrozheng/mall/blob/dcaa93b3150352e5044708d7211b5bed0af4509f/mall-portal/src/main/java/com/macro/mall/portal/service/impl/OmsPortalOrderServiceImpl.java#L518-L526) 写明订单项实付金额取商品价格，依次扣除该项的促销、券和积分抵扣。新版第 45–47、50 行提到价格、抵扣和确认单总额。通用第 94、98、99、102、148 行提到促销、分摊、下单和快照。这些引文都没有明确给出完整的订单项计算式，整单的应付关系也不能代替订单项关系。两边同分不会影响两者之间的差距，却可能高估绝对深度和相对上版的增益。该例是在核查对上版的新增得分时发现，未计入前面的 75 项或定向样本。

## 旅程具体退在哪里

相对上版，新稿在旅程维度新增 7 项、失去 12 项。原稿中两个相邻步骤各有描述，并不能证明用户如何从第一步进入第二步。

| 题号 | 新增 | 失去 |
| --- | --- | --- |
| Q8B01 | — | 后台提交前校验表单 |
| Q8B07、Q8D06 | — | 下单后的询问、携订单号去支付、暂不付到待付款列表。暂不付在两题各计一项 |
| Q8B09 | 登录后记录浏览、打开领券区域查券 | — |
| Q8D01 | — | 按手机号获取验证码、页面显示验证码、启动 60 秒倒计时 |
| Q8D03 | 选二级分类关闭面板 | 进入列表时加载分类树 |
| Q8D04 | 品牌详情、分页加载品牌商品 | 初始化关注状态 |
| Q8D07 | 结果页查交易、按成功交易显示成功 | — |
| Q8D10 | — | 翻页追加、短页无更多 |

还检查了 60 道重点题中未获支持的 56 项。将匿名原稿各行的源码定位合并，同每项所属题的全部参照区间比对。若任意同文件区间相交就记“区间相交”，其次记“仅同文件”。一道题可能有多个事实，区间也可能支持另一项。这只衡量线索位置，不能推断模型读到了哪一行、原稿已经包含或支持哪项事实。

| 新版未命中项 | 数量 | 未引同文件 | 仅同文件 | 区间相交 |
| --- | ---: | ---: | ---: | ---: |
| 字段与规则 | 14 | 5 | 6 | 3 |
| 行为与反馈 | 13 | 9 | 0 | 4 |
| 端到端旅程 | 29 | 0 | 7 | 22 |
| 其中上版有、新版失去的旅程 | 12 | 0 | 3 | 9 |

- 下单确认的原稿定位到 [F518 252–266](https://github.com/macrozheng/mall-app-web/blob/b1eb3cde1d74fbf62e72195bafd9322c8149f4c8/src/pages/order/createOrder.vue#L252-L266)，到拿到订单 ID 结束。紧随其后的 [F518 267–282](https://github.com/macrozheng/mall-app-web/blob/b1eb3cde1d74fbf62e72195bafd9322c8149f4c8/src/pages/order/createOrder.vue#L267-L282) 才是用户可以选择支付或取消以及两条跳转分支。原稿第 52 行从支付页开始，遗漏两者之间的操作。
- 注册流程给了账号校验、有效期和凭证，原稿对注册页面只引用 F527 第 7–14 行。真正取码、显示和倒计时在 [F527 124–135](https://github.com/macrozheng/mall-app-web/blob/b1eb3cde1d74fbf62e72195bafd9322c8149f4c8/src/pages/public/register.vue#L124-L135)。
- 商品列表写出排序切换。引文到 [F522 167–177](https://github.com/macrozheng/mall-app-web/blob/b1eb3cde1d74fbf62e72195bafd9322c8149f4c8/src/pages/product/list.vue#L167-L177) 发出请求，未写 [F522 178–203](https://github.com/macrozheng/mall-app-web/blob/b1eb3cde1d74fbf62e72195bafd9322c8149f4c8/src/pages/product/list.vue#L178-L203) 对返回结果的追加和结束条件。
- 商品属性已引用包含 [F86 23–25](https://github.com/macrozheng/mall/blob/dcaa93b3150352e5044708d7211b5bed0af4509f/mall-admin/src/main/java/com/macro/mall/dto/PmsProductAttributeParam.java#L23-L25) 的区间，原稿第 127 行只列了选择类型这个字段名，丢了唯一、单选、多选三个值。

下一步可在相同总预算内优先核实“提交后发生什么、用户有何选择、每个选择去了哪里、在哪里看到结果”，再核实字段值域和用户可见的提示。此轮没有据此二次生成。再次只扩大文件清单很难解决前述三处旅程缺口。
