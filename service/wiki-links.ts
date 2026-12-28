import type {Index,ProductStatement} from '../shared/knowledge.ts';
import {normalize} from './wiki-catalog.ts';

export type Edge={
  id:string;
  by:'action'|'condition'|'object'|'uses'|'interface'|'relationship'|'step'|'source'|'handoff'|
    'shared_object'|'shared_entry'|'mention'|'identifier';
  via?:string;
  weight:number;
};

// A local, single-build lookup. Never join records on display names.
// The weight is a retrieval preference, not a confidence in causality.
export function connections(index:Index,notes:ProductStatement[],allowed:(id:string)=>boolean) {
  const graph=new Map<string,Map<string,Edge>>();
  const entries=new Map<string,Set<string>>();
  const names=new Map<string,Set<string>>();
  const identifiers=new Map<string,Set<string>>();
  function group(store:Map<string,Set<string>>,key:string,id:string){
    const bucket=store.get(key)??new Set<string>();
    bucket.add(id);
    store.set(key,bucket);
  }
  const visible=(id:string)=>index.has(id)&&allowed(id);
  function add(a:string,b:string,by:Edge['by'],weight:number,via?:string){
    if(a===b||!visible(a)||!visible(b)||(via&&!visible(via)))return;
    const list=graph.get(a)??new Map<string,Edge>();
    if((list.get(b)?.weight??0)<weight)list.set(b,{id:b,by,weight,via});
    graph.set(a,list);
  }
  function both(a:string,b:string,by:Edge['by'],weight:number,via?:string) {
    add(a,b,by,weight,via);
    add(b,a,by,weight,via);
  }
  for(const [id,{row,type}] of index){
    if(!allowed(id))continue;
    if(type==='behaviors'){
      if(row.entry)group(entries,normalize(row.entry),id);
      if(row.action){
        const name=normalize(row.action);
        group(names,name,id);
        // A compound can reappear in the opposite order in a precondition.
        // Only a retrieval hint. Never infer the direction of a transition.
        if(/^\p{Script=Han}{4,10}$/u.test(name)){
          const chars=Array.from(name);
          for(let i=2;i<=chars.length-2;i++)group(names,chars.slice(i).concat(chars.slice(0,i)).join(''),id);
        }
      }
      if(row.capability_id)both(id,row.capability_id,'action',1);
      if(row.context_id)both(id,row.context_id,'condition',.8);
      if(row.object_id)both(id,row.object_id,'object',.5);
      for(const item of [...row.effects??[],...row.changes??[]])both(id,item.object_id,'object',.7);
    }
    if(type==='contexts')for(const d of row.data_dependencies??[]){
      if(d.object_id)both(d.behavior_id,d.object_id,'object',.65,id);
    }
    if(type==='interactions')both(id,row.behavior_id!,'interface',.9);
    for(const rule of row.rule_ids??[])both(id,rule,'uses',.8);
    if(type==='relations'){
      const {from_id:a,to_id:b}=row;
      if(!a||!b||!visible(a)||!visible(b))continue;
      both(id,a,'relationship',1);
      both(id,b,'relationship',1);
      both(a,b,'relationship',1,id);
    }
    if(type==='journeys'){
      const steps=new Map(row.steps!.map(step=>[step.step_id,step.behavior_id]));
      for(const step of row.steps!){
        both(id,step.behavior_id,'step',.95);
        // Search can start on either side. Only the original step's next
        // edges establish order. Do not flatten branches, retries or cycles.
        for(const edge of step.next){
          const next=steps.get(edge.to_step);
          if(next)both(step.behavior_id,next,'handoff',1,id);
        }
      }
    }
  }
  // Names and entry points are only routing hints. Lookup is indexed by
  // bounded substrings, so long inputs cannot induce an all-pairs scan.
  for(const [id,{row,type}] of index){
    if(type!=='behaviors'||!row.before||!allowed(id))continue;
    const field=normalize(row.before).slice(0,320);
    for(let start=0;start<field.length;start++)for(let len=4;len<=24&&start+len<=field.length;len++){
      const matches=names.get(field.slice(start,start+len));
      if(matches?.size===1)both(id,[...matches][0],'mention',.8);
    }
  }
  for(const bucket of entries.values())if(bucket.size<=6){
    for(const a of bucket)for(const b of bucket)add(a,b,'shared_entry',.55);
  }
  // A narrowly shared source is a search clue, never a path or a join.
  const sources=new Map<string,Set<string>>();
  for(const note of notes){
    const id=owner(note);
    if(!id||!visible(id))continue;
    for(const key of note.evidence_ids)group(sources,key,id);
    // Preserve whole identifiers and routes. A shared prefix alone has
    // little specificity across versions, modules or languages.
    const literals=note.body.match(/\/[\w{}.-]+(?:\/[\w{}.-]+)+|\b[a-zA-Z]\w*(?:[._][a-zA-Z0-9]+)+\b/g);
    for(const literal of literals??[])if(literal.length>=6)group(identifiers,literal,id);
  }
  for(const group of sources.values())if(group.size>1&&group.size<=8){
    for(const a of group)for(const b of group)add(a,b,'source',.5/Math.sqrt(group.size));
  }
  for(const group of identifiers.values())if(group.size<=8){
    for(const a of group)for(const b of group)add(a,b,'identifier',.7);
  }
  // One object hop at most. A high-degree shared object (e.g. an account)
  // is not a reason to return every operation in the product.
  return function* neighbors(id:string):Generator<Edge>{
    const direct=graph.get(id);
    if(!direct)return;
    yield* direct.values();
    const obj=index.get(id)?.row.object_id;
    if(!obj||!direct.has(obj))return;
    const group=graph.get(obj);
    if(!group||group.size>32)return;
    for(const edge of group.values())if(edge.by==='object'&&edge.id!==id&&!direct.has(edge.id))
      yield {id:edge.id,by:'shared_object',via:obj,weight:.5/Math.sqrt(group.size)};
  };
}

export function owner(note:ProductStatement) {
  return note.type==='A'||note.type==='B'?note.record_ids[2]:note.record_ids[0];
}
