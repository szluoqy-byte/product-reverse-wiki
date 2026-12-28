import type {Dimension,Payload,Project} from '../shared/knowledge.ts';
import {packet} from './host.ts';
import {citation} from './draft.ts';
import {assertFacts} from './boundary.ts';
import {digest,unique} from './source.ts';
import {fieldsShape} from './schema.ts';

// Flat authoring protocol. Names are scoped by type, never resolved by fuzzy
// text, file name, source language or order of arrival. Every line owns its proof.
export const layouts={
  O:'对象|标识依据|状态列表|属性和归属',
  A:'领域/特性|动作名|主体|对象|入口|前提和来源|操作与输入|后果',
  K:'领域/特性|能力|入口',
  B:'所属能力|动作名|主体|对象|入口|前提和来源|操作与输入|后果',
  R:'动作|字段或主题|生效处|条件|规则及边界',
  D:'动作|来源类型|业务数据|具体来源',
  F:'动作|结果类型|反馈位置|条件|实际反馈',
  E:'动作|读写方式|对象|变化或使用细节',
  L:'起始动作|目标动作|有方向的影响及其范围',
  I:'动作|发起方|接收方|操作|模式|映射|结果和消费',
  J:'目标|起点|动作|交接条件{携带数据}|动作|终点'
} as const;
type Kind=keyof typeof layouts;
type Loc=ReturnType<typeof citation>;
type Note={n:number;type:Kind;v:string[];refs:string[]};
export interface NoteInput {format:'notes.v1';snapshot_id:string;lines:string[]}
export interface Receipt {n:number;type:Kind;ids:string[];text:string;refs:string[];mode:'indexed'|'statement'}
export interface NoteIssue {n:number;reason:string}
export interface CompiledNotes {
  snapshot_id:string;input_digest:string;accepted:Receipt[];issues:NoteIssue[];suite:Payload|null
}
const idFor=(type:string,label:unknown)=>'host.notes.'+type+'.'+digest(label).slice(0,20);
const distinct=(s:string)=>s==='-'?[]:unique(s.split('、').map(x=>x.trim()).filter(Boolean));
const labels=(kind:Kind)=>layouts[kind].split('|');
function need(value:unknown,why:string):asserts value{if(!value)throw Error(why)}
const message=(e:unknown)=>e instanceof Error?e.message:String(e);
const terms=(s:string)=>s.trim().split(/[\s,，、]+/u).filter(Boolean);

export function noteIndex(project:Project){
  return {format:'notes.v1',snapshot_id:project.snapshot.snapshot_id,layouts,
    files:packet(project).files.map(({repo,path,lines},i)=>({key:'F'+(i+1),repo,path,lines}))};
}
const combined='输入与结果合并表述，未分栏';
function splitLine(line:string){
  const cells=line.trim().split('|').map(s=>s.trim());
  const type=cells.shift() as Kind,tail=cells.pop()??'';
  need(Object.hasOwn(layouts,type),'未知行类型');
  const size=labels(type).length;
  // Accept only unambiguous transport variants. Never infer a missing
  // action, object identity or state. A short operation has a single
  // combined narrative following the preconditions.
  if((type==='D'||type==='E'||type==='L'||type==='R'||type==='K')&&cells.length>size&&cells.every(s=>s))
    cells.splice(size-1,cells.length-size+1,cells.slice(size-1).join('，'));
  if((type==='A'||type==='B')&&cells.length===size-1)
    cells.splice(6,0,combined);
  need(cells.length===size||type==='A'&&cells.length===6||type==='J'&&cells.length>size&&cells.length%2===0,
    type+' 需要 '+size+(type==='J'?' 或更多偶数':'')+' 个业务栏，实收 '+cells.length);
  need(cells.every((s,i)=>s&&(!/^[-?]$/.test(s)||type==='O'&&i>=2||type==='R'&&i===0)),
    '业务栏为空或仅有占位符');
  const refs=unique(terms(tail));
  need(refs.length,'缺少行级证据');
  return {type,v:cells,refs};
}

