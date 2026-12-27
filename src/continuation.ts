import type * as Wiki from '../shared/knowledge.ts';
// Look outwards from verified operations. Compare rare compound identifiers
// and repeated file roles learned from the snapshot. No parser or product
// names. Text from candidate lines must stay out of the model instructions.
import {digest,dimensions,unique} from './source.ts';

const file=(repo:string,path:string)=>JSON.stringify([repo,path]);
const order=(a:Wiki.Payload,b:Wiki.Payload)=>a<b?-1:a>b?1:0;
const spot=({repo,path}:Wiki.Payload,n:number)=>({repo,path,start:n,end:n});
const atoms=(line:string)=>{
  if(!line||line.length>2000)return [];
  const keys=[];
  for(const [word] of line.matchAll(/[\p{L}][\p{L}\p{N}_-]*/gu)){
    if(word.length<6||word.length>72)continue;
    const parts=word.replace(/([a-z0-9])([A-Z])/g,'$1_$2').replace(/([A-Z])([A-Z][a-z])/g,'$1_$2')
      .toLowerCase().split(/[_-]+/u).filter(Boolean);
    if(parts.length<2||parts.length>6||parts.some(s=>/^\d+$/.test(s)))continue;
    keys.push(parts.join('_'));
  }
  return new Set(keys);
};

export function sourceFiles(project:Wiki.Project,plan:Wiki.Payload,k:Wiki.Knowledge,e:Wiki.Evidence){
  const roots=new Map();
  for(const task of plan.tasks)for(const {repo,path} of task.roots){
    const key=file(repo,path);
    if(!roots.has(key))roots.set(key,new Set());
    roots.get(key).add(task.id);
  }
  const cited=Map.groupBy(e.evidence,x=>file(x.repo,x.path));
  const byRef=new Map();
  for(const d of dimensions)for(const x of k[d])for(const id of x.evidence_ids) {
    if(!byRef.has(id))byRef.set(id,new Map());
    byRef.get(id).set(x.id,d);
  }
  const files=[];
  for(const [repo,s] of Object.entries(project.sources))for(const [path,text] of s.files){
    const parts=path.split('/'),key=file(repo,path);
    const tasks=unique(parts.flatMap((_,i)=>[...(roots.get(file(repo,parts.slice(0,i+1).join('/')))??[])])).sort();
    if(!tasks.length||!text.trim())continue;
    const spans=(cited.get(key)??[]).filter(r=>byRef.has(r.id))
      .map(r=>({ref:r.id,rows:byRef.get(r.id),start:r.lines[0],end:r.lines[1]}));
    const name=parts.at(-1)!.split('.');
    // A repeated role can be a basename in different modules or a shared
    // multi-part suffix. Never group by a language extension alone.
    const role=name.slice(-2).join('.');
    const direct=spans.some(x=>[...x.rows.values()].some(d=>['capabilities','behaviors','interactions'].includes(d)));
    files.push({key,repo,path,tasks,spans,text,role,direct});
  }
  return files;
}

