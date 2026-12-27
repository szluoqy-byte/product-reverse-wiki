import type {Id} from '../shared/domain.ts';
import type {IndexedFact,Lookup,Journey,Sections} from './engine.ts';
import type {catalog,Paging,Page} from './wiki-catalog.ts';
import type {ToolInput} from './wiki-tools.ts';
import {ensure} from './util.ts';
import {page,citation} from './wiki-catalog.ts';

interface Context {
  record:IndexedFact; catalog:ReturnType<typeof catalog>; get:(id:string)=>IndexedFact;
  lookup:Lookup; describe:()=>Partial<Sections>
}
export type ViewParams=Paging & {id:string; view?:string;field?:string};

const unique=<T>(xs:T[])=>[...new Set(xs)];
const publicRecord=({preparation,check,verification_path,...record}:IndexedFact & {preparation?:unknown;check?:unknown;verification_path?:unknown})=>citation(record);

// Overview is deliberately a projection, not a serialized describe() result.
function overview({record,catalog,get,describe,lookup}:Context) {
  const card=catalog.card(record),kind=card.kind;
  const s=describe(),actions=s.behaviors??[],contexts=s.contexts??[];
  const counts:Record<string,number>={actions:actions.length,rules:s.rules?.length??0,interfaces:s.interactions?.length??0,
    journeys:s.journeys?.length??0};
  const sections=['overview'];
  for(const name of ['actions','rules','interfaces'])if(counts[name])sections.push(name);
  for(const name of ['conditions','data','lifecycle']) {
    if(name==='conditions'&&!contexts.some(c=>c.conditions?.length))continue;
    if(name==='data'&&!contexts.some(c=>c.data_dependencies?.length)&&kind!=='object')continue;
    if(name==='lifecycle'&&!actions.some(b=>b.changes?.length)&&kind!=='object')continue;
    if(lookup('explain',name).total)sections.push(name);
  }
  const result={...card,available_sections:sections,counts};
  if(kind!=='journey')sections.push('record');
  if(kind==='feature') {
    const {entries,aliases,goals}=record;
    return {...result,entries,aliases,actors:unique(contexts.map(c=>c.actor)),
      rule_layers:unique((s.rules??[]).map(r=>r.layer)),
      goals:goals?.map(({actor,goal,scope,result})=>({actor,goal,scope,result})),
      ...preview('objects',s.objects??[],row=>row.name),
      ...preview('journeys',s.journeys??[],row=>row.goal)};
  }
  if(kind==='object') {
    const {identity,states,attributes}=record;
    const operations=lookup('impact').results.flatMap(x=>x.operations);
    const features=unique(actions.map(b=>b.capability_id)).map(id=>({id,title:get(id).name!}));
    return {...result,identity,states,attributes,...preview('features',features,row=>row.title),operation_count:operations.length,
      access:unique(operations.map(x=>x.access)),
      interpretation:operations.length?'关联动作与明确读写分列。用 wiki_related 的 operations 查看操作。':
        '本版未提取明确读写。关联行为不能单独证明对象已读写或未被使用。'};
  }
  if(kind==='journey') {
    sections.push('steps');
    const {start,end,steps,readback}=record as Journey;
    return {...result,start,end,readback,first_step:steps[0].step_id,
      outline:steps.map(({step_id,behavior_id,next})=>({step_id,action:get(behavior_id).action,
        next:next.map(n=>n.to_step),...(next.some(n=>n.exception)&&{has_exception:true})})),
      interpretation:'按 next 读取条件与分支，数组顺序不代表执行顺序。'};
  }
  // A field or API hit is already specific. Surface that fact, not its siblings.
  const {kind:relation_kind,...fact}=publicRecord(record);
  return {...result,...fact,relation_kind};
}

function preview<T extends Id>(relation:string,rows:T[],title:(row:T)=>string) {
  return {[relation]:rows.slice(0,3).map(row=>({id:row.id,title:title(row)})),
    ...(rows.length>3&&{[relation+'_total']:rows.length,[relation+'_more']:{tool:'wiki_related',relation}})};
}

