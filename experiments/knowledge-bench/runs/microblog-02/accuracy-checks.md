# 为什么不能用接近满分的抽样结果排名

[实测表](README.md) · [抽查原文和判读](accuracy.csv) · [计分原文](reviewed/) · [逐条票据](assessment/accuracy.json)

## 读数

四组各自的原文中共抽取 255 条。初评者有 247 条一致判为整条正确，另 8 条各有一票认为不够准确。没有一条两票都判为非全对。独立裁决又把其中 7 条判为整条正确。这使得正式结果收敛到 254/255。

| 方法 | 两票都判全对 | 至少一票全对 | 裁决后的全对数 |
| --- | ---: | ---: | ---: |
| A 通用 | 62/64 | 64/64 | 64/64 |
| B reverse | 62/64 | 64/64 | 63/64 |
| C CodeWiki | 62/64 | 64/64 | 64/64 |
| D 本项目 | 61/63 | 63/63 | 63/63 |

将全对和非全对做二分类，初评同意率为 247/255（96.9%）。两边的全对边际分别是 250/255 和 252/255，按边际分布计算的期望同意率也约为 96.9%，Cohen κ 约为 −0.015。类别极不均衡，不能拿同意率证明评委善于识别错误。按维度每次抽 8 条漏掉一个错误，就能改变该维 12.5 个百分点。还可能存在两位评委都没发现的错误。

## 全部 8 条分歧的回源检查

这里的行号沿用去空行后的计分正文。三票顺序为首评 1、首评 2、独立裁决。下列观察在知晓分数后按全部分歧检查，由模型对照同一提交复核，没有人工签署，不改票，也不将分歧子集外推为整批错误率。

