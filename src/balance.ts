import type * as Wiki from '../shared/knowledge.ts';
// A structural review of what was actually recorded. No gold set, model
// decisions, product dictionary or file parser is an input to this module.
import {dimensions,unique} from './source.ts';
import {objectIndex} from './objects.ts';
import {purpose} from './boundary.ts';

const writes=new Set(['create','update','delete','publish']);
const reads=new Set(['read','consume']);
const failure=(o:Wiki.Observation)=>o.outcome && !['success','pending'].includes(o.outcome!);
const measured=<T>(name:string,rows:T[],predicate:(row:T)=>unknown)=>({name,found:rows.filter(predicate).length,of:rows.length});
const grouped=<T,K extends keyof T>(rows:T[],key:K)=>Map.groupBy(rows,x=>x[key]);
const keys=(rows:Wiki.Payload[])=>rows.map(r=>r.id);
const provenance=(e:Wiki.Evidence)=>{
  const locations=new Map(e.evidence.map(x=>[x.id,x]));
  return (ids:Wiki.Payload)=>unique(ids.map((id:string)=>{
    const row=locations.get(id)!;
    return JSON.stringify([row.repo,row.path]);
  }));
};
const flat=(steps:Wiki.Step[])=>steps.flatMap(s=>s.next);
const branch=(j:Wiki.Journey)=>flat(j.steps).some(n=>n.exception);
const pair=(x:string,y:string|number|undefined)=>JSON.stringify([x,y]);

// Numerators and denominators must describe the same unit. In particular,
// counting one role with 60 operations as 60 scoped conditions is misleading.
export function depthProfile(k:Wiki.Knowledge,e:Wiki.Evidence) {
  if(k.purpose!==purpose)throw Error('八维深度统计需要存量产品事实格式');
  const actions=grouped(k.behaviors,'capability_id');
  const io=grouped(k.interactions,'behavior_id');
  const paths=provenance(e);
  const gates=new Set(k.contexts.flatMap(c=>(c.conditions??[]).map(x=>x.behavior_id)));
  const data=new Set(k.contexts.flatMap(c=>(c.data_dependencies??[]).map(x=>x.behavior_id)));
  const inFlow=new Set(k.journeys.flatMap(j=>j.steps.map(s=>s.behavior_id)));
  const stateful=k.objects.filter(o=>o.states.length);
  const transitions=new Set(k.behaviors.flatMap(b=>(b.changes??[])
    .filter(c=>c.from_state!==c.to_state).map(c=>c.object_id)));
  const rules=new Set([...k.behaviors,...k.interactions].flatMap(b=>b.rule_ids));
  const caps=new Set(keys(k.capabilities));
  const links=k.relations.filter(r=>caps.has(r.from_id)&&caps.has(r.to_id)&&r.from_id!==r.to_id);
  const typed=k.behaviors.filter(b=>b.effects?.some(x=>writes.has(x.access)));
  const impact=new Set(k.relations.filter(r=>r.impact).map(r=>r.impact!.write.behavior_id));
  const async=k.interactions.filter(x=>x.mode==='async');
  const inContext=k.behaviors.filter(b=>gates.has(b.id)||data.has(b.id));
  const hasOutcome=(b:Wiki.Behavior)=>b.observations.some(o=>o.outcome==='success');
  const proofs=new Map<string,Wiki.Payload>((e.semantic?.flows??[]).map((flow:Wiki.Payload)=>[flow.id,flow]));
  const transfer=(j:Wiki.Journey)=>{
    const carried=new Set(j.steps.flatMap(s=>s.carry));
    return proofs.get(j.id)?.steps.some((s:Wiki.Payload)=>s.needs.some((n:string)=>carried.has(n)));
  };
  const stats={
    capabilities:[
      measured('关联具体动作的功能',k.capabilities,c=>actions.has(c.id)),
      measured('关联有出处的业务目标的功能',k.capabilities,c=>c.goals?.length),
      measured('进入旅程的功能',k.capabilities,c=>actions.get(c.id)?.some(b=>inFlow.has(b.id)))],
    contexts:[
      measured('具备动作级条件的行为',k.behaviors,b=>gates.has(b.id)),
      measured('具备数据来源的行为',k.behaviors,b=>data.has(b.id)),
      measured('同时有适用条件与数据来源的行为',k.behaviors,b=>gates.has(b.id)&&data.has(b.id))],
    objects:[
      measured('列出属性的对象',k.objects,o=>o.attributes?.length),
      measured('列出关联的对象',k.objects,o=>o.associations?.length),
      measured('有非原地状态迁移的状态对象',stateful,o=>transitions.has(o.id))],
    rules:[
      measured('被行为或交互直接采用的规则',k.rules,r=>rules.has(r.id)),
      measured('关联结构化字段的规则',k.rules,r=>r.field),
      measured('关联具体规则的行为',k.behaviors,b=>b.rule_ids.length||io.get(b.id)?.some(i=>i.rule_ids.length))],
    behaviors:[
      measured('记录了对象读写或消息收发的行为',k.behaviors,b=>b.effects?.length),
      measured('有成功与非等待异常反馈的行为',k.behaviors,b=>hasOutcome(b)&&b.observations.some(failure)),
      measured('在已标条件或数据来源的行为中有分支反馈',inContext,b=>b.observations.length>1)],
    relations:[
      measured('具有写入、传递、读取依据的功能间关系',links,r=>r.impact),
      measured('有具体下游影响的写入或发布行为',typed,b=>impact.has(b.id))],
    interactions:[
      measured('引用至少两个文件的交互',k.interactions,i=>paths(i.evidence_ids).length>1),
      measured('已标记通信方式的交互',k.interactions,i=>i.mode!=='unknown'),
      measured('关联行为进入旅程的异步交互',async,i=>inFlow.has(i.behavior_id))],
    journeys:[
      measured('有步骤间传递数据的旅程',k.journeys,transfer),
      measured('有异常去向依据的旅程',k.journeys,branch),
      measured('有独立重读和展示依据的旅程',k.journeys,j=>j.readback)]
  };
  return Object.fromEntries(dimensions.map(d=>[d,{count:k[d].length,metrics:stats[d]}]));
}

