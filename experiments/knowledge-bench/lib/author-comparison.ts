// Compare a changed document AND its own two delivery stages with the original
// atomic baseline. Use the existing adjudicator and frozen statistics verbatim.
import {check,sha} from './core.ts'
import {groups,pair,chain,summarize,complete,type Group,type Legacy,type Cohort} from './atomic-metrics.ts'
import {assess,type Item,type Material,type Scores} from './atomic-panel.ts'
import type {Protocol,Receipt} from './atomic-audit.ts'
import {policy} from './runner.ts'

export const produced=['raw','stored','current'] as const
export type Stage=typeof produced[number]
export type Materials=Record<Stage,Material>
export const compared=['plain','codewiki','reverse','prior','raw','priorStored','stored','priorMcp','current'] as const
export const titles=['通用 Agent','CodeWiki','codebase-reverse','上版原稿','新版原稿','上版入库','新版入库','上版 MCP','新版 MCP']
const oldNames={raw:'prior',stored:'priorStored',current:'priorMcp'} as const
export type ReceiptMap=Record<string,Receipt>

export type Locations=Record<Stage,number[]|Record<string,number[]>>
export function lineNumbers(papers:Materials){
  const nums=(rows:{n:number}[])=>rows.map(x=>x.n)
  return Object.fromEntries(produced.map(k=>{
    const doc=papers[k]
    return [k,Array.isArray(doc)?nums(doc):Object.fromEntries(Object.entries(doc).map(([id,r])=>[id,nums(r)]))]
  })) as Locations
}

export async function verifyReviews(items:Item[],p:Protocol,lines:Locations,requests:ReceiptMap,papers?:Materials){
  if(papers)check(sha(lines)===sha(lineNumbers(papers)),'paper lines changed')
  const empty=(ns:number[])=>ns.map(n=>({n,body:''}))
  check(p.questions===sha(items)&&p.policy===sha(policy),'reference or policy drift')
  const seen=new Set<string>(),scores={} as Record<Stage,Scores>
  for(const k of produced){
    const ids=lines[k]
    const doc=papers?.[k]??(Array.isArray(ids)?empty(ids):Object.fromEntries(Object.entries(ids).map(([id,ns])=>[id,empty(ns)])))
    check(Array.isArray(doc)===(k!=='current'),'unexpected material type '+k)
    if(!Array.isArray(doc))check(Object.keys(doc).length===items.length&&items.every(q=>Array.isArray(doc[q.id])),'incomplete question set')
    const rows=Array.isArray(doc)?doc:Object.values(doc).flat()
    check(rows.length&&new Set(rows.map(row=>row.n)).size===rows.length&&
      rows.every(row=>Number.isSafeInteger(row.n)&&row.n>0&&(!papers||row.body.trim())),'invalid paper '+k)
    scores[k]=await assess(doc,items,async task=>{
      const id=k+'-'+task.key,r=requests[id]
      check(r&&(!papers||r.prompt===sha(policy+'\n'+task.prompt))&&r.response===sha(r.text),'wrong response '+id)
      check(/^[a-f0-9]{64}$/.test(r.receipt)&&!seen.has(r.receipt),'receipt repeated '+id)
      check(r.model===p.model&&r.cli===p.cli&&r.effort===p.effort,'unexpected runtime '+id)
      seen.add(r.receipt)
      return r.text
    })
  }
  check(seen.size===Object.keys(requests).length,'unused response')
  return scores
}

export function comparisonGroups(items:Item[],prior:Cohort,legacy:Legacy,next:Record<Stage,Scores>){
  const grades={...prior},before={...legacy}
  for(const key of produced){
    const alias=oldNames[key]
    grades[alias]=prior[key]
    before[alias]=legacy[key]
    grades[key]=next[key]
  }
  return groups(items,grades,before)
}

// The original summarizer also produces some historical-only views (e.g. a
// native record projection). Never expose those as newly measured outputs.
function select(xs:Group[],view:ReturnType<typeof summarize>['total']){
  const stages=Object.fromEntries(compared.map(k=>{
    const {n,macro,any,full,atoms,H,M,X,U,disputes,panels}=view.stages[k]
    return [k,{n,macro,any,full,atoms,H,M,X,U,disputes,panels}]
  }))
  const pairs=Object.fromEntries([
    ['plain','raw'],['codewiki','raw'],['reverse','raw'],['prior','raw'],
    ['plain','stored'],['codewiki','stored'],['reverse','stored'],
    ['priorStored','stored'],['priorMcp','current'],['raw','stored'],['stored','current'],
    ['prior','priorStored'],['priorStored','priorMcp']
  ].map(([a,b])=>[a+'-'+b,pair(xs,a,b)]))
  const common=xs.filter(q=>complete(q.stages.priorStored)&&complete(q.stages.stored))
  const sameStorage={n:common.length,...pair(common,'priorMcp','current')}
  return {n:xs.length,stages,pairs,sameStorage,delivery:chain(xs,['raw','stored','current'])}
}

export function compareAuthors(xs:Group[]){
  const all=summarize(xs)
  function dimensions(data:Group[],v:Pick<typeof all,'total'|'breadth'|'depth'>){
    return {
      total:select(data,v.total),
      breadth:select(data.filter(x=>x.item.kind==='广度'),v.breadth),
      depth:select(data.filter(x=>x.item.kind==='深度'),v.depth)
    }
  }
  const subset=(filtered:Group[])=>dimensions(filtered,summarize(filtered))
  const product=xs.filter(x=>x.item.scope==='产品行为')
  const fixed=xs.filter(x=>x.item.q===x.item.original)
  // A diagnostic slice only. Keep the registered primary and product cohorts intact.
  const focus=xs.filter(x=>['字段与规则','行为与反馈','端到端旅程'].includes(x.item.axis))
  return {...dimensions(xs,all),product:subset(product),
    focus:subset(focus),
    unchanged:select(fixed,all.unchangedQuestion),
    unchangedProduct:subset(product.filter(x=>x.item.q===x.item.original)).total,
    contracts:subset(xs.filter(x=>x.item.scope==='协作契约')).total,
    environment:subset(xs.filter(x=>x.item.scope==='环境依赖')).total,
    axes:all.axes.map(v=>({axis:v.axis,...dimensions(xs.filter(x=>x.item.axis===v.axis),v)}))}
}
