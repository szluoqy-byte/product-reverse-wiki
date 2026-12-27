import type * as B from './types.ts';
import {join} from 'node:path';
import {check,sha,json,list,exists} from './core.ts';
import {aggregate,openRun} from './runner.ts';
import {verifyShared} from './calibration.ts';
import {priorFailures} from './failures.ts';
import {scope} from './scope.ts';
import {judge} from './assessment.ts';


export function count(xs:B.Payload[],keys:string):{n:number} & Record<string,number>{
  const tally=Object.fromEntries(Array.from(keys,k=>[k,0]));
  for(const x of xs){check(Object.hasOwn(tally,x.status),'Unknown grade '+x.status);tally[x.status]++}
  return {n:xs.length,...tally};
}
export const ratio=(x:number,n:number)=>n>0?x/n:null;
export const mean=(xs:number[])=>ratio(xs.reduce((n,x)=>n+x,0),xs.length);
const frequencies=(xs:B.Payload[],status:string)=>xs.filter(x=>x.status===status).length;
export function consistency(rows:B.Payload[],key:string){
  const n=rows.length;
  const agree=rows.filter(x=>x.agreed).length;
  const pairs=rows.map(x=>x.votes.slice(0,2).map((y:B.Vote)=>+(y.status===key)));
  const both=pairs.filter(([a,b])=>a&&b).length;
  const either=pairs.filter(([a,b])=>a||b).length;
  const left=pairs.filter(x=>x[0]).length,right=pairs.filter(x=>x[1]).length;
  const same=n-either+both;
  const chance=ratio(left*right+(n-left)*(n-right),n*n);
  return {n,agree,split:n-agree,agreement:ratio(agree,n),left,right,both,either,same,
    binaryAgreement:ratio(same,n),kappa:chance!==null&&chance<1?(same/n-chance)/(1-chance):null};
}
export function compareRows(left:B.Payload[],right:B.Payload[]){
  const paired=new Map(right.map(x=>[x.id,x.status]));
  check(paired.size===left.length&&right.length===left.length&&new Set(left.map(x=>x.id)).size===left.length,'Unpaired observations');
  let both=0,leftOnly=0,rightOnly=0,neither=0;
  for(const x of left){
    check(paired.has(x.id),'Unmatched key '+x.id);
    const a=x.status==='H',b=paired.get(x.id)==='H';
    if(a&&b)both++;else if(a)leftOnly++;else if(b)rightOnly++;else neither++;
  }
  return {n:left.length,both,leftOnly,rightOnly,neither,delta:ratio(leftOnly-rightOnly,left.length)};
}
export function estimate(byDim:B.Payload[],field='accuracy'){
  const active=byDim.filter(x=>x[field].n>0),n=active.length,total=byDim.reduce((s,x)=>s+x.population,0);
  const eq=mean(active.map(x=>x[field].C/x[field].n));
  const weighted=active.reduce((s,x)=>s+x[field].C/x[field].n*x.population,0);
  return {dimensions:n,observedMacro:eq,macro:n===byDim.length?eq:null,
    weighted:active.length===byDim.filter(x=>x.population>0).length?ratio(weighted,total):null};
}
const axisOf=(x:B.Payload)=>x.id[2],dimOf=(x:B.Payload)=>Number(x.id[1]);
const axisReport=(qs:B.Payload[],proof:B.Payload[])=>{
  const b=qs.filter(x=>axisOf(x)==='B'),d=qs.filter(x=>axisOf(x)==='D');
  const covering=(ids:B.Payload[])=>{
    const keys=new Set(ids.map(x=>x.id));
    const cr=count(ids,'HPMX'),support=count(proof.filter(x=>keys.has(x.q)),'SPN');
    check(support.n===cr.H,'Proof must be measured on every strict hit');
    return {...cr,H:cr.H,rate:ratio(cr.H,cr.n),support,traced:ratio(support.S,cr.n),agreement:consistency(ids,'H')};
  };
  return {breadth:covering(b),depth:covering(d),overall:covering(qs)};
};
const accuracyReport=(acc:B.Payload[])=>({...count(acc,'CPXU'),rate:ratio(frequencies(acc,'C'),acc.length)});
// Excerpt equivalence is weaker than sampling the intended clause. A
// character match is diagnostic only. Labels and denominators never change.
export function containsPivot(body:string,{offset,quote}:{offset:number;quote:string}){
  if(!quote||!Number.isInteger(offset)||offset<0||offset>=Array.from(body).length)return false;
  const at=Array.from(body).slice(0,offset).join('').length;
  for(let k=body.indexOf(quote);k>=0&&k<=at;k=body.indexOf(quote,k+1))if(k+quote.length>at)return true;
  return false;
}
export function summarize(ctx:B.Run,rec:B.Paper,panel:B.Panel){
  const {arm,code,meta,cards}=rec;
  const facts=panel.hits[code],proof=panel.proof[code],accuracy=panel.accuracy[code],focus=panel.focus[code],frame=panel.frames[code];
  const forDim=(xs:B.Payload[],i:number)=>xs.filter(x=>x.dim===i+1);
  const byDim=ctx.p.dimensions.map(([dimension],i)=>{
    const subset=facts.filter(x=>dimOf(x)===i+1);
    check(subset.length===ctx.p.references.perAxis*2,'Missing dimension');
    return {dim:i+1,dimension,...axisReport(subset,proof),population:frame.population[i],
      accuracy:accuracyReport(forDim(accuracy,i)),focus:accuracyReport(forDim(focus,i))};
  });
  const byNum=new Map(cards.map(x=>[x.n,x]));
  const lengths=accuracy.map(x=>Array.from(byNum.get(x.n)!.body).length).sort((a,b)=>a-b);
  const sampled=accuracy.map(x=>({...x,length:Array.from(byNum.get(x.n)!.body).length}));
  const {breadth,depth,overall}=axisReport(facts,proof);
  const exposures=cards.flatMap(x=>x.refs);
  const invalid=exposures.filter(r=>{try{ctx.src.range(r);return false}catch{return true}});
  const risk=frame.labels.filter(x=>x.intent!=='P');
  const byIntent={number:frame.labels.length,design:risk.filter(x=>x.intent==='D').length,unclear:risk.filter(x=>x.intent==='U').length,rows:risk};
  return {key:arm.key,name:arm.name,code,status:rec.transport?.apply===false?'repair_excluded':meta.status,producerStatus:meta.status,transport:rec.transport,repair:meta.repaired,build:meta.build??null,totals:meta.totals,accepted:meta.accepted??meta.totals,isolated:meta.isolated??[],
    initialErrors:meta.keep?null:ctx.read('artifacts/'+arm.key+'/first-check.json').errors.length,
    finalErrors:meta.keep?null:ctx.read('artifacts/'+arm.key+'/final-check.json').errors.length,
    counts:{rows:rec.rows.length,visible:cards.length,chars:cards.reduce((n,x)=>n+Array.from(x.body).length,0),
      pool:frame.population.reduce((n,x)=>n+x,0),references:exposures.length,invalid:invalid.length,
      uniqueInvalid:[...new Set(invalid)],meanLinesPerHit:mean(proof.map(x=>x.lines)),withoutCites:proof.filter(x=>x.lines===0).length,
      meanCharsPerDraw:mean(lengths),medianCharsPerDraw:lengths.length?(lengths[Math.floor((lengths.length-1)/2)]+lengths[Math.floor(lengths.length/2)])/2:null},
    breadth,depth,overall,byDim,
    accuracy:{...accuracyReport(accuracy),...estimate(byDim),agreement:consistency(accuracy,'C')},
    focus:{...accuracyReport(focus),...estimate(byDim,'focus'),
      pivotInQuote:focus.filter(x=>containsPivot(byNum.get(x.n)!.body,{offset:x.offset,quote:x.quote})).length},
    lengths:[[0,100],[100,200],[200,Infinity]].map(([a,b])=>({min:a,max:b===Infinity?null:b-1,...accuracyReport(sampled.filter(x=>x.length>=a&&x.length<b))})),
    intent:byIntent,per100:ratio(100*meta.totals.gross,overall.H),per100Supported:ratio(100*meta.totals.gross,overall.support.S)};
}
// Compare direct support on the full, common denominator. Subsetting to
// each author's hits would change the population across author pairs.
export function supportedRows(hits:B.Payload[],proof:B.Payload[]){
  const byId=new Map(proof.map(x=>[x.q,x.status]));
  const valid=new Set(hits.filter(x=>x.status==='H').map(x=>x.id));
  check(valid.size===proof.length&&byId.size===proof.length&&proof.every(x=>valid.has(x.q)&&['S','P','N'].includes(x.status)),
    'Each hit must have exactly one valid proof decision');
  return hits.map(({id})=>({id,status:byId.get(id)==='S'?'H':'M'}));
}
export function pairTable(roster:{code:string;arm:{key:string}}[],panel:Pick<B.Panel,'hits'|'proof'>){
  const table=[];
  for(const left of roster)for(const right of roster){
    if(left.code===right.code)continue;
    const a=panel.hits[left.code],b=panel.hits[right.code];
    const compare=(x:B.Payload[],y:B.Payload[])=>{
      const pair=(rows:(row:B.Payload)=>boolean)=>compareRows(x.filter(rows),y.filter(rows));
      return {breadth:pair(row=>axisOf(row)==='B'),depth:pair(row=>axisOf(row)==='D'),overall:pair(()=>true),
        byDim:Array.from({length:8},(_,i)=>pair(row=>dimOf(row)===i+1))};
    };
    table.push({left:left.arm.key,right:right.arm.key,...compare(a,b),
      direct:compare(supportedRows(a,panel.proof[left.code]),supportedRows(b,panel.proof[right.code]))});
  }
  return table;
}
export function allCosts(ctx:B.Run){
  const path=join(ctx.dir,'calls');
  const meters=list(path).filter(f=>f.endsWith('.meter.json')).map(f=>json<B.Meter&B.Payload>(join(path,f)));
  const phases=Array.from(new Set(meters.map(x=>x.phase)));
  return {
    unmetered:priorFailures(ctx),author:aggregate(meters.filter(x=>x.phase.startsWith('author-'))),
    reference:aggregate(meters.filter(x=>x.phase==='reference')),
    review:aggregate(meters.filter(x=>!x.phase.startsWith('author-')&&x.phase!=='reference')),
    total:aggregate(meters),phases:Object.fromEntries(phases.map(phase=>[phase,aggregate(meters.filter(x=>x.phase===phase))])),
    ledger:meters.map(({phase,job,model,effort,at,done,ms,usage,target,tools,prompt,response})=>({phase,job,model,effort,at,done,ms,...usage,target,tools,prompt,response}))
  };
}
export function compose(ctx:B.Run,panel:B.Panel):B.Report{
  const roster=ctx.arms.map(arm=>panel.roster.find(x=>x.arm.key===arm.key)!);
  const arms=roster.map(rec=>summarize(ctx,rec,panel));
  const reference=ctx.read<B.Reference[]>('reference.json');
  const compare=pairTable(roster,panel);
  const costs:ReturnType<typeof allCosts>&{history?:B.Payload}=allCosts(ctx),caseDef=json<{product:string;repos:Record<string,{repository:string;commit:string}>}>(ctx.config);
  const sharing=verifyShared(ctx);
  if(sharing){
    const prior=openRun(sharing.prior);
    const meters=(run:B.Run)=>list(join(run.dir,'calls')).filter(f=>f.endsWith('.meter.json')).map(f=>run.read<B.Meter&B.Payload>('calls/'+f));
    const earlier=meters(prior),current=meters(ctx);
    const calls=new Map(earlier.map(m=>[m.request,m]));
    const carried=current.filter(m=>calls.has(m.request)),added=current.filter(m=>!calls.has(m.request));
    check(carried.length===ctx.arms.length+costs.reference.calls&&carried.every(m=>sha(m)===sha(calls.get(m.request))),'Unexplained shared calls');
    costs.history={prior:prior.run,priorAll:aggregate(earlier),priorAuthors:aggregate(earlier.filter(m=>m.phase.startsWith('author-'))),
      priorByArm:prior.arms.map(m=>{const a=prior.read('artifacts/'+m.key+'/lock.json');return {key:m.key,status:a.status,totals:a.totals,isolated:a.isolated??[]}}),
      shared:aggregate(carried),newAuthor:aggregate(added.filter(m=>m.phase.startsWith('author-'))),newAll:aggregate(added),
      unique:aggregate([...earlier,...added])};
  }
  const summary={format:'knowledge-results.v1',run:ctx.run,product:caseDef.product,model:ctx.p.model,
    effort:ctx.p.effort,cli:ctx.seal.cli,assessment:sha(panel.marker),methodology:ctx.p,registration:ctx.seal,
    sources:Object.entries(caseDef.repos).map(([key,r])=>({key,repository:r.repository,commit:r.commit})),
    input:{snapshot:ctx.seal.snapshot_id,files:ctx.src.manifest.files.length,lines:ctx.src.manifest.lines},
    questions:reference.length,methods:ctx.arms,arms,compare,costs};
  const detail=roster.map(rec=>{
    const {code}=rec;
    return {key:rec.arm.key,hits:panel.hits[code],proof:panel.proof[code],accuracy:panel.accuracy[code],
      focus:panel.focus[code],frame:panel.frames[code],cards:rec.cards,rows:rec.rows.map(x=>x.value)};
  });
  return {summary,detail,reference,files:ctx.src.manifest.files};
}
export function sensitivity(data:{
  summary:{methodology:{dimensions:string[][]}};reference:B.Reference[];
  detail:Pick<B.Detail,'key'|'hits'>[]
},decisions:B.Payload[]=[]){
  const {summary,detail,reference}=data;
  const allowed=new Set(decisions.filter(x=>x.keep).map(x=>x.id));
  const groups=Object.values(Object.groupBy(reference,x=>x[2].slice().sort().join(','))).map(xs=>xs!.map(x=>x[0]));
  const summarise=(xs:B.Payload[])=>({n:xs.length,H:frequencies(xs,'H'),rate:ratio(frequencies(xs,'H'),xs.length)});
  const rows=detail.map(r=>{
    const use=r.hits.filter(x=>allowed.has(x.id));
    const byDim=summary.methodology.dimensions.map(([name],i)=>{
      const subset=use.filter(x=>dimOf(x)===i+1);
      return {name,breadth:summarise(subset.filter(x=>axisOf(x)==='B')),depth:summarise(subset.filter(x=>axisOf(x)==='D'))};
    });
    const axis=(key:string)=>{
      const totals=summarise(use.filter(x=>axisOf(x)===key));
      const ds=byDim.map(d=>d[key==='B'?'breadth':'depth'].rate);
      return {...totals,macro:ds.every(x=>x!==null)?mean(ds):null};
    };
    const grouped=mean(groups.map(set=>summarise(r.hits.filter(q=>set.includes(q.id))).rate!));
    return {key:r.key,overall:summarise(use),breadth:axis('B'),depth:axis('D'),byDim,grouped};
  });
  return {jointlyExternal:allowed.size,reviewed:decisions.length,groupCount:groups.length,shared:groups.filter(xs=>xs.length>1),rows};
}
// Descriptive audit on the intersection of content hits. The primary
// directly-supported score still divides by ALL registered questions.
export function commonProof(detail:Pick<B.Detail,'key'|'hits'|'proof'>[]){
  check(detail.length>0,'No workflow');
  const pools=detail.map(r=>new Set(r.hits.filter(row=>row.status==='H').map(x=>x.id)));
  const ids=[...pools[0]].filter(id=>pools.every(p=>p.has(id))).sort();
  const shared=new Set(ids);
  const rows=detail.map(({key,proof})=>{
    const subset=proof.filter(x=>shared.has(x.q));
    check(subset.length===ids.length&&new Set(subset.map(x=>x.q)).size===ids.length,'Proof missing on shared item');
    const distribution=(xs:B.Payload[])=>{
      const lines=xs.map(x=>x.lines).sort((a,b)=>a-b),n=lines.length;
      return {support:count(xs,'SPN'),mean:mean(lines),
        median:n?(lines[Math.floor((n-1)/2)]+lines[Math.floor(n/2)])/2:null,
        p90:n?lines[Math.ceil(n*.90)-1]:null,max:lines.at(-1)??null,over100:lines.filter(x=>x>100).length};
    };
    return {key,allHits:distribution(proof),shared:distribution(subset)};
  });
  return {ids,rows};
}

export async function results(ctx:B.Run){
  const panel=await judge(ctx,{offline:true});
  const decisions=exists(join(ctx.dir,'scope-protocol.json'))?await scope(ctx,{offline:true}):[];
  check(panel,'Incomplete assessment');
  const data=compose(ctx,panel);
  data.summary.sensitivity=sensitivity(data,decisions);
  data.summary.commonProof=commonProof(data.detail);
  data.eligibility=decisions;
  return data;
}

