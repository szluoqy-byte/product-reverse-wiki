import type * as Wiki from '../shared/knowledge.ts';
// A source-based revision can augment an existing task. Do not accept whole
// replacement bundles in this mode. The first pass remains independently usable.
import {digest} from './source.ts';
import {reviewPage} from './balance.ts';
import {recheck} from './recheck.ts';
import {isCurrent,revisionShape} from './schema.ts';
import {assertFacts} from './boundary.ts';

const assert=(condition:unknown,message:string)=>{if(!condition) throw Error(message);};

export function revisionRequest(data:Pick<Wiki.Bundle,"knowledge"|"evidence">,id:string,part?:Wiki.Payload,round:number=1) {
  const {knowledge:k,evidence:e}=data;
  const report=e.product?.report;
  assert(report?.inspection && e.product!.part_digests,'需要包含自主查漏的全产品构建');
  assert(Number.isSafeInteger(round)&&round>0,'复查轮次必须为正整数');
  const tasks=report!.tasks.map((t:Wiki.Payload)=>t.task);
  assert(tasks.includes(id)||id==='connections','未知复查任务 '+id);
  const items=report!.inspection.items.filter((q:Wiki.Payload)=>id==='connections'?
    q.tasks.includes(id)||q.tasks.length>1:q.tasks.includes(id));
  const base_digest=e.product!.part_digests[id]??digest(null);
  if(part!=null) assert(base_digest===digest(part),'复查任务与当前构建内容不一致 '+id);
  const focus=round>1?recheck(data,id):null;
  return {format:'inspect.v1',...(isCurrent(k)&&{input_format:'semantic.v2'}),task:id,snapshot_id:k.snapshot_id,round,base_digest,
    inspection_digest:digest([report!.plan_digest,e.product!.part_digests,id,round,items,...(focus?[focus]:[])]),
    ...(focus?{recheck:focus}:{}),
    ...(isCurrent(k)&&report!.inspection.items.some((q:Wiki.Payload)=>q.focus==='depth')&&{page:reviewPage(items,{round})}),
    items,summary:report!.inspection.stats,scope:report!.tasks.find((t:Wiki.Payload)=>t.task===id)??{title:'跨任务关联与交接'}};
}

export function revise(job:Wiki.Payload,part:Wiki.Payload|undefined,change:Wiki.Payload) {
  const format=job.input_format??'semantic.v1',valid=revisionShape(format);
  if(!valid(change)) {
    const err=valid.errors![0];
    throw Error('修订格式错误 '+err.instancePath+' '+err.message+' '+JSON.stringify(err.params));
  }
  assert(!part||part.format===format,'修订与原始输入版本不符');
  if(format==='semantic.v2')assertFacts({records:change.records,flows:change.flows},'/revision');
  const {snapshot_id,task,sources={},records=[],flows=[],notes}=change as Wiki.Payload;
  assert(job.snapshot_id===snapshot_id&&job.task===task&&
    job.base_digest===change.base_digest&&job.base_digest===digest(part??null)&&
    job.inspection_digest===change.inspection_digest,'修订的快照、任务、复查问题或原始内容不一致 '+job.task);
  const base=part??{format,snapshot_id,sources:{},records:[],flows:[]};
  for(const key of Object.keys(sources)) assert(!Object.hasOwn(base.sources,key),'修订不得覆盖原有取证别名 '+key);
  const changes=new Set(),touched=new Set(),available=new Set(job.items.map((x:Wiki.Payload)=>x.id));
  const update=(previous:Wiki.Payload[],entries:Wiki.Payload[])=>{
    const rows=new Map(previous.map(r=>[r.id,r]));
    for(const entry of entries){
      assert(!changes.has(entry.id),'修订记录的 ID 重复');
      const old=rows.get(entry.id);
      if(old) {
        assert(entry.dimension===old.dimension,'修订不能跨维覆盖 '+entry.id);
        assert(digest(entry)!==digest(old),'不能把未改动记录列为修订 '+entry.id);
      }
      changes.add(entry.id);
      rows.set(entry.id,entry);
    }
    return [...rows.values()];
  };
  const result={...base,sources:{...base.sources,...sources},
    records:update(base.records,records),flows:update(base.flows,flows)};
  for(const note of notes){
    for(const ticket of note.tickets) assert(available.has(ticket),'复查引用了不属于该任务的问题 '+ticket);
    for(const id of note.ids){
      assert(changes.has(id),'复查说明引用未改动记录 '+id);
      touched.add(id);
    }
  }
  assert(touched.size===changes.size,'存在未说明原因的修订');
  assert(changes.size||!Object.keys(sources).length,'没有变更时不能单独添加证据');
  return changes.size?result:part;
}

export function summarizeRevision(before:Pick<Wiki.Bundle,"knowledge"|"evidence">,after:Pick<Wiki.Bundle,"knowledge"|"evidence">,edits:Record<string,Wiki.Payload>={}) {
  const a=before.evidence.product!.report.inspection,b=after.evidence.product!.report.inspection;
  const prior=new Set(a.items.map((x:Wiki.Payload)=>x.id)),current=new Set(b.items.map((x:Wiki.Payload)=>x.id));
  const notes=Object.values(edits).flatMap(x=>x?.notes??[]);
  const cited=new Set(notes.flatMap(x=>x.tickets));
  const changed=new Set(notes.filter(x=>x.ids.length).flatMap(x=>x.tickets));
  return {before:before.knowledge.build_id,after:after.knowledge.build_id,
    responses:{tasks:Object.keys(edits).sort(),questions:prior.size,cited:cited.size,
      with_changes:changed.size,without_note:[...prior].filter(id=>!cited.has(id)),
      edited_ids:[...new Set(notes.flatMap(x=>x.ids))].sort()},
    stats:{before:a.stats,after:b.stats},cleared:[...prior].filter(x=>!current.has(x)),
    raised:[...current].filter(x=>!prior.has(x)),remaining:[...current].filter(x=>prior.has(x))};
}
