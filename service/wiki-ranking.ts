import type {Index,ProductStatement} from '../shared/knowledge.ts';
import {normalize,type Hit} from './wiki-catalog.ts';
import {boundHits,rankText,type Candidates} from './wiki-discovery.ts';
import {connections,owner,type Edge} from './wiki-links.ts';

export type Passage={note:ProductStatement;id:string;score:number;direct:boolean;words:Set<string>};
const primary=new Set(['capabilities','objects','journeys']);
export const heading=(index:Index,id:string)=>{
  const {row:r}=index.get(id)!;
  return r.action??r.goal??r.name??r.subject??r.operation??r.reason??r.actor??'';
};

// Fragments rank related passages. They cannot by themselves admit a hit.
// Preserve API identifiers, numbers and single words as whole query terms.
function queryWords(terms:string[]) {
  const words=new Set<string>();
  for(const t of terms.map(normalize)){
    if(/^\p{Script=Han}{4,}$/u.test(t)){
      const chars=Array.from(t);
      for(let i=1;i<chars.length;i++)words.add(chars[i-1]+chars[i]);
    } else for(const word of t.split(/\s+/))if(word)words.add(word);
  }
  return [...words];
}

function relevance(notes:ProductStatement[],terms:string[],index:Index,ranked:ReturnType<typeof rankText>) {
  const texts=notes.map(x=>normalize(x.body));
  const direct=new Map(ranked.map(hit=>[hit.i,hit.score]));
  const weights=queryWords(terms).map(word=>{
    const count=texts.filter(s=>s.includes(word)).length;
    return {word,weight:Math.log(1+texts.length/(1+count))};
  });
  const find=new Map<string,Passage>();
  for(const [i,note] of notes.entries()){
    const id=owner(note),title=normalize(heading(index,id)),body=texts[i];
    const words=new Set<string>();
    let score=(direct.get(i)??0)*.55;
    for(const {word,weight} of weights){
      if(!body.includes(word))continue;
      words.add(word);
      const count=body.split(word,4).length-1;
      score+=weight*(.4*count/(count+1)+(title.includes(word) ? .46 : 0));
    }
    // A dedicated action, object or edge is a better owner than a mention
    // inside a rule whose optional second binding happens to be the action.
    const prev=find.get(id);
    if(!prev||prev.score<score)find.set(id,{note,id,score,direct:direct.has(i),words});
  }
  return find;
}

const exact=(h:Hit)=>h.matches.some(m=>m.by==='id'||m.by==='exact');
export function rankJoint(input:Candidates){
  const {index,allowed,terms,statements,limit=5}=input;
  const notes=statements.filter(x=>x.record_ids.length&&x.record_ids.every(id=>index.has(id)&&allowed(id)));
  if(!notes.length)return input.ordered;
  const ranked=rankText(notes.map(x=>x.body),terms);
  const baseline=boundHits(input,notes,ranked);
  if(!baseline.length||baseline.some(h=>h.matches.some(m=>m.by==='id')))return baseline;

  const links=connections(index,notes,allowed);
  const passages=relevance(notes,terms,index,ranked);
  const hits=new Map(baseline.map(h=>[h.id,h]));
  const main=new Map<string,Passage>();
  for(const p of passages.values()){
    const id=p.note.record_ids[0];
    if(index.get(id)?.type==='capabilities'&&(!main.has(id)||main.get(id)!.score<p.score))main.set(id,p);
  }
  const passage=(id:string)=>main.get(id)??passages.get(id);
  const seeds=[...passages.values()].filter(p=>p.direct||hits.has(p.id)).sort((a,b)=>b.score-a.score);
  const support=new Map<string,{value:number;via:string;by:Edge['by']}>();
  // Bounded neighborhoods only. Do not recursively promote the entire
  // connected component, or turn a shared document into a new business edge.
  for(const seed of seeds.slice(0,16)){
    for(const edge of links(seed.id)){
      const p=passage(edge.id);
      if(!p||p.id===seed.id)continue;
      const value=seed.score*edge.weight;
      if(value>(support.get(p.id)?.value??0))support.set(p.id,{value,via:seed.id,by:edge.by});
    }
  }
  function admit(id:string,from:string,by:string){
    if(hits.has(id)||!allowed(id))return;
    const {type,row}=index.get(id)!;
    const title=heading(index,id);
    if(!title)return;
    const match=hits.get(from)?.matches[0];
    if(!match)return;
    const actor=row.context_id?index.get(row.context_id)?.row.actor:row.actor;
    const refs=row.from_id&&row.to_id?{from_id:row.from_id,to_id:row.to_id}:
      row.behavior_id?{behavior_id:row.behavior_id}:undefined;
    hits.set(id,{id,type,title,actor,entry:row.entry,rank:700,position:hits.size,
      matches:[{term:match.term,by:'related_'+by}],refs});
  }
  for(const [id,{via,by}] of support){
    const p=passages.get(id)!;
    if(!p.words.size&&!['handoff','step','relationship','interface','mention','identifier'].includes(by))continue;
    if(['source','shared_entry','shared_object'].includes(by)&&p.words.size<2)continue;
    admit(id,via,by);
    if(p.note.type==='A'||p.note.type==='B')admit(p.note.record_ids[0],via,by);
  }

  const score=(h:Hit)=>{
    const p=passage(h.id);
    const title=exact(h)?5:h.rank<300?1.6:0;
    if(!p)return title+(h.matches.length*.25);
    const bonus=(support.get(p.id)?.value??0)*.4;
    return title+p.score+bonus+(p.direct?1:0);
  };
  const ordered=[...hits.values()].map(h=>({h,score:score(h)}));
  // Allocate space to different parts of a compound request. Bound the
  // greedy pass by the requested page size and keep a stable tail.
  function order(list:typeof ordered){
    const covered=new Set<string>(),seen=new Set<string>();
    for(let i=0;i<Math.min(limit,list.length);i++){
      let best=i,max=-1;
      for(let j=i;j<list.length;j++){
        const {h,score}=list[j],p=passage(h.id);
        const fresh=p?[...p.words].filter(w=>!covered.has(w)).length:0;
        const repeat=p&&seen.has(p.id)&&!exact(h);
        const value=repeat ? score*.4 : score+Math.min(3,fresh*1.5);
        if(value>max){best=j;max=value;}
      }
      const [next]=list.splice(best,1);
      list.splice(i,0,next);
      const p=passage(next.h.id);
      if(p){
        seen.add(p.id);
        for(const word of p.words)covered.add(word);
      }
    }
    return list.slice(0,limit).concat(list.slice(limit).sort((a,b)=>b.score-a.score));
  }
  const headers=order(ordered.filter(x=>primary.has(x.h.type)));
  // The detail page complements the directory. Avoid spending two slots
  // on a repeated parent and operation when equally good alternatives exist.
  const visible=new Set(headers.slice(0,limit).map(x=>passage(x.h.id)?.id));
  const detail=ordered.filter(x=>!primary.has(x.h.type));
  for(const x of detail)if(!exact(x.h)&&visible.has(x.h.id))x.score*=.45;
  const details=order(detail);
  const shown=new Set([...headers.slice(0,limit),...details.slice(0,limit)].map(x=>passage(x.h.id)?.id));
  return {headers,details,visible,shown,passages,passage,links,notes};
}
export type Ranking=Exclude<ReturnType<typeof rankJoint>,Hit[]>;
