import type * as Wiki from '../shared/knowledge.ts';
// Only the first-party snapshot and submitted records are inputs. A shared
// object, operation, or citation is a lead, never a product fact.
import {dimensions,digest,unique} from './source.ts';
import {identitySignals,overlappingObjects} from './signals.ts';
import {objectIndex} from './objects.ts';
import {boundaryReport} from './boundary.ts';
import {exceptionBranches} from './facts.ts';
import {inspectDepth} from './depth.ts';
import {traceQuestions} from './balance.ts';
import {continuation} from './continuation.ts';

const idList=(rows:Wiki.Payload[])=>unique(rows.map(r=>r.id));
const titles=(r:Wiki.Payload)=>r.name??r.goal??r.action??r.operation??r.actor??r.reason??r.subject;
const failure=(o:Wiki.Observation)=>o.outcome && o.outcome!=='success';
const writing=new Set(['create','update','delete','publish']);

export function readEffects(k:Wiki.Knowledge) {
  const rows=k.behaviors.flatMap(b=>(b.effects??[]).map(x=>({...x,
    behavior_id:b.id,capability_id:b.capability_id,evidence_ids:b.evidence_ids})));
  const byObject=Map.groupBy(rows,x=>x.object_id);
  return {rows,byObject};
}

// Generate grouped questions. No cartesian product of writers and readers is
// materialized in the published graph, even if a common object is used widely.
export function inspection(k:Wiki.Knowledge,e:Wiki.Evidence,origin:Wiki.Payload,report:Wiki.Payload,project:Wiki.Project,plan:Wiki.Payload) {
  const all=new Map<string,Wiki.IndexedFact>(dimensions.flatMap(d=>k[d].map(x=>[x.id,x])));
  const files=new Map(e.evidence.map(x=>[x.id,JSON.stringify([x.repo,x.path])]));
  const items:Wiki.Payload[]=[],seen=new Set(), {byObject}=readEffects(k);
  const cap=(id:string)=>all.get(id)?.capability_id??all.get(all.get(id)?.behavior_id!)?.capability_id??id;
  const linked=new Map();
  for(const r of k.relations){
    const key=cap(r.from_id);
    if(!linked.has(key)) linked.set(key,new Set());
    linked.get(key).add(cap(r.to_id));
  }
  const add=(focus:string,kind:string,subject:string,related:string[],question:string,extra:Wiki.Payload={},priority:number=2,also:string[]=[])=>{
    const id='Q-'+digest([k.snapshot_id,focus,kind,subject,extra.key??'']).slice(0,16);
    if(seen.has(id))throw Error('重复的补查问题 '+subject+' / '+kind);
    seen.add(id);
    const targets=unique([subject,...related]);
    const tasks=unique([...targets.flatMap(t=>origin[t]??[]),...also]);
    if(extra.task&&!tasks.includes(extra.task))tasks.push(extra.task);
    items.push({id,focus,kind,priority,subject,title:titles(all.get(subject)??{})??subject,
      tasks,related:targets.slice(1),question,...extra});
  };
  const bs=Map.groupBy(k.behaviors,b=>b.object_id);
  const index=objectIndex(k);
  const {root,byRoot,participants}=index;
  for(const o of k.objects){
    const effects=byObject.get(o.id)??[];
    const actions=unique([...(bs.get(o.id)??[]),...effects.map(x=>all.get(x.behavior_id)!)]);
    const related=idList(actions);
    const missing=[];
    if(!o.attributes?.length) missing.push('字段、初值、列表与详情的差别');
    if(!o.associations?.length) missing.push('归属、数量与关联标识');
    if(!o.states.length) missing.push('业务状态与临时界面状态');
    const body=[...o.identity,...(o.attributes??[]),...o.states,...(o.associations??[]).map(a=>a.description)]
      .join(' ').toLowerCase();
    const fields=unique(effects.flatMap(x=>x.fields??[])).filter(v=>!body.includes(v.toLowerCase()));
    if(missing.length||fields.length) add('objects','description',o.id,related,
      '对照新建、更新、列表、详情和存储表示。哪些属性、默认值及归属条件只出现在一端？',
      {missing,fields},1);
    const untyped=idList(actions.filter(b=>!b!.effects?.some((x:Wiki.Payload)=>x.object_id===o.id)));
    if(untyped.length) add('objects','access',o.id,untyped,
      '逐操作确认读、写、删除、事件发布或消费的对象。只展示表单时不要推断已写入。');
    const family=participants.get(o.id)??[];
    const writers=unique(family.filter(({x})=>writing.has(x.access)).map(({b})=>b.capability_id));
    const readers=unique(family.filter(({x})=>!writing.has(x.access)).map(({b})=>b.capability_id));
    const deletes=unique(effects.filter(x=>x.access==='delete').map(x=>x.capability_id));
    const consumers=unique(family.filter(({x})=>x.access==='consume').map(({b})=>b.capability_id));
    const publishers=unique(family.filter(({x})=>x.access==='publish').map(({b})=>b.capability_id));
    if(writers.length) {
      const pending=writers.filter(w=>!readers.length||readers.some(r=>r!==w&&!linked.get(w)?.has(r)));
      if(pending.length) add('impacts','downstream',o.id,[...pending,...readers,...idList(byRoot.get(o.id)!)],
        '沿已写字段追到实际读取、索引、导出或另一角色的界面。确认条件和刷新方式，字段不相干时不连边。',
        {writers:pending,readers},readers.length?2:1);
    }
    if(deletes.length) add('impacts','removal',o.id,[...deletes,...(o.associations??[]).map(a=>a.target_id)],
      '删除、软删除或解绑时，哪些记录被清理、保留、隐藏或阻止？核对存储约束与再次读取。',{writers:deletes},1);
    if(publishers.length||consumers.length) add('impacts','event',o.id,[...publishers,...consumers],
      '按事件、对象标识与作用域追踪生产、订阅、过滤、重试和最终可见结果。不能从入队推断送达。',
      {publishers,consumers},1);
    if(!writers.length&&readers.length) add('impacts','upstream',o.id,readers,
      '这些读端的数据由谁输入或改变？核对外部输入、初始化、同步和未列出的写端。');
    // Review even apparently complete objects when their definition is
    // supported by only one file and their consumers span other files.
    const paths=new Set(o.evidence_ids.map(id=>files.get(id)));
    if(!missing.length&&paths.size===1&&actions.some(b=>b!.evidence_ids.some(id=>!paths.has(files.get(id)))))
      add('objects','representation',o.id,related,'当前对象只有一处文件依据。核对其他层是否截断、转换、默认填充或只返回部分字段。');
  }

  const refs=new Map(e.evidence.map(row=>[row.id,row]));
  if(project&&plan) for(const signal of identitySignals(project,plan,k.objects,refs)) {
    const {matched,term,tasks,...extra}=signal;
    add('objects','identifier','identifier.'+term,matched,
      '跨文件重复的标识是否指向漏掉的业务对象、归属或外部凭据？先核对声明、写入和消费，再决定建档或保留为技术细节。',
      {term,tasks,title:term+' · 跨文件标识',...extra},matched.length?2:1);
  }
  // Group by the left object, retaining the exact counterpart and proof for
  // each overlap. Do not imply that the other objects overlap one another.
  const pairs=[...overlappingObjects(k.objects,origin,refs)].filter(x=>root(x.left)!==root(x.right));
  for(const [left,peers] of Map.groupBy(pairs,p=>p.left)){
    const sides=[left,...peers.map(x=>x.right)].map(object=>{
      const rows=byObject.get(object)??[];
      return {object,writers:unique(rows.filter(x=>writing.has(x.access)).map(x=>x.capability_id)),
        readers:unique(rows.filter(x=>!writing.has(x.access)).map(x=>x.capability_id))};
    });
    const crossed=(a:Wiki.Payload,b:Wiki.Payload)=>a.writers.some((id:string)=>b.readers.some((other:string)=>id!==other&&!linked.get(id)?.has(other)));
    const focus=sides.slice(1).some(other=>crossed(sides[0],other)||crossed(other,sides[0]))?'impacts':'objects';
    add(focus,'overlap',left,sides.flatMap(x=>[x.object,...x.writers,...x.readers]),
      '主对象和各候选表示分别引用了相交的代码区间。按标识、范围和字段判别同一实体、不同投影或无关共用。检查一侧写入是否改变另一侧可见结果。',
      {overlaps:peers.map(x=>({other:x.right,evidence_ids:[...x.evidence]})),sides},focus==='impacts'?1:2);
  }
  const exceptions=new Map(),exceptionJourneys=new Set(),branches=[];
  for(const j of k.journeys){
    const causes=[];
    for(const branch of exceptionBranches(j,all)) {
      const key=JSON.stringify([branch.behavior_id,branch.observation]);
      if(!exceptions.has(key)) exceptions.set(key,new Set());
      exceptions.get(key).add(j.id);
      exceptionJourneys.add(j.id);
      branches.push(branch);
    }
    for(const s of j.steps) {
      const b=all.get(s.behavior_id)!;
      if(b.observations!.some(failure)) causes.push(b.id);
    }
    if(!exceptionJourneys.has(j.id)) add('exceptions','path',j.id,causes.length?causes:j.steps.map(s=>s.behavior_id),
      '核对实际操作的拒绝、无数据、过期、取消、部分完成和恢复出口，若只知道失败反馈则保留观察。',{},causes.length?1:2);
  }
  for(const [capId,behaviors] of Map.groupBy(k.behaviors,b=>b.capability_id)) {
    const absent=[],unlinked=[];
    for(const b of behaviors) {
      if(!b.observations.some(failure)) absent.push(b.id);
      for(const [index,o] of b.observations.entries()) if(failure(o)&&!exceptions.has(JSON.stringify([b.id,index])))
        unlinked.push({behavior_id:b.id,observation:index,outcome:o.outcome});
    }
    if(unlinked.length) add('exceptions','untraced',capId,unlinked.map(x=>x.behavior_id),
      '失败或等待已有依据。回到界面、调用方或消费者确认能否修正、再次提交、终止或恢复。',{unlinked},1);
    if(absent.length) add('exceptions','outcomes',capId,absent,
      '对照拒绝条件、错误响应和用户反馈，区分空结果、显式失败和静默未处理。若没有可证实的分支，记录限制。');
  }
  const tasksForSource=Map.groupBy(k.behaviors.flatMap(b=>b.evidence_ids.map(key=>({key,id:b.capability_id}))),x=>x.key);
  const shared=new Map();
  for(const [key,rows] of tasksForSource) {
    const caps=idList(rows).sort();
    if(caps.length<2 || new Set(caps.flatMap(id=>origin[id])).size<2) continue;
    const group=JSON.stringify(caps);
    if(!shared.has(group))shared.set(group,{caps,refs:[]});
    shared.get(group).refs.push(key);
  }
  const candidates=[...shared.values()].filter(({caps})=>
    caps.some((id:string)=>!caps.some((other:string)=>other!==id&&linked.get(id)?.has(other))));
  for(const [group,matches] of Map.groupBy(candidates,x=>JSON.stringify(unique(x.caps.flatMap((id:string)=>origin[id])).sort()))){
    const caps=unique(matches.flatMap(x=>x.caps)).sort();
    add('impacts','shared',caps[0],caps.slice(1),'同组任务有多处取证重叠。按每组位置核对是否共用标识、规则或状态，排除纯技术复用。',
      {key:digest(group).slice(0,12),matches:matches.map(x=>({capabilities:x.caps,evidence_ids:x.refs}))},3);
  }
  for(const row of report.follow_up) add('inventory','structural',row.id,[],row.why,
    {key:row.dimension,task:row.task},1);
  if(k.purpose){
    const hints=boundaryReport(k,e).review.filter(v=>all.has(v.id));
    for(const [id,rows] of Map.groupBy(hints,v=>v.id))
      add('boundary','actor',id,[],
        '请回源确认是谁执行这个动作。保留产品真实的检查、审批或数据处理，去掉只为证明结果添加的取样、比对、清理和测试建议。',
        {paths:rows.map(x=>x.path),risks:unique(rows.map(x=>x.code))},1);
  }
  // v1 is an immutable protocol used to replay older sealed experiments.
  const depth=['discovery.v2','discovery.v3'].includes(plan?.format)?inspectDepth(k,e,origin,project,index,add):null;
  if(plan?.format==='discovery.v3') {
    traceQuestions(k,e,add,index);
    continuation(project,plan,k,e,add);
  }
  items.sort((a,b)=>a.priority-b.priority||a.id.localeCompare(b.id,'en'));
  const totals=Object.fromEntries(Object.entries(Object.groupBy(items,x=>x.focus)).map(([k,v])=>[k,v!.length]));
  return {format:'inspection.v1',totals,items,branches,
    stats:{with_effects:k.behaviors.filter(b=>b.effects?.length).length,
      observed_exceptions:k.behaviors.reduce((n,b)=>n+b.observations.filter(failure).length,0),
      traced_exceptions:exceptions.size,exception_journeys:exceptionJourneys.size,...(depth&&{depth})}};
}