// Ask about unclosed evidence chains. Each question names a precise
// operation, pair or edge. A missing optional field is never itself an error.
export function traceQuestions(k:Wiki.Knowledge,e:Wiki.Evidence,add:Wiki.Ask,index:Wiki.Payload=objectIndex(k)) {
  const byCap=grouped(k.behaviors,'capability_id');
  const io=grouped(k.interactions,'behavior_id');
  const contexts=new Map(k.contexts.map(c=>[c.id,c]));
  const actions=new Map(k.behaviors.map(b=>[b.id,b]));
  const paths=provenance(e);
  const used=new Set(),followed=new Set(),pairs=new Set();
  for(const j of k.journeys){
    const steps=new Map(j.steps.map(s=>[s.step_id,s.behavior_id]));
    for(const s of j.steps){
      used.add(s.behavior_id);
      for(const n of s.next){
        pairs.add(pair(s.behavior_id,steps.get(n.to_step)));
        if(n.exception)followed.add(pair(s.behavior_id,n.exception.observation));
      }
    }
  }
  const ask=(axis:string,kind:string,subject:string,related:string[],question:string,extra:Wiki.Payload={},priority:number=1)=>
    add('depth',kind,subject,related,question,{axis,...extra},priority);
  for(const c of k.capabilities){
    const bs=byCap.get(c.id)??[];
    const unbound=bs.filter(b=>!c.goals?.some(g=>g.behavior_ids.includes(b.id)));
    const ends=unbound.filter(b=>b.observations.some((o:Wiki.Observation)=>o.outcome==='success')&&
      (used.has(b.id)||b.effects?.some((x:Wiki.Payload)=>writes.has(x.access))||io.has(b.id)));
    if(ends.length)ask('capabilities','unbound_result',c.id,keys(ends),
      '哪些操作产生可独立使用的业务结果？核对角色和入口，后台子步骤只作为行为保留。',{},used.has(ends[0].id)?1:2);
    const gaps=[],rules=[],states=[],feedback=[],asynchronous=[];
    for(const b of bs) {
      const ctx=contexts.get(b.context_id)!,xs=io.get(b.id)??[];
      const gates=(ctx.conditions??[]).filter(x=>x.behavior_id===b.id);
      const deps=(ctx.data_dependencies??[]).filter(x=>x.behavior_id===b.id);
      const failed=b.observations.some(failure);
      const mutation=b.effects?.some((x:Wiki.Payload)=>writes.has(x.access));
      const missing=[];
      if(!deps.length&&(mutation||xs.length))missing.push('source');
      if(!gates.length&&failed)missing.push('guard');
      if(missing.length)gaps.push({behavior_id:b.id,context_id:ctx.id,missing});
      if(!b.rule_ids.length&&!xs.some(i=>i.rule_ids.length)&&
        (gates.some(g=>g.otherwise)||b.observations.some((o:Wiki.Observation)=>['invalid','denied','conflict','expired'].includes(o.outcome!))))
        rules.push(b.id);
      if(mutation&&!b.changes?.length&&failed)states.push(b.id);
      // A branch that shares exactly the same broad anchors with all of its
      // siblings is a useful place to look for a missing caller or receiver.
      const shared=b.observations.length>1&&new Set(b.observations.map((o:Wiki.Observation)=>JSON.stringify([...o.refs!].sort()))).size===1;
      if(shared||mutation&&!b.observations.some((o:Wiki.Observation)=>o.outcome==='success')&&failed)
        feedback.push({behavior_id:b.id,reason:shared?'shared_evidence':'no_success'});
      for(const x of xs){
        if(x.mode==='async'||b.observations.some((o:Wiki.Observation)=>o.outcome==='pending')){
          if(!used.has(b.id)||paths(x.evidence_ids).length===1||!failed)
            asynchronous.push({interaction_id:x.id,behavior_id:b.id,in_journey:used.has(b.id),
              files:paths(x.evidence_ids).length,has_failure:failed});
        }
      }
    }
    if(gaps.length)ask('contexts','source_or_guard',c.id,unique(gaps.flatMap(x=>[x.behavior_id,x.context_id])),
      '逐一核对数据来自已有记录、用户输入、响应、配置还是会话，哪些条件在接收侧真正生效？只绑定到使用该数据的动作。',{gaps},gaps.some(x=>x.missing.length===2)?1:2);
    if(rules.length)ask('rules','condition_rule',c.id,rules,
      '已有条件或拒绝反馈，触发条件、执行层与处理结果能否从同一条调用链定位？先找已建档的规则，再判断是否有独立条件。');
    if(states.length)ask('objects','write_outcome',c.id,states,
      '写入动作有不同结果。哪条路径改变持久状态、保持原状或只刷新临时界面？找不到前后两态时保留可观察结果。');
    if(feedback.length)ask('behaviors','observation_source',c.id,feedback.map(x=>x.behavior_id),
      '区分界面反馈、接口响应和真正发生的写入。检查同一段依据是否支撑各个结果，缺失的另一端可否另行定位？',{feedback});
    if(asynchronous.length)ask('interactions','receipt',c.id,unique(asynchronous.flatMap(x=>[x.behavior_id,x.interaction_id])),
      '受理、后台处理、事件投递、页面更新分别走哪条通路？记录真正有依据的结果、过滤条件和中断位置，不能把已发出写成已收到。',{channels:asynchronous});
  }
  const linked=new Set(k.relations.filter(r=>r.impact).map(r=>pair(r.from_id,r.to_id)));
  for(const r of k.relations){
    if(r.impact||linked.has(pair(r.from_id,r.to_id)))continue;
    const from=byCap.get(r.from_id)??[],to=byCap.get(r.to_id)??[];
    const effects=(bs:Wiki.Behavior[],set:Set<string>)=>new Set(bs.flatMap(b=>(b.effects??[]).filter(x=>set.has(x.access)).map(x=>index.root(x.object_id))));
    const writable=effects(from,writes),readable=effects(to,reads);
    const shared=[...writable].filter(x=>readable.has(x));
    if(shared.length)ask('relations','unproved_effect',r.id,[r.from_id,r.to_id,...shared],
      '此处只有关系说明。核对读写是否使用同一对象与字段、何时生效、谁能看到及排除条件。仅同名或时序相邻不构成影响。');
  }
  for(const r of k.relations.filter(r=>r.impact)){
    const a=r.impact!.write.behavior_id,b=r.impact!.read.behavior_id;
    if(!pairs.has(pair(a,b)))ask('journeys','handover',r.id,[a,b],
      '已有写入和读取依据。业务上是否有连续操作、可达的下一入口与对象交接？不是同一用户目标时只保留关系。',{},2);
  }
  for(const j of k.journeys){
    const exits=[];
    for(const s of j.steps)if(s.next.length){
      const b=actions.get(s.behavior_id)!;
      for(const [i,o] of b.observations.entries())if(failure(o)&&!s.next.some(n=>n.exception?.observation===i))
        exits.push({step:s.step_id,behavior_id:b.id,observation:i,outcome:o.outcome,elsewhere:followed.has(pair(b.id,i))});
    }
    if(exits.length)ask('journeys','exit',j.id,unique(exits.map(x=>x.behavior_id)),
      '该步骤的非成功结果在本条旅程中没有去向。核对调用者是否终止、返回原入口、允许修正或继续其他动作。只知道提示时不虚构后续步骤。',
      {exits},exits.every(x=>x.elsewhere)?2:1);
  }
}


