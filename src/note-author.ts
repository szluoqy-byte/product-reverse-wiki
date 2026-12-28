import {layouts,type NoteIssue} from './notes.ts';
import type {reviewNotes} from './note-review.ts';

// Host-independent guidance, identical for all projects. Only business labels,
// short factual clauses and exact evidence locations are authored.
export const noteGuide=[
  '按已有产品写作。以可独立完成的用户目标、操作和业务事件组织，先保证全景，再补条件、边界、异常、跨功能消费和完整交接。短句尽量自含，可在同一栏自然描述多个紧密相关的细节。写清实际界面文字、数据和默认值、限制在哪一端生效、结果给谁何时看到，追到后续使用处。不把受理当完成，源码不明时写明限制。只描述现状，禁止测试建议、样本安排和验证指令。',
  '按下列短行交付。每行末栏是本行证据组，逐个写完整定位，空格分隔。如 F2:3-5 F7:10。不能简写第二段文件号。用 | 分栏，正文内不使用 |。仅输出这些行，不要解释、标题、围栏、编号、空栏和 JSON。',
  ...Object.entries(layouts).map(([kind,columns])=>kind+'|'+columns+'|证据'),
  'O 是有独立身份依据的业务对象，状态用顿号分隔。仅缺状态或属性时相应栏可写 -。A 一行给出一个能力和同名操作，第一栏用 领域/特性 两层。仅见入口用 K。一个能力有多种操作时可用 B 追加新动作。操作名全局唯一，写有实际含义的短语。对象、能力、动作跨批按所定义的原名逐字引用，不能重复定义。需新对象请写 O。无需代码 ID、来源字典或嵌套字段。',
  '按事实选用附加行，不要求每类齐全。R 挂到动作，通用规则的动作栏可写 -。D 来源类型取 existing/input/session/response/configuration/external。F 结果类型取 success/invalid/denied/conflict/empty/cancelled/failure/expired/partial/pending，写明分支位置和反馈。E 方式取 read/create/update/delete/publish/consume。I 模式取 sync/async/unknown。可在映射栏给出关联标识、参数和路径。L 的两端是两个已经定义的动作，给出触发、方向、实际影响及例外。',
  'J 引用已有动作，动作和交接条件交替，可增加多步。条件后可用 {业务值} 标明传给下一步的同一数据，多值用顿号。多条出口可分行。每行的证据组应共同支持所有交接。不要把可选后续拼成必经步骤。角色操作、响应、重读、最终可见范围要分清。'
].join('\n');
export function noteIssues(issues:NoteIssue[]){
  if(!issues.length)return '逐行校验未见格式、定位或引用错误，仍需核对业务语义。';
  const groups=Array.from(Map.groupBy(issues,x=>x.reason),([reason,rows])=>({reason,rows}));
  groups.sort((a,b)=>Number(!a.reason.includes('有效区间'))-Number(!b.reason.includes('有效区间'))||b.rows.length-a.rows.length);
  return [
    '逐行校验有 '+issues.length+' 条待解决。相同原因按行号合并。先查上游定义和真实行号，修好一个声明后依赖会重算，无需重复子项。不得机械裁剪或挪用证据。仅改证据可写 @n 空格 后跟本行全部有效证据。',
    'J 的次序是 目标文本|起点描述|第一个已定义的动作名|交接说明|第二个已定义的动作名|结果描述。需要两个不同的实际动作，禁止用重复动作凑步数。核不到完整交接就保留局部事实。',
    ...groups.slice(0,48).map(x=>x.rows.map(v=>v.n).join('/')+' '+x.reason)
  ].join('\n');
}
export function directedReview(leads:ReturnType<typeof reviewNotes>|null){
  if(!leads)return '没有形成可关联的能力，先核实入口、对象、操作名称和证据。';
  const {signals,spans,questions,junctions}=leads;
  return [
    '下列线索仅由首稿与同一源码生成，可能无关或已经覆盖。回源反证，优先补影响用户操作、方向和业务结果的真实缺口，舍弃内部实现和重复内容。无需按线索顺序或补齐栏目。',
    '未引证区间中的状态、约束、写入或异常线索。请扩大到完整分支再判断。',
    signals.map(x=>x.at+' '+x.terms.join('/')).join('，'),
    '其他未引证的连续区间，括号是同文件现有正文行。查入口、字段、默认值、数据来源和系统协作。',
    spans.map(x=>x.at+(x.related_lines.length?'(行'+x.related_lines.join('/')+')':'')).join('，'),
    '共享对象上的候选交接。沿标识追到生产、消费和可见结果，确认时间范围和例外，单纯共用对象不证明影响。',
    ...junctions.map(x=>x.object+' '+x.actions.join('、')+'，关注 '+x.check.join('、')),
    '现有知识提出的问题。仅列与原文相关的部分，数字是正文行。',
    ...questions.map(x=>x.lines.join('/')+' '+x.ask)
  ].join('\n');
}
