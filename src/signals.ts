import type * as Wiki from '../shared/knowledge.ts';
// Reverse the direction of the check: a concept can be absent from the
// entire submitted object list. These lexical hints never create entities.
// Require a word boundary before ID: "valid" and "void" are not identities.
const ids=(s:string)=>[...s.matchAll(/[\p{L}][\p{L}\d_]{1,68}/gu)].flatMap(([name])=>{
  const tokens=name.replace(/([a-z\d])([A-Z])/g,'$1_$2').replace(/([A-Z])([A-Z][a-z])/g,'$1_$2')
    .toLowerCase().split('_').filter(Boolean);
  if(tokens.length<2||!/^(?:u?ids?|keys?)$/.test(tokens.pop()!)) return [];
  const term=tokens.slice(-3).join('_');
  if(term.length<3 || /(?:secret|private|access|auth|password|api|token|crypto|signing)/.test(term)
    || /(?:^|_)(?:ctx|property|context|id|ctrl|meta|cache|generate|get|validate|save|set|verify)(?:_|$)/.test(term)) return [];
  return [term];
});
const fileKey=(repo:string,path:string)=>JSON.stringify([repo,path]);

// Hints are bounded per signal and carry only short identifiers and offsets.
// No text from the target repository is injected into an instruction.
export function identitySignals(project:Wiki.Project,plan:Wiki.Payload,objects:Wiki.Entity[],refs:Map<string,Wiki.Payload>) {
  const owners=new Map();
  for(const t of plan.tasks) for(const {repo,path} of t.roots) {
    const key=fileKey(repo,path);
    if(!owners.has(key))owners.set(key,new Set());
    owners.get(key).add(t.id);
  }
  const covered=new Map();
  for(const o of objects) for(const id of o.evidence_ids){
    const ref=refs.get(id)!,key=fileKey(ref.repo,ref.path);
    if(!covered.has(key))covered.set(key,[]);
    covered.get(key).push({id:o.id,lines:ref.lines});
  }
  const seen=new Map();
  for(const [repo,s] of Object.entries(project.sources))for(const [path,body] of s.files) {
    const key=fileKey(repo,path);
    const parts=path.split('/'),tasks=new Set();
    for(let n=1;n<=parts.length;n++)
      for(const t of owners.get(fileKey(repo,parts.slice(0,n).join('/')))??[]) tasks.add(t);
    const spans=covered.get(key)??[];
    const lines=body.split(/\r\n?|\n/);
    for(const [i,line] of lines.entries()){
      if(line.length>2000) continue;
      for(const term of new Set(ids(line))){
        if(!seen.has(term)) seen.set(term,new Map());
        const group=seen.get(term);
        if(!group.has(key)) group.set(key,{repo,path,start:i+1,end:i+1,tasks,ids:new Set()});
        const point=group.get(key);
        for(const x of spans) if(x.lines[0]<=i+1 && i+1<=x.lines[1])point.ids.add(x.id);
      }
    }
  }
  const result=[];
  for(const [term,group] of seen){
    if(group.size<2)continue;
    const rows=[...group.values()],matched=[...new Set(rows.flatMap(x=>[...x.ids]))];
    const tasks=[...new Set(rows.flatMap(x=>[...x.tasks]))].sort();
    const spans=rows.filter(x=>!x.ids.size);
    if(!tasks.length||!spans.length)continue;
    // Already described in one task, no independent producer or consumer in sight.
    if(matched.length && (tasks.length===1 || rows.length<3)) continue;
    const pointers=spans.slice(0,6).map(({repo,path,start,end})=>({repo,path,start,end}));
    result.push({term,tasks,pointers,matched:matched.slice(0,12),files:group.size,unmatched:spans.length});
  }
  return result;
}

// Intersect by repository + path + actual line range, not by the arbitrary
// local anchor chosen by each agent. Report only pairs from different tasks.
export function overlappingObjects(objects:Wiki.Entity[],origin:Wiki.Payload,refs:Map<string,Wiki.Payload>) {
  const byFile=new Map();
  for(const o of objects) for(const id of o.evidence_ids){
    const {repo,path,lines:[start,end]}=refs.get(id)!;
    const key=fileKey(repo,path);
    if(!byFile.has(key))byFile.set(key,[]);
    byFile.get(key).push({oid:o.id,start,end,id});
  }
  const results=new Map();
  for(const locations of byFile.values()){
    locations.sort((a:Wiki.Payload,b:Wiki.Payload)=>a.start-b.start||a.end-b.end);
    for(const [i,a] of locations.entries()) for(let j=i+1;j<locations.length;j++){
      const b=locations[j];
      if(a.end<b.start)break;
      if(a.oid===b.oid||origin[a.oid].some((x:string)=>origin[b.oid].includes(x)))continue;
      const [left,right]=[a.oid,b.oid].sort(),key=JSON.stringify([left,right]);
      if(!results.has(key))results.set(key,{left,right,evidence:new Set()});
      const {evidence}=results.get(key);
      evidence.add(a.id);
      evidence.add(b.id);
    }
  }
  return results.values();
}
