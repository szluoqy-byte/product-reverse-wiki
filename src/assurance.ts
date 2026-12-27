import type * as Wiki from '../shared/knowledge.ts';
// The random-like record sample and the targeted warning census are separate
// strata. Do not pool them for a rate or treat an unflagged record as safe.
import {dimensions,digest,unique} from './source.ts';
import {purpose,boundaryReport} from './boundary.ts';
import {knowledgeDigest} from './trial.ts';

const requireThat=(test:unknown,error:string)=>{if(!test)throw Error(error);};
const valid=(s:unknown)=>typeof s==='string'&&!!s.trim();
const zero=()=>({total:0,product:0,design:0,uncertain:0,supported:0,partial:0,unsupported:0});
const status=['supported','partial','unsupported'];
const intents=['product','design','uncertain'];

// IDs are independent of prose, number of citations and presentation order.
// Reviewers may use the entire row and the provenance of linked journey steps.
export function selectRecords({knowledge:k,evidence:e}:Pick<Wiki.Bundle,"knowledge"|"evidence">,limit:number=12,scan=boundaryReport) {
  requireThat(k.purpose===purpose&&k.snapshot_id===e.snapshot.snapshot_id&&k.build_id===e.build_id&&
    Number.isSafeInteger(limit)&&limit>0,'抽样需要新版、同一快照和正整数样本量');
  const report=scan(k,e);
  const risks=Map.groupBy([...report.review,...report.issues],x=>x.id);
  const items=[];
  const population:Wiki.Payload={};
  for(const d of dimensions){
    const sorted=k[d].map(row=>({key:digest(['record.v1',k.snapshot_id,d,row.id]),row}))
      .sort((a,b)=>a.key<b.key?-1:a.key>b.key?1:0);
    population[d]=sorted.length;
    for(const [i,{key,row}] of sorted.entries()){
      if(i>=limit&&!risks.has(row.id))continue;
      const warnings=risks.get(row.id)??[];
      items.push({id:row.id,key,dimension:d,sampled:i<limit,warnings,evidence_ids:row.evidence_ids});
      risks.delete(row.id);
    }
  }
  return {format:'record-sample.v1',snapshot_id:k.snapshot_id,knowledge_digest:knowledgeDigest({knowledge:k,evidence:e}),
    population,limit,items,unassigned:[...risks.values()].flat()};
}

export function checkRecords(selection:Wiki.Payload,review:Wiki.Payload){
  requireThat(selection.format==='record-sample.v1'&&review?.format==='record-review.v1'&&
    review.selection_digest===digest(selection)&&review.decisions&&typeof review.decisions==='object'&&!Array.isArray(review.decisions),
    '输出侧复核与样本不匹配');
  requireThat(!selection.unassigned.length,'有不能定位到产品记录的边界线索，须单列复核');
  const remaining=new Set(Object.keys(review.decisions)),sampled=zero(),flagged=zero();
  const by_dimension=Object.fromEntries(dimensions.map(d=>[d,zero()]));
  const count=(dst:Wiki.Payload,x:Wiki.Payload)=>{dst.total++;dst[x.intent]++;dst[x.support]++;};
  for(const item of selection.items){
    const x=review.decisions[item.id];
    requireThat(remaining.delete(item.id)&&intents.includes(x?.intent)&&status.includes(x.support)&&valid(x.note)&&
      Array.isArray(x.refs)&&x.refs.length&&unique(x.refs).length===x.refs.length&&x.refs.every((r:string)=>item.evidence_ids.includes(r)),
      '复核结论、依据或说明无效 '+item.id);
    if(item.sampled){count(sampled,x);count(by_dimension[item.dimension],x);}
    if(item.warnings.length)count(flagged,x);
  }
  requireThat(!remaining.size,'复核包含其他知识记录');
  return {sampled,flagged,by_dimension,unique_records:selection.items.length,
    overlap:sampled.total+flagged.total-selection.items.length};
}

// A contrast set measures the intent guard, not the factuality of any product.
// Accept the previous runner as an argument so a retained baseline can be
// evaluated without shipping another copy of the production guard.
export function classifyIntents(benchmark:Wiki.Payload,scan=boundaryReport){
  const seen=new Set();
  requireThat(benchmark.format==='intent-benchmark.v1'&&Array.isArray(benchmark.items)&&benchmark.items.length,'边界对照集为空');
  const results:Record<string,string>={};
  for(const {id,truth,text} of benchmark.items){
    requireThat(valid(id)&&!seen.has(id)&&['design','product'].includes(truth)&&valid(text),'边界对照项无效 '+id);
    seen.add(id);
    const report=scan({...Object.fromEntries(dimensions.map(d=>[d,[]])),purpose,behaviors:[{id,action:text}]} as Wiki.Knowledge,{});
    Object.defineProperty(results,id,{enumerable:true,value:report.issues.length?'blocked':report.review.length?'review':'clear'});
  }
  return {benchmark_digest:digest(benchmark),results};
}

export function intentCounts(benchmark:Wiki.Payload,run:Wiki.Payload){
  requireThat(run.benchmark_digest===digest(benchmark)&&Object.keys(run.results).length===benchmark.items.length,'对照集版本或记录数不一致');
  const line=()=>({total:0,blocked:0,review:0,clear:0});
  const rows:Wiki.Payload={design:line(),product:line()};
  for(const {id,truth} of benchmark.items){
    const action=run.results[id];
    requireThat(Object.hasOwn(run.results,id)&&['blocked','review','clear'].includes(action),'对照结果不完整 '+id);
    rows[truth].total++;
    rows[truth][action]++;
  }
  return rows;
}
