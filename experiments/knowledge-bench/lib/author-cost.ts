import {check} from './core.ts'
import {aggregate,allowed} from './runner.ts'
import type {Meter,Limits,Budget} from './types.ts'
import type {Anchor,Edition} from './anchor.ts'
import type {Receipt} from './atomic-audit.ts'
import type {ReceiptMap} from './author-comparison.ts'

export interface ReadingCost extends Omit<Receipt,'text'>,Meter {target:number}
export type Meters=Record<string,ReadingCost>
type Sections='plain'|'codewiki'|'reverse'|'prior'|'raw'|'priorMapping'|'mapping'
export type Calls=Record<Sections,Meters>
const names=['plan','part-1','part-2','part-3','review']

// Count gross usage once, including cached input. Reasoning is a subset of
// output. Do not attribute the cost of inspecting the documents to authors.
export function verifyCost(anchor:Anchor,previous:Edition,author:Budget,mapping:Limits,calls:Calls,votes:ReceiptMap){
  const {model,effort,cli}=anchor.protocol,seen=new Set<string>()
  function valid(m:Omit<Receipt,'text'>){
    check(m.model===model&&m.cli===cli&&m.effort===effort,'wrong model or runtime')
    check([m.prompt,m.response,m.receipt].every(v=>/^[a-f0-9]{64}$/.test(v))&&!seen.has(m.receipt),'invalid or repeated receipt')
    seen.add(m.receipt)
    check(m.usage.input_tokens>0&&m.usage.output_tokens>0,'missing usage')
  }
  const historical:Record<string,number>={prior:previous.cost.author,priorMapping:previous.cost.mapping}
  for(const key of ['plain','codewiki','reverse'])historical[key]=anchor.references[key].tokens
  const digest=(k:Sections)=>{
    const meters=calls[k],jobs=Object.values(meters),map=k==='mapping'||k==='priorMapping'
    for(const m of jobs)valid(m)
    if(!map)check(jobs.length===names.length&&names.every((n,i)=>meters[n]?.target===author.targets[i]),'incomparable author jobs '+k)
    const total=aggregate(jobs)
    check(total.calls>0&&allowed(total,map?mapping:author),'invalid token budget '+k)
    if(Object.hasOwn(historical,k))check(total.gross===historical[k],'old usage drift '+k)
    return total
  }
  for(const value of Object.values(votes))valid(value)
  const review=(stage:string)=>{
    const rows=Object.entries(votes).filter(([k])=>k.startsWith(stage))
    const {seconds:_,...cost}=aggregate(rows.map(([,r])=>({usage:r.usage,ms:0})))
    return {...cost,repairs:rows.filter(([k])=>k.includes('-r')).length,adjudication:rows.filter(([k])=>k.includes('-3-')).length}
  }
  return {plain:digest('plain'),codewiki:digest('codewiki'),reverse:digest('reverse'),prior:digest('prior'),raw:digest('raw'),
    priorMapping:digest('priorMapping'),mapping:digest('mapping'),assessment:review(''),
    byStage:{raw:review('raw-'),stored:review('stored-'),current:review('current-')}}
}