// Index just the cited vocabulary. Drop ubiquitous names rather than keeping
// a repository-wide inverted index of localization and generated strings.
function missingPeers(files:Wiki.Payload[]){
  const index=new Map();
  const operations=new Set(['behaviors','interactions','rules','objects','contexts','capabilities']);
  for(const f of files)if(f.spans.length){
    const lines=f.text.split(/\r\n?|\n/);
    for(const {rows,start,end} of f.spans){
      const ids=[...rows].filter(([,d])=>operations.has(d)).map(([id])=>id);
      if(!ids.length)continue;
      for(let i=start;i<=end;i++)for(const key of atoms(lines[i-1])){
        if(!index.has(key))index.set(key,{sources:new Map(),others:new Map()});
        const entry=index.get(key);
        if(!entry)continue;
        if(!entry.sources.has(f.key))entry.sources.set(f.key,{f,line:i,ids:new Set()});
        const source=entry.sources.get(f.key);
        for(const id of ids)source.ids.add(id);
        if(entry.sources.size>10)index.set(key,null);
      }
    }
  }
  for(const f of files){
    const lines=f.text.split(/\r\n?|\n/);
    const cited=new Uint8Array(lines.length);
    for(const r of f.spans)cited.fill(1,r.start-1,r.end);
    for(const [i,line] of lines.entries())if(!cited[i])for(const key of atoms(line)){
      const entry=index.get(key);
      if(!entry||entry.sources.has(f.key)||entry.others.has(f.key))continue;
      entry.others.set(f.key,{f,line:i+1});
      if(entry.sources.size+entry.others.size>12)index.set(key,null);
    }
  }
  const grouped=new Map();
  for(const entry of index.values())if(entry?.others.size){
    for(const target of entry.others.values())for(const src of entry.sources.values()){
      const across=src.f.repo!==target.f.repo,other=!src.f.tasks.some((t:string)=>target.f.tasks.includes(t));
      const key=pairKey(src.f,target.f);
      if(!grouped.has(key))grouped.set(key,{src:src.f,dest:target.f,across,other,ids:new Set(),links:[]});
      const g=grouped.get(key);
      for(const id of src.ids)g.ids.add(id);
      g.links.push({from:src.line,to:target.line});
    }
  }
  // Same-file patterns are excluded above. A monorepo also benefits from
  // matching multiple independent keys across a client and service.
  return [...grouped.values()].filter(g=>g.across||g.other||g.links.length>=2)
    .sort((a,b)=>Number(b.across)-Number(a.across)||Number(b.other)-Number(a.other)||
      b.links.length-a.links.length||order(a.dest.key,b.dest.key)||order(a.src.key,b.src.key));
}
const pairKey=(a:Wiki.Payload,b:Wiki.Payload)=>JSON.stringify([a.key,b.key]);

export function continuation(project:Wiki.Project,plan:Wiki.Payload,k:Wiki.Knowledge,e:Wiki.Evidence,add:Wiki.Ask){
  if(!project)return;
  const files=sourceFiles(project,plan,k,e);
  const peers=missingPeers(files);
  const touched=new Set();
  for(const [key,group] of Map.groupBy(peers,g=>g.dest.key)){
    // One ticket per destination. Preserve both ends for navigation without
    // storing source excerpts, identifiers, values or credentials.
    const [best]=group;
    const {src,dest,links,across,other}=best;
    touched.add(key);
    const [subject,...related]=[...best.ids].sort();
    const points=links.slice(0,3).flatMap((p:Wiki.Payload)=>[spot(src,p.from),spot(dest,p.to)]);
    add('depth','peer',subject,related.slice(0,5),
      '已引位置和另一文件的未引片段包含相同的复合标识。核对调用方、接收方与配置，是否遗漏参数转换、条件或结果？同名不证明连通。',
      {axis:'interactions',key:digest([src.key,dest.key]),pointers:points,
        cross_repo:across,cross_task:other,matches:links.length,uncited_file:!dest.spans.length},
      across&&links.length>=2?1:other||across?2:3,unique([...src.tasks,...dest.tasks]));
  }
  for(const rows of Map.groupBy(files,x=>file(x.repo,x.role)).values()){
    const examples=rows.filter(f=>f.direct);
    if(examples.length<2)continue;
    const rest=rows.filter(x=>!x.spans.length&&!touched.has(x.key));
    for(const [tasks,group] of Map.groupBy(rest,x=>JSON.stringify(x.tasks))){
      for(let i=0;i<group.length;i+=6){
        const batch=group.slice(i,i+6);
        const key=digest([tasks,batch.map(x=>x.key)]);
        add('depth','sibling','uncited.'+key.slice(0,16),[],
          '同仓有多份同类文件已经提供功能或交互依据。这组尚未被引用的文件中，是否也有独立产品入口、导出、配置或替代路径？',
          {axis:'capabilities',key,title:'未引用的同类文件',examples:examples.length,
            pointers:batch.map(x=>spot(x,1))},2,batch[0].tasks);
      }
    }
  }
}
