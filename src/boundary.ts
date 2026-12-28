import type * as Wiki from '../shared/knowledge.ts';
import {dimensions} from './source.ts';

// Use the same contract for discovery, extraction, cross-repository work and
// self-review. It also travels with the host brief and with reader results.
export const purpose='existing_product_behavior';
export function contract(k:{format:string;purpose?:string}){
  return {format:k.format,purpose:k.purpose??null,...(k.purpose?{}:{
    warning:'旧版知识可能含测试建议，未按存量产品事实约定提取。'
  })};
}
export const guidance=[
  '只归纳选定生产版本的已有实现，供测试设计前了解系统。按角色、实际入口、动作、条件、状态、交互、反馈和业务目标叙述。',
  '每句问：普通业务用户或系统即使没有测试任务也会做这件事吗？数据从何处进入产品，结果在哪出现，代码能证明到哪一步？',
  '保留真实控件、输入限制、条件分支、系统校验、重试及业务回查。将数据依赖和可见内容写成事实，不指定样本值、记值比对、断言或通过标准。',
  '不得加入测试点、用例、步骤编排、覆盖选择、回归优先级、造数清理、测试阶段建议或新增需求预期。gaps 仅记未知事实或证据限制。',
  '不要把存量事实改成指令，例如选择多组值比较、记录某个编号供复核、指定阶段或通过门槛。若产品本身含运行测试、对账、校验等功能，保留实际主体、界面原词、触发条件和反馈位置。',
  '未证实的环节留缺口。无需给每个操作补造准备、反例、恢复路径或回查。不从角色名、控件名或源码片段推断测试目的。'
].join('\n');

