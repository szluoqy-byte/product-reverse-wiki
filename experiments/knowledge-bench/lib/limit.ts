import type * as B from './types.ts';
// No best-of-N. This terminal path is permitted only on an objectively
// exhausted budget. It cannot be requested on an arm that could continue.
// Discard a complete over-budget response and any dependent responses.
// Preserve all real consumption, even that of the discarded response.
import {join} from 'node:path';
import {exists,json,text,check,sha,save,sums,root} from './core.ts';
import {aggregate,allowed,now,budgetGuard} from './runner.ts';
import {reviewLines,revise} from './adapters.ts';
export const sequence=['plan','part-1','part-2','part-3','review','syntax'];
export function terminal(meters:(B.Meter&{job:string})[],b:B.Budget){
  const calls=meters.slice().sort((a,b)=>sequence.indexOf(a.job)-sequence.indexOf(b.job));
  const k=calls.findIndex((_m,i)=>!allowed(aggregate(calls.slice(0,i+1)),b));
  const valid=k<0?calls:calls.slice(0,k),used=aggregate(calls);
  check(calls.every((x,i)=>x.job===sequence[i])&&valid.length>=2,'Unexpected phase order');
  const nextTarget=valid.length<5?b.targets[valid.length]:b.repairTarget;
  const partial=k===-1&&calls.length<b.maxCalls&&!budgetGuard(used,b,0,nextTarget);
  check(partial||k>=0,'No terminal budget condition');
  return {status:partial?'budget_guard':'over_limit',totals:used,accepted:aggregate(valid),keep:valid.map(x=>x.job),isolated:calls.slice(valid.length).map(x=>x.job)};
}
export function onBudget(ctx:B.Run,arm:B.Method){
  const folder=join(ctx.dir,'calls','author-'+arm.key),b=ctx.p.budget;
  const files=sums(folder);
  const meters=Object.keys(files).filter(k=>k.endsWith('.meter.json')).map(k=>json<B.Meter&{job:string;response:string}>(join(folder,k)));
  for(const m of meters)check(files[m.job+'.txt']===m.response,'Modified response');
  const state=terminal(meters,b);
  const answer=(k:string)=>text(join(folder,k+'.txt'));
  const semantic=arm.adapter==='semantic',tasks=semantic?JSON.parse(answer('plan').trim().replace(/^```(?:json)?\s*/,'').replace(/\s*```$/,'')).tasks:null;
  const batch=(i:number)=>semantic?tasks[i].id:'part'+(i+1);
  let rows:B.Row[]=[];
  for(let i=0;i<3;i++){
    const job='part-'+(i+1);
    if(!state.keep.includes(job))continue;
    const part=reviewLines(answer(job)).filter(x=>!semantic||!x.startsWith('```'));
    rows.push(...part.map(value=>({value,task:batch(i)})));
  }
  if(state.keep.includes('review'))rows=revise(rows,answer('review'),batch(2));
  return {files,state,rows};
}
export function limit(ctx:B.Run,key:string){
  const arm=ctx.arms.find(a=>a.key===key);
  check(arm,'Unknown arm');
  const dir=join(ctx.dir,'artifacts',arm.key);
  check(!exists(dir)&&!exists(join(ctx.dir,'outputs-seal.json')),'Do not replace existing outputs');
  const {files,state,rows}=onBudget(ctx,arm);
  const lock=sha(ctx.read('extraction-protocol.json'));
  save(join(dir,'limit.json'),{...state,policy:sums(root,['lib/limit.ts'])});
  save(join(dir,'rows.json'),rows);
  save(join(dir,'document.'+(arm.adapter==='semantic'?'jsonl':'md')),rows.map(r=>r.value).join('\n')+'\n');
  save(join(dir,'lock.json'),{arm:arm.key,at:now(),lock,...state,repaired:false,files:sums(dir),requests:files});
  console.log('FROZEN INCOMPLETE',state);
}
