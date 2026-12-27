import type * as Wiki from '../shared/knowledge.ts';
// Follow-up evidence sample. Exclude every record previously checked against
// code. Never use candidate scores, issue counts or a reference label to draw.
import {digest} from '../src/source.ts';
import {sampleFinal,checkSample} from '../src/sampling.ts';
import {supportIndex} from '../src/support.ts';

export function freshSample(final:Pick<Wiki.Bundle,"knowledge"|"evidence">,selection:Wiki.Payload,extended:Wiki.Payload,limit:number=20){
  if(!Number.isSafeInteger(limit)||limit<1||selection.snapshot_id!==final.knowledge.snapshot_id)throw Error('复核范围无效');
  const old=new Set([...Object.keys(extended.decisions),...Object.values<Wiki.Payload>(selection.groups).flatMap(v=>v.items.map((x:Wiki.Payload)=>x.id))]);
  const sample=sampleFinal(final,Number.MAX_SAFE_INTEGER);
  const groups:Wiki.Payload={};
  for(const [name,g] of Object.entries<Wiki.Payload>(sample.groups)){
    const candidates=g.items.filter((x:Wiki.Payload)=>!old.has(x.id)).map((x:Wiki.Payload)=>({x,sort:digest(['additional.v1',name,x.key])}))
      .sort((a:Wiki.Payload,b:Wiki.Payload)=>a.sort<b.sort?-1:a.sort>b.sort?1:0);
    const items=candidates.slice(0,limit).map((row:Wiki.Payload)=>row.x);
    for(const x of items)old.add(x.id);
    groups[name]={available:candidates.length,items};
  }
  return {format:'sample.v3',snapshot_id:sample.snapshot_id,build_id:final.knowledge.build_id,limit,groups};
}

// "adjacent_condition" is a broad hint and has a separate cost. Reading
// surrounding code can correct an overstatement but does not retroactively
// make the source originally attached to the statement support it.
export function checkSignals(project:Wiki.Project,final:Pick<Wiki.Bundle,"knowledge"|"evidence">,sample:Wiki.Payload,review:Wiki.Payload){
  const counts=checkSample(sample,review);
  const support=supportIndex(project,final);
  const results:Wiki.Payload[]=[];
  for(const [focus,{items}] of Object.entries<Wiki.Payload>(sample.groups))for(const {key,...claim} of items){
    let entry;
    for(let start=1;!entry;start+=100){
      const page=support({focus,subject:claim.id,start,limit:100});
      entry=page.items.find((x:Wiki.Payload)=>x.record===claim.id&&digest((support({id:x.id}) as Wiki.Payload).claim)===digest(claim));
      if(!page.next_start)break;
    }
    if(!entry)throw Error('未能匹配已抽取声明 '+claim.id);
    const {checks}=entry;
    results.push({focus,key,record:claim.id,statement_id:entry.id,status:review.decisions[key].status,checks});
  }
  const matrix=(filter:(item:Wiki.Payload)=>boolean)=>{
    const count=(predicate:(item:Wiki.Payload)=>boolean)=>results.filter(predicate).length;
    const limited=(x:Wiki.Payload)=>x.status!=='supported';
    return {attention:count(filter),total:results.length,limited:count(limited),
      reached:count(x=>filter(x)&&limited(x)),unprompted:count(x=>!filter(x)&&limited(x)),
      supported:count(x=>filter(x)&&!limited(x))};
  };
  return {counts,results,focused:matrix(x=>x.checks.some((q:string)=>q!=='adjacent_condition')),all:matrix(x=>x.checks.length>0)};
}