// A small backstop for explicit prescriptions inside otherwise valid strings.
// Never scan code excerpts, repository paths, IDs, evidence keys or diagnostics.
// In particular, 验证码, 校验, 审批, 审核, 测试连接 and 重试 are ordinary product language.
const rules:[string,string,RegExp[]][]=[
  ['test_plan','只写业务能力及条件，测试选择留给下游',[
    /(?:纳入|列入|加入|放入|安排在|作为|列为|补充到|放到)(?:本轮|本次|本期|下轮|下一轮|本版本|核心|高优先级|必做|重点|自动化|版本|全量|基础|冒烟|功能|日常|发布前|的|\s|P[0-3]){0,6}(?:回归|必测|补测|冒烟)(?:清单|集|项|范围|用例|测试|路径|场景|计划|任务|重点|再测|[。,.;\s]|$)/iu,
    /(?:应|需|建议|请|必须|安排|优先|留)(?:在|到|给)?\s*(?:SDV|SIT|SVT)\s*(?:阶段|环节|期间)?[^。;]{0,12}(?:覆盖|验证|检查|测试|回归|执行|补测)/iu,
    /(?:SDV|SIT|SVT)\s*(?:阶段|期间|用例|环节)?\s*[:：-]?\s*(?:请|应|要|建议|须|必须|安排|需|先|仅|主要|重点|优先|分别|至少|无需|补充|再|全量){0,4}(?:执行|验证|补测|复测|跑一遍|设计用例|测一遍|检查|测试|必测|回归|覆盖)/iu,
    /(?:测试点|回归用例|回归范围|建议补测|补测项|建议回归|重点回归|必测场景|用例优先级|测试优先级|冒烟范围|推荐用例|用例设计|建议覆盖|建议验证|用例步骤|测试目标|用例预期|执行步骤|测试前置条件)\s*[:：]/iu,
    /(?:优先级\s*[:：]?\s*)?P[0-3]\s*(?:级|优先)?\s*(?:必测|补测|回归|冒烟|测试点|测试用例|用例|测试场景)|(?:回归|测试|用例|冒烟)(?:优先级|级别)(?:设为|为|定为|设成)\s*P[0-3]/iu,
    /(?:建议|请|还需|需要|应当|应|必须|务必|至少|优先|重点|分别|补充|增加|补齐)(?:[^\s。;]{0,10})?(?:补测|做回归|回归验证|冒烟验证|异常用例|负向用例|正向用例|边界用例|回归用例|负向测试|正向测试|边界测试|组合测试)/u,
    /(?:按|采用|使用|运用)(?:等价类(?:划分)?|边界值(?:分析)?|正交表|判定表)(?:法|方法)?(?:来)?(?:设计|选取|覆盖|生成|划分|构造|补充)/u,
    /\b(?:include|add|put|keep|cover)\b[^.;\n]{0,38}\b(?:regression (?:suite|pack|scope|matrix|set)|smoke suite|test matrix|negative cases?)\b|\b(?:test coverage|test priority|test objective|acceptance criteria|test procedure|regression cases?)\s*:/iu,
    /(?:测试人员|测试工程师|测试者|测试\s*agent|QA\s*人员)\s*(?:应|须|需|先|检查|验证|执行以下|确认)/iu,
    /(?:设计|补充|编写|优先|建议|执行以下|安排|重点覆盖|必须覆盖)(?:的)?(?:[一二三四五六七八九十\d]+[条个组类])?(?:正反向|回归|异常|边界|功能|冒烟|端到端|自动化|手工)?测试(?:用例|点|场景|项|集|计划|策略)/u,
    /(?:建议|需要|应当|优先|重点|必须|请)(?:测试|回归|覆盖|补测|复测)(?:一下|此|该|这些|以下|成功|正常|失败|异常|正向|反向|边界|所有|全部|新增|原有|场景|路径|分支)/u,
    /(?:^|[。;,、\s])(?:必测(?:项|场景|路径|分支|范围|:)|(?:建议|无需|优先|必须|本次|重点)(?:回归|补测|复测)(?:此入口|该功能|以下功能|旧功能|全部|原有|这些分支|本模块)|(?:测试|用例|回归)范围(?:包括|包含|涉及|为))/u,
    /(?:^|[。;,、\s])(?:另行|分别|优先|还需|请|务必|建议)?覆盖(?:正反向|边界值|所有测试|正常和异常|成功和失败|正向和逆向)/u,
    /(?:SDV|SIT|SVT)\s*(?:阶段)?\s*(?:建议|优先|覆盖|需测|回归|重点)/iu,
    /(?:回归范围|测试优先级|测试点|用例编号|用例标题|测试场景|测试步骤|测试设计|测试策略|测试数据|测试用例|覆盖建议|回归建议|用例优先级)\s*:/u,
    /(?:^|[。\s,])(?:用例\s*)?(?:TC|CASE)[-_]\d+\b|\b(?:test\s*(?:case(?:\s*id)?|steps?|scenario|priority|data|strategy)|regression\s+scope)\s*:/iu,
    /(?:the\s+)?tester\s+(?:should|must|needs? to)\b|\b(?:write|design|add|run|execute)\s+(?:a\s+|the\s+)?(?:regression\s+)?test cases?\b/iu,
    /\b(?:recommend|prioriti[sz]e|include)\s+(?:a\s+)?(?:regression|smoke|boundary|negative)\s+tests?\b/iu
  ]],
  ['oracle','改述产品在何处、何时显示或返回什么',[
    /(?:^|[。;,\s])(?:应|需|须|请|再|最后|并|务必|然后|分别|同时|重点|手工|人工|必须){0,4}(?:校验|确认|检查|比对|核验|验证|确保)[^。;]{0,36}(?:符合预期|与预期|和预期|与期望|与基线一致|与原值一致|与输入一致|和输入相同|是否一致才算)/u,
    /(?:才|则|方可|即可|才能)(?:认为|判定为?|视为|算作|算|认定为?|标记为|记为|记作)(?:本次|该)?(?:用例|测试)(?:通过|不通过|失败)(?:[。;,]|$)|(?:否则|不符时|不一致时)(?:则|应|需)?(?:判为|判定为?|记为|视为|标记为|算作)(?:用例|测试)失败/u,
    /(?:^|[。;,\s])(?:预期|期望)(?:结果|输出|表现|响应|行为|返回值|提示)?(?:应为|为|是|应当|应该|应|显示|返回|弹出|不出现|出现|看到|跳转|能|可见|不能|不会|成功|失败)|(?:预期|期望|判定标准|校验点|断言结果|用例通过条件|预期表现|预期响应|预期现象|实际结果)\s*:/u,
    /\b(?:expected behavior|expected response|expected value|pass condition|test oracle|pass\/fail criteria)\s*:|\b(?:test|case) (?:passes|fails) (?:if|when|only)|\b(?:assert|verify|check) (?:that )?(?:the )?(?:returned (?:value|result)|status code|response code)\b/iu,
    /(?:断言|预期结果|预期输出|预期行为|期望结果|通过标准|验证点|检查点|断言点|验收标准|expected\s+(?:result|outcome|output)|pass\s+criteria|assertion)\s*:/iu,
    /(?:^|[,。;、\s])(?:请|并|需要|应当|再|然后|最后|必须)?(?:断言(?!模板|列表|配置|管理|类型|名称|规则|表达式|编辑器|失败)|逐项(?:核对|比对).{1,24}(?:是否一致|与预期|与输入|与原值))/u,
    /(?:^|[,。;、\s])(?:请|并|需要|应当|再|然后|最后|必须)?(?:核对(?:本次|刚才|新建|提交前后|修改前后|返回值|是否一致)|(?:确认|验证|检查)(?:页面|响应|返回|结果|数据|实际).{0,15}(?:符合预期|与预期|是否一致))/u,
    /(?:与|和|对照)(?:本次输入|本次提交的值|预期结果|预期值)(?:进行)?(?:逐项)?(?:核对|比对|比较|对照|一致)/u,
    /(?:判定|视为|算作)(?:测试|用例)(?:通过|不通过)|(?:测试|用例)(?:通过|失败)(?:标准|条件)/u,
    /(?:^|[.;,\s])(?:assert\s+(?:that\s+|the\s+|response\b|status\b|it\b)|verify\s+that\s+(?:the\s+)?|compare\s+(?:it|the result)\s+(?:against|with)\s+(?:the\s+)?(?:expected|original))/iu
  ]],
  ['fixture','记录数据来源和业务约束，省略人为选样、记录或清理动作',[
    /(?:测试|验证|用例|执行)(?:完成|结束|执行完|跑完|执行完成)?后(?:需|应|请|要|务必)?(?:清理|恢复|还原|删除|回滚)(?:测试|构造|新增|本次|临时|环境|现场|原始|初始|本轮|所建|数据)/u,
    /(?:为了?|便于|方便)(?:后续|稍后|之后|下次|再次|人工|手工|本次)?(?:核验|核查|复核|确认|核对|比对|验证|断言|检查|追踪|对比|回查|辨别)(?:结果|数据|是否|写入|保存|正确性)?[,，\s]*(?:请|先|需|要)?(?:记录|记下|保存好|抄下|截取|截屏|截图|构造|准备|人为|造一|造出)/u,
    /(?:请|先|特地|有意|故意|手动|特意|刻意|人为){0,3}(?:构造|准备|准备好|造出|造一组|制造|注入|伪造)(?:[一二三四五六七八九十两\d]+[个条组份笔张类种套])?(?:无效|非法|异常|超限|超长|过期的|不合法|不存在的|不同状态的|边界|重复的|正向|反向|正反|负向|坏数据|脏数据)(?:数据|值|输入|样本|记录|账号|用户|场景|请求|参数|订单|对象|编号|用例|条件|分支|[。;,]|$)/u,
    /(?:故意|刻意|特意|有意|人为)(?:将|把|让|令|使|模拟|触发|重复|清空|中断|跳过|断开|传入|填入|漏填|省略|选择|改为|改成|设置|制造|提交|输入|删除|篡改|填错|取消|造成|传递)/u,
    /(?:^|[。;,\s])(?:请|先|再|并|同时|然后|务必|分别|提前){0,3}(?:记下|抄下|记录下|截取|截屏保存|留存|保存好)[^。;]{0,24}(?:再|以便|待|用于|方便|供|随后|后续|并)[^。;]{0,15}(?:核对|校验|比对|比较|断言|检查|验证|对比|回查)/u,
    /\b(?:intentionally|deliberately|purposely)\s+(?:enter|leave|send|submit|trigger|omit|provide|pass|break|create|use)\b|\b(?:seed|prepare|create|use|set up)\s+(?:a |two |some )?(?:dummy|invalid|sample|fake|mock) (?:users?|accounts?|orders?|records?|values?|data|inputs?)\b/iu,
    /(?:造数|构造|准备|创建|清理|删除|重置|插入)(?:[一二三四五六七八九十\d]+[个条组份笔张])?(?:用于测试的|测试专用|测试数据|测试样本|测试账号|测试账户|测试订单)/u,
    /(?:^|[。;,、\s])(?:请|先|再|分别)?(?:故意|刻意|特意)(?:输入|填写|提交|留空|选取|构造|触发|制造|模拟|传入)/u,
    /(?:^|[。;,、\s])(?:请|先|再|分别)?(?:准备|构造|选取)(?:一个|一组|多组|两组)?(?:正反例|反例数据|边界值|非法样本|异常用例)/u,
    /(?:为(?:了|便于)?(?:后续)?(?:回查|核对|比对|验证|区分|辨认)|方便后续(?:识别|定位|核对)).{0,14}(?:输入|填入|填写|使用|选择|选取|设置|记下)/u,
    /(?:填写|填入|输入|准备|使用|选取|选择|改为|生成).{0,12}(?:可辨认|易识别|易于识别|便于辨认|便于回查|方便比对|唯一的测试|不重复的测试)/u,
    /(?:^|[,。;、\s])(?:先|再|并|请|同时|然后|务必|分别)?(?:记下(?:这|该|其|所|目标|当前|原|返回|本次|提交|修改|编号|名称|清单|输入|订单|两个|生成|页面|操作|账号)|记住(?:目标|本次|原有))/u,
    /(?:两条|各个|不同)分支分别从.{0,12}执行|(?:测试后|用例结束后)(?:清理|删除|恢复|还原)/u,
    /\b(?:prepare|seed|create|delete|clean up|reset|insert)\s+(?:a\s+|the\s+)?test (?:data|fixtures?|accounts?|orders?)\b/iu,
    /\b(?:note down|write down|record)\s+(?:the\s+)?(?:returned|original|generated|selected)\s+(?:id|values?|identifier)\b/iu
  ]]
];
const excluded=/^(?:id|(?!field_id$).*_ids?|refs|basis|anchor|sources|format|to_step)$/u;
// Ambiguous wording is a source-review lead. Reconciliation, test management,
// remembering an account or checking a connection can be actual features.
const ambiguous=/(?:逐项(?:核对|检查|比对)|分别(?:核对|检查|验证)|记录下|核对.{1,12}是否|对照.{1,9}(?:输入|值|结果)|可辨认|便于(?:比较|辨认|比对)|作为(?:成功|失败)依据|手动构造|至少覆盖|边界用例|回归测试|测试用例|测试数据|验证结果是否|测试点|应当返回|期望值|预期结果|\b(?:test cases?|test data|should return|should display)\b)/iu;
// A user-facing label can legitimately contain a word such as “test” or
// “expected”. Only protect a control label attached to an interaction, never
// an arbitrary quoted instruction or the remainder of the sentence.
const control=/(?:点击|单击|双击|选择|打开|勾选|切换到|显示|名为|标为|按钮|菜单|标签页|字段|输入框|click|select|open|button|label)\s*(?:了|一个|the)?\s*[“「『《"']([^“”「」『』《》"'\n]{1,32})[”」』》"']/giu;
// An uncertain attribution is routed to a human/model review. It is neither
// silently deleted nor automatically rephrased into an implementation claim.
const intentRisks:[string,RegExp][]=[
  ['review_sampling',/(?:手动|人为|故意|刻意|特意|有意)(?:输入|选|填|制造|构造|注入|创建|断开|模拟|触发)|(?:依次|分别|各自|轮流|逐一|分两次|各用|各取|各选|各填|各跑|各提交|每组)(?:以|用|输入|做|填|取|设置|传入|选择|提交|尝试|跑|创建|操作|执行|代入|验证)|(?:重复|连续)(?:提交|操作|点击|执行|运行|请求|触发).{0,8}(?:次|观察|确认|检查)|(?:预置|构造|造数|造一|造两|准备(?:好)?(?:一个|一条|一组|两个|两条|不同|多组)|测试样本|测试账号|测试用户|脏数据|造数据|造出|极限值|临界值|边界值|随机(?:名|串|值)|带时间戳|刻意)|\b(?:fixtures?|test users?|boundary values?|invalid inputs?|sample data|repeat (?:this|the)|try (?:both|each|with)|deliberately)\b/iu],
  ['review_comparison',/(?:记下|抄下|截图|留存|截屏|记住.{1,8}(?:值|编号|标识)|记录.{1,12}(?:以便|用于|方便|然后|随后|再|留作))|(?:(?:检查|验证|核对|比对|观察|确认|确保|对照|查验|断言).{0,30}(?:是否|一致|正确|相同|相等|预期|符合|恰好|等于|只出现|只增加|未变化|不变)|(?:才|则)(?:算|判|视为|通过)|否则.{0,6}(?:不通过|失败|报缺陷)|应(?:该|当)?(?:出现|返回|能够|显示|弹出|提示|跳转|一致|保持|等于|变为|为|当只有)|不应(?:该)?(?:出现|允许|有|生成|保存|重复)|(?:^|[。;,\s])(?:验证|确认|检查|观察|记录|核对)(?:返回|页面|是否|列表|错误|结果|状态|订单|接口|响应|保存|新增|操作|提示|提交|系统|该|此|更新|原|每|日志|能否))|\b(?:assert|expected (?:value|response)|verify|check (?:the|that|whether)|make sure|ensure (?:the|that)|should (?:be|have|not)|must (?:match|equal))\b/iu],
  ['review_selection',/(?:测试(?:路径|步骤|目的|重点|方案|边界|策略|范围|覆盖|阶段|设计|优先级|人员|场景|用例|点)|用例|回归|必测|复测|补测|冒烟|漏测|等价类|边界(?:场景|组合)|覆盖(?:率|正常|异常|正向|所有|失败|成功|分支|范围|场景|路径)|(?:建议|需要|应当|至少|本轮|重点|优先|全部|分别|只需|无需|不用|逐个|逐一).{0,10}(?:测一下|测试|验证|检查|覆盖|执行|跑一|回查)|验收标准|通过条件|判断标准|\b(?:SDV|SIT|SVT|P[0-3]|regression|test scenarios?|test steps?|test plans?|test cases?|test coverage|smoke tests?)\b)/iu],
  ['review_actor',ambiguous],
  ['review_feature',/(?:测试(?:按钮|请求|连接|消息|邮件|模式|通知|发送|功能|运行|服务|任务|工具)|发送测试|运行测试|断言|预期(?:结果|值)|\b(?:test connection|send test|run tests?)\b)/iu]
];
function walk(value:unknown,path:string,id:string|undefined,findings:Wiki.Payload[],review?:Wiki.Payload[]) {
  if(typeof value==='string') {
    const original=value.normalize('NFKC').replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff]/gu,'').replace(/\s+/gu,' ').trim();
    const s=original.replace(control,' 控件 ').replace(/(?<=\p{Script=Han}) (?=\p{Script=Han})/gu,'');
    for(const [code,hint,patterns] of rules)if(patterns.some((pattern:Wiki.Payload)=>pattern.test(s))) {
      findings.push({id,path,code,hint});
      return;
    }
    if(review){
      const risk=intentRisks.find(([,rx])=>rx.test(original)||s!==original&&rx.test(s));
      if(risk)review.push({id,path,code:risk[0]});
    }
  } else if(Array.isArray(value)) {
    value.forEach((item,i)=>walk(item,path+'/'+i,item?.id??id,findings,review));
  } else if(value&&typeof value==='object') {
    for(const [key,item] of Object.entries(value))if(!excluded.test(key))
      walk(item,path+'/'+key,id,findings,review);
  }
}

