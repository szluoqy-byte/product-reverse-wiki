import type * as Wiki from '../shared/knowledge.ts';
// A readable companion to the same-snapshot progress command. No audit file
// or comparison corpus is needed, even when the example is run offline.
import {progress} from '../src/progress.ts';

const table=(labels:string[],rows:unknown[][])=>[labels,labels.map(()=>'---'),...rows].map(xs=>'| '+xs.join(' | ')+' |').join('\n');
const clean=(s:string)=>String(s).replace(/[|[\]<>`\n]/g,' ').trim();
const sum=(rows:number[])=>rows.reduce((a,b)=>a+b,0);

export function progressFiles(stages:Wiki.Bundle[],rounds:Wiki.Payload[]){
  const first=stages[0],last=stages.at(-1)!,data=progress(first,last);
  const rows=stages.slice(1).map((stage,i)=>{
    const p=progress(stages[i],stage),q=rounds[i],a=p.exceptions.counts;
    return [i+1,q.responses.questions,q.responses.cited,q.responses.edited_ids.length,
      p.objects.added.length,p.impacts.added.length,a.now_traced,a.new_traced,
      a.still_untraced+a.new_untraced,q.cleared.length,q.raised.length];
  });
  const {initial:a,revised:b,objects:o,impacts:p,exceptions:e}=data;
  const x=e.counts,k=last.knowledge;
  const obj=new Map(k.objects.map(o=>[o.id,o.name]));
  const view=new Map(k.relations.filter(r=>r.kind==='representation_of').map(r=>[r.from_id,r.to_id]));
  const buckets=['retained','now_traced','still_untraced','lost_trace','new_traced','new_untraced','removed_or_reworded'];
  const outcomes=[...new Set(buckets.flatMap(key=>(e as Wiki.Payload)[key].map((r:Wiki.Payload)=>r.outcome)))].sort();
  const byOutcome=outcomes.map(key=>[key,...buckets.map(bucket=>(e as Wiki.Payload)[bucket].filter((r:Wiki.Payload)=>r.outcome===key).length)]);
  const totals=buckets.map((_,i)=>sum(byOutcome.map(row=>row[i+1])));
  const link=(id:string,label:string)=>'['+label+'](builds/'+id+'/wiki/index.md)';
  const scoped=stages.map(({evidence:e},i)=>{
    const d=e.product!.report.inspection.stats.depth;
    return d&&[i||'首轮',d.conditions,d.with_alternative,d.conditioned_behaviors+' / '+d.behaviors,
      d.transitions,d.retentions,d.changing_behaviors+' / '+d.writing_behaviors,d.changed_objects,
      d.impacts,d.impact_pairs,d.with_exception];
  });
  const text=[
    '# '+clean(last.evidence.snapshot.product)+' · 自主查漏记录',
    link(a.build_id,'首轮 Wiki')+' · '+link(b.build_id,'末轮 Wiki')+' · [逐条变化](progress.json) · [逐轮记录](trial.json)',
    '只比较同一源码快照与计划下的提交。此处不读取参照、历史测试或评审。所有统计描述已经记录的结构，无法证明未被发现的功能是否存在。',
    '## 每轮与上一轮比较',
    table(['轮次','原提示','有说明','改动 ID','新增对象记录','新增功能对','旧观察补去向','新表述有去向','本轮仍无去向','提示消失','新提示'],rows),
    '一条说明可以涉及多个提示或多个 ID。提示可能是核对请求。保留、消失和已写说明都不能视为发现或修复错误。各轮有重复记录，不能逐列相加。',
    ...(scoped.every(Boolean)?['## 每版明确记录的事实',
      table(['版本','条件','有相反分支','有条件的行为 / 全部','迁移','状态保留','迁移行为 / 写行为','迁移对象','影响','有向功能对','有例外'],scoped),
      '同一行为可有多个条件或结果。状态起止相同的单列。影响需具备写入与读取或发布与消费、相同对象、适用范围和证据。关系按记录数及有向功能对分别统计。初版已有的文字说明可能在后续被结构化，数量变化不能直接换算为新发现。']:[]),
    '## 首轮到末轮',
    '对象主体从 '+a.roots+' 到 '+b.roots+'，不同表示从 '+a.views+' 到 '+b.views+'。新增 '+o.added.length+' 条对象记录，移除 '+o.removed.length+
      ' 条，另有 '+o.changed.length+' 条原记录的名称、标识、状态、属性或关联发生变化。只更换证据位置不计入改写。',
    o.added.length?'**新增对象记录**　'+o.added.map(id=>clean(obj.get(id)!)).join('、')+'。':'',
    o.views.added.length?'**新增表示映射**　'+o.views.added.map(id=>clean(obj.get(id)!)+' → '+clean(obj.get(view.get(id)!)!)).join('、')+'。':'',
    '只数显式从一项功能指向另一项功能的有向关系，同一对功能按方向去重。'+a.capability_pairs+' 对变为 '+b.capability_pairs+
      ' 对，新增 '+p.added.length+' 对，移除 '+p.removed.length+' 对。两端没有共同任务的从 '+a.cross_task_pairs+' 对到 '+b.cross_task_pairs+' 对。共享对象不会自动形成关系。',
    '## 异常、等待与取消',
    '用行为 ID、结果类型、条件、观察位置和结果原文匹配两版，同一行为的相同表述去重。原下标变化不会产生新观察。改写的表述分别进入旧表述消失与新表述，不能直接算作补齐。一个观察即使被多条旅程使用也只计一次。',
    table(['结果','保留去向','旧观察补去向','旧观察仍无去向','失去去向','新表述有去向','新表述无去向','旧表述消失'],[...byOutcome,['合计',...totals]]),
    '首轮 '+a.traced+' / '+a.distinct+'，末轮 '+b.traced+' / '+b.distinct+'。其中 '+x.now_traced+' 条原样保留的观察新增了去向，'+
      (x.new_untraced+x.still_untraced)+' 条末轮观察仍无显式去向。确认无需继续的情况可以只保留观察。存在边也不保证恢复动作真实可用。',
    '`progress.json` 中的 `exceptions.lost_trace`、`still_untraced` 和 `new_untraced` 保留行为、功能与观察下标，按原始版本查找。`removed_or_reworded` 用首轮构建复核。'
  ].filter(Boolean).join('\n\n')+'\n';
  return {data,text};
}
