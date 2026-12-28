// Only storage and MCP are newly assessed. Preserve all original receipts for
// the shared draft and give a common card the same ownership grade in both builds.
import {check,sha} from './core.ts'
import {aggregate,allowed,policy} from './runner.ts'
import type {Meter,Limits} from './types.ts'
import type {Protocol} from './atomic-audit.ts'
import {verifyReviews,type Locations,type Materials,type ReceiptMap} from './author-comparison.ts'
import type {Item} from './atomic-panel.ts'
import type {Meters,Calls} from './author-cost.ts'
import {assessOwners,union,summarizeOwners,type Panel,type Decisions,type ownershipPaper,type OwnershipRow} from './ownership-panel.ts'

export type Pair<T>={before:T;after:T}
export type OwnerPapers=Pair<ReturnType<typeof ownershipPaper>>
export type Archive={rows:Pair<OwnershipRow[]>;sizes:Record<string,number>}
export type Baseline={lines:Locations;requests:ReceiptMap;meters:Calls}
export type Delivery=Omit<Materials,'raw'>
export interface Recording {
  lines:Omit<Locations,'raw'>;requests:ReceiptMap;mapping:Meters;owners:Archive;audit:ReceiptMap
}

export function archive(papers:OwnerPapers):Archive{
  const {before,after}=papers
  const cards=union(before.contents,after.contents)
  return {rows:{before:before.rows,after:after.rows},sizes:Object.fromEntries(Object.entries(cards)
    .map(([key,card])=>[key,JSON.stringify(card).length]))}
}

export async function replayDelivery(items:Item[],p:Protocol,prev:Baseline,next:Recording,original?:Materials,papers?:Delivery){
  const before=await verifyReviews(items,p,prev.lines,prev.requests,original)
  const raw=Object.entries(prev.requests).filter(([k])=>k.startsWith('raw-'))
  check(Object.keys(next.requests).every(k=>/^(stored|current)-/.test(k))&&!Object.hasOwn(next.lines,'raw'),'draft overrides')
  check(Boolean(original)===Boolean(papers),'incomplete papers')
  const docs=original&&papers?{raw:original.raw,stored:papers.stored,current:papers.current}:undefined
  const after=await verifyReviews(items,p,{raw:prev.lines.raw,...next.lines},{...Object.fromEntries(raw),...next.requests},docs)
  check(sha(before.raw)===sha(after.raw),'different draft grade')
  return {before,after}
}

export async function replayAssignments(p:Protocol,eligible:number[],owners:Archive,audit:ReceiptMap,papers?:OwnerPapers,
  previous?:{rows:OwnershipRow[];grades:Decisions}){
  const {rows,sizes}=owners
  if(papers)check(sha(archive(papers))===sha(owners),'ownership paper drift')
  const keys=new Set<string>()
  for(const set of [rows.before,rows.after])for(const [i,row] of set.entries()){
    check(row.row===i+1&&row.origins.length&&row.origins.every(n=>eligible.includes(n)),'wrong statement')
    if(row.key!==null)keys.add(row.key)
  }
  check(keys.size===Object.keys(sizes).length,'orphan card')
  // The default offline audit does not distribute quotations. Length and
  // digest suffice to recover the shuffle, batch boundaries and ballot IDs.
  const hidden:Panel={},empty={source:[],owner:[],claim:''},base=JSON.stringify(empty).length
  for(const key of keys){
    const n=sizes[key]
    check(/^[0-9a-f]{64}$/.test(key)&&Number.isSafeInteger(n)&&n>=base&&n<=1000000,'invalid assignment size')
    if(!papers)hidden[key]={...empty,claim:' '.repeat(n-base)}
  }
  const data=papers?union(papers.before.contents,papers.after.contents):hidden
  const seen=new Set<string>()
  // Replay only exactly matching cards from the verified preceding build.
  // A matching line number, action label or body alone is insufficient.
  const inherited=new Set<string>()
  if(previous){
    check(sha(previous.rows)===sha(rows.before),'different previous assignments')
    for(const {key} of rows.before)if(key!==null){
      check(previous.grades[key],'missing previous grade')
      inherited.add(key)
    }
  }
  const unique=Object.fromEntries(Object.entries(data).filter(([k])=>!inherited.has(k)))
  const fresh:Decisions=!Object.keys(unique).length?{}:await assessOwners(unique,async(id,prompt)=>{
    const r=audit[id]
    check(r&&!seen.has(id)&&r.model===p.model&&r.effort===p.effort&&r.cli===p.cli,'invalid ownership request '+id)
    check((!papers||r.prompt===sha(policy+'\n'+prompt))&&sha(r.text)===r.response,'invalid assignment vote '+id)
    seen.add(id)
    return r.text
  })
  const grades:Decisions=Object.fromEntries(Array.from(keys).sort().map(k=>[k,inherited.has(k)?previous!.grades[k]:fresh[k]]))
  check(seen.size===Object.keys(audit).length,'unused ownership request')
  const before=summarizeOwners(rows.before,grades,eligible),after=summarizeOwners(rows.after,grades,eligible)
  const transitions:Record<string,number>={}
  before.lines.forEach((row,i)=>{
    const transition=row.status+'→'+after.lines[i].status
    transitions[transition]=(transitions[transition]??0)+1
  })
  const one=new Set(rows.before.map(x=>x.key).filter(Boolean))
  const two=new Set(rows.after.map(x=>x.key).filter(Boolean))
  return {before,after,grades,transitions,unique:keys.size,shared:one.size+two.size-keys.size,
    disputed:Object.values(grades).filter(x=>x.votes.length===3).length}
}

