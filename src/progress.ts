import type * as Wiki from '../shared/knowledge.ts';
// Structural change within a single source-only inspection. No reference,
// rating or test corpus is an input. Count capabilities, not files or routes.
import {objectIndex} from './objects.ts';
import {digest} from './source.ts';

function inspectStage({knowledge:k,evidence:e}:Pick<Wiki.Bundle,"knowledge"|"evidence">) {
  const {origin,report}=e.product!;
  const {inspection}=report;
  const {byRoot,representations}=objectIndex(k);
  const objects=new Map(k.objects.map(o=>[o.id,digest([o.name,o.identity,o.states,o.attributes,o.associations])]));
  const roots=new Set(byRoot.keys()),views=new Map(representations.map(r=>[r.from_id,r.to_id]));
  const capabilities=new Set(k.capabilities.map(c=>c.id));
  const pairs=new Map();
  for(const {from_id:from,to_id:to,id} of k.relations) {
    if(from===to||!capabilities.has(from)||!capabilities.has(to))continue;
    const key=JSON.stringify([from,to]);
    if(!pairs.has(key)){
      const different=!origin[from].some((t:string)=>origin[to].includes(t));
      pairs.set(key,{from,to,cross_task:different,relations:[]});
    }
    pairs.get(key).relations.push(id);
  }
  // An inserted observation shifts array indices. Compare the text and
  // outcome in the same behavior. Never claim a rewrite is a resolution.
  const key=(id:string,n:number)=>JSON.stringify([id,n]);
  const linked=Map.groupBy(inspection.branches as Wiki.Payload[],x=>key(x.behavior_id,x.observation));
  const observations=new Map();
  let occurrences=0;
  for(const b of k.behaviors)for(const [i,o] of b.observations.entries()){
    if(!o.outcome||o.outcome==='success')continue;
    occurrences++;
    const fingerprint=digest([b.id,o.outcome,o.when,o.where,o.what]);
    const row=observations.get(fingerprint)??{behavior_id:b.id,capability_id:b.capability_id,
      outcome:o.outcome,indices:[],destinations:[]};
    row.indices.push(i);
    for(const edge of linked.get(key(b.id,i))??[])row.destinations.push({
      journey_id:edge.journey_id,from:edge.from,to:edge.to,resolution:edge.resolution});
    observations.set(fingerprint,row);
  }
  const bs=[...observations.values()];
  const stats={build_id:k.build_id,roots:roots.size,views:views.size,capability_pairs:pairs.size,
    cross_task_pairs:[...pairs.values()].filter(x=>x.cross_task).length,
    occurrences,distinct:observations.size,traced:bs.filter(x=>x.destinations.length).length,
    journeys:k.journeys.length,exception_journeys:inspection.stats.exception_journeys,
    questions:inspection.items.length,...(inspection.stats?.depth&&{depth:inspection.stats.depth})};
  return {objects,roots,views,pairs,observations,stats};
}

const added=(a:Set<string>|Map<string,unknown>,b:Set<string>|Map<string,unknown>)=>[...b.keys()].filter(key=>!a.has(key));
const difference=(a:Set<string>|Map<string,unknown>,b:Set<string>|Map<string,unknown>)=>({added:added(a,b),removed:added(b,a)});
const directions=(a:Map<string,Wiki.Payload>,b:Map<string,Wiki.Payload>)=>added(a,b).map(key=>b.get(key)!);

export function progress(before:Pick<Wiki.Bundle,"knowledge"|"evidence">,after:Pick<Wiki.Bundle,"knowledge"|"evidence">){
  const snapshot_id=before.knowledge.snapshot_id,plan=before.evidence.product?.report?.plan_digest;
  if(!snapshot_id||snapshot_id!==after.knowledge.snapshot_id||!plan||
    plan!==after.evidence.product?.report?.plan_digest||
    ![before,after].every(b=>b.evidence.product?.report?.inspection))
    throw Error('自主查漏对照需要同一快照、同一计划的两份全产品构建');
  const a=inspectStage(before),b=inspectStage(after);
  const exceptions:Record<"now_traced"|"still_untraced"|"retained"|"lost_trace"|"new_traced"|"new_untraced"|"removed_or_reworded",Wiki.Payload[]>={now_traced:[],still_untraced:[],retained:[],lost_trace:[],
    new_traced:[],new_untraced:[],removed_or_reworded:[]};
  for(const [id,row] of b.observations){
    const old=a.observations.get(id),has=row.destinations.length>0;
    const bucket=!old?(has?'new_traced':'new_untraced'):
      old.destinations.length?(has?'retained':'lost_trace'):(has?'now_traced':'still_untraced');
    exceptions[bucket as keyof typeof exceptions].push(row);
  }
  exceptions.removed_or_reworded=directions(b.observations,a.observations);
  const counts=Object.fromEntries(Object.entries(exceptions).map(([key,value])=>[key,value.length]));
  return {format:'progress.v1',snapshot_id,plan_digest:plan,initial:a.stats,revised:b.stats,
    objects:{...difference(a.objects,b.objects),roots:difference(a.roots,b.roots),
      views:difference(a.views,b.views),retargeted:[...a.views].filter(([id,x])=>b.views.has(id)&&x!==b.views.get(id)).map(([id])=>id),
      changed:[...a.objects].filter(([id,x])=>b.objects.has(id)&&x!==b.objects.get(id)).map(([id])=>id)},
    impacts:{added:directions(a.pairs,b.pairs),removed:directions(b.pairs,a.pairs)},
    exceptions:{counts,...exceptions}};
}
