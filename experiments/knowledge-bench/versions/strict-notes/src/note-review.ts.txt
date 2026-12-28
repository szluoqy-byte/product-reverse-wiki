import type {Analyzed,Payload,Project} from '../shared/knowledge.ts';
import {analyze} from './build.ts';
import {inspector} from './leads.ts';
import {compileNotes,noteIndex,type CompiledNotes,type NoteInput} from './notes.ts';
import {digest,unique} from './source.ts';

// Spend a fixed review window across different files and kinds of evidence.
// A gap in citations or a shared object only nominates a question. This module
// cannot mutate the ledger, supply new citations, or read evaluation materials.
function varied<T>(rows:T[],key:(v:T)=>string,limit:number){
  const counts=new Map<string,number>();
  return rows.map(value=>{
    const k=key(value),repeat=counts.get(k)??0;
    counts.set(k,repeat+1);
    return {value,repeat};
  }).sort((a,b)=>a.repeat-b.repeat).slice(0,limit).map(x=>x.value);
}
const address=(repo:string,path:string)=>JSON.stringify([repo,path]);
export function reviewNotes(project:Project,compiled:CompiledNotes,bundle:Pick<Analyzed,'knowledge'|'evidence'>){
  const {knowledge:k,evidence:e}=bundle;
  if(!compiled.suite||!e.product||k.snapshot_id!==compiled.snapshot_id||
    project.snapshot.snapshot_id!==compiled.snapshot_id||digest(compiled.suite.parts.notes)!==e.product.part_digests.notes)throw Error('查漏须使用同一批次的快照和构建');
  const {files}=noteIndex(project);
  const keys=new Map(files.map(f=>[address(f.repo,f.path),f.key]));
  const cited=Map.groupBy(e.evidence,r=>address(r.repo,r.path));
  const linesById=new Map<string,number[]>();
  const near=new Map<string,number[]>();
  for(const row of compiled.accepted){
    for(const id of row.ids)linesById.set(id,[...(linesById.get(id)??[]),row.n]);
    for(const ref of row.refs){
      const [name]=ref.split(':');
      near.set(name,[...(near.get(name)??[]),row.n]);
    }
  }
  const lead=inspector(project,bundle);
  const open=lead.uncovered({limit:200});
  const signals=varied(open.items,x=>address(x.repo,x.path),12).map(x=>({
    at:keys.get(address(x.repo,x.path))+':'+x.start+'-'+x.end,terms:x.terms
  }));
  // Also include language-neutral, nonblank intervals between or outside
  // citations even if they have no vocabulary recognized by the signal scan.
  const holes=[];
  for(const file of files){
    const {repo,path,key}=file;
    const data=project.sources[repo].files.get(path)!.split(/\r\n?|\n/);
    const hits=new Uint8Array(file.lines);
    for(const r of cited.get(address(repo,path))??[])hits.fill(1,r.lines[0]-1,r.lines[1]);
    let start=0,end=0,size=0;
    for(let i=0;i<=file.lines;i++){
      if(i<file.lines&&!hits[i]){
        if(!data[i].trim())continue;
        if(!start)start=i+1;
        end=i+1;
        size+=Math.min(100,data[i].trim().length);
      }else if(start){
        const neighbors=unique(near.get(key)??[]).slice(0,4);
        holes.push({key,start,end,neighbors,size,rank:Math.min(800,size)*(neighbors.length?1.2:1)});
        start=0;end=0;size=0;
      }
    }
  }
  const spans=varied(holes.sort((a,b)=>b.rank-a.rank),x=>x.key,12).map(x=>({
    at:x.key+':'+x.start+'-'+x.end,related_lines:x.neighbors
  }));
  const native=e.product.report.inspection.items as Payload[];
  const questions=varied(native.filter(x=>linesById.has(x.subject)),x=>x.focus+'/'+x.kind,10)
    .map(x=>({lines:unique([x.subject,...x.related].flatMap(id=>linesById.get(id)??[])).slice(0,5),ask:x.question}));
  const linked=new Set(k.journeys.flatMap(j=>j.steps.map(step=>step.behavior_id)));
  const connected=new Set(k.relations.flatMap(r=>[r.from_id,r.to_id]));
  const junctions=k.objects.map(o=>{
    const ops=k.behaviors.filter(b=>b.object_id===o.id||b.effects?.some(x=>x.object_id===o.id));
    const loose=ops.filter(b=>!linked.has(b.id)||!connected.has(b.id));
    return {object:o.name,actions:ops.map(x=>x.action),check:loose.map(x=>x.action)};
  }).filter(x=>x.actions.length>=2&&x.check.length).sort((a,b)=>b.check.length-a.check.length)
    .slice(0,8).map(x=>({object:x.object,actions:x.actions.slice(0,12),check:x.check.slice(0,6)}));
  return {signals,spans,junctions,questions,totals:{signals:open.total,spans:holes.length,questions:native.length}};
}
export async function examineNotes(project:Project,input:NoteInput){
  const compiled=compileNotes(project,input);
  const bundle=compiled.suite?await analyze(project,'B-'+compiled.input_digest.slice(0,24),compiled.suite):null;
  const leads=bundle?reviewNotes(project,compiled,bundle):null;
  return {compiled,leads,bundle};
}
