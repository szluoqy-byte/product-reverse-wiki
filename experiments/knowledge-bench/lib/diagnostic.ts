import type * as B from './types.ts';
// Diagnostic only. Inspect a throwaway copy for *every* method with the same
// right-endpoint rule. It never updates rows, scores, or a published Wiki.
import {join} from 'node:path';
import {text,sha,save,exists,json,check} from './core.ts';
import {blind} from './blind.ts';
import {internalPlan} from './plan-transport.ts';
import {planInput,adapters} from './adapters.ts';
export async function diagnose(ctx:B.Run){
  check(exists(join(ctx.dir,'assessment-protocol.json')),'Require frozen grader and module hashes');
  const record=blind(ctx),arms=[];
  for(const rec of record){
    const adapter=adapters[rec.arm.adapter];
    const planRaw=text(join(ctx.dir,'calls','author-'+rec.arm.key,'plan.txt'));
    const plan=rec.arm.adapter==='semantic'?planInput(ctx,internalPlan(ctx,planRaw).plan):planRaw;
    const original=await adapter.inspect(ctx,plan,rec.rows);
    const corrected:{row:number;shortened:B.Hashes}[]=[];
    const scratch=rec.rows.map((r,i)=>{
      const {plan:value,shortened}=internalPlan(ctx,r.value);
      if(Object.keys(shortened).length)corrected.push({row:i+1,shortened});
      return {...r,value};
    });
    const after=await adapter.inspect(ctx,plan,scratch);
    arms.push({key:rec.arm.key,admitted:sha(rec.rows),original:original.errors,
      corrected,rechecked:after.errors,feedbackChannels:Object.keys(original.report),wouldReach:Object.keys(after.report)});
  }
  const file=join(ctx.dir,'unscored-diagnostic.json');
  const report={disclaimer:'离线诊断，临时副本仅把越过文件尾的区间收窄到文件末行。不得回填、改分或用于补写正文。',outputs:sha(ctx.read('outputs-seal.json')),arms};
  if(!exists(file))save(file,report);
  check(sha(json(file))===sha(report),'Diagnostic changed');
  for(const a of arms)console.log(a.key,a.original.length,'=>',a.rechecked.length,a.rechecked[0]??'');
  return report;
}
