import type * as Wiki from '../shared/knowledge.ts';
import {dimensions,unique} from './source.ts';
import {objectIndex} from './objects.ts';

const ids=(rows:Wiki.Payload[])=>rows.map(row=>row.id);
const normalized=(s:string|undefined)=>s!.normalize('NFKC').replace(/\s+/gu,' ').trim().toLowerCase();

// Internal coverage answers "what did we do with the plan?", not recall.
// Every drill-down keeps IDs and ownership so a host can resume individual tasks.
export function assess(k:Wiki.Knowledge,e:Wiki.Evidence,merged:Wiki.Payload,project:Wiki.Project) {
  const {plan,scan,origin,excluded}=merged;
  const byId=new Map<string,Wiki.IndexedFact>(dimensions.flatMap(d=>k[d].map(row=>[row.id,row])));
  const locations=new Map(e.evidence.map(row=>[row.id,row]));
  const needs:Wiki.Payload[]=[],proposals=[],wording:Wiki.Payload[]=[];
  function flag(task:string,dimension:string,id?:string,why?:string) {
    needs.push({task,dimension,id,why});
  }
  const checkIds=new Set([...e.semantic!.flows.filter((f:Wiki.Payload)=>f.check),...k.journeys.filter(j=>j.readback)].map(f=>f.id));
  const planned=new Set();
  const tasks=plan.tasks.map((task:Wiki.Payload)=>{
    const accepted=(r:Wiki.Payload)=>!excluded.has(r.id);
    const capabilities=task.features.flatMap((f:Wiki.Payload)=>f.capabilities).filter(accepted);
    const journeys=task.journeys.filter(accepted);
    for(const c of capabilities) {
      planned.add(c.id);
      const row=byId.get(c.id);
      if(!row) flag(task.id,'capabilities',c.id,'已发现但尚未交付 · '+c.name);
      else if(normalized(row.name)!==normalized(c.name)) wording.push({task:task.id,id:c.id,planned:c.name,submitted:row.name});
    }
    for(const j of journeys) {
      planned.add(j.id);
      if(!byId.has(j.id)) flag(task.id,'journeys',j.id,'尚未连通 · '+j.goal);
      else if(normalized(byId.get(j.id)!.goal)!==normalized(j.goal))
        wording.push({task:task.id,id:j.id,planned:j.goal,submitted:byId.get(j.id)!.goal});
    }
    const features=task.features.map((f:Wiki.Payload)=>({domain:f.domain,name:f.name,
      planned:ids(f.capabilities.filter(accepted)),present:ids(f.capabilities).filter(id=>byId.has(id))}))
      .filter((f:Wiki.Payload)=>f.planned.length);
    const counts=Object.fromEntries(dimensions.map(d=>[d,k[d].filter(r=>origin[r.id].includes(task.id)).length]));
    return {task:task.id,title:task.title,features,counts,
      capabilities:capabilities.length,delivered:capabilities.filter((c:Wiki.Rows["capabilities"])=>byId.has(c.id)).length,
      journeys:journeys.length,connected:journeys.filter((j:Wiki.Rows["journeys"])=>byId.has(j.id)).length};
  });
  const capIds=new Set(ids(k.capabilities)),linked=new Set(),cross=[];
  for(const row of k.relations) {
    const {from_id:a,to_id:b}=row;
    if(!origin[a].some((t:string)=>origin[b].includes(t))) cross.push(row.id);
    if(capIds.has(a)&&capIds.has(b)&&a!==b){linked.add(a);linked.add(b);}
  }
  const uses=new Set([...k.behaviors,...k.interactions].flatMap(r=>r.rule_ids));
  for(const link of k.relations) if(link.kind==='uses_rule') uses.add(link.to_id);
  const inFlows=new Set(k.journeys.flatMap(j=>j.steps.map(s=>byId.get(s.behavior_id)!.capability_id)));
  const byCap=k.behaviors.reduce((m,row)=>m.set(row.capability_id,[...(m.get(row.capability_id)??[]),row]),new Map());
  const multi=new Set(),crossInteractions:string[]=[];
  for(const x of k.interactions) {
    const repos=new Set(x.evidence_ids.map(id=>locations.get(id)!.repo));
    if(repos.size>1) crossInteractions.push(x.id);
  }
  for(const c of k.capabilities) {
    const behaviors=byCap.get(c.id)??[];
    if(c.depth!=='detailed') flag(origin[c.id][0],'behaviors',c.id,'仅盘点 · '+c.name);
    for(const b of behaviors) if(!b.observations.length)
      flag(origin[b.id][0],'behaviors',b.id,'没有已定位的观察点');
    const related=[c,...behaviors,...k.interactions.filter(x=>behaviors.some((b:Wiki.Rows["behaviors"])=>b.id===x.behavior_id))];
    if(new Set(related.flatMap(r=>r.evidence_ids.map((id:string)=>locations.get(id)!.repo))).size>1) multi.add(c.id);
    if(!linked.has(c.id)&&!inFlows.has(c.id)) flag(origin[c.id][0],'relations',c.id,'未关联其他能力或旅程，检查是否独立入口');
  }
  const usedContexts=new Set(k.behaviors.map(b=>b.context_id)),usedObjects=new Set(k.behaviors.flatMap(b=>
    [b.object_id,...(b.effects??[]).map(x=>x.object_id)]));
  for(const c of k.contexts)for(const dep of c.data_dependencies??[])if(dep.object_id)usedObjects.add(dep.object_id);
  for(const [dim,set] of [['rules',uses],['contexts',usedContexts],['objects',usedObjects]] as const) {
    for(const row of k[dim as Wiki.Dimension]) if(!set.has(row.id)) flag(origin[row.id][0],dim,row.id,'尚未被行为或交互引用，核查适用范围');
  }
  const {byRoot,representations,root}=objectIndex(k);
  for(const dim of ['capabilities','objects','interactions']) {
    const groups=new Map();
    for(const row of k[dim as Wiki.Dimension]) {
      const key=normalized(dim==='interactions'?(row as Wiki.Interaction).operation:(row as Wiki.Feature).name);
      if(!groups.has(key)) groups.set(key,[]);
      groups.get(key).push(row.id);
    }
    for(const [label,rows] of groups) if(new Set(rows.map(root)).size>1 && new Set(rows.flatMap((id:string)=>origin[id])).size>1)
      proposals.push({dimension:dim,label,ids:rows,reason:'跨任务同名，仅提示复核'});
  }
  const repos=Object.entries(project.sources).map(([repo,s])=>{
    const used=new Set(e.evidence.filter(x=>x.repo===repo).map(x=>x.path));
    return {repo,selected:s.files.size,cited:used.size,uncited:[...s.files.keys()].filter(f=>!used.has(f)),
      skipped:s.coverage.skipped,unmatched:s.coverage.unmatched};
  });
  const dimensionsReport:Record<string,Wiki.Payload>=Object.fromEntries(dimensions.map(d=>[d,{count:k[d].length}]));
  Object.assign(dimensionsReport.capabilities,{expanded:ids(k.capabilities.filter(c=>c.depth==='detailed')),multi_repo:[...multi]});
  Object.assign(dimensionsReport.contexts,{used:[...usedContexts]});
  if(k.purpose)dimensionsReport.contexts.data_dependencies=k.contexts.reduce((n,c)=>n+(c.data_dependencies?.length??0),0);
  Object.assign(dimensionsReport.objects,{groups:byRoot.size,representations:ids(representations),
    identified:ids(k.objects.filter(o=>o.identity.length)),with_states:ids(k.objects.filter(o=>o.states.length)),
    with_attributes:ids(k.objects.filter(o=>o.attributes?.length)),with_associations:ids(k.objects.filter(o=>o.associations?.length))});
  Object.assign(dimensionsReport.rules,{used:ids(k.rules.filter(r=>uses.has(r.id)))});
  Object.assign(dimensionsReport.behaviors,{with_observations:ids(k.behaviors.filter(b=>b.observations.length)),
    transitions:ids(k.behaviors.filter(b=>b.transition||b.changes?.some(t=>t.from_state!==t.to_state)))});
  Object.assign(dimensionsReport.relations,{cross_task:cross,linked_capabilities:[...linked]});
  Object.assign(dimensionsReport.interactions,{multi_repo:crossInteractions,
    single_repo:ids(k.interactions.filter(r=>!crossInteractions.includes(r.id)))});
  Object.assign(dimensionsReport.journeys,{with_readback:[...checkIds],linked_capabilities:[...inFlows],
    cross_task:ids(k.journeys.filter(j=>!origin[j.steps[0].behavior_id].some((task:string)=>
      j.steps.every(s=>origin[s.behavior_id].includes(task))))),
    with_branches:ids(k.journeys.filter(j=>j.steps.some(s=>s.next.length>1)))});
  const plannedFeatures=unique(tasks.flatMap((t:Wiki.Payload)=>t.features.map((f:Wiki.Payload)=>JSON.stringify([f.domain,f.name])))).length;
  return {snapshot_id:k.snapshot_id,plan_digest:scan.plan_digest,tasks,
    domains:unique(k.capabilities.map(c=>c.domain)),
    ...(k.purpose?{planned_features:plannedFeatures,features:unique(k.capabilities.map(c=>
      JSON.stringify([c.domain,...c.feature_path]))).length}:{features:plannedFeatures}),
    dimensions:dimensionsReport,unplanned:[...k.capabilities,...k.journeys].filter(r=>!planned.has(r.id)).map(r=>r.id),
    merged:merged.merged,review:proposals,wording,follow_up:needs,excluded:[...excluded.values()],repos};
}
