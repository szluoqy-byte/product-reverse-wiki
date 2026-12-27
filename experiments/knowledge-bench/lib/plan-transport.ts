import type * as B from './types.ts';
// Recorded in-flight compatibility note, before any product rows are graded.
// A plan is an internal dispatch artifact only. A closed range whose right
// endpoint is after EOF is intersected with the file, never moved or extended.
// The original plan goes into every author prompt. NO publication, evaluation,
// reference, or final document source uses this function.
import {join} from 'node:path';
import {semanticAdapter,planInput} from './adapters.ts';
import {locRE,sha,exists,check,sums,root,save,json} from './core.ts';
import {now} from './runner.ts';
export function internalPlan(ctx:{src:{files:Record<string,{lines:number}>}},raw:string){
  const shortened:Record<string,string>={};
  const plan=raw.replace(locRE,term=>{
    const [,key,start,end]=term.match(/^(F\d+):(\d+)(?:-(\d+))?$/)!;
    const count=ctx.src.files[key]?.lines;
    if(!count||!end||+start>count||+end<=count)return term;
    return shortened[term]=key+':'+start+'-'+count;
  });
  return {shortened,plan};
}
export function enableInternalPlan(ctx:B.Run){
  semanticAdapter.decode=(scope,raw)=>{
    const {shortened,plan}=internalPlan(scope,raw);
    if(Object.keys(shortened).length){
      const data={reason:'只收窄内部计划的超长结束行，原始调用、生产陈述、正式引文和预算均保持不变。',implementation:sums(root,['lib/plan-transport.ts']),input:sha(raw),shortened};
      const dest=join(ctx.dir,'plan-transport-'+sha(raw).slice(0,12)+'.json');
      if(!exists(dest))save(dest,{at:now(),...data});
      const {at,...prior}=json(dest);check(sha(prior)===sha(data),'Dispatch transport changed');
    }
    return planInput(scope,plan);
  };
}