export function assertFacts(value:unknown,path:string='',id?:string) {
  const issues:Wiki.Payload[]=[];
  walk(value,path,id,issues);
  if(issues.length){
    const first=issues[0];
    throw Error('系统知识边界 · '+(first.id??'')+' '+first.path+' ['+first.code+'] '+first.hint+'。请回到源码重新归纳。');
  }
}

export function boundaryReport(k:Wiki.Knowledge,e?:Partial<Wiki.Evidence>) {
  const issues:Wiki.Payload[]=[],review:Wiki.Payload[]=[];
  for(const key of ['scope','gaps',...dimensions])walk(k[key as Wiki.Dimension],'/'+key,undefined,issues,review);
  for(const [i,flow] of (e!.semantic?.flows??[]).entries())walk(flow,'/evidence/semantic/flows/'+i,flow.id,issues,review);
  for(const note of e?.product?.statements??[])walk(note.body,'/evidence/product/statements',note.id,issues,review);
  const legacy=k.purpose!==purpose;
  return {format:k.format,purpose:k.purpose??null,build_id:k.build_id,
    status:legacy?'legacy':issues.length?'flagged':review.length?'review':'no_explicit_instruction',
    ...(legacy&&{legacy_fields:{preparation:k.contexts.filter(c=>c.preparation?.length).length,
      check:e!.semantic?.flows.filter((f:Wiki.Payload)=>f.check).length??0}}),
    issues,review,interpretation:'issues 是显式指令命中项，review 只提示回源确认动作主体。规则不能判定语义正确性、产品完整性或测试覆盖率。'+(legacy?'旧版内容需从源码按新约定重新提取。':'')};
}
