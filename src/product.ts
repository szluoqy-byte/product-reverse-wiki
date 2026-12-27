import type * as Wiki from '../shared/knowledge.ts';
// A plan contains the agent's discoveries, never a product-specific extractor.
import {readFileSync,existsSync,lstatSync} from 'node:fs';
import {join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import Ajv2020 from 'ajv/dist/2020.js';
import planShape from '../schemas/discovery.schema.json' with {type:'json'};
import {inputShape,isNewPlan,semanticFormat} from './schema.ts';
import {assertFacts} from './boundary.ts';
import {checkSource,packet} from './host.ts';
import {digest,unique} from './source.ts';
import {mapFactRefs} from './facts.ts';

const ajv=new Ajv2020();
const checkPlan=ajv.compile(planShape);
const targets=(t:Wiki.Payload)=>[...t.features.flatMap((f:Wiki.Payload)=>f.capabilities),...t.journeys];
const match=(f:Wiki.Payload,root:Wiki.Payload)=>f.repo===root.repo && (f.path===root.path || f.path.startsWith(root.path+'/'));
function checked(fn:import("ajv").ValidateFunction,key:string,value:Wiki.Payload) {
  if(!fn(value)) {
    const err=fn.errors![0];
    throw Error(key+' 格式错误 '+err.instancePath+' '+err.message+' '+JSON.stringify(err.params));
  }
}
function assert(ok:unknown,msg:string) { if(!ok) throw Error(msg); }
function read(dir:string,key:string) {
  const path=join(dir,key+'.json');
  assert(lstatSync(path).isFile(),'仅允许工作目录中的普通数据文件 '+key);
  return JSON.parse(readFileSync(path,'utf8'));
}

export function validatePlan(project:Wiki.Project,plan:Wiki.Payload) {
  checked(checkPlan,'plan',plan);
  if(isNewPlan(plan))assertFacts(plan.tasks,'/plan/tasks');
  assert(project.snapshot.profile==='general' && Object.values(project.sources).every(s=>s.meta.adapter==='source'),
    '全产品任务须使用通用源码清单');
  assert(plan.snapshot_id===project.snapshot.snapshot_id,'计划快照不一致');
  const {files}=packet(project);
  const cache=new Map(),covered=new Set(),ids=new Set(['plan','connections']);
  for(const [name,ref] of Object.entries<Wiki.Payload>(plan.sources)) {
    const source=Object.hasOwn(project.sources,ref.repo)&&project.sources[ref.repo];
    try {checkSource(project,{...ref,blob:(source as Wiki.SourceFiles|undefined)?.blobs?.get(ref.path)},cache);}
    catch(err){throw Error('计划来源 '+name+' · '+(err instanceof Error?err.message:String(err)));}
  }
  const tasks=plan.tasks.map((task:Wiki.Payload)=>{
    assert(!ids.has(task.id),'任务 ID 重复或保留 '+task.id);
    ids.add(task.id);
    const selected=new Set();
    for(const root of task.roots) {
      const matches=files!.filter(f=>match(f,root));
      assert(matches.length,'任务目录超出生产范围 '+root.repo+'/'+root.path);
      for(const f of matches) {covered.add(f);selected.add(f);}
    }
    for(const item of targets(task)) {
      assert(item.id.startsWith('host.'+task.id+'.') && !ids.has(item.id),'计划 ID 重复或归属错误 '+item.id);
      ids.add(item.id);
      for(const key of item.refs) assert(Object.hasOwn(plan.sources,key),'计划缺少来源 '+key);
    }
    return {id:task.id,title:task.title,files:selected.size,domains:unique(task.features.map((f:Wiki.Payload)=>f.domain)),
      features:task.features.length,capabilities:task.features.flatMap((f:Wiki.Payload)=>f.capabilities).length,
      journeys:task.journeys.length,output:task.id+'.json'};
  });
  return {snapshot_id:plan.snapshot_id,plan_digest:digest(plan),tasks,files:files!.length,
    unassigned:files!.filter(f=>!covered.has(f)).map(f=>({repo:f.repo,path:f.path}))};
}

export function dispatch(project:Wiki.Project,dir:string):ReturnType<typeof validatePlan>&{pending:string[];submitted:string[]}
export function dispatch(project:Wiki.Project,dir:string,id:string):{snapshot_id:string;plan_digest:string;task:{id:string;title:string};sources:import("../shared/host.ts").Sources;output:string;neighbors:Wiki.Payload[];files:import('./host.ts').SelectedFile[]}
export function dispatch(project:Wiki.Project,dir:string,id?:string) {
  const plan=read(dir,'plan'), info=validatePlan(project,plan);
  const pending=plan.tasks.filter((t:Wiki.Payload)=>!existsSync(join(dir,t.id+'.json'))).map((t:Wiki.Payload)=>t.id);
  const present=plan.tasks.filter((t:Wiki.Payload)=>!pending.includes(t.id));
  if(!id) return {...info,pending,submitted:present.map((t:Wiki.Payload)=>t.id)};
  const task=plan.tasks.find((t:Wiki.Payload)=>t.id===id);
  assert(task,'未知任务 '+id);
  const refs=unique(targets(task).flatMap(item=>item.refs));
  return {snapshot_id:plan.snapshot_id,plan_digest:info.plan_digest,task,
    sources:Object.fromEntries(refs.map(k=>[k,plan.sources[k]])),output:id+'.json',
    neighbors:plan.tasks.filter((t:Wiki.Payload)=>t!==task).map((t:Wiki.Payload)=>({id:t.id,title:t.title,targets:targets(t).map(({refs,...row})=>row)})),
    files:packet(project).files!.filter(f=>task.roots.some((root:Wiki.Payload)=>match(f,root)))};
}

export function readSuite(project:Wiki.Project,dir:string) {
  const plan=read(dir,'plan');
  validatePlan(project,plan); // validate names before using them as paths
  const parts:Wiki.Payload={};
  for(const {id} of plan.tasks) {
    assert(existsSync(join(dir,id+'.json')),'任务未交付 '+id);
    parts[id]=read(dir,id);
  }
  if(existsSync(join(dir,'connections.json'))) parts.connections=read(dir,'connections');
  return {format:'product.v1',plan,parts};
}

// A source alias has file-local scope. Canonicalize it by the full span and
// anchor, then rewrite every reference including flow edges and proof roles.
export function mergeSuite(project:Wiki.Project,suite:Wiki.Payload) {
  const {plan,parts}=suite, scan=validatePlan(project,plan);
  assert(!scan.unassigned.length,'仍有 '+scan.unassigned.length+' 个文件未分配，请先运行 dispatch');
  assert(parts && typeof parts==='object' && !Array.isArray(parts),'没有任务结果');
  const order=plan.tasks.map((t:Wiki.Payload)=>t.id);
  const format=semanticFormat(plan),checkPart=inputShape(format);
  if(Object.hasOwn(parts,'connections')) order.push('connections');
  assert(Object.keys(parts).every(k=>order.includes(k)),'存在计划外的任务');
  const rows=new Map(),sources:Wiki.Payload={},owners=new Map(),merged=[],flows=[],excluded=new Map();
  const planned=new Map<string,Wiki.Payload>(plan.tasks.flatMap((task:Wiki.Payload)=>task.features.flatMap((f:Wiki.Payload)=>
    f.capabilities.map((c:Wiki.Rows["capabilities"])=>[c.id,{domain:f.domain,feature:f.name}]))));
  const origin=new Map();
  function remember(id:string,part:string) {
    if(!origin.has(id)) origin.set(id,[]);
    assert(!origin.get(id).includes(part),part+' 内重复 ID '+id);
    origin.get(id).push(part);
  }
  for(const part of order) {
    assert(Object.hasOwn(parts,part),'任务未交付 '+part);
    const input=parts[part];
    checked(checkPart!,part,input);
    if(isNewPlan(plan))assertFacts(input,'/parts/'+part);
    assert(input.snapshot_id===plan.snapshot_id,'任务快照不一致 '+part);
    for(const decision of input.out_of_scope??[]) {
      const task=plan.tasks.find((t:Wiki.Payload)=>t.id===part);
      const item=task&&targets(task).find(i=>i.id===decision.id);
      assert(item&&!excluded.has(decision.id),'范围排除项必须是当前任务内唯一的计划目标 '+decision.id);
      excluded.set(item.id,{...decision,task:part,title:item.name??item.goal,refs:item.refs});
    }
    const refs=new Map();
    for(const [alias,r] of Object.entries<Wiki.Payload>(input.sources)) {
      const key='s'+digest([r.repo,r.path,r.start,r.end,r.anchor]);
      refs.set(alias,key);
      sources[key]=r;
    }
    const rewrite=(keys:string[])=>unique(keys.map(k=>{
      assert(refs.has(k),part+' 未定义本地来源 '+k);
      return refs.get(k);
    }));
    for(const item of input.records) {
      const {id,dimension,fields}=item;
      remember(id,part);
      const target=planned.get(id);
      if(target) assert(dimension==='capabilities' && fields.domain===target.domain &&
        fields.feature_path?.includes(target.feature),'已规划能力的领域或特性不一致 '+id);
      assert(!owners.has(id) || owners.get(id)===dimension,'同 ID 跨维冲突 '+id);
      owners.set(id,dimension);
      const row={...item,fields:mapFactRefs(item,rewrite).fields,refs:rewrite(item.refs)};
      if(!rows.has(id)) rows.set(id,row);
      else {
        const prior=rows.get(id);
        assert(isDeepStrictEqual(row.fields,prior.fields),'同 ID 知识冲突，需核实后重交 '+id);
        prior.refs=unique([...prior.refs,...row.refs]);
        prior.gaps=unique([...prior.gaps,...row.gaps]);
        merged.push(id);
      }
    }
    for(const flow of input.flows) {
      remember(flow.id,part);
      assert(!owners.has(flow.id),'旅程 ID 冲突 '+flow.id);
      owners.set(flow.id,'journeys');
      const copy=structuredClone(flow);
      for(const s of copy.steps) for(const n of s.next) n.refs=rewrite(n.refs);
      const relation=copy.readback??copy.check;
      if(relation) for(const [k,v] of Object.entries<string[]>(relation.refs)) relation.refs[k]=rewrite(v);
      flows.push(copy);
    }
  }
  for(const t of plan.tasks) for(const item of targets(t)){
    const kind=item.goal?'journeys':'capabilities';
    assert(!(excluded.has(item.id)&&owners.has(item.id)),'同一目标不能既排除又交付 '+item.id);
    if(owners.has(item.id)) assert(owners.get(item.id)===kind && origin.get(item.id).includes(t.id),
      '计划交付的维度或任务不匹配 '+item.id);
  }
  const candidates={format,snapshot_id:plan.snapshot_id,sources,records:[...rows.values()],flows};
  return {candidates,plan,scan,merged:unique(merged),origin:Object.fromEntries(origin),excluded,
    part_digests:Object.fromEntries(order.map((id:string)=>[id,digest(parts[id])]))};
}