// Fair paging for a finite model context. Preserve each original ticket and
// its priority. Interleave dimensions, then kinds within each priority so a
// frequently repeated scope or a large object cannot occupy the first page.
const perspectives:Record<string,string>={conditions:'contexts',objects:'objects',lifecycle:'objects',causes:'relations',
  impacts:'relations',exceptions:'journeys',inventory:'capabilities',boundary:'boundary'};
export const perspective=(x:Wiki.Payload)=>x.axis??(x.focus==='inventory'&&dimensions.includes(x.key)?x.key:perspectives[x.focus]??x.focus);
function *weave<T>(groups:Iterable<T>[]){
  let active=[...groups].map(g=>g[Symbol.iterator]());
  while(active.length){
    const next=[];
    for(const g of active){const x=g.next();if(!x.done){yield x.value;next.push(g);}}
    active=next;
  }
}
function *ordered(rows:Wiki.Payload[],round:number){
  for(const p of [...new Set(rows.map(x=>x.priority))].sort((a,b)=>a-b)){
    const kinds=Map.groupBy(rows.filter(x=>x.priority===p),x=>x.kind);
    yield *weave([...kinds.values()].map(group=>{
      const index=(round-1)%group.length;
      return [...group.slice(index),...group.slice(0,index)];
    }));
  }
}
export function balancedTickets(items:Wiki.Payload[],round:number=1){
  if(!Number.isSafeInteger(round)||round<1)throw Error('轮次须为正整数');
  const groups=Map.groupBy(items,perspective);
  const axes=unique(['boundary',...dimensions,...groups.keys()]);
  return [...weave(axes.filter(x=>groups.has(x)).map(x=>ordered(groups.get(x)!,round)))];
}
const view=(q:Wiki.Payload,axis:string)=>({id:q.id,axis,kind:q.kind,priority:q.priority,subject:q.subject,
  title:q.title?.slice(0,120),question:q.question,related:q.related.slice(0,6),
  ...(q.related.length>6&&{related_count:q.related.length}),
  ...(q.pointers?.length&&{pointers:q.pointers.slice(0,3)})});

