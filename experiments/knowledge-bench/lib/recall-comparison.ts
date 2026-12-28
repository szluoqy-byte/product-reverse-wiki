// Reassess only the reader's actual replies. Draft and storage materials,
// their ballots and every external comparator belong to the previous runs.
import {check,sha} from './core.ts'
import {aggregate,policy} from './runner.ts'
import type {Item,Material} from './atomic-panel.ts'
import {pair,summarize,type Group} from './atomic-metrics.ts'
import type {Protocol} from './atomic-audit.ts'
import {verifyReviews,lineNumbers,type Locations,type ReceiptMap,type Materials} from './author-comparison.ts'
import {supplemental} from './recall-panel.ts'
import {withDelivery,type Baseline,type Recording} from './ownership-comparison.ts'
import type {measureMcp} from './delivery.ts'
import {readerPaper} from './delivery-panel.ts'

export type VolumeRow={id:string;calls:number;characters:number;bytes:number}
export type RecallTape={
  lines:Locations['current'];requests:ReceiptMap
  prior:VolumeRow[];current:VolumeRow[]
}

export function measuredRows(run:Awaited<ReturnType<typeof measureMcp>>){
  check(run.volume.length===run.answers.length,'missing MCP measurements')
  return run.answers.map(({id,calls},i)=>({id,calls:calls.length,...run.volume[i]}))
}

export function volume(rows:VolumeRow[],cards:number){
  const lengths=rows.map(r=>r.characters).sort((a,b)=>a-b)
  check(rows.length&&rows.every(r=>[r.calls,r.bytes,r.characters].every(n=>Number.isSafeInteger(n)&&n>0)
    &&r.characters<=r.bytes&&r.calls<=13),'invalid reading budget')
  const sum=(k:keyof Omit<VolumeRow,'id'>)=>rows.reduce((n,r)=>n+r[k],0)
  const quantile=(p:number)=>lengths[Math.ceil(p*lengths.length)-1]
  return {calls:sum('calls'),characters:sum('characters'),bytes:sum('bytes'),
    median:quantile(.5),p95:quantile(.95),max:quantile(1),cards}
}

export function replies(run:Awaited<ReturnType<typeof measureMcp>>,rows:VolumeRow[],expected:Material){
  check(sha(measuredRows(run))===sha(rows),'response count or size changed')
  check(sha(readerPaper(run.answers))===sha(expected),'MCP paper changed')
}

export function reviewUsage(requests:ReceiptMap){
  const jobs=Object.entries(requests)
  const {seconds:_,...usage}=aggregate(jobs.map(([,r])=>({ms:0,usage:r.usage})))
  return {...usage,repairs:jobs.filter(([k])=>k.includes('-r')).length,adjudication:jobs.filter(([k])=>k.includes('-3-')).length}
}

export async function recallScores(items:Item[],p:Protocol,seed:Baseline,last:Recording,
  tape:RecallTape,previous?:Materials,doc?:Material){
  const prev=withDelivery(seed,last)
  check(!!previous===!!doc,'incomplete private papers')
  const receipts=new Set([...Object.values(prev.requests),...Object.values(last.audit),
    ...Object.values(last.mapping)].map(x=>x.receipt))
  for(const [job,r] of Object.entries(tape.requests)){
    check(job.startsWith('current-')&&!receipts.has(r.receipt),'replayed ballot or upstream override')
    check(r.usage.input_tokens>0&&r.usage.output_tokens>0,'missing usage')
    check(r.model===p.model&&r.effort===p.effort&&r.cli===p.cli&&/^[0-9a-f]{64}$/.test(r.receipt)&&
      sha(r.text)===r.response,'unexpected provider or response')
    receipts.add(r.receipt)
  }
  for(const rows of [tape.prior,tape.current]){
    check(rows.length===items.length&&items.every((q,i)=>q.id===rows[i].id),'different query or order')
  }
  const before=await verifyReviews(items,p,prev.lines,prev.requests,previous)
  const lines=tape.lines
  check(!Array.isArray(lines)&&Object.keys(lines).length===items.length&&
    items.every(x=>Array.isArray(lines[x.id])),'incomplete reply set')
  const ids=Object.values(lines).flat()
  check(ids.length&&new Set(ids).size===ids.length&&ids.every(n=>Number.isSafeInteger(n)&&n>0),'bad line numbers')
  if(previous&&doc)check(sha(lines)===sha(lineNumbers({...previous,current:doc}).current),'different line IDs')
  const material=doc??Object.fromEntries(Object.entries(lines).map(([k,ns])=>[k,ns.map(n=>({n,body:''}))]))
  const seen=new Set<string>()
  const result=await supplemental(material,items,async t=>{
    const k='current-'+t.key,r=tape.requests[k]
    check(r&&!seen.has(k)&&(!doc||r.prompt===sha(policy+'\n'+t.prompt)),'missing or changed '+k)
    seen.add(k)
    return r.text
  })
  check(seen.size===Object.keys(tape.requests).length,'unmatched review')
  return {before,after:{...before,current:result.scores},affected:result.affected}
}

