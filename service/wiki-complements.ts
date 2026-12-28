// Choose complementary records on a compound lookup. This operates on the
// already filtered passages only. It never generates a fact or a graph edge.
import type {Candidates} from './wiki-discovery.ts';
import {normalize} from './wiki-catalog.ts';
import {boundHits} from './wiki-discovery.ts';
import {heading,type Ranking} from './wiki-ranking.ts';
import type {SourceHint} from './wiki-provenance.ts';

const han=/\p{Script=Han}/u;
const operations=[
  ['新建','创建','新增','添加'],['编辑','修改','更新','变更'],
  ['查找','搜索','检索','查询'],['删除','移除'],
  ['create','add'],['edit','modify','update'],['search','find','query'],['delete','remove']
];
const variants=new Map(operations.flatMap(group=>group.map(s=>[s,group] as const)));
function pieces(term:string){
  if(!han.test(term))return term.split(/\s+/).filter(s=>s.length>1);
  if(!/^[\p{Script=Han}a-z0-9]+$/u.test(term))return [term];
  return (term.match(/\p{Script=Han}+|[a-z0-9]+/gu)??[]).flatMap(s=>{
    const chars=Array.from(s);
    if(!han.test(s)||chars.length<=3)return [s];
    return chars.slice(1).map((c,i)=>chars[i]+c);
  }).filter(s=>s.length>=2);
}

// Change only a whole operation in a short phrase. Require the literal
// subject in the same phrase. Do not expand paths, IDs or single verbs.
const contains=(s:string,v:string)=>han.test(v)?s.includes(v):new RegExp('\\b'+v+'\\b','u').test(s);
function alternate(raw:string){
  const term=normalize(raw);
  const chinese=/^\p{Script=Han}{4,12}$/u.test(term);
  const chars=Array.from(term);
  const first=chars.slice(0,2).join('');
  const pair=chinese?(variants.has(first)?[first,chars.slice(2).join('')]:
    [chars.slice(-2).join(''),chars.slice(0,-2).join('')]):term.split(/\s+/);
  if(pair.length!==2||!chinese&&!/^[a-z]{2,} [a-z]{2,}$/.test(term))return [];
  const [verb,noun]=pair;
  const group=variants.get(verb);
  if(!group||variants.has(noun))return [];
  return [{raw,noun,phrases:group.filter(v=>v!==verb).flatMap(v=>chinese?[v+noun,noun+v]:[v+' '+noun])}];
}

