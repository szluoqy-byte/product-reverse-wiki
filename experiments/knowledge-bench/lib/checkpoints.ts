import type * as B from './types.ts';
import {carried} from './carry.ts';
import {join} from 'node:path';
import {check,id,sha,sums,text} from './core.ts';
import {aggregate,allowed} from './runner.ts';

// A derived document points at the original requests. No duplicated meters,
// invented calls or cost-free plans. Paths are fixed in the registration.
export function checkpoint(ctx:B.Run,key:string,since:string,through:string){
  const steps=ctx.p.paired?.branches[key];
  check(steps&&steps.length&&new Set(steps).size===steps.length,'No registered path '+key);
  const names:string[]=[];
  const meters=steps.map(item=>{
    const [who,job,...extra]=item.split('/');
    const phase='author-'+id(who),name=phase+'/'+id(job);
    check(!extra.length,'Invalid author checkpoint');
    names.push(name+'.txt',name+'.meter.json');
    const m=ctx.read<B.Meter&B.Payload>('calls/'+name+'.meter.json');
    check(m.phase===phase&&m.job===job&&(m.at>=since||carried(ctx,m))&&m.done>=m.at&&m.done<=through&&
      m.model===ctx.p.model&&m.effort===ctx.p.effort&&m.cli===ctx.seal.cli&&!m.tools.length&&
      sha(text(join(ctx.dir,'calls',name+'.txt')))===m.response,'Checkpoint mismatch '+item);
    return m;
  });
  const totals=aggregate(meters);
  check(allowed(totals,ctx.p.budget)&&steps.length<=ctx.p.budget.normalCalls,'Shared path exceeded budget');
  check(meters.every((m,i)=>!i||m.at>=meters[i-1].done),'Overlapping checkpoint generations');
  return {requests:sums(join(ctx.dir,'calls'),names),totals};
}