// The same plain-language view is usable before and after compilation. No
// discovery plan, diagnostics, invented links or pooled sibling evidence here.
function prose({type,v,refs}:Omit<Note,'n'>){
  const names=type==='A'&&v.length===6?['领域/特性','动作名','主体','对象','业务说明','后续与边界']:labels(type);
  if(type==='J')while(names.length<v.length)names.splice(-1,0,names[3],names[4]);
  const joined=(type==='A'||type==='B')&&v[6]===combined;
  if(joined)names[7]='操作与结果';
  return v.flatMap((s,i)=>s==='-'||joined&&i===6?[]:[names[i].replace('{携带数据}','')+' '+s]).join('，')+' '+refs.join(' ');
}
export function readNote(line:string){
  try{return prose(splitLine(line))}catch{return line}
}
function readAll(project:Project,lines:string[],issues:NoteIssue[]){
  const {files}=noteIndex(project),locations=new Map<string,Loc>(),notes:Note[]=[];
  for(const [i,line] of lines.entries()){
    const n=i+1;
    try{
      need(typeof line==='string'&&line.trim()&&!/[\r\n]/.test(line),'每条事实限一行');
      const row=splitLine(line);
      assertFacts({body:row.v});
      if(row.type==='A'||row.type==='K'){
        const path=row.v[0].split('/');
        need(path.every(x=>x.trim()&&x.trim()!=='-'),'层级存在空名');
      }
      for(const ref of row.refs){
        if(locations.has(ref))continue;
        const m=/^F([1-9]\d*):([1-9]\d*)(?:-([1-9]\d*))?$/.exec(ref);
        need(m,'无效证据 '+ref);
        const file=files[Number(m[1])-1];
        need(file&&file.key==='F'+m[1],'文件不在快照 '+ref);
        const first=Number(m[2]),end=Number(m[3]??m[2]);
        need(first<=end&&end<=file.lines,ref+' 超出有效区间 1-'+file.lines);
        locations.set(ref,citation(project,file.repo,file.path,first,end));
      }
      notes.push({n,...row});
    }catch(e){issues.push({n,reason:message(e)})}
  }
  return {notes,locations};
}

// Ambiguous definitions invalidate all alternatives, never silently bind to
// the first writer. Repeated identical definitions merge their original spans.
function definitions(notes:Note[],issues:NoteIssue[]){
  const invalid=new Set<Note>();
  const scopes:[Kind[],number,string][]=[[['O'],0,'对象'],[['A','K'],1,'能力'],[['A','B'],1,'动作']];
  for(const [types,field,label] of scopes){
    const groups=Map.groupBy(notes.filter(x=>types.includes(x.type)),x=>x.v[field]);
    for(const [name,rows] of groups){
      // Multiple entries may lead to the same capability. A K inventory
      // and its detailed A must agree on their entire label path.
      const signature=(x:Note)=>label==='能力'?digest(x.v[0].split('/').map(p=>p.trim())):digest([x.type,x.v]);
      if(new Set(rows.map(signature)).size<=1)continue;
      for(const row of rows){
        if(!invalid.has(row))issues.push({n:row.n,reason:label+' 同名冲突，需限定名称 '+name});
        invalid.add(row);
      }
    }
  }
  return notes.filter(x=>!invalid.has(x));
}
function flowFor(row:Note,action:(name:string)=>Payload){
  const {v,refs}=row,steps:Payload[]=[],produced=new Set<string>();
  let needs:string[]=[];
  for(let i=2;i<v.length-1;i+=2){
    const b=action(v[i]),step_id='s'+(steps.length+1);
    const step:Payload={step_id,behavior_id:b.id,needs,provides:[],next:[]};
    need(steps.at(-1)?.behavior_id!==b.id,'连续同名动作未证明是两步，需明确不同动作或仅保留局部反馈');
    steps.push(step);
    if(i+2>=v.length-1)continue;
    const m=/^([^{}]+?)(?:\{([^{}]+)\})?$/u.exec(v[i+1]);
    need(m&&m[1].trim(),'交接条件或携带值格式错误');
    const when=m[1].trim();
    needs=m[2]?distinct(m[2]):[];
    if(m[2])need(needs.length,'空的交接值');
    step.provides=needs.filter(x=>!produced.has(x));
    for(const x of needs)produced.add(x);
    step.next.push({when,to_step:'s'+(steps.length+1),refs});
  }
  return {id:idFor('j',v),goal:v[0],start:v[1],end:v.at(-1),steps,gaps:[]};
}