type Evidence={id:string;title:string;text:string;parts:Set<string>;value:number;substantial:boolean};
type Hits=Ranking['headers'];
type Hints=(id:string)=>Iterable<SourceHint>;
export function complements(input:Candidates,rank:Ranking,bodies:Map<string,string>,hints:Hints){
  const {index,limit=5}=input;
  const terms=input.terms.map(normalize);
  const words=[...new Set(terms.flatMap(pieces))];
  const empty=()=>[] as {id:string;score:number}[];
  if(limit<3||words.length<2)return empty;
  const {headers,details,passages,passage,shown,visible}=rank;
  const peers=new Set<string>();
  for(const id of shown)if(id)for(const hint of hints(id))if(hint.by==='same_file')peers.add(hint.id);
  const candidates=new Map<string,Evidence>();
  const frequency=new Map<string,number>();
  for(const [id,p] of passages){
    const {row,type}=index.get(id)!;
    if(!['objects','behaviors','rules','interactions'].includes(type))continue;
    const title=normalize(heading(index,id));
    const actor=row.context_id&&input.allowed(row.context_id)?index.get(row.context_id)?.row.actor:undefined;
    const text=normalize([title,row.entry,row.layer,row.when,row.before,row.input,bodies.get(id),actor]
      .filter(Boolean).join(' '));
    const parts=new Set(words.filter(w=>text.includes(w)));
    if(!parts.size)continue;
    for(const w of parts)frequency.set(w,(frequency.get(w)??0)+1);
    const substantial=type==='objects'?!!row.attributes?.length||!!row.states?.length:
      type==='behaviors'?!!row.after:type==='rules'?!!row.effect:!!row.result;
    candidates.set(id,{id,title,text,parts,value:p.score,substantial});
  }
  const counts=new Map<string,number>();
  for(const p of candidates.values())if(shown.has(p.id))
    for(const w of p.parts)counts.set(w,(counts.get(w)??0)+1);
  const phrases=input.terms.flatMap(alternate);
  const available:Evidence[]=[];
  for(const x of candidates.values()){
    const body=bodies.get(x.id);
    if(shown.has(x.id)||!x.substantial||!body)continue;
    const {row,type}=index.get(x.id)!;
    const literal=[...x.parts];
    const informative=literal.filter(w=>!variants.has(w));
    const titles=informative.filter(w=>x.title.includes(w));
    const same=peers.has(x.id);
    const main=normalize(body.split('（引文')[0]);
    const lists=(main.match(/[、,，;；]/g)??[]).length;
    const subject=titles.some(t=>terms.includes(t));
    const subjectInLead=terms.some(t=>titles.includes(t)&&main.slice(0,t.length+3).includes(t));
    const multi=subject&&type==='behaviors'&&operations.filter(group=>group.some(v=>main.includes(v))).length>=2;
    const rich=type==='objects'&&lists>=4&&titles.length>0&&literal.length>1;
    const alias=phrases.find(a=>a.phrases.some(v=>contains(x.text,v)));
    const other=words.filter(w=>variants.get(w)?.some(v=>v!==w&&x.title.includes(v)));
    const specific=same&&type==='rules'&&titles.some(t=>terms.some(w=>w.endsWith(t)))&&
      (literal.length>1||titles.some(t=>main.includes(t)));
    const supported=literal.length>=2||alias||specific||multi||subject&&same;
    if(!informative.length||!supported)continue;
    // Emphasize information-bearing structures: attribute sets, branching
    // outcomes, and rules next to the matching action. Prefer clues missing
    // from the visible results over occurrences in boilerplate.
    let signal=0;
    for(const w of literal){
      const weight=Math.log(1+passages.size/(1+(frequency.get(w)??0)));
      signal+=(x.title.includes(w)?1.7:1)*(variants.has(w)?.8:1)*(1+weight/(1+(counts.get(w)??0)));
    }
    const opening=main.replace(/^[-*]\s*/,'');
    const focus=terms.some(t=>t.length>=3&&opening.startsWith(t));
    const compound=terms.some(t=>t.length>=4&&/[a-z]/.test(t)&&han.test(t)&&x.text.includes(t));
    const repeated=/(\p{Script=Han}{2})[^。]{1,22}\1[^。]{1,22}\1/u.test(main);
    const branches=type==='behaviors'&&titles.length>0&&(repeated||(row.observations?.length??0)>1);
    const evidence=rich?Math.min(12,lists):Math.min(3,lists/3)+(branches?3:0);
    const mixed=titles.some(w=>/^[a-z]+$/.test(w))&&literal.some(w=>han.test(w));
    const coverage=mixed?Math.min(5,literal.length):0;
    const action=alias?.phrases.some(v=>x.title===v);
    const alignment=alias&&type==='rules'&&titles.includes(alias.noun)?5:0;
    // A whole phrase in a title or at the start of an outcome carries
    // more weight than a variant mentioned in passing. Cap list length
    // and repeated clues so that a long passage cannot consume both pages.
    const operation=alias?(action?10:6):other.length&&titles.length?2:0;
    const location=(specific?6:same?1:0)+(focus?11:0)+(compound?6:0);
    const topic=(subject?3:0)+(multi&&subjectInLead?6:0);
    x.value=.6*x.value+signal+evidence+operation+location+topic+coverage+alignment;
    available.push(x);
    // If a whole subject was missed, a literal alternative can qualify a
    // new hit. Use the same binding and visibility checks as normal search.
    if(alias&&type==='behaviors'&&
      !Array.from(shown).some(id=>id&&candidates.get(id)?.text.includes(alias.noun))&&
      !details.some(z=>z.h.id===x.id)&&alias.phrases.some(v=>contains(normalize(passages.get(x.id)!.note.body),v))){
      const hits=boundHits({...input,ordered:[]},[passages.get(x.id)!.note],
        [{i:0,matches:[{term:alias.raw,by:'operation_variant'}],score:x.value}]);
      const h=hits.find(h=>h.id===x.id);
      if(h)details.push({h,score:x.value});
    }
  }
  available.sort((a,b)=>b.value-a.value);
  // Swap only a redundant tail slot. Preserve all other ranks, including
  // exact matches. Recompute the two page masks before quoting neighbors.
  function promote(list:Hits,primary:boolean){
    const replace=list.slice(0,limit).findLastIndex(({h},i)=>{
      if(i<Math.ceil(limit*.6)||h.matches.some(m=>m.by==='id'||m.by==='exact'))return false;
      const id=passage(h.id)?.id;
      return h.type==='contexts'||!!id&&(!primary&&visible.has(id)||!candidates.get(id)?.substantial);
    });
    const tail=new Map<string,number>();
    for(let i=limit;i<list.length;i++){
      const id=passage(list[i].h.id)?.id;
      if(id&&!tail.has(id))tail.set(id,i);
    }
    const x=available.find(x=>!shown.has(x.id)&&tail.has(x.id)&&x.value>=8);
    if(x&&replace>=0){
      const idx=tail.get(x.id)!;
      [list[idx],list[replace]]=[list[replace],list[idx]];
    }
    shown.clear();
    visible.clear();
    for(const {h} of headers.slice(0,limit))visible.add(passage(h.id)?.id);
    for(const id of visible)shown.add(id);
    for(const {h} of details.slice(0,limit))shown.add(passage(h.id)?.id);
  }
  promote(headers,true);
  promote(details,false);
  return (id:string)=>{
    const parts=candidates.get(id)?.parts;
    if(!parts)return [];
    return available.filter(x=>!shown.has(x.id)&&[...x.parts].some(w=>parts.has(w)&&!variants.has(w)))
      .slice(0,6).map(x=>({id:x.id,score:x.value}));
  };
}
