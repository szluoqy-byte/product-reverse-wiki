import type * as Wiki from '../shared/knowledge.ts';
// Reverse the normal discovery direction. Start from verified operations,
// including consumers and background work, and let the host compare end-user
// outcomes with the labels it originally chose. Never promote a hint to fact.
import {unique} from './source.ts';

const questions=[
  '谁通过什么入口取得什么可观察结果？核对角色、对象范围和限制，回到发送端与接收端验证。',
  '同一功能下是否有多种可分别验证的结果？同一结果在不同入口是否已经建档？',
  '查看消费端、外部交接和后台动作。仅有内部步骤时保留为行为，不能将它当成新的产品目标。',
  '功能已存在时补充有依据的目标。发现独立入口和独立结果时再拆功能，无法确认时记录限制。'
];
export function goalIndex({knowledge:k,evidence:e}:Pick<Wiki.Bundle,"knowledge"|"evidence">){
  if(!e.product||e.build_id!==k.build_id||e.snapshot.snapshot_id!==k.snapshot_id)
    throw Error('反查目标需要同一快照和构建');
  const {origin,report}=e.product;
  const actors=new Map(k.contexts.map(c=>[c.id,c.actor]));
  const names=new Map(k.objects.map(o=>[o.id,o.name]));
  const actions=Map.groupBy(k.behaviors,b=>b.capability_id);
  const boundaries=Map.groupBy(k.interactions,i=>i.behavior_id);
  const journeys=Map.groupBy(k.journeys.flatMap(j=>j.steps.map(s=>[s.behavior_id,j.id])),x=>x[0]);
  const positions=new Map(e.evidence.map(({id,repo,path,lines})=>[id,{evidence_id:id,repo,path,start:lines[0],end:lines[1]}]));
  const all:Wiki.Payload[]=[];
  for(const c of k.capabilities){
    const siblings=actions.get(c.id)??[];
    const scope=unique(siblings.map(b=>actors.get(b.context_id)));
    for(const b of siblings.length?siblings:[null]){
      const io=boundaries.get(b?.id!)??[];
      const tasks=unique([c,b,...io].filter(Boolean).flatMap(row=>origin[row!.id]??[]));
      const goals=(c.goals??[]).filter(g=>g.behavior_ids.includes(b?.id!));
      const checks=[];
      if(!b)checks.push('entry_only');
      else{
        if(!goals.length)checks.push('unbound');
        if(goals.some(g=>g.behavior_ids.length>1))checks.push('shared_goal');
        if(scope.length>1)checks.push('multiple_actors');
        if(siblings.length>1)checks.push('multiple_actions');
        if(io.length)checks.push('boundary');
        if(tasks.length>1)checks.push('cross_task');
      }
      const summary={capability_id:c.id,name:c.name,domain:c.domain,behavior_id:b?.id,action:b?.action,
        actor:actors.get(b?.context_id!),object:names.get(b?.object_id!),checks,tasks,goals:goals.map(g=>g.goal)};
      all.push({summary,c,b,goals,io});
    }
  }
  const rank=(row:Wiki.Payload)=>row.b?(row.goals.length?2:1):0;
  all.sort((a,b)=>rank(a)-rank(b)||b.summary.checks.length-a.summary.checks.length);
  const scope='按操作及只有入口的功能逐项反查。未绑定仅指没有显式关联目标，不能换算为漏检数或召回率。';
  return function goals({task,subject,start=1,limit=30}:{task?:string;subject?:string;start?:number;limit?:number}={}){
    if(!Number.isSafeInteger(start)||start<1||!Number.isSafeInteger(limit)||limit<1||limit>200)
      throw Error('起点须为正整数，单次返回 1 至 200 项');
    if(task!=null&&task!=='connections'&&!report.tasks.some((t:Wiki.Payload)=>t.task===task))throw Error('未知任务');
    if(subject!=null&&!all.some(({c,b})=>subject===c.id||subject===b?.id))
      throw Error('目标反查需指定本构建的功能或操作');
    const selected=all.filter(({summary:{tasks},c,b})=>
      (subject==null||subject===c.id||subject===b?.id)&&
      (task==null||tasks.includes(task)||(task==='connections'&&tasks.length>1)));
    const total=selected.length;
    const items=selected.slice(start-1,start-1+limit).map(({summary,c,b,goals,io})=>{
      if(!subject)return summary;
      const rows=[b??c,...io];
      return {...summary,entries:c.entries,entry:b?.entry,before:b?.before,after:b?.after,
        observations:b?.observations,rule_ids:b?.rule_ids,effects:b?.effects,goals,
        interactions:io.map(({id,sender,receiver,operation,mode,result}:Wiki.Payload)=>({id,sender,receiver,operation,mode,result})),
        journeys:unique((journeys.get(b?.id)??[]).map(x=>x[1])),
        sources:unique([...rows.flatMap(x=>x.evidence_ids),...goals.flatMap((g:Wiki.Goal)=>g.refs)])
          .map(id=>({...positions.get(id),records:rows.filter(x=>x.evidence_ids.includes(id)).map(x=>x.id)}))};
    });
    return structuredClone({format:'goals.v1',snapshot_id:k.snapshot_id,build_id:k.build_id,scope,questions,
      total,start,next_start:start+limit<=total?start+limit:null,items,
      entry_only:selected.filter(r=>!r.b).length,unbound:selected.filter(r=>r.b&&!r.goals.length).length,
      linked:selected.filter(r=>r.goals.length).length});
  };
}
