import {digest} from '../source.ts'
import {assertFacts} from '../boundary.ts'
import {refsOf,type DocumentRevision} from './document.ts'
import type {Proposal} from './mapping.ts'

// A ticket is scoped to one immutable revision. It never grants access to a
// row. The caller must also check batch membership and the source evidence.
export function addresses({round,lines}:DocumentRevision){
  const ids=new Map<string,number>()
  const keys=lines.map((line,i)=>{
    let key=Math.max(100000,lines.length+1)+parseInt(digest([round,i,line]).slice(0,8),16)%800000
    while(ids.has(String(key)))key++
    ids.set(String(key),i+1)
    return String(key)
  })
  return {
    key:(n:number)=>keys[n-1],
    origin:(s:string)=>ids.get(s)
  }
}
export type Addresses=ReturnType<typeof addresses>

// The host owns addresses, references and the original statement. A model
// never has to join a declaration from another sentence to describe an act.
export function bindSentence(lines:string[],n:number,kind:string,v:string[],states=false):Proposal[]|undefined{
  if(v.some(s=>!s||/^[-?^]$|^@\d+/.test(s)||refsOf(s).length))return
  try{assertFacts(v)}catch{return}
  const row=(...cells:string[])=>({origins:[n],cells,refs:refsOf(lines[n-1])})
  if(kind==='A'&&v.length===8){
    const [path,action,actor,object,identity,entry,condition,input]=v
    return [row('O',object,identity,'-','-'),row('A',path,action,actor,'@'+n,entry,condition,input,'^')]
  }
  if(kind==='R'&&v.length===3)return [row('R','-',...v,'^')]
  if(kind==='O'&&v.length===3&&states)return [row('O',...v,'^')]
  if(kind==='O'&&v.length===2)return [row('O',...v,'-','^')]
  if(kind==='K'&&v.length===3)return [row('K',...v)]
}
