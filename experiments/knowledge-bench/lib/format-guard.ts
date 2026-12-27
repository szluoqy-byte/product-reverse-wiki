import type * as B from './types.ts';
// A final syntax response has no authority to change knowledge or citations.
// Only mechanical punctuation/serialization and representation of existing
// keys pass this conservative check. A questionable correction fails closed:
// grade the entire pre-repair document and keep both versions available.
import {join} from 'node:path';
import {refs,sha,text} from './core.ts';
import {reviewLines,revise} from './adapters.ts';
function signature(s:string){
  return {
    literals:[...s.matchAll(/"(?:\\.|[^"\\])*"/g)].map(m=>{try{return JSON.parse(m[0])}catch{return m[0]}}),
    other:s.replace(/"(?:\\.|[^"\\])*"/g,'').replace(/[\s[\]{},:]/g,''),
    refs:refs(s)
  };
}
export function guard(before:B.Row[],after:B.Row[]){
  const changes=[];
  for(let i=0;i<Math.max(before.length,after.length);i++){
    const a=before[i]?.value,b=after[i]?.value;
    if(a===b)continue;
    const safe=!!a&&!!b&&sha(signature(a))===sha(signature(b));
    changes.push({n:i+1,safe});
  }
  return {changes,apply:changes.every(x=>x.safe)};
}
export function admissible(ctx:B.Run,arm:B.Method,m:B.Payload,saved:B.Row[]){
  if(!m.repaired)return {rows:saved,transport:null};
  const file=(k:string)=>text(join(ctx.dir,'calls','author-'+arm.key,k+'.txt'));
  const semantic=arm.adapter==='semantic';
  const base=[1,2,3].flatMap(i=>reviewLines(file('part-'+i)).filter(x=>!semantic||!x.startsWith('```')).map(value=>({value})));
  const before=revise(base,file('review'),'review');
  const transport=guard(before,saved);
  return {rows:transport.apply?saved:before,transport};
}
