import type {ProductStatement} from '../shared/knowledge.ts';
import type {Candidates} from './wiki-discovery.ts';
import {owner} from './wiki-links.ts';

// Searching metadata is local to the published build. A file location or
// path literal is only a navigation hint, never evidence of a transition.
export type SourceHint={id:string;by:'same_file'|'file_reference';weight:number;via?:never};
type Source=NonNullable<Candidates['sources']>[number];
const maxGroup=16;
const key=(repo:string,path:string)=>JSON.stringify([repo,path]);

export function sourceHints(notes:ProductStatement[],sources:Source[]=[]) {
  const byRef=new Map(sources.map(s=>[s.id,s]));
  const used=new Set<string>();
  const files=new Map<string,Set<string>>(),origins=new Map<string,Set<string>>();
  const unique=new Map<string,string|null>();
  const connections=new Map<string,Set<string>>();
  function add(map:Map<string,Set<string>>,id:string,value:string){
    if(!map.has(id))map.set(id,new Set());
    map.get(id)!.add(value);
  }
  // A file suffix must uniquely identify an observed source in this repo.
  // Do not join bare file names or assume a language's import semantics.
  for(const {repo,path} of sources){
    const parts=path.split('/');
    if(parts.length<2)continue;
    const file=key(repo,path);
    const pair=parts.slice(-2).join('/');
    for(const suffix of [pair,pair.replace(/\.[^.\/]+$/,'')]){
      const k=key(repo,suffix);
      unique.set(k,!unique.has(k)||unique.get(k)===file?file:null);
    }
  }
  for(const note of notes){
    const id=owner(note);
    if(!id)continue;
    for(const ref of note.evidence_ids){
      const source=byRef.get(ref);
      if(!source)continue;
      const file=key(source.repo,source.path);
      used.add(ref);
      add(files,file,id);
      add(origins,id,file);
    }
  }
  for(const {id,repo,path,anchor} of sources){
    if(!used.has(id))continue;
    const file=key(repo,path);
    if(!files.has(file))continue;
    for(const m of anchor.slice(0,512).matchAll(/["']([^"'\s]+\/[^"'\s]+)["']/gu)){
      const suffix=m[1].split('/').slice(-2).join('/');
      const target=unique.get(key(repo,suffix));
      if(target&&target!==file&&files.has(target)){
        add(connections,file,target);
        add(connections,target,file);
      }
    }
  }
  return function* hints(id:string):Generator<SourceHint>{
    const seen=new Set([id]);
    for(const file of origins.get(id)??[]){
      const local=files.get(file)!;
      if(local.size>maxGroup)continue;
      const refs=connections.get(file);
      if(refs&&refs.size<=4)for(const target of refs){
        const group=files.get(target)!;
        if(group.size>maxGroup)continue;
        for(const other of group)if(!seen.has(other)){
          seen.add(other);
          yield {id:other,by:'file_reference',weight:.65};
        }
      }
      for(const other of local)if(!seen.has(other)){
        seen.add(other);
        yield {id:other,by:'same_file',weight:.7/Math.sqrt(local.size)};
      }
    }
  };
}
