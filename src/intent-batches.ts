import type * as Wiki from '../shared/knowledge.ts';
import {digest,dimensions} from './source.ts';
import {purpose} from './boundary.ts';
import {intentGuide} from './intent.ts';

// Review the entire narrative, even when no individual field tripped a
// heuristic. Structural keys and source quotes are not instructions to read.
// Keep field order, field identifiers, exceptions, gaps and handoff needs.
function narrative(node:unknown,out:string[]=[]){
  if(typeof node==='string'){if(node.trim())out.push(node)}
  else if(Array.isArray(node))for(const item of node)narrative(item,out);
  else if(node)for(const [key,item] of Object.entries(node)){
    if(['id','refs','edges','basis','depth','to_step','step_id','behavior_id','behavior_ids','target_id','context_id','object_id','capability_id','rule_ids','from_id','to_id','evidence_ids'].includes(key))continue;
    narrative(item,out);
  }
  return out;
}

const categories:Record<string,string>={p:'product',d:'design',u:'uncertain'};
const counts=()=>({total:0,product:0,design:0,uncertain:0});
const decision='按 items 原顺序每条给一个字符 p/d/u（产品事实意图/混入设计/不确定），labels 不得省略。note 写本批具体判断理由。exceptions 对每个 d/u 按记录 ID 说明问题。仅审意图，证据是否充分另计。';
export function intentBatches({knowledge:k,evidence:e}:Pick<Wiki.Bundle,"knowledge"|"evidence">,{limit=36,budget=4800}={}){
  if(k.purpose!==purpose||!k.build_id||k.build_id!==e.build_id)throw Error('需要同一构建的存量产品知识和证据');
  if(!Number.isSafeInteger(limit)||limit<1||limit>100||!Number.isSafeInteger(budget)||budget<1)throw Error('分包参数无效');
  const byId=new Map<string,Wiki.IndexedFact>(dimensions.flatMap(d=>k[d].map(r=>[r.id,r])));
  const flows=new Map((e.semantic?.flows??[]).map((f:Wiki.Payload)=>[f.id,f]));
  const batches:Wiki.Payload[]=[],seen=new Set();
  const group=(dimension:string,tasks:string[],items:Wiki.Payload[])=>{
    const id='M-'+digest([k.build_id,dimension,tasks,items]).slice(0,16);
    batches.push({id,dimension,tasks,items});
  };
  group('metadata',[],[{id:'@scope',texts:narrative([k.scope,k.gaps])}]);
  for(const dimension of dimensions){
    const buckets=new Map();
    for(const row of k[dimension] as Wiki.IndexedFact[]){
      if(seen.has(row.id)||row.id==='@scope')throw Error('重复知识 ID '+row.id);
      seen.add(row.id);
      const owners=JSON.stringify([...(e.product?.origin?.[row.id]??[])].sort());
      if(!buckets.has(owners))buckets.set(owners,[]);
      const texts=narrative(row);
      const actor=byId.get(row.context_id!)?.actor;
      if(actor)texts.unshift(actor);
      if(dimension==='journeys'){
        narrative(flows.get(row.id),texts);
        for(const step of row.steps!){
          const action=byId.get(step.behavior_id);
          narrative([byId.get(action?.context_id!)?.actor,action?.action],texts);
        }
      }
      buckets.get(owners).push({id:row.id,texts});
    }
    for(const [owners,rows] of buckets){
      let items=[],size=0;
      for(const item of rows){
        const n=item.texts.join(' | ').length+item.id.length+6;
        if(items.length&&(items.length>=limit||size+n>budget)){
          group(dimension,JSON.parse(owners),items);
          items=[];size=0;
        }
        size+=n;items.push(item);
      }
      if(items.length)group(dimension,JSON.parse(owners),items);
    }
  }
  const header={format:'intent-batches.v1',snapshot_id:k.snapshot_id,build_id:k.build_id,
    population:seen.size,guide:intentGuide,submission:decision,limit,budget,
    batches:batches.map(({id,dimension,tasks,items})=>({id,dimension,tasks,count:items.length}))};
  const index_digest=digest([header,k,e.semantic,e.product?.origin]);
  function page(id?:string):Wiki.Payload{
    if(id==null)return structuredClone({...header,index_digest});
    const item=batches.find(b=>b.id===id);
    if(!item)throw Error('未知意图复核包');
    const {batches:_,...meta}=header;
    return structuredClone({...meta,index_digest,...item});
  }
  return {page,assess:(review:Wiki.Payload)=>assessPass(header,index_digest,batches,review)};
}

function assessPass(header:Wiki.Payload,index_digest:string,batches:Wiki.Payload[],review:Wiki.Payload){
  const map=(v:Wiki.Payload)=>v&&typeof v==='object'&&!Array.isArray(v);
  const note=(v:unknown)=>typeof v==='string'&&v.trim().length>0;
  const decisions=review?.decisions;
  if(review?.format!=='intent-pass-review.v1'||review.index_digest!==index_digest)
    throw Error('全量意图复核与知识包不匹配');
  if(!map(decisions)||Object.keys(decisions).length!==batches.length)throw Error('复核包未全量覆盖或存在额外包');
  const by_dimension=Object.fromEntries(dimensions.map(d=>[d,counts()]));
  const total=counts(),metadata=counts(),attention=[];
  for(const batch of batches){
    const row=decisions[batch.id];
    if(!Object.hasOwn(decisions,batch.id)||!map(row)||typeof row.labels!=='string'||
      row.labels.length!==batch.items.length||/[^pdu]/u.test(row.labels)||!note(row.note)||!map(row.exceptions))
      throw Error('需要逐条 p/d/u 及每包判据 '+batch.id);
    let exceptions=0;
    for(const [i,item] of batch.items.entries()){
      const intent=categories[row.labels[i]];
      const buckets=batch.dimension==='metadata'?[metadata]:[total,by_dimension[batch.dimension]];
      for(const bucket of buckets){bucket.total++;(bucket as Record<string,number>)[intent]++}
      if(intent!=='product'){
        exceptions++;
        if(!Object.hasOwn(row.exceptions,item.id)||!note(row.exceptions[item.id]))throw Error('缺少非产品判据 '+item.id);
        attention.push({id:item.id,batch:batch.id,dimension:batch.dimension,intent,note:row.exceptions[item.id]});
      }
    }
    if(Object.keys(row.exceptions).length!==exceptions)throw Error('额外判据 '+batch.id);
  }
  return {format:'intent-pass.v1',index_digest,snapshot_id:header.snapshot_id,build_id:header.build_id,
    batches:batches.length,total,by_dimension,metadata,attention,
    interpretation:'审阅范围包括知识正文、缺口与交接信息。全局范围与缺口合为一项单列。审阅只涉及叙述意图，不保证实现正确、证据充分或没有漏判。'};
}

export async function runIntentPass(data:Pick<Wiki.Bundle,"knowledge"|"evidence">,agent:(...args:Wiki.Payload[])=>Promise<Wiki.Payload>,options?:Wiki.Payload){
  const {page,assess}=intentBatches(data,options),{index_digest,batches}=page();
  const review:Wiki.Payload={format:'intent-pass-review.v1',index_digest,decisions:{}};
  for(const {id} of batches)review.decisions[id]=await agent(page(id));
  return {review,result:assess(review)};
}