// Report losses and recoveries on exactly the same denominator. Never offset
// a newly lost question with a hit that wasn't complete in the stored paper.
export function transitions(xs:Group[]){
  const rows=xs.map(({item,stages})=>{
    const flags=(k:string)=>stages[k].atoms.map(a=>a.status==='H')
    const s=flags('stored'),a=flags('priorMcp'),b=flags('current')
    const missing=(v:boolean[])=>s.flatMap((h,j)=>h&&!v[j]?[j+1]:[])
    const old=missing(a),now=missing(b)
    const recovered=old.filter(n=>!now.includes(n)),lost=now.filter(n=>!old.includes(n))
    const eligible=s.every(Boolean)
    const change=!eligible?'入库不完整':old.length?now.length?'仍缺':'补全':now.length?'新增失分':'保持完整'
    return {id:item.id,axis:item.axis,eligible,old,now,recovered,lost,change}
  })
  const eligible=rows.filter(r=>r.eligible)
  const count=(change:string)=>eligible.filter(r=>r.change===change).length
  return {eligible:eligible.length,stable:count('保持完整'),restored:count('补全'),lost:count('新增失分'),
    incomplete:count('仍缺'),regainedFacts:rows.flatMap(r=>r.recovered).length,
    droppedFacts:rows.flatMap(r=>r.lost).length,rows}
}

// Text-location diagnostic only. The one-origin invariant is checked here
// because the stored panel numbers statements and the draft numbers lines.
// Do not match across card boundaries or award any score for a string match.
export function traceQuotes(xs:Group[],recording:Recording,previous:Materials,current:Material){
  check(Array.isArray(previous.raw)&&!Array.isArray(previous.current)&&!Array.isArray(current),'incorrect paper shape')
  const before=previous.current
  const normalize=(s:string)=>s.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]/gu,'')
  const lines=new Map(previous.raw.map(row=>[row.n,normalize(row.body)]))
  const owners=recording.owners.rows.after
  return xs.flatMap(({item,stages})=>{
    const texts=[before[item.id],current[item.id]].map(q=>q.map(r=>normalize(r.body)))
    return stages.stored.atoms.flatMap((a,i)=>{
      if(a.status!=='H')return []
      const cited=Array.from(new Set(a.votes.filter(v=>v.status==='H').flatMap(v=>v.cited))).sort((a,b)=>a-b)
      check(cited.length,'missing positive references')
      const body=cited.map(n=>{
        const row=owners[n-1]
        check(row?.row===n&&row.origins.length===1,'ambiguous quote origin')
        const line=lines.get(row.origins[0])
        check(line,'missing source line')
        return line
      })
      const found=texts.map(cards=>cited.filter((_,j)=>cards.some(c=>c.includes(body[j]))))
      const [old,now]=found.map(ns=>ns.length===body.length?'全部':ns.length?'部分':'未见')
      return [{id:item.id,axis:item.axis,atom:i+1,fact:item.atoms[i],cited,found,old,now,
        prior:stages.priorMcp.atoms[i].status,current:stages.current.atoms[i].status,
        eligible:stages.stored.atoms.every(v=>v.status==='H')}]
    })
  })
}

// A small subset may have no questions in one of the original secondary
// categories. Report just the matched scope, without changing the scorer.
export function subsetMetrics(xs:Group[]){
  const view=summarize(xs)
  const stats=({n,stages}:typeof view.total)=>({n,prior:stages.priorMcp,current:stages.current})
  return {total:stats(view.total),depth:stats(view.depth),before:pair(xs,'stored','priorMcp'),after:pair(xs,'stored','current')}
}
