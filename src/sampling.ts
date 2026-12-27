import type * as Wiki from '../shared/knowledge.ts';
// The output-side check is fixed without any reference, judgment or prior
// score. Keep the chosen population distinct from the eight-dimension audit.
import {digest,unique} from './source.ts';
import {factClaims} from './facts.ts';

function claims({knowledge:k,evidence:e}:Pick<Wiki.Bundle,"knowledge"|"evidence">){
  const groups:Record<string,Wiki.Payload[]>={objects:[],impacts:[],exceptions:[]};
  for(const row of k.objects)for(const field of ['identity','attributes','states','associations'] as const)
    for(const value of row[field]??[]) groups.objects.push({
      id:row.id,field,value,evidence_ids:row.evidence_ids});
  const caps=new Set(k.capabilities.map(x=>x.id));
  for(const {id,from_id,to_id,kind,reason,evidence_ids} of k.relations){
    if(caps.has(from_id)&&caps.has(to_id)&&from_id!==to_id)
      groups.impacts.push({id,from_id,to_id,kind,reason,evidence_ids});
  }
  const behavior=new Map(k.behaviors.map(x=>[x.id,x]));
  const proofs=new Map<string,Wiki.Payload>(e.semantic!.flows.map((x:Wiki.Payload)=>[x.id,x]));
  for(const {id,steps} of k.journeys)for(const [i,s] of steps.entries()) {
    for(const [j,edge] of s.next.entries())if(edge.exception){
      const b=behavior.get(s.behavior_id)!,next=steps.find(x=>x.step_id===edge.to_step)!;
      const {refs,...observation}=b.observations[edge.exception.observation];
      groups.exceptions.push({id,step:s.step_id,from:b.id,to:next.behavior_id,when:edge.when,
        observation,resolution:edge.exception.resolution,
        evidence_ids:unique([...proofs.get(id)!.steps[i].edges[j],...b.evidence_ids,...behavior.get(next.behavior_id)!.evidence_ids])});
    }
  }
  return groups;
}

export function sampleDelta(before:Pick<Wiki.Bundle,"knowledge"|"evidence">,after:Pick<Wiki.Bundle,"knowledge"|"evidence">,limit:number=12) {
  const snapshot_id=before.knowledge.snapshot_id;
  if(!snapshot_id||snapshot_id!==after.knowledge.snapshot_id||!Number.isSafeInteger(limit)||limit<1)
    throw Error('输出抽查需要同一快照和正整数样本量');
  const scoped=(d:Wiki.Payload)=>!!d.evidence?.product?.report?.inspection?.stats?.depth;
  if(scoped(before)!==scoped(after))throw Error('首末轮抽样口径不同');
  const collect=scoped(before)?factClaims:claims;
  return draw(scoped(before)?'sample.v2':'sample.v1',snapshot_id,limit,collect(after),collect(before));
}

// Select from the entire final snapshot. A first-round discovery is just as
// eligible as a later addition. Require explicit support per linked action.
export function sampleFinal(data:Pick<Wiki.Bundle,"knowledge"|"evidence">,limit:number=12){
  const {knowledge:k,evidence:e}=data;
  if(!k.snapshot_id||k.snapshot_id!==e.snapshot.snapshot_id||k.build_id!==e.build_id||
     !e.product?.report?.inspection?.stats?.depth||!Number.isSafeInteger(limit)||limit<1)
    throw Error('末版抽查需要同一版本的全产品分项知识和正整数样本量');
  return draw('sample.v3',k.snapshot_id,limit,{goals:goalClaims(k),...factClaims(data)});
}

export function goalClaims(k:Wiki.Knowledge){
  const io=Map.groupBy(k.interactions,x=>x.behavior_id);
  const sources=new Map(k.behaviors.map(b=>[b.id,new Set([...b.evidence_ids,
    ...(io.get(b.id)??[]).flatMap(x=>x.evidence_ids)])]));
  const goals=k.capabilities.flatMap(c=>(c.goals??[]).map(({refs,...g})=>{
    const roles=Object.fromEntries(g.behavior_ids.map(id=>[id,refs.filter(key=>sources.get(id)?.has(key))]));
    return {id:c.id,...g,evidence_ids:refs,roles};
  }));
  return goals;
}

function draw(format:string,snapshot_id:string,limit:number,final:Record<string,Wiki.Payload[]>,initial:Record<string,Wiki.Payload[]>={}){
  const key=({evidence_ids,roles,...claim}:Wiki.Payload)=>digest([snapshot_id,claim]);
  const groups:Wiki.Payload={};
  for(const [group,rows] of Object.entries(final)){
    const old=new Set((initial[group]??[]).map(key));
    const changed=new Map<string,Wiki.Payload>(rows.map((x:Wiki.Payload)=>[key(x),x] as [string,Wiki.Payload]).filter(([k]:[string,Wiki.Payload])=>!old.has(k)));
    const used=new Set(),items=[];
    // Select at most one claim per record so a single very detailed
    // object or journey cannot dominate. Keep all population sizes.
    for(const id of [...changed.keys()].sort()){
      const claim=changed.get(id)!;
      if(used.has(claim.id))continue;
      used.add(claim.id);
      if(items.length<limit)items.push({key:id,...claim});
    }
    groups[group]={claims:changed.size,records:used.size,items};
  }
  return {format,snapshot_id,limit,groups};
}

export function checkSample(selection:Wiki.Payload,review:Wiki.Payload) {
  if(review?.format!=='sample-review.v1'||review.selection_digest!==digest(selection)||
     !review.decisions||typeof review.decisions!=='object'||Array.isArray(review.decisions))
    throw Error('样本已变化或抽查结果无效');
  const remaining=new Set(Object.keys(review.decisions)),counts:Wiki.Payload={};
  for(const [name,group] of Object.entries<Wiki.Payload>(selection.groups)){
    const total=group.items.length,stats:Record<string,number>=counts[name]={total,supported:0,partial:0,unsupported:0};
    for(const item of group.items){
      const x=review.decisions[item.key];
      if(!remaining.delete(item.key)||!x||!['supported','partial','unsupported'].includes(x.status)||
         typeof x.note!=='string'||!x.note.trim()||!Array.isArray(x.refs)||!x.refs.length||
         x.refs.some((ref:string)=>!item.evidence_ids.includes(ref)))throw Error('抽查结论缺失或依据不属于样本 '+item.id);
      if(x.status==='supported'){
        if(name==='lifecycle'&&selection.format==='sample.v3'&&!item.roles?.feedback)
          throw Error('充分支持的状态分支必须同时提供反馈依据 '+item.id);
        if(item.roles&&Object.values<string[]>(item.roles).some(ids=>!ids.some((id:string)=>x.refs.includes(id))))
          throw Error(({goals:'充分支持的目标必须核对每个关联操作的依据 ',
            lifecycle:'充分支持的状态分支必须核对状态与反馈两处依据 ',
            causes:'充分支持的影响必须核对写入、读取和交接三处依据 '})[name]+item.id);
      }
      stats[x.status]++;
    }
  }
  if(remaining.size)throw Error('抽查包含未抽中的结果');
  return counts;
}
