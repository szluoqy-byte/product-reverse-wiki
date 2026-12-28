// A diagnostic of exact excerpt availability. Only the visible, anonymized
// response to this question is eligible. No answer selection uses these data.
import {dimensions,type Knowledge,type ProductStatement,type Index} from '../../../shared/knowledge.ts'
import {owner} from '../../../service/wiki-links.ts'
import {check,sha} from './core.ts'
import {located} from './access.ts'
import {paired} from './anchor.ts'
import {readerPaper} from './delivery-panel.ts'
import type {measureMcp} from './delivery.ts'
import type {Vote} from './types.ts'

type Result=Awaited<ReturnType<typeof measureMcp>>
type Verdict=Vote & {votes:Vote[]}

export function returnedPassages(k:Knowledge,notes:ProductStatement[],stored:Verdict[],result:Result){
  check(k.build_id===result.build&&k.snapshot_id===result.snapshot,'Wrong build for excerpt comparison')
  const index:Index=new Map(dimensions.flatMap(type=>k[type].map(row=>[row.id,{type,row}] as const)))
  const fragments=notes.map(note=>{
    const row=index.get(owner(note))?.row
    const text=note.type==='A'||note.type==='B'?row?.after:note.type==='R'?row?.effect:undefined
    return text&&note.body.includes(text)?text:note.body
  })
  const displayed=readerPaper(result.answers)
  const candidates=new Map<string,Set<number>>()
  for(const [id,lines] of Object.entries(displayed)){
    const values:string[]=[]
    // Require one intact string field, never concatenate disjoint rows.
    for(const {body} of lines)JSON.parse(body,(key,value)=>{
      if(typeof value==='string'&&!['id','via','type','kind','section','by'].includes(key))values.push(value)
      return value
    })
    candidates.set(id,new Set(fragments.flatMap((t,i)=>t&&values.some(v=>v.includes(t))?[i+1]:[])))
  }
  return located(stored,candidates)
}

export function compareContent(k:Knowledge,notes:ProductStatement[],stored:Verdict[],before:Result,after:Result){
  // A changed invocation, different record order or a changed read outside
  // search would confound this round's test of content selection.
  const route=(x:Result)=>x.answers.map(a=>[a.id,a.calls.map(c=>[c.tool,c.args,c.status,c.truncated,c.results.map(r=>r.id)])])
  const reads=(x:Result)=>readerPaper(x.answers.map(a=>({...a,calls:a.calls.slice(2)})))
  check(sha(route(before))===sha(route(after)),'Different requests or primary records')
  check(sha(reads(before))===sha(reads(after)),'Non-search content changed')
  const previous=returnedPassages(k,notes,stored,before)
  const current=returnedPassages(k,notes,stored,after)
  return {previous,current,delta:paired(previous,current),route:sha(route(after)),reads:sha(reads(after))}
}
