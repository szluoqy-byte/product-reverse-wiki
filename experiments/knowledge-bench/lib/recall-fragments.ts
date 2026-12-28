// Reuse the atomic visibility rule alongside the whole-source-line audit.
// A support vote may cite several records. One vote must be satisfied in
// full, with each cited fragment contained in a single field.
import {dimensions,type Bundle,type IndexedFact} from '../../../shared/knowledge.ts'
import {owner} from '../../../service/wiki-links.ts'
import {check} from './core.ts'
import type {Verdict} from './atomic-panel.ts'
import type {Group} from './atomic-metrics.ts'
import {readerPaper} from './delivery-panel.ts'
import type {measureMcp} from './delivery.ts'
import {csv} from './author-export.ts'

type Run=Awaited<ReturnType<typeof measureMcp>>
const ignored=new Set(['id','via','type','kind','section','by'])
function values(data:unknown,card=false){
  const fields:string[]=[]
  function visit(x:unknown,key:string){
    if(typeof x==='string'&&(!card||!ignored.has(key)))fields.push(x)
    else if(x&&typeof x==='object')for(const [k,v] of Object.entries(x))visit(v,k)
  }
  visit(data,'')
  return fields
}
const anyVote=(a:Verdict,ok:(n:number)=>boolean)=>a.votes.some(v=>v.status==='H'&&v.cited.length&&v.cited.every(ok))
export function fragments(path:string,xs:Group[],data:Bundle,prior:Run,current:Run){
  const notes=data.evidence.product?.statements
  check(notes,'missing indexed statements')
  const idx=new Map<string,IndexedFact>()
  for(const d of dimensions)for(const x of data.knowledge[d])idx.set(x.id,x)
  const parts=notes.map(n=>{
    const row=idx.get(owner(n))
    const v=n.type==='A'||n.type==='B'?row?.after:n.type==='R'?row?.effect:undefined
    return v&&n.body.includes(v)?v:n.body
  })
  const papers=[readerPaper(prior.answers),readerPaper(current.answers)]
  const rows=xs.flatMap(({item,stages},i)=>{
    const [left,right]=papers.map(set=>set[item.id])
    const identical=new Set(left.filter(x=>right.some(y=>y.body===x.body)).map(x=>x.n))
    const diagnostics=[prior,current].map((m,j)=>{
      const {id,calls}=m.answers[i]
      check(id===item.id,'different reply order')
      const fields=values(calls.map(c=>c.results))
      const card=values(papers[j][id].map(r=>JSON.parse(r.body)),true)
      const direct=new Set(calls.slice(0,2).flatMap(c=>c.results.map(r=>r.id)))
      const returned=new Set<number>()
      for(const [pos,s] of parts.entries()){
        const match=card.some(t=>t.includes(s))
        check(fields.some(t=>t.includes(s))===match,'different visibility after anonymization')
        if(match)returned.add(pos+1)
      }
      return (v:Verdict)=>anyVote(v,n=>returned.has(n))?'片段已回':
        anyVote(v,n=>returned.has(n)||direct.has(owner(notes[n-1])))?'仅定位':'缺记录'
    })
    const complete=stages.stored.atoms.every(a=>a.status==='H')
    return stages.stored.atoms.flatMap((v,n)=>{
      if(v.status!=='H')return []
      const before=stages.priorMcp.atoms[n]
      return [[item.id,n+1,item.axis,item.atoms[n],complete?'是':'否',before.status,
        ...diagnostics.map(f=>f(v)),anyVote(before,k=>identical.has(k))?'是':'否']]
    })
  })
  csv(path,['题号','序号','维度','业务事实','入库完整题','上版判读','上版片段','新版片段','上版支持票中至少一组完整材料仍原样可见'],rows)
}
