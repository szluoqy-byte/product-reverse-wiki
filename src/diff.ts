import type * as Wiki from '../shared/knowledge.ts';
import { isDeepStrictEqual } from 'node:util';
import { dimensions } from './source.ts';
import {mapFactRefs} from './facts.ts';

function index({ knowledge, evidence }:Pick<Wiki.Bundle,"knowledge"|"evidence">) {
  const positions = new Map(evidence.evidence.map(({id,repo,path,lines,anchor}) =>
    [id,JSON.stringify([repo,path,lines,anchor])]));
  const records = new Map();
  for (const type of dimensions) {
    for (const {evidence_ids, ...semantic} of knowledge[type] as Wiki.IndexedFact[]) {
      const locations:(string|string[])[] = evidence_ids.map(id => {
        if (!positions.has(id)) throw Error('无法比较缺少证据的记录 '+semantic.id);
        return positions.get(id)!;
      }).sort();
      const proof=evidence.semantic?.flows.find((f:Wiki.Payload)=>f.id===semantic.id);
      if(proof) {
        // Data dependencies and the way we correlate a read are product semantics.
        // Moving their sources alone should still be reported as relocation.
        (semantic as Wiki.Payload).needs=proof.steps.map((s:Wiki.Payload)=>s.needs);
        for (const step of proof.steps) for(const edge of step.edges)
          locations.push(edge.map((id:string)=>positions.get(id)!).sort());
        if(proof.check) {
          const {refs,...check}=proof.check;
          semantic.check=check;
          for (const role of ['write','read','observe','link'])
            locations.push(refs[role].map((id:string)=>positions.get(id)!).sort());
        }
      }
      // Nested proof roles are positional evidence too, not product text.
      const mapped=mapFactRefs({dimension:type,fields:semantic},ids=>{
        locations.push(ids.map(id=>positions.get(id)!).sort());
        return [];
      });
      records.set(semantic.id, {type, semantic:mapped.fields, locations});
    }
  }
  return records;
}

// Follow declared dependencies within ONE snapshot. Reading the old and new
// graphs independently also finds revoked links without splicing two versions.
function impact(knowledge:Wiki.Knowledge, seeds:Set<string>, scoped?:Map<string,Wiki.Payload>) {
  const graph = new Map();
  function edge(from:string, to:string, reason:string) {
    if (!graph.has(from)) graph.set(from, []);
    graph.get(from).push({from,id:to,reason,build_id:knowledge.build_id});
  }
  for (const obj of knowledge.objects) for(const a of obj.associations??[])
    edge(a.target_id,obj.id,a.description);
  for(const c of knowledge.contexts)for(const dep of c.data_dependencies??[])
    if(dep.object_id)edge(dep.object_id,dep.behavior_id,dep.data);
  for (const b of knowledge.behaviors) {
    for (const rule of b.rule_ids) edge(rule,b.id,'行为引用规则');
    // If only action-specific gates changed, shared setup still holds for
    // sibling actions. A general role or prerequisite edit remains broad.
    if(!scoped!.has(b.context_id)||scoped!.get(b.context_id)!.has(b.id))
      edge(b.context_id,b.id,'行为依赖前提');
    edge(b.object_id,b.id,'行为操作此对象');
    for(const x of b.effects??[]) edge(x.object_id,b.id,x.detail);
    edge(b.id,b.capability_id,'功能包含此行为');
    // A changed behavior updates its parent view, not every sibling action.
    if (seeds.has(b.capability_id)) edge(b.capability_id,b.id,'行为所属入口变化');
  }
  for (const x of knowledge.interactions) {
    for (const rule of x.rule_ids) edge(rule,x.id,'交互引用规则');
    edge(x.behavior_id,x.id,'行为发起交互');
    edge(x.id,x.behavior_id,'交互对应行为');
  }
  for (const j of knowledge.journeys)
    for (const s of j.steps) edge(s.behavior_id,j.id,'旅程引用步骤 '+s.step_id);

  for (const r of knowledge.relations) {
    const {from_id:a,to_id:b} = r;
    if(r.impact){
      const {write,read}=r.impact;
      edge(write.behavior_id,r.id,'影响写入端');
      edge(read.behavior_id,r.id,'影响消费端');
      edge(write.behavior_id,read.behavior_id,r.reason);
      if(seeds.has(r.id)){
        edge(r.id,write.behavior_id,r.reason);
        edge(r.id,read.behavior_id,r.reason);
      }
      continue;
    }
    edge(a,r.id,'关联起点');
    edge(b,r.id,'关联终点');
    if (seeds.has(r.id)) {
      edge(r.id,a,r.reason);
      if (r.kind !== 'uses_rule') edge(r.id,b,r.reason);
    }
    if (r.kind === 'uses_rule') edge(b,a,r.reason);
    if (['data_consumer','prerequisite'].includes(r.kind)) edge(a,b,r.reason);
    if (['shared_rule','shared_contract'].includes(r.kind)) {
      if (seeds.has(a)) edge(a,b,r.reason);
      if (seeds.has(b)) edge(b,a,r.reason);
    }
  }

  const queue = [...seeds], seen = new Set(seeds), via = [];
  for (let i=0; i<queue.length; ++i) {
    for (const link of graph.get(queue[i]) ?? []) {
      if (seen.has(link.id)) continue;
      seen.add(link.id);
      queue.push(link.id);
      via.push(link);
    }
  }
  return via;
}

export function diffBundles(before:Pick<Wiki.Bundle,"knowledge"|"evidence">, after:Pick<Wiki.Bundle,"knowledge"|"evidence">) {
  const product = before.evidence.snapshot.product;
  if (!product || product !== after.evidence.snapshot.product) throw Error('只能比较同一产品的构建');
  const old = index(before), next = index(after);
  const added=[], removed=[], changed=[], relocated=[];
  const ids = [...new Set([...old.keys(),...next.keys()])].sort();
  for (const id of ids) {
    const a=old.get(id), b=next.get(id);
    if (!a) added.push(id);
    else if (!b) removed.push(id);
    else if (a.type !== b.type || !isDeepStrictEqual(a.semantic,b.semantic)) changed.push(id);
    else if (!isDeepStrictEqual(a.locations,b.locations)) relocated.push(id);
  }
  const seeds = new Set([...added,...removed,...changed]);
  const scoped=new Map();
  for(const id of changed){
    const a=old.get(id),b=next.get(id);
    if(a.type!=='contexts'||b.type!==a.type)continue;
    const {conditions:x=[],data_dependencies:u=[],...left}=a.semantic,
      {conditions:y=[],data_dependencies:v=[],...right}=b.semantic;
    if(!isDeepStrictEqual(left,right))continue;
    const prior=Map.groupBy([...x,...u],v=>v.behavior_id),current=Map.groupBy([...y,...v],v=>v.behavior_id);
    const keys=new Set([...prior.keys(),...current.keys()]);
    scoped.set(id,new Set([...keys].filter(k=>!isDeepStrictEqual(prior.get(k),current.get(k)))));
  }
  const via = [...impact(before.knowledge,seeds,scoped), ...impact(after.knowledge,seeds,scoped)];
  return {before:before.knowledge.build_id, after:after.knowledge.build_id,
    added,removed,changed,relocated,affected:[...new Set(via.map(v=>v.id))].sort(),via};
}
