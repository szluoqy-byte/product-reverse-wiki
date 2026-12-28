import type {Index,ProductStatement,Citation} from '../shared/knowledge.ts';
import {normalize,type Hit} from './wiki-catalog.ts';

export interface Candidates {
  ordered:Hit[];
  terms:string[];
  index:Index;
  statements:ProductStatement[];
  allowed:(id:string)=>boolean;
  limit?:number;
  sources?:Pick<Citation,'id'|'repo'|'path'|'anchor'>[];
}
export type Discovery=(input:Candidates)=>Hit[];

// Match compounds in either order, e.g. "预约取消" and "取消一条预约".
// A single shared verb in a compound is never sufficient. Keep identifiers,
// numbers, single words and strings containing punctuation intact.
function phrase(raw:string) {
  const term=normalize(raw);
  const splits:string[][]=[];
  if(/^\p{Script=Han}{4,12}$/u.test(term)) {
    const chars=Array.from(term);
    for(let i=2;i<=chars.length-2;i++)splits.push([chars.slice(0,i).join(''),chars.slice(i).join('')]);
  }
  const words=term.split(/\s+/u);
  if(words.length>1&&words.every(w=>w.length>1))splits.push(words);
  return {raw,term,splits};
}

export function rankText(bodies:string[],terms:string[]) {
  const texts=bodies.map(normalize);
  const queries=Array.from(new Map(terms.map(t=>[normalize(t),phrase(t)])).values());
  const pieces=new Set(queries.flatMap(q=>[q.term,...q.splits.flat()]));
  const weights=new Map<string,number>();
  for(const piece of pieces) {
    const frequency=texts.filter(s=>s.includes(piece)).length;
    weights.set(piece,Math.log(1+(texts.length+.5)/(frequency+.5)));
  }
  return texts.map((s,i)=>{
    const matches:{term:string;by:string}[]=[],parts=new Map<string,Set<string>>();
    // Repetition distinguishes the central subject from an incidental
    // mention, but long records should not dominate just by word count.
    function weight(w:string) {
      const count=Math.min(4,s.split(w,5).length-1);
      return weights.get(w)!*(2*count)/(1+count);
    }
    let score=0;
    for(const {raw,term,splits} of queries) {
      if(s.includes(term)) {
        score+=weight(term)+2;
        matches.push({term:raw,by:'statement'});
        continue;
      }
      let best=0;
      for(const split of splits) {
        const included=split.filter(word=>s.includes(word));
        if(included.length===split.length&&new Set(split).size===split.length) {
          best=Math.max(best,included.reduce((n,w)=>n+weight(w),0)/included.length+1);
        }
        for(const w of included) {
          if(!parts.has(w))parts.set(w,new Set());
          parts.get(w)!.add(raw);
        }
      }
      if(best) {
        score+=best;
        matches.push({term:raw,by:'statement_terms'});
      }
    }
    // Secondary clues can qualify a row together only across different
    // phrases. Overlapping fragments of the same word are not independent.
    const clues=[...parts.keys()].filter(w=>![...parts.keys()].some(other=>other!==w&&other.includes(w)));
    const independent=clues.filter(w=>clues.some(other=>other!==w&&
      [...parts.get(w)!].some(a=>[...parts.get(other)!].some(b=>a!==b))&&
      (s.indexOf(other)+other.length<=s.indexOf(w)||s.indexOf(w)+w.length<=s.indexOf(other))));
    if(!matches.length&&independent.length>=2)
      for(const w of independent)matches.push({term:w,by:'cooccurrence'});
    if(matches.length) {
      for(const w of clues)score+=.45*weight(w);
      score/=1+Math.min(s.length,600)/1800;
    }
    return {i,score,matches};
  }).filter(x=>x.score>0).sort((a,b)=>b.score-a.score||a.i-b.i);
}

// Only a recorded binding may connect a passage to a navigable entry.
// A/B notes describe a capability, its context and one action. Avoid using
// three result slots for the same passage, especially on the detail page.
export function boundHits({ordered,index,allowed}:Candidates,linked:ProductStatement[],matchesByPassage:ReturnType<typeof rankText>){
  const original=new Map(ordered.map((h,i)=>[h.id,i]));
  const hits=new Map(ordered.map(h=>[h.id,h]));
  const scores=new Map<string,number>();
  for(const {i,score,matches} of matchesByPassage) {
    const note=linked[i],ids=note.record_ids;
    if(!ids.every(id=>index.has(id)&&allowed(id)))continue;
    for(const id of ids) {
      const {row,type}=index.get(id)!;
      if(type==='contexts'&&ids.length>1)continue;
      const old=hits.get(id);
      if(scores.has(id))continue;
      const title=row.name??row.goal??row.action??row.actor??row.operation??row.reason??row.subject;
      if(!title)continue;
      const actor=row.context_id?index.get(row.context_id)?.row.actor:row.actor;
      const hit=old??{id,title,type,basis:row.basis,depth:row.depth,gaps:row.gaps,entry:row.entry,actor,
        matches,rank:700,position:i};
      const refs=row.from_id&&row.to_id?{from_id:row.from_id,to_id:row.to_id}:
        row.behavior_id?{behavior_id:row.behavior_id}:undefined;
      // Return a bounded verbatim excerpt, never a regenerated summary or a
      // synthesized link. Long statements still lead to their complete record.
      const quote=note.body.length<=420&&!(type==='behaviors'&&ids.length>1)?
        {id:note.id,body:note.body}:undefined;
      hits.set(id,{...hit,quote,refs});
      scores.set(id,score);
    }
  }
  function priority(h:Hit) {
    if(h.matches.some(m=>m.by==='id'))return 1e6;
    const primary=h.matches.some(m=>m.by==='exact')?6:h.rank<300?2:0;
    return primary+(scores.get(h.id)??0);
  }
  return [...hits.values()].sort((a,b)=>priority(b)-priority(a)||
    (original.get(a.id)??ordered.length)-(original.get(b.id)??ordered.length));
}

export const discover:Discovery=input=>{
  const linked=input.statements.filter(s=>s.record_ids.length);
  return linked.length?boundHits(input,linked,rankText(linked.map(s=>s.body),input.terms)):input.ordered;
};