export function readEntry(ctx:Context,opts:ToolInput<'wiki_read'>,readSection:(opts:ViewParams)=>Page<object>,
  readJourney:()=>{steps:{step_id:string}[];goal:string;readback?:unknown}) {
  const {record,catalog}=ctx;
  const section=opts.section??(opts.step_id?'steps':opts.field?'rules':'overview');
  ensure(!opts.field||section==='rules','field 仅适用于 rules');
  ensure(!opts.step_id||section==='steps','step_id 仅适用于 steps');
  const isJourney=catalog.kindOf(record.id)==='journey';
  if(section==='overview')return {section,...page([record],opts,()=>overview(ctx))};
  if(section==='steps'){
    ensure(isJourney,'steps 需要旅程 ID。用 wiki_related 的 journeys 查询关联旅程');
    const flow=readJourney();
    const rows=flow.steps.filter(s=>!opts.step_id||opts.step_id===s.step_id);
    return {section,goal:flow.goal,readback:flow.readback,
      ...(opts.step_id&&!rows.length&&{available_steps:flow.steps.map(s=>s.step_id)}),
      ...page(rows,opts)};
  }
  ensure(!isJourney||section!=='record','旅程用 overview 看主线，用 steps 读带条件的步骤');
  return {section,...readSection({...opts,view:section})};
}

// A shared entry or participation in a flow is a clue. Only the separate causes
// query reports qualified writes and reads, including timing and exceptions.
export function neighbors({record,catalog,describe,get,lookup}:Context,opts:ToolInput<'wiki_related'>,readImpact:(opts:ViewParams)=>Page<object>) {
  const {relation}=opts;
  const views:Record<string,string>={links:'links',operations:'objects',causes:'causes'};
  const view=views[relation??''];
  if(view)return {relation,...readImpact({...opts,view})};
  const wantedKinds:Record<string,string>={features:'feature',objects:'object',journeys:'journey'};
  const wanted=wantedKinds[relation??''];
  const targets=new Map<string,ReturnType<Context["catalog"]["card"]> & {paths:object[]}>();
  function add(id:string,path:object) {
    const kind=catalog.kindOf(id);
    if(id===record.id||kind==='detail'||(wanted&&wanted!==kind))return;
    if(!targets.has(id))targets.set(id,{...catalog.card(get(id)),paths:[]});
    targets.get(id)!.paths.push(path);
  }
  for(const item of lookup('related').results)for(const path of item.paths) {
    const impact=get(path.via)?.impact;
    add(item.id,{...citation(path),...(impact&&{when:impact.when,except:impact.except,timing:impact.timing,scope:impact.scope})});
  }
  const s=describe();
  const via=(kind:string,b:IndexedFact,reason:string)=>({kind,via:b.id,reason,basis:b.basis,gaps:b.gaps});
  const actions=unique([...(s.behaviors??[]),...catalog.actionsFor(record.id)]);
  for(const b of actions) {
    if(!targets.has(b.capability_id))add(b.capability_id,via('action',b,b.action+' · 所属功能'));
    if(!targets.has(b.object_id))add(b.object_id,via('object',b,b.action+' · 关联对象'));
    for(const effect of b.effects??[])if(!targets.has(effect.object_id))
      add(effect.object_id,via(effect.access,b,effect.detail));
  }
  for(const o of s.objects??[])if(!targets.has(o.id)){
    const dep=(s.contexts??[]).flatMap(c=>c.data_dependencies??[]).find(d=>d.object_id===o.id);
    if(dep)add(o.id,via('data_dependency',get(dep.behavior_id),dep.data+' · '+dep.source));
  }
  const ids=new Set(actions.map(b=>b.id));
  for(const j of s.journeys??[])if(!targets.has(j.id)) {
    const step=j.steps.find(st=>ids.has(st.behavior_id));
    if(step)add(j.id,via('step',get(step.behavior_id),'参与旅程步骤 '+step.step_id));
  }
  const rows=[...targets.values()];
  const groups:Record<string,number>={};
  for(const row of rows)groups[row.kind]=(groups[row.kind]??0)+1;
  return {relation,groups,interpretation:'仅说明已有关系。paths 中的 via 指向依据条目，不能据此判定本次必受影响。',
    ...page(rows,opts)};
}
