import type * as Wiki from '../shared/knowledge.ts';
// Read-only, on-demand audit aids. No grade, oracle or knowledge writer here.
// An occurrence outside a claim is a place to read, never additional proof.
import {digest,dimensions,unique} from './source.ts';
import {goalClaims} from './sampling.ts';
import {statementChecks} from './statement-checks.ts';
import {factClaims} from './facts.ts';

const prompts:Wiki.Payload={
  goals:['从执行者、入口和实际动作定位目标。','所写结果是否在界面或响应中真正呈现，还是只有内部赋值？同一目标关联的每个动作分别核对。'],
  rules:['逐字段核对适用范围、初始值、候选来源和实际接收值。','注意省略、空值、显式传值与回退分支的区别。'],
  objects:['核对业务标识、作用域、联合唯一性和允许为空的属性。','删除父对象或改变归属后，区分级联变化、清空引用和原记录保留。'],
  interactions:['沿调用者、接收者、对象标识、参数转换和返回值逐项读原文。','交接前后查清覆盖的值、默认选择、提前返回和接收侧的实际处理。'],
  data:['按实际操作追踪输入、路由、会话、配置和上游响应。','哪一行产生了这个值？是否真的传给本动作？不要推断人为准备方式。'],
  readback:['分别查明写入、重读和展示，排除缓存或本地回显。','标识或范围来自何处？保留返回内容与实际可见字段的区别。'],
  conditions:['定位触发此判断的调用，核对状态、范围和检查顺序。','分别检查满足和不满足的去向，尤其是提前返回和默认值。'],
  lifecycle:['逐条确认操作前的对象、实际写入或中断位置。','单独检查绑定的反馈在哪里出现。涉及请求时沿接收、响应、界面或下一次读取复核，不能只看保存函数。'],
  causes:['按同一标识追踪写入、传递和消费，核对生效时点、范围和映射。','结论和例外都要有依据。不能由发出事件推断已处理或已送达。'],
  observations:['从具体场景追踪到用户看到的响应、提示或重新读取。','对照同一操作的其他分支，确认编号、结果类别和文案没有错位。']
};
const note='引证位置与候选位置分开展示。字面值可能被翻译、计算或间接引用。查到或查不到都不能自动判断业务结论。';
const lex=(text:string)=>String(text).normalize('NFKC').match(/[A-Za-z_][A-Za-z0-9_]*|\d+(?:\.\d+)?/g)??[];
const lower=(word:string)=>word.toLowerCase();
const ignore=new Set(['api','get','post','put','patch','delete','http','https','json','html','true','false','null','url','id']);
function literals(values:unknown[]){
  const found=new Map();
  for(const word of lex(values.filter(v=>v!=null).join(' '))){
    if(word.length>72||word.length<2||ignore.has(lower(word)))continue;
    if(!/^\d/.test(word)&&!/[a-zA-Z]/.test(word))continue;
    found.set(lower(word),word);
  }
  return [...found.values()];
}
function parts(focus:string,x:Wiki.Payload){
  if(focus==='goals')return [['scope',[x.scope]],['result',[x.result]],['goal',[x.actor,x.goal]]];
  if(focus==='rules')return [['field',[x.subject,...Object.values(x.field??{}).filter(v=>typeof v==='string'||typeof v==='number')]],['condition',[x.when]],['effect',[x.effect]]];
  if(focus==='objects')return [['identity',x.identity??[]],['attributes',x.attributes??[]],['states',x.states??[]],
    ['associations',(x.associations??[]).map((a:Wiki.Payload)=>a.description)]];
  if(focus==='interactions')return [['operation',[x.operation]],['mapping',[...(x.mapping??[]),...(x.correlation??[])]],['result',[x.result]]];
  if(focus==='data')return [['data',[x.data,x.source]]];
  if(focus==='readback')return [['link',[x.link]],['read',x.scope],['observe',x.displayed]];
  if(focus==='lifecycle')return [
    ['state',[x.when,x.from_state,x.to_state,x.recorded_failure]],
    ['feedback',[x.observation.when,x.observation.where,x.observation.what]]
  ];
  if(focus==='causes')return [['write',[x.when]],['link',[x.scope,x.timing]],['read',[x.result]],['except',[x.except]]];
  if(focus==='conditions')return [['condition',[x.when]],['then',[x.then]],['otherwise',[x.otherwise]]];
  return [['feedback',[x.when,x.where,x.what]]];
}
const stamp=(loc:Wiki.Payload)=>JSON.stringify([loc.repo,loc.path,loc.start,loc.end]);
const countBy=(xs:Wiki.Payload[],field:string)=>Object.fromEntries(Object.entries(Object.groupBy(xs,x=>x[field])).map(([key,v])=>[key,v!.length]));

