import type * as B from './types.ts';
// Preserve a local, sanitized record of failed attempts without inventing
// consumption or persisting raw provider errors in published reports.
import {join} from 'node:path';
import {home,list,text,json,save,exists,sha,check} from './core.ts';
export function collect(ctx:B.Run){
  const folder=join(home,'.local/compare1/requests',ctx.run);
  if(!exists(folder))return [];
  return list(folder).filter(f=>f.endsWith('.failure.json')).map(f=>{
    const key=join(folder,f.slice(0,-13)),d=json(join(folder,f));
    const events=text(key+'.events').split('\n').filter(x=>x).map(x=>JSON.parse(x));
    const prompt=sha(text(key+'.prompt'));
    const rateLimited=events.some(x=>(x.message??x.error?.message??'').includes('429 Too Many Requests'));
    return {at:d.stamp,phase:d.phase,job:d.job,exit:d.status,reason:rateLimited?'429':'no_meter',events:d.events,prompt,
      usage:events.find(x=>x.type==='turn.completed')?.usage??null};
  });
}
export function preserve(ctx:B.Run){
  const failed=collect(ctx),name=join(ctx.dir,'failed-attempts.json');
  const items=failed.map(row=>{
    const m=ctx.read('calls/'+row.phase+'/'+row.job+'.meter.json');
    check(!row.usage&&m.prompt===row.prompt&&m.at>row.at,'Review any changed prompts or charged failed calls separately');
    return {...row,repeated:m.at};
  });
  if(!exists(name))save(name,items);
  check(sha(json(name))===sha(items),'Failure archive changed');
  console.log('Unmetered provider failures',items.length);
}
export function priorFailures(ctx:B.Run){
  if(!exists(join(ctx.dir,'failed-attempts.json')))return [];
  const entries=ctx.read<B.Payload[]>('failed-attempts.json');
  for(const row of entries){
    const m=ctx.read('calls/'+row.phase+'/'+row.job+'.meter.json');
    check(!row.usage&&m.prompt===row.prompt&&m.at===row.repeated&&m.at>row.at,'Failure receipt mismatch');
  }
  return entries;
}
