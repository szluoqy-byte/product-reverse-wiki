// Frozen presentation used by the mall-07 reference reader.
import type {Index} from '../../../shared/knowledge.ts';
import type {RelatedPreview} from '../../../service/wiki-catalog.ts';
import type {Discovery} from '../../../service/wiki-discovery.ts';
import type {Edge} from '../../../service/wiki-links.ts';
import {rankJoint,heading,type Passage} from '../../../service/wiki-ranking.ts';

// Prefer the verbatim outcome over a repeated title/input/result triplet.
// Omit long fields as a whole. The full entry remains available by ID.
function excerpt(p:Passage,index:Index) {
  const {row:r}=index.get(p.id)!;
  const body=['A','B'].includes(p.note.type)&&r.after&&p.note.body.includes(r.after)?r.after:
    p.note.type==='R'&&r.effect?[...new Set([r.layer,r.when,r.effect])].filter(Boolean).join(' · '):p.note.body;
  return body.length<=340?body:undefined;
}

export const jointV1:Discovery=input=>{
  const {index,limit=5}=input;
  const ranked=rankJoint(input);
  if(Array.isArray(ranked))return ranked;
  const {headers,details,visible,shown,passages,passage,links}=ranked;
  type Ordered=typeof headers;
  const displayed=[...shown].flatMap(id=>id&&passages.has(id)?[excerpt(passages.get(id)!,index)??'']:[]).join('\n');
  const used=new Set<string>();
  function previews(list:Ordered){
    let remaining=Math.min(580,limit*130);
    return list.map(({h,score},i)=>{
      const p=passage(h.id);
      if(!p)return h;
      const text=excerpt(p,index);
      const nearby:RelatedPreview[]=[];
      const choices: {p:Passage;edge:Edge;score:number}[]=[];
      if(i<limit&&score>0&&remaining>0)for(const edge of links(p.id)){
        const other=passages.get(edge.id);
        if(!other||other.id===p.id||shown.has(other.id)||used.has(other.id))continue;
        if(!other.words.size&&!['handoff','step','relationship','interface','mention','identifier'].includes(edge.by))continue;
        const r=index.get(other.id)!.row;
        if(r.effect&&displayed.includes(r.effect))continue;
        const bonus=edge.by==='shared_object'?other.score*.38:0;
        choices.push({p:other,edge,score:edge.weight*(other.score+score*.45)+bonus});
      }
      for(const {p:other,edge} of choices.sort((a,b)=>b.score-a.score)){
        const body=excerpt(other,index);
        if(!body||body===text)continue;
        const title=heading(index,other.id);
        const link={id:other.id,by:edge.by,via:edge.via,title:body.includes(title)?undefined:title,body};
        const size=JSON.stringify(link).length;
        if(size>remaining)continue;
        nearby.push(link);
        used.add(other.id);
        remaining-=size;
        if(nearby.length===2)break;
      }
      const title=h.type==='rules'?heading(index,h.id):h.title;
      const source=index.get(p.id)!.row;
      const actor=h.actor??(source.context_id?index.get(source.context_id)?.row.actor:undefined);
      const refs=h.id!==p.id?{behavior_id:p.id}:h.refs;
      const repeated=h.type==='behaviors'&&visible.has(p.id);
      return {...h,title,actor,refs,quote:undefined,preview:{summary:repeated||text===title?undefined:text,nearby}};
    });
  }
  return [...previews(headers),...previews(details)];
};
