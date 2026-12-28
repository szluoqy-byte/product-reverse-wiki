import {check} from './core.ts'
import type {Verdict} from './atomic-panel.ts'
import type {Group} from './atomic-metrics.ts'
import {hit} from './atomic-metrics.ts'

type Index = Record<string,number[]>
type Packet={cards:Index;calls:Index;direct:number[]}
export interface Trace {
  rawIssues:{n:number;valid:string[];issues:{r:string;size:number;reason:string}[]}[]
  rawMap:Index; packets:Record<'previous'|'current',Record<string,Packet>>
  same:Record<string,Index>;fragmentDigests:string[]
}
const support=(x:Verdict)=>x.votes.filter(v=>v.status==='H').map(v=>v.cited)
const anySet=(v:Verdict,ok:(n:number)=>boolean)=>support(v).some(ns=>ns.length&&ns.every(ok))
const has=(m:Index,n:number)=>!!m[n]?.length

// Passage checks never override a judge. A retained effect can still have
// lost its precondition, and another wording can convey a missing passage.
export function traceLosses(xs:Group[],trace:Trace){
  const rejected=new Set(trace.rawIssues.map(x=>x.n))
  const rows=xs.flatMap(({item,stages})=>item.atoms.map((_,i)=>{
    const get=(k:string)=>stages[k].atoms[i]
    const a=get('raw'),b=get('stored'),prev=get('previous'),now=get('current')
    const packet=trace.packets.current[item.id]
    check(packet&&trace.same[item.id],'missing evidence map')
    const stored=hit(a)&&!hit(b)?
      anySet(a,n=>has(trace.rawMap,n))?'copied':
      !anySet(a,n=>!rejected.has(n))?'blocked':'rewritten':null
    const mcp=hit(b)&&!hit(now)?
      anySet(b,n=>has(packet.cards,n))?'present':
      anySet(b,n=>packet.direct.includes(n)||has(packet.cards,n))?'located':'missing':null
    const version=hit(prev)&&!hit(now)?
      anySet(prev,n=>has(trace.same[item.id],n))?'unchanged':'changed':null
    const path=[a,b,now].map(v=>hit(v)?'1':'0').join('')
    return {id:item.id,i:i+1,path,stored,mcp,version} as const
  }))
  const counts=(field:'stored'|'mcp'|'version'|'path')=>{
    const result:Record<string,number>={}
    for(const x of rows){
      const f=x[field]
      if(f)result[f]=(result[f]??0)+1
    }
    return result
  }
  const physical=(key:'current'|'previous')=>{
    const pack=Object.values(trace.packets[key])
    const total=pack.reduce((sum,v)=>sum+Object.keys(v.cards).length,0)
    const mismatch=pack.reduce((sum,v)=>sum+Object.keys(v.calls).filter(n=>!v.cards[n]).length+
      Object.keys(v.cards).filter(n=>!v.calls[n]).length,0)
    return {total,mismatch}
  }
  return {rows,paths:counts('path'),conversion:counts('stored'),retrieval:counts('mcp'),version:counts('version'),
    previous:physical('previous'),current:physical('current')}
}
