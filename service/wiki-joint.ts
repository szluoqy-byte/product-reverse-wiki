import type {Index,ProductStatement} from '../shared/knowledge.ts';
import type {Hit,RelatedPreview} from './wiki-catalog.ts';
import {normalize} from './wiki-catalog.ts';
import type {Discovery} from './wiki-discovery.ts';
import {type Edge,owner} from './wiki-links.ts';
import {complements} from './wiki-complements.ts';
import {sourceHints,type SourceHint} from './wiki-provenance.ts';
import {rankJoint,heading,type Passage,type Ranking} from './wiki-ranking.ts';

const compact=(s:string)=>s.normalize('NFKC').replace(/[\s`,:;。]/gu,'');
const fits=(text:string)=>text.length>0&&text.length<=340;

// Keep the scoring passage separate from what the user needs to read.
// A single matching observation can otherwise hide the other outcomes of
// this action. All fragments must be bound to the same visible record.
function excerpts(index:Index,notes:ProductStatement[],passages:Map<string,Passage>){
  const actions=new Map<string,ProductStatement>();
  for(const note of notes)if(note.type==='A'||note.type==='B')actions.set(owner(note),note);
  const result=new Map<string,string>();
  for(const [id,p] of passages){
    const {row:r}=index.get(id)!;
    const action=actions.get(id);
    let body=p.note.body;
    if(action&&r.after&&action.body.includes(r.after)){
      body=r.after;
      const known=compact(body);
      const branches=(r.observations??[]).filter(o=>o.when&&o.what&&
        !known.includes(compact(o.when)+compact(o.what)));
      const extra=branches.map(o=>o.when+' → '+o.what);
      const together=[body,...new Set(extra)].join('\n');
      if(fits(together))body=together;
      else if(!fits(body)){
        const all=(r.observations??[]).filter(o=>o.when&&o.what).map(o=>o.when+' → '+o.what).join('\n');
        if(fits(all))body=all;
      }
      if(!fits(body)&&p.note.type==='F')body=p.note.body;
    }else if(r.effect&&p.note.type==='R'){
      const effect=r.effect;
      body=[...new Set([r.layer,r.when,effect])].filter(x=>x&&(x===effect||!effect.includes(x))).join(' · ');
    }
    if(fits(body))result.set(id,body);
  }
  return result;
}

type Destination={p:Passage;hit:Hit;score:number};
type Clue=Edge|SourceHint|{id:string;by:'shared_terms';weight:number;via?:never};
type Choice={target:Destination;edge:Clue;body:string;value:number;directValue:number;extra:boolean};
const direct=new Set(['handoff','step','relationship','interface','mention','identifier']);
const locations=new Set(['same_file','file_reference']);

// Content preferences are separate from the rank of the navigable hits.
// Favor underrepresented terms in action names and corroborating source
// locations. A single shared file must not bring in every unrelated action.
function priority({p,score}:Destination,other:Passage,edge:Clue,index:Index,
  frequency:Map<string,number>,sameFile:boolean){
  const {row,type}=index.get(other.id)!;
  const branches=(row.observations?.length??0)>1;
  const origin=locations.has(edge.by),shared=edge.by==='shared_object';
  const action=type==='behaviors',linked=direct.has(edge.by);
  if(!other.words.size&&!linked&&!(branches&&edge.by==='shared_entry'))return;
  if(edge.by==='file_reference'&&(!branches||other.words.size<2))return;
  if(origin&&!action&&type!=='rules')return;

  const title=normalize(heading(index,other.id));
  const hits=[...other.words].filter(w=>title.includes(w));
  const parts=hits.filter(w=>!hits.some(v=>v!==w&&v.includes(w)));
  const rare=hits.reduce((v,w)=>Math.max(v,1/(1+(frequency.get(w)??0))),0);
  const sameTopic=shared||edge.by==='same_file';
  const relevant=other.score*(edge.weight+(sameTopic ? .52 : 0));
  const coverage=action&&parts.length>=2?Math.min(6,parts.length*2):0;
  const specificity=action&&sameTopic?22*rare:0;
  const aligned=edge.by==='shared_terms'?2:origin&&p.words.size&&[...other.words].every(w=>p.words.has(w))?1:0;
  const support=!origin&&sameFile&&action?(shared?5:2):0;
  const exactSource=edge.by==='source'&&type==='rules'&&row.effect?Math.min(6,score*.6):0;
  const connected=linked||edge.by==='file_reference'||edge.by==='shared_entry'||shared&&other.words.size>1;
  const outcome=branches&&connected?Math.min(5,score*.5):0;
  return aligned+relevant+score*.38*edge.weight+outcome+specificity+support+coverage+exactSource;
}

// Select across the page, so a broad first result cannot spend the entire
// allowance on its own siblings. Only traverse one edge from a visible hit.
function neighbors(ranking:Ranking,hints:ReturnType<typeof sourceHints>,bodies:Map<string,string>,
  targets:Destination[],index:Index,limit:number,emitted:Set<string>,deferred:Map<string,number>,extra:ReturnType<typeof complements>){
  const {passages,links,shown}=ranking;
  const choices:Choice[]=[];
  const frequency=new Map<string,number>();
  for(const id of shown){
    if(!id)continue;
    for(const w of passages.get(id)?.words??[])frequency.set(w,(frequency.get(w)??0)+1);
  }
  const displayed=[...shown].map(id=>id&&bodies.get(id)||'').join('\n');
  for(const target of targets){
    const {p,score}=target;
    if(!score||!target.hit.preview)continue;
    const offered=new Map<string,Clue>();
    const base=[...links(p.id)],files=[...hints(p.id)];
    const overlap=new Set(files.map(x=>x.id));
    for(const edge of [...base,...files]){
      if(!offered.has(edge.id))offered.set(edge.id,edge);
    }
    // Recover an action for a partial phrase that is poorly represented on
    // this page. Word overlap alone supplies no order or causal assertion.
    if(p.words.size>1)for(const other of passages.values()){
      if(other.direct||other.words.size<2||shown.has(other.id)||offered.has(other.id))continue;
      if(index.get(other.id)!.type!=='behaviors')continue;
      const title=normalize(heading(index,other.id));
      const common=[...other.words].filter(w=>p.words.has(w));
      if(common.some(w=>title.includes(w)&&(frequency.get(w)??0)<=2&&
        common.some(v=>!v.includes(w)&&!w.includes(v))))
        offered.set(other.id,{id:other.id,by:'shared_terms',weight:.7});
    }
    const original=new Set(offered.keys());
    const supporting=new Map(extra(p.id).map(x=>[x.id,x.score]));
    for(const id of supporting.keys())if(!offered.has(id))offered.set(id,{id,by:'shared_terms',weight:.7});
    for(const edge of offered.values()){
      const other=passages.get(edge.id),body=bodies.get(edge.id);
      if(!other||!body||other.id===p.id||shown.has(other.id)||displayed.includes(body))continue;
      const {row:r}=index.get(other.id)!;
      if(r.effect&&displayed.includes(r.effect))continue;
      const baseValue=priority(target,other,edge,index,frequency,overlap.has(other.id));
      const supplement=supporting.get(edge.id);
      const value=supplement===undefined?baseValue:Math.max(baseValue??0,supplement);
      if(value===undefined)continue;
      if(!emitted.has(edge.id)&&!emitted.has(body))
        choices.push({target,edge,body,directValue:original.has(edge.id)?baseValue??0:0,
          extra:!original.has(edge.id)||baseValue===undefined,value:Math.max(value,deferred.get(edge.id)??0)});
    }
  }
  // Keep longer complementary records eligible when a pair of otherwise
  // indivisible clauses would not fit. Discard weak tail matches instead.
  let remaining=Math.min(580,limit*130);
  const best=choices.reduce((max,c)=>Math.max(max,c.value),0);
  // Reserve the strongest pre-existing navigation hint on each page.
  const keep=choices.reduce((n,c)=>Math.max(n,c.directValue),0);
  let added=0;
  for(const {target,edge,body,value,directValue,extra:additional} of choices.sort((a,b)=>
    Number(b.directValue===keep)-Number(a.directValue===keep)||b.value-a.value)){
    if((!keep||directValue!==keep)&&value<best*.44)continue;
    if(additional&&(added>=2||added>=1&&value<12))continue;
    const list=target.hit.preview!.nearby;
    if(list.length>=2||emitted.has(body)||emitted.has(edge.id))continue;
    const title=heading(index,edge.id);
    const link:RelatedPreview={id:edge.id,by:edge.by,via:edge.via,title:body.includes(title)?undefined:title,body};
    const size=JSON.stringify(link).length;
    if(size>remaining){
      if(!deferred.has(edge.id))deferred.set(edge.id,value);
      continue;
    }
    if(additional)added++;
    list.push(link);
    emitted.add(edge.id);
    emitted.add(body);
    remaining-=size;
  }
}

export const jointSearch:Discovery=input=>{
  const ranked=rankJoint(input);
  if(Array.isArray(ranked))return ranked;
  const {index,limit=5}=input;
  const {headers,details,visible,passage,notes,passages}=ranked;
  const hints=sourceHints(notes,input.sources);
  const bodies=excerpts(index,notes,passages);
  const extra=complements(input,ranked,bodies,hints);
  const emitted=new Set<string>();
  // A good candidate that did not fit on the directory page can still
  // be quoted on the detail page, if a second visible hit links to it.
  const deferred=new Map<string,number>();
  const layout=ranked;
  function previews(list:typeof headers){
    const targets:Destination[]=[];
    const rows=list.map(({h,score},i)=>{
      const p=passage(h.id);
      if(!p)return h;
      const text=bodies.get(p.id);
      const title=h.type==='rules'?heading(index,h.id):h.title;
      const source=index.get(p.id)!.row;
      const actor=h.actor??(source.context_id?index.get(source.context_id)?.row.actor:undefined);
      const refs=h.id!==p.id?{behavior_id:p.id}:h.refs;
      const repeated=h.type==='behaviors'&&visible.has(p.id);
      const hit:Hit={...h,title,actor,refs,quote:undefined,preview:{summary:repeated||text===title?undefined:text,nearby:[]}};
      if(i<limit)targets.push({p,hit,score});
      return hit;
    });
    neighbors(layout,hints,bodies,targets,index,limit,emitted,deferred,extra);
    return rows;
  }
  return [...previews(headers),...previews(details)];
};
