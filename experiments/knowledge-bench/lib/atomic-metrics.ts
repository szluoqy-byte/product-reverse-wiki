// Scores are keyed by the sealed question ID and atom position. No text, ID,
// question, label or score flows back to a producer or a search request.
import {check} from './core.ts'
import type {Item,Scores,Verdict} from './atomic-panel.ts'

export type Cell = {atoms:Verdict[];old:string}
export type Group = {item:Item; stages:Record<string,Cell>}
export type Cohort = Record<string,Scores>
export type Legacy = Record<string,Record<string,string>>

const mean=(xs:number[])=>xs.length?xs.reduce((a,b)=>a+b,0)/xs.length:null
export const hit=(a:Verdict)=>a.status==='H'
export const complete=(cell:Cell)=>cell.atoms.every(hit)
export const fraction=(cell:Cell)=>cell.atoms.filter(hit).length/cell.atoms.length
const ratio=(x:number,n:number)=>n?x/n:null
export const disagree=(a:Verdict)=>a.votes[0].status!==a.votes[1].status

export function groups(items:Item[],scores:Cohort,legacy:Legacy):Group[]{
  check(items.length&&new Set(items.map(t=>t.id)).size===items.length,'duplicate or missing items')
  for(const [k,byId] of Object.entries(scores)){
    check(Object.keys(byId).length===items.length&&Object.keys(legacy[k]).length===items.length,'unpaired paper '+k)
  }
  return items.map(item=>{
    check(item.atoms.length&&new Set(item.atoms).size===item.atoms.length&&item.atoms.every(a=>a.trim()),'invalid facts '+item.id)
    const stages=Object.fromEntries(Object.entries(scores).map(([k,byId])=>{
      const atoms=byId[item.id],old=legacy[k][item.id]
      check(/^[HPMX]$/.test(old)&&atoms?.length===item.atoms.length,'invalid score '+k+' '+item.id)
      return [k,{old,atoms}]
    }))
    return {item,stages}
  })
}

function summary(xs:Group[],key:string){
  const cells=xs.map(x=>x.stages[key]),atoms=cells.flatMap(c=>c.atoms)
  const primary=cells.map(fraction),n=cells.length
  const panels=[0,1].map(i=>({
    macro:mean(cells.map(c=>c.atoms.filter(v=>v.votes[i].status==='H').length/c.atoms.length)),
    full:cells.filter(c=>c.atoms.every(v=>v.votes[i].status==='H')).length
  }))
  return {
    n,macro:mean(primary),any:primary.filter(p=>p>0).length,full:cells.filter(complete).length,
    old:cells.filter(c=>c.old==='H').length,up:cells.filter(c=>c.old!=='H'&&complete(c)).length,
    down:cells.filter(c=>c.old==='H'&&!complete(c)).length,atoms:atoms.length,
    H:atoms.filter(hit).length,M:atoms.filter(v=>v.status==='M').length,X:atoms.filter(v=>v.status==='X').length,
    U:atoms.filter(v=>v.status==='U').length,disputes:atoms.filter(disagree).length,panels
  }
}

// "Both papers have four hits" does not mean all four were retained.
// Use the same physical position on every stage, including three-way paths.
export function overlap(before:boolean[],after:boolean[]){
  check(before.length===after.length,'unpaired items')
  const n=before.filter(Boolean).length,kept=before.filter((v,i)=>v&&after[i]).length
  const additional=after.filter((v,i)=>v&&!before[i]).length
  return {n,kept,lost:n-kept,additional,retained:ratio(kept,n),at85:n?100*kept>=85*n:null}
}
export function pair(xs:Group[],a:string,b:string){
  const cells=(k:string)=>xs.map(x=>x.stages[k])
  const A=cells(a),B=cells(b)
  return {
    macroDelta:mean(A.map((c,i)=>fraction(B[i])-fraction(c))),
    higher:A.filter((c,i)=>fraction(B[i])>fraction(c)).length,lower:A.filter((c,i)=>fraction(B[i])<fraction(c)).length,
    questions:overlap(A.map(complete),B.map(complete)),
    atoms:overlap(A.flatMap(c=>c.atoms.map(hit)),B.flatMap(c=>c.atoms.map(hit)))
  }
}
export function chain(xs:Group[],keys:string[]){
  check(keys.length>=2,'need multiple stages')
  function follow(masks:boolean[][]){
    let active=masks[0]
    const n=active.filter(Boolean).length
    const steps=keys.slice(1).map((key,i)=>{
      const before=active.filter(Boolean).length
      active=active.map((v,j)=>v&&masks[i+1][j])
      const kept=active.filter(Boolean).length
      return {key,kept,lost:before-kept}
    })
    const kept=active.filter(Boolean).length
    return {n,kept,retained:ratio(kept,n),steps}
  }
  return {
    questions:follow(keys.map(k=>xs.map(x=>complete(x.stages[k])))),
    atoms:follow(keys.map(k=>xs.flatMap(x=>x.stages[k].atoms.map(hit))))
  }
}

export function summarize(xs:Group[]){
  const keys=Object.keys(xs[0].stages)
  const compare=[...['plain','codewiki','reverse'].flatMap(k=>[[k,'raw'],[k,'stored']]),
    ['raw','stored'],['stored','native'],['native','current'],['stored','previous'],
    ['stored','current'],['previous','current'],['raw','current']]
  function part(set:Group[]){
    return {
      n:set.length, stages:Object.fromEntries(keys.map(k=>[k,summary(set,k)])),
      pairs:Object.fromEntries(compare.map(([a,b])=>[a+'-'+b,pair(set,a,b)])),
      previous:chain(set,['raw','stored','previous']),
      current:chain(set,['raw','stored','current']),
      storedComplete:pair(set.filter(x=>complete(x.stages.stored)),'previous','current').questions
    }
  }
  const view=(set:Group[])=>({
    total:part(set),breadth:part(set.filter(x=>x.item.kind==='广度')),depth:part(set.filter(x=>x.item.kind==='深度'))
  })
  return {...view(xs),
    axes:[...new Set(xs.map(x=>x.item.axis))].map(axis=>({axis,...view(xs.filter(x=>x.item.axis===axis))})),
    unchangedQuestion:part(xs.filter(x=>x.item.original===x.item.q)),
    withoutEnvironment:part(xs.filter(x=>x.item.scope!=='环境依赖')),
    product:part(xs.filter(x=>x.item.scope==='产品行为')),
    formerLosses:part(xs.filter(x=>x.stages.stored.old==='H'&&x.stages.current.old!=='H'))
  }
}