export interface Correction {
  initial:string[]
  ownerSpec:string
  extra:Array<Meter&{job:string;prompt:string;response:string;receipt:string}>
}
export function ownershipCost(p:Protocol,budget:Limits,prev:Baseline,next:Recording,reused:string[],correction?:Correction){
  const shared=correction?/^map-/:/^(?:map-|ownership-\d+-initial-|align-|bind-)/
  const common=Object.keys(prev.meters.mapping).filter(k=>shared.test(k)).sort()
  check(common.length&&sha(common)===sha(reused),'unmatched initial batch')
  const seen=new Set([...Object.values(prev.meters).flatMap(t=>Object.values(t)),...Object.values(prev.requests)].map(x=>x.receipt))
  const checkCall=(r:Omit<ReceiptMap[string],'text'>)=>{
    check(r.cli===p.cli&&r.model===p.model&&r.effort===p.effort,'runtime drift')
    check(!seen.has(r.receipt)&&[r.prompt,r.response,r.receipt].every(a=>/^[0-9a-f]{64}$/.test(a)),'duplicate or invalid receipt')
    check(r.usage.input_tokens>0&&r.usage.output_tokens>0,'missing usage')
    seen.add(r.receipt)
  }
  for(const name of common)check(next.mapping[name]&&sha(next.mapping[name])===sha(prev.meters.mapping[name]),'initial response drift')
  const fresh=Object.entries(next.mapping).filter(([k])=>!common.includes(k))
  for(const [name,row] of fresh){
    check(!shared.test(name),'extra initial mapping')
    checkCall(row)
  }
  for(const row of [...Object.values(next.requests),...Object.values(next.audit)])checkCall(row)
  const first=Object.entries(next.mapping).filter(([k])=>/^ownership-\d+-initial-\d+$/.test(k)).map(([,v])=>v.receipt)
  if(correction)check(first.length>0&&sha(first.sort())===sha([...correction.initial].sort()),'initial judgments changed')
  for(const row of correction?.extra??[]){
    check(!seen.has(row.receipt)&&[row.receipt,row.prompt,row.response].every(s=>/^[a-f0-9]{64}$/.test(s)),'duplicate pilot call')
    seen.add(row.receipt)
  }
  const total=(t:Meters)=>aggregate(Object.values(t))
  const review=(r:ReceiptMap,prefix='')=>{
    const jobs=Object.entries(r).filter(([k])=>k.startsWith(prefix))
    const {seconds:_,...cost}=aggregate(jobs.map(([,v]):Meter=>({ms:0,usage:v.usage})))
    return {...cost,repairs:jobs.filter(([k])=>k.includes('-r')).length,adjudication:jobs.filter(([k])=>k.includes('-3-')).length}
  }
  const t=prev.meters,mapping=total(next.mapping)
  check(allowed(mapping,budget)&&allowed(total(t.mapping),budget),'over budget')
  return {plain:total(t.plain),codewiki:total(t.codewiki),reverse:total(t.reverse),raw:total(t.raw),
    priorMapping:total(t.mapping),mapping,
    reused:aggregate(common.map(k=>next.mapping[k])),fresh:aggregate(fresh.map(([,v])=>v)),
    checks:aggregate(Object.entries(next.mapping).filter(([k])=>k.startsWith('ownership-')).map(([,v])=>v)),
    pilot:aggregate(correction?.extra??[]),assessment:review(next.requests),stored:review(next.requests,'stored-'),current:review(next.requests,'current-'),audit:review(next.audit)}
}

// Keep the same raw document and replace only the two delivery stages.
// This also carries over the actual previous mapping cost and review receipts.
export function withDelivery(base:Baseline,delivery:Recording):Baseline{
  const raw=Object.entries(base.requests).filter(([k])=>k.startsWith('raw-'))
  check(raw.length&&Object.keys(delivery.requests).every(k=>/^(stored|current)-/.test(k)),'changed draft ballots')
  return {meters:{...base.meters,mapping:delivery.mapping},
    requests:{...Object.fromEntries(raw),...delivery.requests},lines:{raw:base.lines.raw,...delivery.lines}}
}
