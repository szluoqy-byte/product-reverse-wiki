import type * as B from './types.ts';
import {join} from 'node:path';
import {exists,list,json,home} from './core.ts';
import {usageIn,dirFor} from './runner.ts';
export function status(name:string){
  const dir=dirFor(name),read=(f:string)=>json(join(dir,f)),has=(f:string)=>exists(join(dir,f)),roster=json<B.Method[]>(join(dir,'methods.json'));
  const staged=['reference',...roster.map(x=>'author-'+x.key),'classify','scope','coverage','accuracy','focus','evidence'];
  const folder=join(home,'.local/compare1/requests',name);
  const operations=exists(folder)?list(folder):[];
  const report=staged.map(phase=>{
    const path=join(dir,'calls',phase);
    const author=phase.startsWith('author-'),key=phase.slice('author-'.length);
    const lock=author?'artifacts/'+key+'/lock.json':phase==='reference'?'gold-seal.json':phase==='scope'?'scope.json':'assessment/'+phase+'.json';
    const active=operations.filter(x=>x.startsWith(phase+'/')&&x.endsWith('.pending')).length;
    const failures=operations.filter(x=>x.startsWith(phase+'/')&&x.endsWith('.failure.json')).length;
    const totals=usageIn(path);
    const state=has(lock)?(author?read(lock).status:'sealed'):active?'queued/running':totals.calls?'partial':'—';
    return {phase,state,calls:totals.calls,pending:active,failures,gross:totals.gross,output:totals.output};
  });
  console.table(report);
  console.log('Run includes shared calls if any.',usageIn(join(dir,'calls')));
  return report;
}
