import type * as B from './types.ts';
import {join} from 'node:path';
import {text,save,parseReply,check,sha,json,exists} from './core.ts';
import {blind} from './blind.ts';
import {decodeRow} from './adapters.ts';

// This diagnosis is deliberately downstream of the frozen eligible documents.
// It has no bearing on the content score of any arm.
export function auditStructure(ctx:B.Run){
  const items=[];
  for(const r of blind(ctx)){
    if(r.arm.adapter!=='semantic')continue;
    const raw=parseReply(text(join(ctx.dir,'calls','author-'+r.arm.key,'plan.txt')));
    const tasks:{id:string;features:{name:string;domain:string;capabilities:{id:string}[]}[]}[]=raw.tasks??raw;
    const planned=tasks.flatMap(t=>t.features.flatMap(f=>f.capabilities.map(c=>({task:t.id,id:c.id,domain:f.domain,feature:f.name}))));
    const rows=r.rows.map(({value},index)=>{
      try{const a=decodeRow(value);return {...a,n:index+1,dimension:a.dimension??'journeys'}}
      catch{return {n:index+1,dimension:'unparsed'}}
    });
    const byId=new Map(rows.filter(a=>a.id).map(a=>[a.id,a]));
    const kinds=Object.entries(Object.groupBy(rows,x=>x.dimension)).map(([k,v])=>[k,v!.length]);
    const planCheck=planned.map(p=>{
      const a=byId.get(p.id);
      const error=!a?'absent':a.dimension!=='capabilities'?'wrong-type':a.fields.domain!==p.domain?'domain':
        !a.fields.feature_path?.includes(p.feature)?'feature-path':null;
      return {...p,n:a?.n,actual:a?.dimension,path:a?.fields?.feature_path,error};
    });
    const behaviorLinks=rows.filter(x=>x.dimension==='behaviors').map(a=>{
      const target=byId.get(a.fields.capability_id);
      return {n:a.n,id:a.id,capability:a.fields.capability_id,row:target?.n,type:target?.dimension,
        error:!target?'absent':target.dimension!=='capabilities'?'wrong-type':null};
    });
    const unresolved=r.cards.flatMap(c=>[...c.body.matchAll(/host\.[A-Za-z0-9._-]+/g)].map(m=>({n:c.n,key:m[0]}))).filter(x=>!byId.has(x.key));
    const result={key:r.arm.key,rows:sha(r.rows),counts:Object.fromEntries(kinds),planCheck,behaviorLinks,unresolved};
    items.push(result);
    const tally=(xs:{error:string|null}[])=>Object.fromEntries(Object.entries(Object.groupBy(xs,x=>x.error||'ok')).map(([k,v])=>[k,v!.length]));
    console.log(r.arm.key,'plan',tally(planCheck),'links',tally(behaviorLinks),'unresolved',unresolved.length);
  }
  const path=join(ctx.dir,'delivery-diagnostic.json');
  const report={disclaimer:'仅针对结构化交付物的附加检查，不参与横向计分。缺少相同标识不代表正文没有等义事实。',items};
  if(!exists(path))save(path,report);
  check(sha(json(path))===sha(report),'Structural report changed');
  return report;
}