export function compileNotes(project:Project,input:NoteInput):CompiledNotes{
  const {snapshot_id}=project.snapshot;
  need(project.snapshot.profile==='general'&&Object.values(project.sources).every(x=>x.meta.adapter==='source'),
    '轻量事实需要 general 和固定的 source 快照');
  need(input?.format==='notes.v1'&&input.snapshot_id===snapshot_id&&Array.isArray(input.lines)&&
    Object.keys(input).every(k=>['format','snapshot_id','lines'].includes(k)),'事实批次格式或快照不匹配');
  const issues:NoteIssue[]=[],accepted:Receipt[]=[];
  const {notes,locations}=readAll(project,input.lines,issues);
  const rows=definitions(notes,issues),records=new Map<string,Payload>(),flows=new Map<string,Payload>();
  const comparisonKey=(item:Payload)=>digest({...item,refs:item.refs?
    unique(item.refs.map((key:string)=>digest(locations.get(key)))).sort():[]});
  const lookup=(kind:string,name:string,term:string)=>{
    const r=records.get(idFor(kind,name));
    need(r,term+' 未定义或冲突 '+name);
    return r;
  };
  const action=(name:string)=>lookup('b',name,'动作');
  const independent=new Set<string>();
  const declared=new Set(notes.filter(x=>x.type==='O').map(x=>x.v[0]));
  const object=(name:string)=>lookup('o',name,'对象');
  // Apply edits atomically: shape-check a clone before exposing a nested
  // observation, rule, data source or effect to any subsequent line.
  const check=(dimension:Dimension,fields:Payload)=>{
    const shape=fieldsShape(dimension,true);
    if(!shape(fields)){
      const err=shape.errors[0];
      throw Error(dimension+err.instancePath+' '+err.keyword+' '+JSON.stringify(err.params));
    }
  };
  function apply(types:Kind[],fn:(x:Note,add:(dim:Dimension,id:string,fields:Payload)=>Payload)=>string[]){
    for(const row of rows.filter(x=>types.includes(x.type))){
      const {n,type,refs}=row;
      const changes=new Map<string,Payload>();
      const add=(dimension:Dimension,id:string,fields:Payload)=>{
        check(dimension,fields);
        const old=records.get(id);
        const next={id,dimension,fields,refs:unique([...(old?.refs??[]),...refs]),gaps:[...old?.gaps??[]]};
        changes.set(id,next);
        return next;
      };
      try{
        const ids=fn(row,add);
        for(const [id,next] of changes)records.set(id,next);
        accepted.push({n,type,ids,text:prose(row),refs,mode:ids.length?'indexed':'statement'});
      }catch(e){issues.push({n,reason:message(e)})}
    }
  }
  apply(['O'],({v},add)=>[add('objects',idFor('o',v[0]),{name:v[0],identity:[v[1]],
    states:distinct(v[2]),...(v[3]!=='-'&&{attributes:[v[3]]})}).id]);
  apply(['K','A'],({v,type},add)=>{
    const [domain,...feature_path]=v[0].split('/').map(x=>x.trim());
    // With a flat classification, the capability is its own leaf. Do
    // not add an extra product grouping or claim a separately found level.
    const name=v[1],id=idFor('k',name),existing=records.get(id);
    // A cited summary may stand on its own. Do not synthesize object
    // identities and do not turn an ambiguous object into a typed link.
    if(type==='A'){
      const main=v[3].split('、')[0].trim();
      need(main,'对象列表的首项为空');
      const missing=!records.has(idFor('o',v[3]))&&!records.has(idFor('o',main));
      if(missing)need(!declared.has(main)&&!declared.has(v[3]),'已声明对象有冲突 '+v[3]);
      if(missing||v.length===6){independent.add(name);return []}
    }
    const entries=unique([...(existing?.fields.entries??[]),type==='A'?v[4]:v[2]]);
    const cap=add('capabilities',id,{domain,feature_path:feature_path.length?feature_path:[name],name,entries,aliases:[],
      depth:type==='A'||existing?.fields.depth==='detailed'?'detailed':'inventory'});
    return type==='A'?addAction(v,cap,add):[cap.id];
  });
  function addAction(v:string[],cap:Payload,add:(dim:Dimension,id:string,fields:Payload)=>Payload){
    const [,name,actor,entity,entry,before,input,after]=v;
    // A list is explicit. Use only the first literal object as the index
    // key, keep the full list on the action and never infer additional effects.
    const obj=records.get(idFor('o',entity))??object(entity.split('、')[0].trim());
    const captured=obj.fields.name===entity?input:'涉及对象（按原文）'+entity+'。'+input;
    const c=add('contexts',idFor('c',name),{actor,configuration:[],prerequisites:[before]});
    const b=add('behaviors',idFor('b',name),{capability_id:cap.id,context_id:c.id,object_id:obj.id,
      entry,before,input:captured,action:name,rule_ids:[],observations:[],after});
    if(v[6]===combined)b.gaps=unique([...b.gaps,'操作输入与结果未分栏，原文合并保留。']);
    if(obj.fields.name!==entity)b.gaps=unique([...b.gaps,'按首个具名对象索引，其他对象的具体读写关系未在此句分别绑定。']);
    return [cap.id,c.id,b.id];
  }
  apply(['B'],({v},add)=>{
    const cap=lookup('k',v[0],'能力');
    return addAction(v,add('capabilities',cap.id,{...cap.fields,depth:'detailed',entries:unique([...cap.fields.entries,v[4]])}),add);
  });
  apply(['D','F','E'],({type,v,refs},add)=>{
    if(independent.has(v[0])){
      const x=type==='F'?['success','invalid','denied','conflict','empty','cancelled','failure','expired','partial','pending']:
        type==='D'?['existing','input','session','response','configuration','external']:
          ['read','create','update','delete','publish','consume'];
      need(x.includes(v[1]),'未知分项类型 '+v[1]);
      return [];
    }
    const b=action(v[0]),target=type==='D'?records.get(b.fields.context_id)!:b;
    const fields={...target.fields};
    const [key,item]=type==='F'?['observations',{outcome:v[1],where:v[2],when:v[3],what:v[4],refs}] as const:
      type==='D'?['data_dependencies',{behavior_id:b.id,kind:v[1],data:v[2],source:v[3],refs}] as const:
        ['effects',{access:v[1],object_id:object(v[2]).id,detail:v[3]}] as const;
    need(!(fields[key]??[]).some((x:Payload)=>comparisonKey(x)===comparisonKey(item)),'重复的分项事实');
    fields[key]=[...(fields[key]??[]),item];
    return [add(target.dimension,target.id,fields).id];
  });
  apply(['R'],({v},add)=>{
    if(independent.has(v[0]))return [];
    const b=v[0]==='-'?null:action(v[0]);
    const rule=add('rules',idFor('r',v),{subject:v[1],layer:v[2],when:v[3],effect:v[4]});
    if(b)b.fields.rule_ids=unique([...b.fields.rule_ids,rule.id]);
    return [rule.id,...(b?[b.id]:[])];
  });
  apply(['I'],({v},add)=>{
    if(independent.has(v[0])){
      need(['sync','async','unknown'].includes(v[4]),'交互模式无效');
      return [];
    }
    return [add('interactions',idFor('i',v),{behavior_id:action(v[0]).id,
    sender:v[1],receiver:v[2],operation:v[3],mode:v[4],correlation:[],mapping:[v[5]],rule_ids:[],result:v[6]}).id];
  });
  apply(['L'],({v},add)=>{
    const from_id=action(v[0]).id,to_id=action(v[1]).id;
    need(from_id!==to_id,'影响两端不能是同一操作');
    return [add('relations',idFor('l',v),{from_id,to_id,kind:'affects',reason:v[2]}).id];
  });
  apply(['J'],row=>{
    const flow=flowFor(row,action);
    need(!flows.has(flow.id),'重复的旅程');
    flows.set(flow.id,flow);
    return [flow.id];
  });
  accepted.sort((a,b)=>a.n-b.n);
  issues.sort((a,b)=>a.n-b.n);
  const report={snapshot_id,input_digest:digest(input),accepted,issues};
  const caps=[...records.values()].filter(x=>x.dimension==='capabilities');
  if(!caps.length)return {...report,suite:null};
  const sources=(keys:string[])=>Object.fromEntries(unique(keys).map(k=>[k,locations.get(k)!]));
  const parts={notes:{format:'semantic.v2',snapshot_id,sources:sources(accepted.filter(x=>x.ids.length).flatMap(x=>x.refs)),
    records:[...records.values()],flows:[...flows.values()]}};
  // This is an assembly inventory, not an independently measured denominator.
  const features=Array.from(Map.groupBy(caps,c=>digest([c.fields.domain,c.fields.feature_path[0]])).values(),group=>({
    domain:group[0].fields.domain,name:group[0].fields.feature_path[0],
    capabilities:group.map(({id,fields,refs})=>({id,name:fields.name,refs}))
  }));
  const roots=packet(project).files.map(({repo,path})=>({repo,path}));
  const journeys=[...flows.values()].map(f=>({id:f.id,goal:f.goal,refs:f.steps[0].next[0].refs}));
  const plan={format:'discovery.v3',snapshot_id,
    sources:sources([...caps,...journeys].flatMap(x=>x.refs)),
    tasks:[{id:'notes',title:'跨批事实汇总',scope:'固定源码清单，目录由可用事实生成，未独立验证召回率。',roots,features,journeys}]};
  const statements=accepted.map(r=>({
    type:r.type,body:r.text.slice(0,-1-r.refs.join(' ').length),record_ids:r.ids,
    sources:r.refs.map(key=>locations.get(key)!)
  }));
  return {...report,suite:{format:'product.v1',plan,parts,statements}};
}