| 编号 | 三票 | 这条原文能否原样交给读者 |
| --- | --- | --- |
| A 66 | X C C | 把多项未知合在一起，邮件是否实际送达确属运行问题。但[资料保存](https://github.com/miguelgrinberg/microblog/blob/a975ef64864354867c88e0ed3a17ba7d17dca752/app/main/routes.py#L97-L110)会改用户名，[用户页](https://github.com/miguelgrinberg/microblog/blob/a975ef64864354867c88e0ed3a17ba7d17dca752/app/main/routes.py#L71-L75)按当前用户名查找，没有对旧名的别名跳转。旧名未再分配时，旧地址会查不到。应把可推知的条件与部署未知拆开 |
| A 190 | X C C | 迁移文件头的注释和执行依赖存在差异。[消息迁移](https://github.com/miguelgrinberg/microblog/blob/a975ef64864354867c88e0ed3a17ba7d17dca752/migrations/versions/d049de007ccf_private_messages.py#L1-L16)的注释提到令牌，实际 `down_revision` 指向帖子语言。[令牌迁移](https://github.com/miguelgrinberg/microblog/blob/a975ef64864354867c88e0ed3a17ba7d17dca752/migrations/versions/834b1a697901_user_tokens.py#L1-L16)实际依赖任务表。原文所述顺序有依据，表名字面写了 users、posts，[实际表](https://github.com/miguelgrinberg/microblog/blob/a975ef64864354867c88e0ed3a17ba7d17dca752/migrations/versions/e517276bb1c2_users_table.py#L19-L30)为 user。这类迁移细节对使用者的价值有限 |
| B 133 | U C C | 表格中的“关注 · R · - · C”需要 123 行表头才能判读。结合表头是读用户并创建关注关系，[代码](https://github.com/miguelgrinberg/microblog/blob/a975ef64864354867c88e0ed3a17ba7d17dca752/app/models.py#L144-L154)会先查是否关注。脱离上下文很容易把矩阵行判成无法验证。下次应确定性带上表头与图例 |
| B 278 | C P P | [消息模板](https://github.com/miguelgrinberg/microblog/blob/a975ef64864354867c88e0ed3a17ba7d17dca752/app/templates/messages.html#L5-L19)复用[帖子组件](https://github.com/miguelgrinberg/microblog/blob/a975ef64864354867c88e0ed3a17ba7d17dca752/app/templates/_post.html#L17-L27)，[消息](https://github.com/miguelgrinberg/microblog/blob/a975ef64864354867c88e0ed3a17ba7d17dca752/app/models.py#L303-L318)没有 language。实际分页链接也确实没有绑定路由地址。作者写的是“存在渲染异常风险”，不能从这一处直接断言发生异常。判 P 与 C 的差别反映了如何给保留措辞计分 |
| C 3 | C P C | 功能清单和[蓝图注册](https://github.com/miguelgrinberg/microblog/blob/a975ef64864354867c88e0ed3a17ba7d17dca752/app/__init__.py#L31-L59)有据。“公开探索”若指公开帖子可以理解，若指访客入口就会误导，因为[探索页](https://github.com/miguelgrinberg/microblog/blob/a975ef64864354867c88e0ed3a17ba7d17dca752/app/main/routes.py#L54-L61)要求登录。读者应能区分内容范围与角色准入 |
| C 170 | C X C | 原文称“源码未提供索引创建或重建流程”。[SearchableMixin.reindex](https://github.com/miguelgrinberg/microblog/blob/a975ef64864354867c88e0ed3a17ba7d17dca752/app/models.py#L53-L56)明确遍历对象并加入索引。裁决把命题改读成未给出部署流程，遗漏反证。至少“未提供重建流程”这部分不足以原样采信。这是一例可定位的全对误判 |
| D 95 | P C C | [消息对象](https://github.com/miguelgrinberg/microblog/blob/a975ef64864354867c88e0ed3a17ba7d17dca752/app/models.py#L303-L318)未保存单条已读标识。[未读数](https://github.com/miguelgrinberg/microblog/blob/a975ef64864354867c88e0ed3a17ba7d17dca752/app/models.py#L195-L200)由用户上次读取时间推导。将“已读”当作派生状态时需标明依据。单条消息被用户看到与时间水位前移是两件事 |
| D 118 | P C C | [进入收件箱](https://github.com/miguelgrinberg/microblog/blob/a975ef64864354867c88e0ed3a17ba7d17dca752/app/main/routes.py#L199-L216)先改时间、置零、提交，再分页查询和渲染。即使本页没有某一条较早的消息，它也可能不再计入未读。页面清零有依据，此条只有一步，也没有证明翻页或每条送达。不能把它算成已验证的完整收发旅程 |

## 下一轮怎么改

1. 先独立拆出带限定条件的可判定事实，保留表头、显式前后引用、否定范围和不确定措辞。把每条的数个子断言单独核实，再计算整条是否全对。
2. 预留一组源自其他产品、人工确认的正反例，只用于校准评委识别错误的能力，绝不混入参赛交付和正式准确率。覆盖否定、角色、时序、边界、状态归属和受理与完成。
3. 对全部分歧和分层随机抽取的一致票进行异模型或人工复核。先登记抽样、裁决及不确定项计分规则，再接触各组输出。提高每维样本量并增加独立产品重复。


## 补充检查　单项复核对长记录是否公平

这 255 条另用独立会话，在每条的固定种子落字附近核实一个主张。A、B、C、D 的判全对数分别为 64/64、63/64、62/64、62/63。四条未判全对的样本如下。单轮结果不改变整条成绩。

| 原文 | 整条 → 单项 | 复核要点 |
| --- | --- | --- |
| B 278 | P → P | 明确说出[消息模板的链接](https://github.com/miguelgrinberg/microblog/blob/a975ef64864354867c88e0ed3a17ba7d17dca752/app/templates/messages.html#L8-L19)没有绑定。落字在链接部分，但评委摘录的是“实现状态为 partial”。评估实现完备性和评估作者陈述是否准确可能混在一起 |
| C 183 | C → X | “以当前时间写入正文”容易误读为正文内容就是当前时间。[正文取自表单](https://github.com/miguelgrinberg/microblog/blob/a975ef64864354867c88e0ed3a17ba7d17dca752/app/main/routes.py#L185-L189)，[当前时间是独立时间字段的默认值](https://github.com/miguelgrinberg/microblog/blob/a975ef64864354867c88e0ed3a17ba7d17dca752/app/models.py#L303-L311)。前两位整条评委都认为完全正确，单项评委抓住了有歧义的短语 |
| C 260 | C → P | 作者把各自代码的提交边界合并成一个陈述。[增加通知和启动任务](https://github.com/miguelgrinberg/microblog/blob/a975ef64864354867c88e0ed3a17ba7d17dca752/app/models.py#L202-L215)可先加入会话，再由[调用者提交](https://github.com/miguelgrinberg/microblog/blob/a975ef64864354867c88e0ed3a17ba7d17dca752/app/main/routes.py#L185-L193)。不能概括成所有模型方法自行提交 |
| D 83 | C → P | “查看当前用户收到的消息并按时间分页”。[处理器](https://github.com/miguelgrinberg/microblog/blob/a975ef64864354867c88e0ed3a17ba7d17dca752/app/main/routes.py#L199-L216)有按时间排序与分页，[模板](https://github.com/miguelgrinberg/microblog/blob/a975ef64864354867c88e0ed3a17ba7d17dca752/app/templates/messages.html#L8-L20)没有接入实际翻页地址。这也印证了 Q8D07 的题面歧义 |

**抽样落字的局限**　在单项判读结束后检查原文中能否找到一个包括标记位置的连续摘录。四组分别为 37/64、37/64、48/64、30/63，合计 152/255。规则允许落在格式、标点或标题时选择附近的事实，短摘录也可能来自同一事实。没有重合不能一概判违规。不过 D 115 的标记在发送者浏览器，评委摘录却是实时送达或轮询失败反馈，说明有些判断确实偏离指定内容。不能用这次补充检查宣称已经完全解决长短记录差异。

