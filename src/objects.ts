import type * as Wiki from '../shared/knowledge.ts';
// A list item, detailed record and message payload can expose different
// fields of the same entity. Only a submitted, sourced relation permits
// grouping. Avoid equivalence by wording and avoid transitive guesses.
export function objectIndex(k:Wiki.Knowledge) {
  const ids=new Set(k.objects.map(x=>x.id));
  const roots=new Map(),representations=[];
  for(const r of k.relations) if(r.kind==='representation_of'){
    if(!ids.has(r.from_id)||!ids.has(r.to_id)||r.from_id===r.to_id)
      throw Error('同一实体的不同表示需引用两个不同的业务对象 '+r.id);
    if(roots.has(r.from_id))throw Error('同一对象表示重复指定主体 '+r.from_id);
    roots.set(r.from_id,r.to_id);
    representations.push(r);
  }
  for(const id of roots.values()) if(roots.has(id))throw Error('对象表示须直接指向主体，不可成链或成环 '+id);
  const root=(id:string)=>roots.get(id)??id;
  const byRoot=Map.groupBy(k.objects,x=>root(x.id));
  const effects=k.behaviors.flatMap(b=>(b.effects??[]).map(x=>({b,x})));
  const participants=Map.groupBy(effects,row=>root(row.x.object_id));
  const views=Map.groupBy(representations,r=>r.to_id);
  return {root,byRoot,participants,views,representations,effects};
}
