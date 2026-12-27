import type * as Wiki from '../shared/knowledge.ts';
// The six search perspectives are adapted from xsoway/codebase-graph-prd-rules
// hidden-rules-checklist.md, a5c6618. MIT, see third_party/hidden-rules-LICENSE.txt.
// These are search terms, not extractors. A match cannot create a knowledge row.
import {impactQueue} from './impact-queue.ts';
import {propagationIndex} from './propagation.ts';
import MiniSearch from 'minisearch';
import {unique,dimensions} from './source.ts';
import {packet} from './host.ts';
import {objectIndex} from './objects.ts';
import {readerPage} from './depth.ts';
import {branchCheck} from './branch-check.ts';
import {proofPlanner} from './proof-planner.ts';
import {supportIndex} from './support.ts';
import {handoffIndex} from './handoffs.ts';
import {goalIndex} from './goals.ts';
import {uncoveredRegions,listUncovered} from './uncovered.ts';

const topics:Record<string,string>={
  gate:'permission forbidden allowed denied authorize role guard scope tenant middleware invalid required restricted 拒绝 权限 限制',
  storage:'cascade unique foreign references insert delete constraint null update defaults default index conflict restrict unique 级联 删除 唯一',
  setting:'default initial option state enabled flag configuration config fallback status disabled 初始 默认 选项',
  async:'retry queue publish consume subscribe event enqueue delivery job schedule timeout worker cancel pending callback 队列 订阅 消息',
  downstream:'error empty failed fail conflict denied exception expired invalid reject response partial fallback unavailable 失败 过期 异常',
  divergence:'ignore skip inactive legacy deprecated missing rollback override no_op notfound unsupported ignored hidden excluded 跳过 不支持'
};
const presets:Wiki.Payload={
  depth:['gate','storage','setting','async','downstream','divergence'],
  boundary:['gate','downstream','divergence'],
  conditions:['gate','setting','divergence'],lifecycle:['storage','setting','downstream'],
  causes:['storage','async','divergence','gate'],
  objects:['storage','setting'], impacts:['storage','async','divergence'],
  exceptions:['downstream','gate','async'],inventory:['divergence','gate','setting']
};
const omit=new Set('and are with case begin end new from for into out has get set any this that if let var const return export type public import internal function func namespace data error string number void bool json href class api args div item items path self nil null true false result value values input output request response http props map read write update create delete list add select where table using context first final'.split(' '));
const tokens=(text:string)=>{
  const parts=text.normalize('NFKC').replace(/([a-z\d])([A-Z])/g,'$1 $2')
    .replace(/([A-Z])([A-Z][a-z])/g,'$1 $2').toLowerCase().match(/[\p{L}][\p{L}\d]*/gu)??[];
  return parts.filter(x=>x.length>=2&&x.length<=60);
};

function makeIndex(project:Wiki.Project) {
  const terms=new Map();
  const docs=[],snippets=new Map();
  for(const [repo,source] of Object.entries(project.sources)) for(const [path,body] of source.files){
    const lines=body.split(/\r\n?|\n/);
    if(lines.at(-1)==='') lines.pop();
    const all=new Set();
    for(let i=0;i<lines.length;i+=12) {
      const end=Math.min(lines.length,i+12);
      // Do not index arbitrary embedded assets or minified single-line blobs in full.
      const text=lines.slice(i,end).map(s=>s.slice(0,500)).join(' ');
      const words=unique(tokens(text));
      for(const word of words) all.add(word);
      if(!words.length) continue;
      const id:number=docs.length;
      docs.push({id,path,text});
      snippets.set(id,{repo,path,start:i+1,end,words:new Set(words)});
    }
    for(const w of all)terms.set(w,(terms.get(w)??0)+1);
  }
  const index=new MiniSearch({fields:['path','text'],tokenize:tokens});
  index.addAll(docs);
  return {terms,index,snippets};
}

