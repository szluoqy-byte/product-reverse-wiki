import {refsOf,type Reading} from './document.ts'
import {parseLocation} from './reading.ts'
import {position,spans,type SourceRow,type Sources,type Span} from './grounding.ts'

// Some writers abbreviate adjacent citations as F1:2-5,9-12. Do not silently
// grant access to another range just because the leading citation was valid.
export function expandCitations(text:string,allowed:Reading['visible']){
  return text.replace(/\b(F[1-9]\d*):[1-9]\d*(?:-[1-9]\d*)?(?:[,，、]\s*\d+(?:-\d+)?)+/gu,(part:string,file:string,offset:number)=>{
    if(/[\p{L}\p{N}_.%]/u.test(text[offset+part.length]??''))return part
    const [head,...tails]=part.split(/[,，、]\s*/u)
    const refs=[head,...tails.map(n=>file+':'+n)]
    return refs.every(r=>parseLocation(r)&&allowed(r))?refs.join(' '):part
  })
}

export const withoutRefs=(line:string)=>line.replace(/\bF[1-9]\d*:[1-9]\d*(?:-[1-9]\d*)?\b/g,'')
  .replace(/[【〔(（\[]\s*[,，、 ;；]*[】〕)）\]]/gu,'').replace(/^\s*[-*•]\s+/,'').trim()

export function readSpan(sources:Sources,p:Span){
  const rows:SourceRow[]=[]
  if(p.last-p.first>2000)return
  for(let n=p.first;n<=p.last;n++){
    const r=sources.lookup(p.key,n)
    if(!r)return
    rows.push(r)
  }
  return rows
}

// Costs are conservative. New witnesses have to be in this particular
// packet, or in an actual tool response from the current exchange.
export class SourcePacket {
  rows=new Map<string,SourceRow>()
  left:number
  constructor(limit:number){this.left=limit}
  has=(row:SourceRow)=>this.rows.has(position(row))
  add(row:SourceRow|undefined){
    if(!row||this.has(row)||row.text.length+16>this.left)return
    this.left-=row.text.length+16
    this.rows.set(position(row),row)
  }
  includes=(ref:string)=>{
    const p=parseLocation(ref)
    if(!p||p.last-p.first>=this.rows.size)return false
    let nonempty=false
    for(let n=p.first;n<=p.last;n++){
      const r=this.rows.get(p.key+':'+n)
      if(!r)return false
      if(r.text.trim())nonempty=true
    }
    return nonempty
  }
  // Scope is determined separately from supplemental evidence, even when
  // both sides of a handoff appear in the same model call.
  touches(p:Span){
    if(p.last-p.first>2000)return false
    for(let n=p.first;n<=p.last;n++)if(this.rows.has(p.key+':'+n))return true
    return false
  }
  near(sources:Sources,centres:SourceRow[],radius:number){
    for(let d=0;d<=radius&&this.left>16;d++)for(const r of centres){
      this.add(sources.lookup(r.key,r.n-d))
      if(d)this.add(sources.lookup(r.key,r.n+d))
    }
  }
  render(sources:Sources){return sources.deliver([...this.rows.values()])}
}

// A posting connects observations for retrieval only. It never attests to
// their truth. A line can be shared by independent views and by the editor.
export function evidenceIndex(lines:string[]){
  const byFile=new Map<string,{p:Span;id:number}[]>()
  for(const [id,line] of lines.entries()){
    if(line.trimStart().startsWith('#'))continue
    for(const p of spans(line)){
      if(!byFile.has(p.key))byFile.set(p.key,[])
      byFile.get(p.key)!.push({p,id})
    }
  }
  return (packet:SourcePacket)=>{
    const ids=new Set<number>()
    for(const key of new Set([...packet.rows.values()].map(r=>r.key)))
      for(const {p,id} of byFile.get(key)??[])if(packet.touches(p))ids.add(id)
    return [...ids].sort((a,b)=>a-b)
  }
}

export function cited(line:string,sources:Sources){
  const rows=new Map<string,SourceRow>()
  const refs=refsOf(line)
  if(!refs.length)return
  for(const ref of refs){
    const p=parseLocation(ref)
    const part=p&&readSpan(sources,p)
    if(!part)return
    for(const r of part)rows.set(position(r),r)
  }
  return [...rows.values()]
}