export function reviewPage(items:Wiki.Payload[],{round=1,axis,start=1,limit=20,id}:{round?:number;axis?:string;start?:number;limit?:number;id?:string}={}):Wiki.Payload{
  if(!Number.isSafeInteger(start)||start<1||!Number.isSafeInteger(limit)||limit<1||limit>200)
    throw Error('起点须为正整数，单次返回 1 至 200 项');
  if(axis!=null&&![...dimensions,'boundary'].includes(axis))throw Error('未知知识维度');
  const sorted=balancedTickets(items,round);
  const totalByAxis=Object.fromEntries([...Map.groupBy(items,perspective)].map(([a,q])=>[a,q.length]));
  const selected=axis==null?sorted:sorted.filter(q=>perspective(q)===axis);
  if(id!=null){
    const q=selected.find(x=>x.id===id);
    if(!q)throw Error('复查题不属于当前范围');
    return structuredClone({...q,axis:perspective(q)});
  }
  const total=selected.length;
  return {total,totalByAxis,start,next_start:start+limit<=total?start+limit:null,
    items:selected.slice(start-1,start-1+limit).map(q=>view(q,perspective(q)))};
}

export function diagnosis({knowledge:k,evidence:e}:Pick<Wiki.Bundle,"knowledge"|"evidence">,{task,...options}:Wiki.Payload={}){
  if(k.build_id!==e.build_id||k.snapshot_id!==e.snapshot.snapshot_id||
     !e.product?.report?.inspection||e.product.plan.format!=='discovery.v3')
    throw Error('诊断需要同一快照的新版全产品构建');
  const {report}=e.product;
  if(task!=null&&task!=='connections'&&!report.tasks.some((t:Wiki.Payload)=>t.task===task))throw Error('未知任务');
  const items=report.inspection.items.filter((q:Wiki.Payload)=>!task||q.tasks.includes(task)||task==='connections'&&q.tasks.length>1);
  return {format:'diagnosis.v1',build_id:k.build_id,snapshot_id:k.snapshot_id,
    scope:'全产品结构统计。筛选仅用于补查问题。比例说明已记录的关联，不能推算产品功能召回、事实准确率或测试覆盖。',
    profile:depthProfile(k,e),queue:reviewPage(items,options)};
}