// Read-only, built lazily on drill-down. Never persist a second copy of code.
export function inspector(project:Wiki.Project,{knowledge:k,evidence:e}:Pick<Wiki.Bundle,"knowledge"|"evidence">) {
  if(!e.product?.report?.inspection||k.snapshot_id!==project.snapshot.snapshot_id)
    throw Error('需要与项目同快照、包含自主查漏的全产品构建');
  const {report,origin}=e.product;
  const {items}=report.inspection;
  const byId=new Map<string,Wiki.IndexedFact>(dimensions.flatMap(d=>k[d].map(x=>[x.id,x])));
  const refs=new Map(e.evidence.map(x=>[x.id,x]));
  const used=new Set(e.evidence.map(x=>JSON.stringify([x.repo,x.path])));
  let source:Wiki.Payload|undefined,regions,index,review,targets,boundaries,propagation;
  function readers(id:string,options?:Wiki.Payload){
    index??=objectIndex(k);
    return readerPage(k,origin,index,items.find((x:Wiki.Payload)=>x.id===id),options);
  }
  function uncovered(options?:Wiki.Payload) {
    regions??=uncoveredRegions(project,{knowledge:k,evidence:e},tokens);
    return listUncovered(regions,k,report.tasks.map((t:Wiki.Payload)=>t.task),options);
  }
  function list({task,focus,start=1,limit=30}:{task?:string;focus?:string;start?:number;limit?:number}={}){
    if(task!=null&&task!=='connections'&&!report.tasks.some((t:Wiki.Payload)=>t.task===task)) throw Error('未知任务');
    if(focus!=null&&!Object.hasOwn(presets,focus)) throw Error('未知查漏方向');
    if(!Number.isSafeInteger(start)||start<1||!Number.isSafeInteger(limit)||limit<1||limit>200)
      throw Error('起点须为正整数，单次返回 1 至 200 项');
    const selected=items.filter((x:Wiki.Payload)=>(task==null||x.tasks.includes(task)||(task==='connections'&&x.tasks.length>1))&&(focus==null||x.focus===focus));
    return {build_id:k.build_id,snapshot_id:k.snapshot_id,total:selected.length,
      totals:Object.fromEntries(Object.entries(Object.groupBy(selected as Wiki.Payload[],x=>x.focus)).map(([key,v])=>[key,v!.length])),
      start,items:selected.slice(start-1,start-1+limit)};
  }
  function investigate(id:string,{topic,limit=8}:{topic?:string;limit?:number}={}){
    if(!Number.isSafeInteger(limit)||limit<1||limit>40)throw Error('每题检索 1 至 40 个片段');
    const item=items.find((x:Wiki.Payload)=>x.id===id);
    if(!item) throw Error('查漏问题不存在');
    const groups:string[]=topic?[topic]:presets[item.focus];
    if(groups.some((g:string)=>!Object.hasOwn(topics,g))) throw Error('未知检索类别');
    const records=[item.subject,...item.related].map(r=>byId.get(r)).filter(Boolean);
    const evidence=unique(records.flatMap(r=>r!.evidence_ids)).map(key=>refs.get(key));
    if(!source) source=makeIndex(project);
    const {terms,index,snippets}=source;
    const candidates=new Map();
    function collect(text:string,weight:number) {
      for(const w of unique(tokens(text))) if(!omit.has(w)&&terms.has(w))
        candidates.set(w,(candidates.get(w)??0)+weight);
    }
    if(item.term) collect(item.term,30);
    for(const rec of records.slice(0,12)) {
      const weight=rec!.id===item.subject?5:1;
      collect([rec!.id.split('.').at(-1),rec!.operation,rec!.name,...(rec!.identity??[]),
        ...(rec!.aliases??[]),...(rec!.effects??[]).flatMap((x:Wiki.Payload)=>x.fields??[])].filter(Boolean).join(' '),weight);
      for(const key of rec!.evidence_ids.slice(0,12)) {
        const loc=refs.get(key)!;
        collect(loc.path.split('/').at(-1)!.replace(/\.[^.]*$/,''),weight);
        collect(loc.anchor,weight);
      }
    }
    const weight=([w,n]:number[])=>n/(Math.log2((terms.get(w)??1)+1)+1);
    const names=[...candidates].sort((a,b)=>weight(b)-weight(a)).slice(0,14).map(([w])=>w);
    const hints=unique(groups.flatMap((g:string)=>tokens(topics[g])));
    const spans=Map.groupBy(evidence,x=>JSON.stringify([x!.repo,x!.path]));
    const best=new Map();
    for(const hit of names.length?index.search(names.join(' '),{combineWith:'OR',boost:{text:3}}):[]) {
      const {words,...loc}=snippets.get(hit.id);
      const key=JSON.stringify([loc.repo,loc.path]);
      const matches=names.filter(w=>words.has(w));
      const signals=hints.filter(w=>words.has(w));
      if(!matches.length||!signals.length) continue;
      // Suppress already-cited text while keeping different portions of the same file.
      if(spans.get(key)?.some(x=>x!.lines[0]<=loc.start&&x!.lines[1]>=loc.end))continue;
      const uncited=!used.has(key);
      const rank=hit.score*(1+Math.min(signals.length,5)/2)*(uncited?1.3:1);
      if((best.get(key)?.rank??-1)<rank)best.set(key,{rank,...loc,uncited,matches,signals});
    }
    const leads=[...best.values()].sort((a,b)=>b.rank-a.rank).slice(0,limit).map(({rank,...x})=>x);
    const neighbors=unique([...(item.pointers??[]),...(item.checks??[]).flatMap((x:Wiki.Payload)=>x.clues??[])]);
    return {snapshot_id:k.snapshot_id,build_id:k.build_id,item,topics:groups,tokens:names,neighbors,
      records:records.map(r=>({id:r!.id,task:origin[r!.id],title:r!.name??r!.goal??r!.action??r!.reason??r!.actor,
        evidence_ids:r!.evidence_ids})),leads};
  }
  const raw=(options:Wiki.Payload)=>(propagation??=propagationIndex(project,{knowledge:k,evidence:e}))(options);
  const combined=impactQueue(k,raw,uncovered);
  const support=(options:Wiki.Payload)=>(review??=supportIndex(project,{knowledge:k,evidence:e}))(options);
  return {list,investigate,readers,uncovered,branches:(options?:Wiki.Payload)=>branchCheck(k,e,options),
    propagation:(options:Wiki.Payload)=>options?.focus==='combined'?combined(options):raw(options),
    handoffs:(options?:Wiki.Payload)=>(boundaries??=handoffIndex({knowledge:k,evidence:e}))(options),
    goals:(options?:Wiki.Payload)=>(targets??=goalIndex({knowledge:k,evidence:e}))(options),
    support,proofPlan:proofPlanner(k,support),
    read:(lead:Wiki.Payload)=>packet(project,lead.repo,lead.path,{start:lead.start,limit:lead.end-lead.start+1})};
}