export function supportIndex(project:Wiki.Project,{knowledge:k,evidence:e}:Pick<Wiki.Bundle,"knowledge"|"evidence">) {
  if(k.snapshot_id!==project.snapshot.snapshot_id||e.snapshot.snapshot_id!==k.snapshot_id||e.build_id!==k.build_id||!e.product)
    throw Error('需要同一快照和构建的知识、依据与项目');
  const {origin,report}=e.product;
  const rows=new Map(dimensions.flatMap(d=>k[d].map(x=>[x.id,x])));
  const io=Map.groupBy(k.interactions,x=>x.behavior_id);
  const locations=new Map(e.evidence.map(({id,repo,path,lines})=>[id,{repo,path,start:lines[0],end:lines[1]}]));
  const files=new Map(), words=new Map();
  function sourceTokens(id:string){
    if(words.has(id))return words.get(id);
    const {repo,path,start,end}=locations.get(id)!,key=JSON.stringify([repo,path]);
    if(!files.has(key)){
      const body=project.sources[repo]?.files.get(path);
      if(body==null)throw Error('引证文件不在当前生产快照 '+id);
      files.set(key,body.split(/\r\n?|\n/));
    }
    const lines=files.get(key);
    if(start<1||end>lines.length||end<start)throw Error('引证区间无效 '+id);
    const value=new Set(lex(lines.slice(start-1,end).join(' ')).map(lower));
    words.set(id,value);
    return value;
  }
  const groups:Record<string,Wiki.Payload[]>=factClaims({knowledge:k});
  if(k.purpose) {
    groups.goals=goalClaims(k);
    const consumers=new Map();
    const remember=(key:string,id:string)=>{
      if(!consumers.has(key))consumers.set(key,new Set());
      consumers.get(key).add(id);
    };
    for(const b of k.behaviors){
      for(const key of [b.object_id,...(b.effects??[]).map(v=>v.object_id),...b.rule_ids])
        remember(key,b.id);
    }
    for(const x of k.interactions)for(const id of x.rule_ids)remember(id,x.behavior_id);
    for(const d of ['objects','rules'])groups[d]=k[d as Wiki.Dimension].map((row:Wiki.Payload)=>({...row,participants:[...(consumers.get(row.id)??[])]}));
    groups.interactions=k.interactions;
    groups.data=k.contexts.flatMap(c=>(c.data_dependencies??[]).map(({refs,...dep})=>({id:c.id,...dep,evidence_ids:refs})));
    groups.readback=k.journeys.filter(j=>j.readback).map(j=>{
      const {refs,...data}=j.readback!;
      const participants=['write','read','observe'].map(role=>j.steps.find(s=>s.step_id===data[role as keyof typeof data])!.behavior_id);
      return {id:j.id,...data,participants:unique(participants),roles:refs,evidence_ids:unique(Object.values(refs).flat())};
    });
  }
  groups.observations=k.behaviors.flatMap(b=>b.observations.map(({refs=[],...text},observation)=>
    ({id:b.id,observation,...text,evidence_ids:refs})));
  const all:Wiki.Payload[]=[],details=new Map();
  for(const [focus,claims] of Object.entries(groups)){
    const counters=new Map();
    for(const claim of claims){
      const record=claim.id,index=counters.get(record)??0;
      counters.set(record,index+1);
      const behaviors=focus==='causes'?[claim.write.behavior_id,claim.read.behavior_id]:
        claim.behavior_ids??claim.participants??[claim.behavior_id??record];
      const tasks=unique([record,...behaviors].flatMap(key=>origin[key]??[]));
      const ends=behaviors.map((id:string)=>rows.get(id));
      const objects=focus==='causes'?[claim.write.object_id,claim.read.object_id]:
        claim.participants||claim.behavior_ids?unique(ends.map((b:Wiki.Payload)=>b.object_id)):[claim.object_id??ends[0].object_id];
      const subjects=unique([record,...behaviors,...objects,...ends.map((b:Wiki.Payload)=>b.capability_id),...(claim.associations??[]).map((a:Wiki.Payload)=>a.target_id)]);
      const id='P-'+digest([k.build_id,focus,record,index,claim]).slice(0,20);
      all.push({id,focus,record,index,behaviors,tasks,subjects});
      details.set(id,{claim});
    }
  }
  // Only inspect actual cited spans, plus those of the same action, its
  // context, inputs and associated interaction. Never search another build.
  function review(row:Wiki.Payload){
    const d=details.get(row.id);
    if(d.summary)return d;
    const {focus,behaviors,record,subjects,...meta}=row,{claim}=d;
    const {evidence_ids:attached,roles}=claim;
    const cited=new Set(attached.map((id:string)=>stamp(locations.get(id)!)));
    const related=unique([record,...behaviors.flatMap((id:string)=>{
      const b=rows.get(id)! as Wiki.Behavior;
      return [id,...(io.get(id)??[]).map(x=>x.id),...b.rule_ids,b.context_id,b.capability_id,b.object_id];
    }),...subjects]);
    const missing=[],matches=new Map();
    for(const [part,values]of parts(focus,claim)){
      const within=roles?.[part]??attached;
      for(const literal of literals(values)){
        const word=lower(literal);
        if(within.some((id:string)=>sourceTokens(id).has(word)))continue;
        missing.push({part,literal});
        for(const key of related)for(const ref of rows.get(key)?.evidence_ids??[]){
          const loc=locations.get(ref),position=stamp(loc!);
          if(cited.has(position)||!sourceTokens(ref).has(word))continue;
          if(!matches.has(position))
            matches.set(position,{kind:'candidate',...loc,evidence_id:ref,matched:[],records:[]});
          const lead=matches.get(position);
          if(!lead.matched.includes(literal))lead.matched.push(literal);
          if(!lead.records.includes(key))lead.records.push(key);
        }
      }
    }
    const candidates=[...matches.values()].sort((a,b)=>b.matched.length-a.matched.length||
      (a.end-a.start)-(b.end-b.start)||a.evidence_id.localeCompare(b.evidence_id,'en'));
    const declared=attached.map((key:string)=>({
      kind:'cited',...locations.get(key),evidence_id:key,
      roles:roles?Object.keys(roles).filter(r=>roles[r].includes(key)):
        [({lifecycle:'state',observations:'feedback',conditions:'condition',data:'data'} as Record<string,string>)[focus]??focus]
    }));
    const noFeedback=focus==='lifecycle'?!roles?.feedback:focus==='observations'&&!attached.length;
    const hints=statementChecks(focus,claim,declared,project,files);
    const checks=[...hints.map(q=>q.code),...(noFeedback?['feedback_not_separate']:[]),...(missing.length?['unseen_literal']:[]),
      ...(candidates.length?['related_location']:[])];
    d.summary={...meta,focus,record,behaviors,checks,cited:attached.length,candidates:candidates.length,
      missing:missing.slice(0,6),unseen:missing.length,when:claim.when?.slice(0,140)};
    d.unseen=missing;
    d.hints=hints;
    d.sources=[...declared,...candidates];
    return d;
  }
  const common={format:'support.v1',snapshot_id:k.snapshot_id,build_id:k.build_id,scope:note};
  return function support({task,focus,subject,id,start=1,limit=30}:{task?:string;focus?:string;subject?:string;id?:string;start?:number;limit?:number}={}){
    if(!Number.isSafeInteger(start)||start<1||!Number.isSafeInteger(limit)||limit<1||limit>200)
      throw Error('起点须为正整数，单次返回 1 至 200 项');
    const paging=(total:number)=>({start,total,next_start:start+limit<=total?start+limit:null});
    if(id!=null){
      if([task,focus,subject].some(x=>x!=null))throw Error('按声明编号核对时仅可分页');
      const row=all.find(x=>x.id===id);
      if(!row)throw Error('本构建不存在该声明');
      const {summary,claim,unseen,sources,hints}=review(row);
      return structuredClone({...common,...paging(sources.length),statement:summary,claim,unseen,hints,
        questions:prompts[row.focus],items:sources.slice(start-1,start-1+limit)});
    }
    if(task!=null&&task!=='connections'&&!report.tasks.some((x:Wiki.Payload)=>x.task===task))throw Error('未知任务');
    if(focus!=null&&!Object.hasOwn(prompts,focus))throw Error('未知分项核对方向');
    if(subject!=null&&!rows.has(subject))throw Error('未知记录');
    const selected=all.filter(row=>(task==null||row.tasks.includes(task)||(task==='connections'&&row.tasks.length>1))
      &&(focus==null||focus===row.focus)&&(subject==null||row.subjects.includes(subject)));
    const result=selected.map(row=>review(row).summary).sort((a,b)=>
      Number(!!b.candidates)-Number(!!a.candidates)||b.checks.length-a.checks.length||b.unseen-a.unseen);
    return structuredClone({...common,...paging(result.length),totals:countBy(result,'focus'),
      items:result.slice(start-1,start-1+limit)});
  } as Wiki.PagedReader<Wiki.Page & {claim:Wiki.Payload;statement:Wiki.Payload;hints:Wiki.Payload[]}>;
}
