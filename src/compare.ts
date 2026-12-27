import type * as Wiki from '../shared/knowledge.ts';
// Match prior and revised judgments by reference id, never by record count.
import {dimensions} from './source.ts';

export function compareScores(before:Wiki.Payload,after:Wiki.Payload){
  const prior=new Map<string,Wiki.Payload>(before.items.map((x:Wiki.Payload)=>[x.id,x]));
  if(!before.reference_digest||!before.snapshot_id||before.reference_digest!==after.reference_digest||
     before.snapshot_id!==after.snapshot_id||prior.size!==before.items.length||
     prior.size!==after.items.length) throw Error('评价的参照或快照不一致');
  const rank:Record<string,number>={hit:2,partial:1,missing:0};
  const byDimension:Record<string,Wiki.Payload[]>=Object.fromEntries(dimensions.map(d=>[d,[]]));
  for(const x of after.items){
    const a=prior.get(x.id);
    if(!a||!Object.hasOwn(byDimension,x.dimension)||a.dimension!==x.dimension||
      !Object.hasOwn(rank,a.status)||!Object.hasOwn(rank,x.status))
      throw Error('两版尚未在同一维度完整评估 '+x.id);
    prior.delete(x.id);
    byDimension[x.dimension].push({id:x.id,from:a.status,to:x.status});
  }
  function summarize(rows:Wiki.Payload[]){
    const total=rows.length;
    const count=(side:string)=>Object.fromEntries(Object.keys(rank).map(k=>[k,rows.filter(x=>x[side]===k).length]));
    const initial=count('from'),revised=count('to');
    const rate=(x:number)=>total?Number((100*x/total).toFixed(1)):null;
    const ids=(predicate:(row:Wiki.Payload)=>boolean)=>rows.filter(predicate).map(x=>x.id);
    return {total,initial,revised,initial_percent:rate(initial.hit),revised_percent:rate(revised.hit),
      delta_points:rate(revised.hit-initial.hit),new_hits:ids(x=>x.to==='hit'&&x.from!=='hit'),
      gained:ids(x=>rank[x.to]>rank[x.from]),regressed:ids(x=>rank[x.to]<rank[x.from]),
      unresolved:ids(x=>x.to!=='hit')};
  }
  return {by_dimension:Object.fromEntries(dimensions.map(d=>[d,summarize(byDimension[d])])),
    total:summarize(Object.values(byDimension).flat())};
}
