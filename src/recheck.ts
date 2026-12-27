import type * as Wiki from '../shared/knowledge.ts';
// Look across task boundaries after a review round. Only derive pointers into
// the current bundle. Neither the number of leads nor a path through them
// establishes product behavior. A standalone operation can be intentional.
import {unique} from './source.ts';
import {objectIndex} from './objects.ts';

const writes=new Set(['create','update','delete','publish']);
const severe=new Set(['partial','expired','conflict']);
const at=(repo:string,path:string)=>JSON.stringify([repo,path]);

export function recheck({knowledge:k,evidence:e}:Pick<Wiki.Bundle,"knowledge"|"evidence">,task:string) {
  const {report,origin,plan}=e.product!;
  const includes=(id:string)=>origin[id]?.includes(task);
  const crossing=task==='connections';
  const {participants,root,byRoot}=objectIndex(k);
  const index=new Map();
  for(const [id,views] of byRoot) {
    const rows=participants.get(id)??[];
    const written=unique(rows.filter(({x})=>writes.has(x.access)).map(({b})=>b.capability_id));
    const read=unique(rows.filter(({x})=>!writes.has(x.access)).map(({b})=>b.capability_id));
    const owners=(ids:string[])=>unique(ids.flatMap(x=>origin[x]??[]));
    index.set(id,{id,views:views.map(o=>o.id),written,read,
      tasks:owners(views.map(o=>o.id)),writers:owners(written),readers:owners(read),
      by:new Set(written),for:new Set(read)});
  }
  const activity=Map.groupBy(k.behaviors,b=>b.capability_id);
  const linked=new Set(report.dimensions.relations.linked_capabilities);
  const inFlow=new Set(report.dimensions.journeys.linked_capabilities);
  const issues=Map.groupBy(report.inspection.items as Wiki.Payload[],q=>q.subject);
  const steps=Map.groupBy(k.journeys.flatMap(j=>j.steps.map(s=>({
    journey:j.id,behavior:s.behavior_id
  }))),s=>s.behavior);
  const candidates=[];
  for(const c of k.capabilities) {
    if(!crossing&&!includes(c.id)) continue;
    const bs=activity.get(c.id)??[];
    const objects=unique(bs.flatMap(b=>[b.object_id,...(b.effects??[]).map(a=>a.object_id)])
      .filter(Boolean).map(root));
    const touched=objects.map(id=>index.get(id)).filter(Boolean);
    const otherTask=(t:string)=>!origin[c.id]?.includes(t);
    // A writer sharing only with another writer is not a confirmed consumer.
    const otherReaders=touched.flatMap(row=>row.by.has(c.id)?row.readers:[]).filter(otherTask);
    const other=unique([...otherReaders,...touched.flatMap(row=>row.for.has(c.id)?row.writers:[]).filter(otherTask)]);
    if(crossing&&!other.length) continue;
    const unresolved=(issues.get(c.id)??[]).filter(x=>x.kind==='untraced');
    const effects=unresolved.flatMap(x=>x.unlinked);
    const paths=unique(bs.flatMap(b=>(steps.get(b.id)??[]).map(s=>s.journey)));
    const reasons=[];
    if(!inFlow.has(c.id)) reasons.push('no_journey');
    if(!linked.has(c.id)) reasons.push('no_relation');
    if(effects.some(x=>severe.has(x.outcome))) reasons.push('exception');
    if(effects.length&&otherReaders.length) reasons.push('shared_write');
    if(!reasons.length) continue;
    const questions=unresolved.filter(x=>crossing?x.tasks.includes(task)||x.tasks.length>1:x.tasks.includes(task));
    candidates.push({id:c.id,title:c.name,reasons,paths,objects,questions:questions.map(x=>x.id),
      other_tasks:other,untraced:effects});
  }
  const weight=(x:Wiki.Payload)=>(x.reasons.includes('no_journey')?8:0)+(x.reasons.includes('no_relation')?4:0)+
    (x.reasons.includes('exception')?2:0)+(x.reasons.includes('shared_write')?1:0);
  candidates.sort((a,b)=>weight(b)-weight(a)||a.id.localeCompare(b.id,'en'));
  const ids=new Set(candidates.flatMap(c=>c.objects));
  const objects=[];
  for(const {id,views,written,read,tasks,writers,readers} of index.values()){
    const owners=unique([...tasks,...writers,...readers]);
    if(!ids.has(id)&&((crossing?owners.length<2:!owners.includes(task))||
       (written.length&&read.length&&views.length===1)))continue;
    objects.push({id,views,written,read});
  }
  // Revisit all unreferenced paths in this task. Directory roots are segment
  // delimited, and the repository is part of the identity even for a shared path.
  const roots=new Set((plan.tasks.find((t:Wiki.Payload)=>t.id===task)?.roots??[]).map((x:Wiki.Payload)=>at(x.repo,x.path)));
  const uncited=[];
  for(const {repo,uncited:paths} of report.repos)for(const path of paths){
    const tokens=path.split('/');
    if(tokens.some((_:Wiki.Payload,i:number)=>roots.has(at(repo,tokens.slice(0,i+1).join('/')))))uncited.push({repo,path});
  }
  return {format:'recheck.v1',candidates,objects,uncited};
}
