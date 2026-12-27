import type * as B from './types.ts';
import {implementation,recordedGuide} from './history.ts';
// Offline verification never opens a provider session.
import {join} from 'node:path';
import {sha,sums,root,home,json,text,exists,list,check,parseReply} from './core.ts';
import {usageIn} from './runner.ts';
import {validateGold} from './reference.ts';
import {reviewLines,revise} from './adapters.ts';
import {blind} from './blind.ts';
import {results} from './results.ts';
import {verifyShared} from './calibration.ts';
import {openRun} from './runner.ts';
import {internalPlan} from './plan-transport.ts';

export function verifyCollection(ctx:B.Run){
  const regs=ctx.read('registration.json'),gold=ctx.read('gold-seal.json'),pub=ctx.read('outputs-seal.json'),plan=ctx.read('extraction-protocol.json');
  const file=(name:string)=>text(join(ctx.dir,'calls',name+'.txt'));
  const questions:B.Reference[]=[];
  check(sha(implementation(ctx,Object.keys(plan.adapterCode)))===sha(plan.adapterCode),'Extraction implementation changed');
  check(sha(implementation(ctx,['lib/reference.ts','lib/runner.ts','lib/core.ts']))===gold.compiler,'Reference compiler changed');
  for(let i=0;i<2;i++){
    const draft:B.Reference[]=parseReply(file('reference/draft-'+i)),v=parseReply(file('reference/review-'+i));
    const rows=new Map(draft.map(x=>[x[0],x]));
    for(const [key,label,proof] of v.replace)rows.set(key,[key,label,proof]);
    const entries=[...rows.values()].sort((a,b)=>a[0].localeCompare(b[0]));
    validateGold(ctx,entries,i);
    questions.push(...entries);
  }
  check(sha(questions)===gold.gold,'Reference changes not explained by review');
  const roster=blind(ctx),checks=[];
  for(const {arm,meta,saved:rows,cards} of roster){
    const {key,adapter}=arm,folder=join(ctx.dir,'artifacts',key),raw=(k:string)=>file('author-'+key+'/'+k);
    for(const step of ['plan','write','review'])check(sha(recordedGuide(ctx,arm,step))===regs.versions[key][step],'Changed guide '+key);
    const semantic=adapter==='semantic',planText=raw('plan');
    const tasks=semantic?(parseReply(planText).tasks??parseReply(planText)):null;
    if(semantic){
      const {shortened}=internalPlan(ctx,planText);
      if(Object.keys(shortened).length){
        const note=ctx.read('plan-transport-'+sha(planText).slice(0,12)+'.json');
        check(sha(note.shortened)===sha(shortened)&&note.input===sha(planText)&&
          sha(note.implementation)===sha(implementation(ctx,['lib/plan-transport.ts']))&&note.at<pub.at,'Transport record mismatch');
      }
    }
    if(!meta.keep){
      const batch=(i:number)=>semantic?tasks[i].id:'part'+(i+1);
      const original=[0,1,2].flatMap(i=>reviewLines(raw('part-'+(i+1))).filter(x=>!semantic||!x.startsWith('```')).map(value=>({value,task:batch(i)})));
      const final=revise(original,raw('review'),batch(2));
      check(ctx.read('artifacts/'+key+'/first-check.json').content===sha(original)&&ctx.read('artifacts/'+key+'/final-check.json').beforeRepair===sha(final),'Unaccounted draft changes');
      check(sha(meta.repaired?revise(final,raw('syntax'),batch(2),true):final)===sha(rows),'Unaccounted consumer content change');
    }
    check(rows.map(x=>x.value).join('\n')+'\n'===text(join(folder,'document.'+(semantic?'jsonl':'md'))),'Content serialization changed');
    checks.push({key,rows:rows.length,visible:cards.length,calls:meta.totals.calls,status:meta.status});
  }
  const callDir=join(ctx.dir,'calls');
  const meters=list(callDir).filter(f=>f.endsWith('.meter.json')).map(f=>json(join(callDir,f)));
  const unique=new Set();
  let cachedPrompts=0,cachedEvents=0,authorVerbatimMatches=0;
  const sharing=verifyShared(ctx);
  if(sharing){
    const previous=openRun(sharing.prior);
    check(sha(sums(previous.dir,Object.keys(sharing.copied)))===sha(sharing.copied)&&
      sha(previous.read('gold-seal.json'))===sharing.priorGold&&sha(previous.read('outputs-seal.json'))===sharing.priorOutputs,
      'Prior records differ from shared checkpoints');
    verifyCollection(previous);
  }
  for(const m of meters){
    const copied=sharing&&Object.hasOwn(sharing.copied,'calls/'+m.phase+'/'+m.job+'.meter.json');
    check(m.model===ctx.p.model&&m.effort===ctx.p.effort&&m.cli===regs.cli&&m.tools.length===0&&
      (m.at>=regs.at||copied)&&m.done>=m.at&&m.request&&!unique.has(m.request),'Missing or reused session or runtime mismatch');
    unique.add(m.request);
    if(m.phase==='reference')check(m.done<=gold.at,'Late reference modification');
    if(m.phase.startsWith('author-'))check((m.at>=gold.at||copied&&m.job==='plan')&&m.done<=pub.at,'Author timing');
    const base=m.phase+'/'+m.job;
    check(sha(file(base))===m.response,'Wrong response '+base);
    const path=join(home,'.local/compare1/requests',copied?sharing.prior:ctx.run,base+'-'+Date.parse(m.at)+'.prompt');
    if(exists(path)){
      const prompt=text(path);
      check(sha(prompt)===m.prompt,'Unexpected prompt '+base);
      const log=path.replace(/\.prompt$/,'.events');
      if(exists(log)){
        const records=text(log).split(/\r?\n/).filter(x=>x.trim()).map(x=>JSON.parse(x));
        const starts=records.filter(x=>x.type==='thread.started'),done=records.filter(x=>x.type==='turn.completed');
        const items=records.filter(x=>x.type==='item.completed').map(x=>x.item);
        const messages=items.filter(x=>x.type==='agent_message');
        check(starts.length===1&&starts[0].thread_id===m.request&&done.length===1&&sha(done[0].usage)===sha(m.usage),'CLI count or usage mismatch '+base);
        check(items.every(x=>['agent_message','reasoning'].includes(x.type))&&messages.length===m.messages&&
          messages.at(-1)?.text===file(base),'CLI response or tool mismatch '+base);
        cachedEvents++;
      }
      if(m.phase.startsWith('author-')){
        authorVerbatimMatches+=questions.filter(([,phrase])=>prompt.includes(phrase)).length;
        if(m.job!=='syntax')check(prompt.includes(ctx.src.packet),'Incomplete source coverage');
        check(!prompt.includes('"reference.json"')&&!prompt.includes('待独立复核 '),'Unexpected reference input');
      }
      cachedPrompts++;
    }
  }
  return {checks,reference:gold.count,sessions:unique.size,cachedPrompts,cachedEvents,authorVerbatimMatches,all:usageIn(callDir)};
}
export async function verify(ctx:B.Run){
  const verified=verifyCollection(ctx);
  const {summary,detail,reference}=await results(ctx);
  for(const a of summary.arms){
    check(a.overall.n===reference.length&&a.overall.H===a.breadth.H+a.depth.H,'Denominator mismatch');
    check(a.overall.support.n===a.overall.H&&a.accuracy.n===a.focus.n,'Coverage counts mismatch');
    check(a.byDim.every((d:B.Payload)=>d.accuracy.n===Math.min(ctx.p.assessment.accuracyPerDimension,d.population)),'Sample imbalance');
    const rows=detail.find(rec=>rec.key===a.key);
    check(rows,'Missing scored arm '+a.key);
    for(const [ix,x] of rows.hits.entries()){
      check(x.id===reference[ix][0]&&x.votes.length===(x.agreed?2:3),'Missing judgement');
      for(const n of x.cited)check(rows.cards.some(r=>r.n===n),'Bad location');
    }
    const ids=(xs:B.Payload[])=>xs.map(x=>[x.n,x.dim]).sort(([n],[m])=>n-m);
    check(sha(ids(rows.accuracy))===sha(ids(rows.frame.draw))&&sha(ids(rows.focus))===sha(ids(rows.frame.draw)),'Sample ID mismatch');
    for(const x of rows.accuracy){
      check(x.votes.length===(x.agreed?2:3),'Missing accuracy ballot');
      for(const vote of x.votes)for(const r of vote.cited)ctx.src.range(r);
    }
    for(const x of rows.focus){
      const body=rows.cards.find(r=>r.n===x.n)!.body;
      check(x.quote&&body.includes(x.quote)&&x.offset>=0&&x.offset<Array.from(body).length,'Bad local claim excerpt');
      for(const r of x.cited)ctx.src.range(r);
    }
    for(const item of rows.proof){
      check(item.cited.every((r:string)=>item.allowed.includes(r)),'Reviewer added an outside citation');
      for(const r of item.allowed)ctx.src.range(r);
    }
  }
  for(const pair of summary.compare){
    const [a,b]=[pair.left,pair.right].map(key=>summary.arms.find(x=>x.key===key));
    check(a&&b,'Missing paired arm');
    for(const axis of ['overall','breadth','depth']){
      for(const traced of [false,true]){
        const p=(traced?pair.direct:pair)[axis];
        const positives=(arm:B.Payload)=>traced?arm[axis].support.S:arm[axis].H;
        check(p.n===a[axis].n&&p.n===b[axis].n&&p.both+p.leftOnly===positives(a)&&p.both+p.rightOnly===positives(b)&&
          p.n===p.both+p.leftOnly+p.rightOnly+p.neither,'Paired comparison denominator or count mismatch');
      }
    }
  }
  check(sha(verified.all)===sha(summary.costs.total),'Totals mismatch');
  const published=join(ctx.dir,'results.json');
  if(exists(published))check(sha(json(published))===sha(summary),'Published scores differ from recomputation');
  const print=join(ctx.dir,'publication.json');
  const checks={score:exists(published),artifacts:false,offline:false};
  if(exists(print)){
    const manifest=json(print),folder=join(home,'out','comparison',ctx.run);
    check(manifest.source===sha(ctx.read('assessment-seal.json')),'Published report refers to a different panel');
    check(sha(sums(ctx.dir,Object.keys(manifest.files)))===sha(manifest.files),'Published file changed. Rebuild the report.');
    // A report explicitly regenerated after the migration records live TS sources.
    const files=Object.keys(manifest.generator);
    check(files.length>0&&files.every(k=>/^lib\/[a-z-]+\.(ts|mjs)$/.test(k)),'Invalid report files');
    check(sha(files.every(k=>k.endsWith('.ts'))?sums(root,files):implementation(ctx,files))===sha(manifest.generator),'Report generator changed. Rebuild the report.');
    checks.artifacts=true;
    if(exists(join(folder,'report.html'))){
      check(sha(sums(folder,Object.keys(manifest.offline)))===sha(manifest.offline)&&sha(json(join(folder,'audit.json')))===manifest.data,'Offline bundle changed');
      checks.offline=true;
    }
  }
  const out={...verified,summary:sha(summary),derivedReport:checks};
  console.log('VERIFIED',JSON.stringify(out));
  return out;
}
