import {check,sha} from './core.ts'
import {assess,type Material,type Card,type Item,type Scores} from './atomic-panel.ts'
import {policy} from './runner.ts'
import type {Legacy} from './atomic-metrics.ts'
import {verifyAnchor,verifyEdition,type Anchor,type Edition} from './anchor.ts'

export interface Receipt {
  model:string;effort:string;cli:string;prompt:string;response:string;receipt:string;text:string
  usage:{input_tokens:number;output_tokens:number;cached_input_tokens:number;reasoning_output_tokens:number}
}
export interface Tape {
  requests:Record<string,Receipt>
  lines:Record<string,number[]|Record<string,number[]>>
  legacy:Legacy
}
export interface Protocol {
  rules:unknown;model:string;effort:string;cli:string;snapshot:string;build:string;anchor:string
  old:string;series:string;questions:string;sources:string;papers:Record<string,string>;policy:string;logic:string
}
export interface Detail {
  questions:{id:string;axis:string;kind:string;q:string;fact:string;ref:string[];terms:string[];scored:Record<string,{status:string}>}[]
  cards:Record<string,Material>
}
export interface Source {repo:string;commit:string;path:string;lines:number;url:string}

export const keys=['plain','codewiki','reverse','raw','stored','native','previous','current']
export function inventory(detail:Detail){
  const nums=(xs:Card[])=>xs.map(x=>x.n)
  const lines:Tape['lines']={},legacy:Legacy={}
  for(const k of keys){
    const doc=detail.cards[k]
    check(doc,'missing document '+k)
    lines[k]=Array.isArray(doc)?nums(doc):Object.fromEntries(Object.entries(doc).map(([q,rows])=>[q,nums(rows)]))
    legacy[k]=Object.fromEntries(detail.questions.map(q=>[q.id,q.scored[k].status]))
  }
  return {lines,legacy}
}

export function validateInputs(items:Item[],sources:Record<string,Source>,p:Protocol,anchor:Anchor,
  prev:Edition,release:Edition,tape:Tape,detail?:Detail){
  verifyAnchor(anchor)
  for(const e of [prev,release])verifyEdition(anchor,e)
  check(sha(anchor)===p.anchor&&sha(items)===p.questions&&sha(sources)===p.sources&&p.policy===sha(policy),'changed references')
  check(sha(items.map(q=>q.id))===sha(anchor.ids)&&p.snapshot===anchor.protocol.snapshot,'reference order or snapshot')
  check(release.parent===sha(prev)&&release.build===p.build&&prev.build===p.build&&
    sha(release.stored)===sha(prev.stored)&&sha(release.raw)===sha(prev.raw),'upstream drift')
  check(p.cli===anchor.protocol.cli&&p.model===anchor.protocol.model&&p.effort===anchor.protocol.effort,'runtime changed')
  for(const item of items){
    check(item.refs.length&&item.atoms.length&&item.q.trim()&&item.reason.trim(),'empty reference '+item.id)
    for(const ref of item.refs){
      const m=/^(F\d+):(\d+)-(\d+)$/.exec(ref)
      check(m&&+m[2]>0&&+m[3]>=+m[2]&&sources[m[1]]?.lines>=+m[3],'bad source '+ref)
    }
  }
  if(detail){
    const {lines,legacy}=inventory(detail)
    check(sha(lines)===sha(tape.lines)&&sha(legacy)===sha(tape.legacy),'line map or legacy grades changed')
    check(detail.questions.length===items.length&&items.every((item,i)=>{
      const q=detail.questions[i]
      return q.id===item.id&&q.q===item.original&&q.fact===item.before&&q.kind===item.kind&&q.axis===item.axis
    }),'question drift')
  }
  const pins={...anchor.references,raw:release.raw,stored:release.stored,current:release.mcp,previous:prev.mcp}
  for(const [k,pin] of Object.entries(pins)){
    const copy={paper:p.papers[k],grades:tape.legacy[k]}
    check(pin.paper===copy.paper&&anchor.ids.every(id=>pin.grades[id]===copy.grades[id]),'wrong old series '+k)
  }
}

// Line numbers suffice for offline counting. Original papers are required to
// check complete prompt hashes. These two verification levels are not equivalent.
export async function replay(items:Item[],p:Protocol,tape:Tape,detail?:Detail){
  const used=new Set<string>(),scores:Record<string,Scores>={}
  const total={calls:0,repairs:0,arbitration:0,input:0,cached:0,output:0,gross:0}
  const costs:Record<string,typeof total>={}
  const seen=new Set<string>()
  for(const k of keys){
    const lineIds=tape.lines[k],counts={calls:0,repairs:0,arbitration:0,input:0,cached:0,output:0,gross:0}
    const dummy=(seq:number[])=>seq.map(n=>({n,body:''}))
    const doc:Material=detail?.cards[k]??(Array.isArray(lineIds)?dummy(lineIds):
      Object.fromEntries(Object.entries(lineIds).map(([key,ns])=>[key,dummy(ns)])))
    if(detail)check(sha(doc)===p.papers[k],'paper changed '+k)
    if(!Array.isArray(doc))check(Object.keys(doc).length===items.length&&items.every(q=>doc[q.id]),'missing packets')
    const lines=Array.isArray(doc)?doc:Object.values(doc).flat()
    check(lines.length&&new Set(lines.map(x=>x.n)).size===lines.length&&
      lines.every(x=>Number.isSafeInteger(x.n)&&x.n>0&&(!detail||x.body.trim())),'duplicate or invalid line '+k)
    scores[k]=await assess(doc,items,async task=>{
      const id=k+'-'+task.key,request=tape.requests[id]
      check(request&&!used.has(id)&&!seen.has(request.receipt)&&/^[0-9a-f]{64}$/.test(request.receipt),'missing or reused receipt '+id)
      check(request.prompt.match(/^[0-9a-f]{64}$/)&&(!detail||request.prompt===sha(policy+'\n'+task.prompt))&&
        sha(request.text)===request.response,'changed request or response '+id)
      check(request.model===p.model&&request.effort===p.effort&&request.cli===p.cli,'changed judge '+id)
      used.add(id);seen.add(request.receipt)
      const u=request.usage
      check(u.input_tokens>0&&u.output_tokens>0&&u.cached_input_tokens>=0&&u.cached_input_tokens<=u.input_tokens,'bad meter')
      for(const v of [total,counts]){
        v.calls++;v.input+=u.input_tokens;v.output+=u.output_tokens;v.cached+=u.cached_input_tokens
        v.gross+=u.input_tokens+u.output_tokens
        if(task.key.includes('-r'))v.repairs++
        else if(task.key.startsWith('3-'))v.arbitration++
      }
      return request.text
    })
    costs[k]=counts
  }
  check(used.size===Object.keys(tape.requests).length,'unused judgment')
  return {scores,total,costs}
}
