import {searchTokens} from './focus.ts'
import {position,spans,type Sources,type SourceRow} from './grounding.ts'
import type {Chapter} from './inquiry.ts'
import {SourcePacket,evidenceIndex,cited,withoutRefs} from './source-packet.ts'

interface Lead {text:string;anchors:SourceRow[];terms:Set<string>;preferred:Set<string>}

function lead(text:string,sources:Sources):Lead|undefined{
  const rows=cited(text,sources)
  if(!rows?.length)return
  const anchors=rows.filter(r=>r.text.trim())
  if(!anchors.length)return
  const terms=new Set<string>(),preferred=new Set<string>()
  const add=(value:string,set:Set<string>)=>{
    for(const term of searchTokens(value))if(!/^\d/.test(term)&&term.length>=3)set.add(term)
  }
  for(const match of withoutRefs(text).matchAll(/[`“"‘']([^`”"’'\n]{2,96})[`”"’']/gu))add(match[1],preferred)
  for(const t of preferred)terms.add(t)
  for(const r of anchors.slice(0,40))add(r.text,terms)
  return {text,anchors,terms,preferred}
}

// Search once per round. A rare literal is a locator, not proof of a join.
// Avoid ranking a long series of adjacent matches as separate consumers.
function peers(q:Lead,index:Map<string,SourceRow[]>,chapter:Chapter){
  const candidates=new Map<string,{r:SourceRow;score:number}>()
  for(const t of q.terms){
    const hits=index.get(t)
    if(!hits)continue
    for(const r of hits){
      if(chapter.dossier.contains(r.key,r.n)||q.anchors.some(a=>a.key===r.key&&Math.abs(a.n-r.n)<6))continue
      const v=candidates.get(position(r))??{r,score:0}
      v.score+=(q.preferred.has(t)?8:1)*Math.min(t.length,20)/Math.sqrt(hits.length)
      candidates.set(position(r),v)
    }
  }
  const out:SourceRow[]=[]
  for(const {r} of [...candidates.values()].sort((a,b)=>b.score-a.score)){
    if(!out.some(x=>x.key===r.key&&Math.abs(x.n-r.n)<16))out.push(r)
    if(out.length===4)break
  }
  return out
}

export function bridgePackets(chapters:Chapter[],sources:Sources,attempted:Set<string>){
  const terms=new Set<string>()
  const groups=chapters.map(chapter=>{
    const questions:Lead[]=[]
    for(const text of new Set(chapter.questions)){
      const q=lead(text,sources)
      if(!q)continue
      const key=JSON.stringify([spans(text),[...q.preferred].sort(),withoutRefs(text)])
      if(attempted.has(key))continue
      attempted.add(key)
      questions.push(q)
      for(const t of q.terms)terms.add(t)
      if(questions.length===5)break
    }
    return {chapter,questions}
  })
  if(!terms.size)return []
  const index=sources.search(terms)
  const facts=chapters.flatMap(c=>c.facts)
  const linked=evidenceIndex(facts)
  const packets=[]
  for(const {chapter,questions} of groups){
    if(!questions.length)continue
    const dossier=new SourcePacket(24500)
    const handoffs=questions.map(q=>peers(q,index,chapter))
    const from=questions.flatMap(q=>[q.anchors[0],q.anchors.at(-1)!])
    const to=handoffs.flatMap(rows=>rows.slice(0,2))
    // Spend the packet on both endpoints before expanding either side.
    dossier.near(sources,[...from,...to],6)
    dossier.near(sources,to,18)
    dossier.near(sources,from,13)
    dossier.near(sources,handoffs.flatMap(rows=>rows.slice(2)),9)
    if(!dossier.rows.size)continue
    const highlights=linked(dossier).map(i=>withoutRefs(facts[i])).join('\n').slice(0,2500)
    const context=['待核对交接与分支',...questions.map(q=>q.text),'已写内容的局部索引，仅供去重',highlights].join('\n')
    packets.push({chapter,evidence:dossier,source:dossier.render(sources),context})
  }
  return packets
}
