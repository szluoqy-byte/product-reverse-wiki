import {hash, type Exam, type Study} from './source-blind.ts'
import type {Card} from './atomic-panel.ts'

type Material={arm:string;pair:string;id:string;commit:string;digest:string;planHash:string}
type Line={path:string;n:number}
type Entry={id:string;axis:number;n:number;text:string;votes:{status:string;refs:Line[]}[]}
export type Proofs={
  inputs:Record<string,Material>
  articles:Record<string,{cards:Card[];samples:Entry[]}>
}
type Lock={examHash:string;protocolHash:string;materials:string}
const digest=(x:unknown)=>hash(JSON.stringify(x))
function check(b:unknown,msg:string):asserts b{if(!b)throw Error(msg)}

// Optional provenance layer for a sealed study. Replays work without service access,
// author checkpoints, credentials, or the product knowledge storage format.
export function verifyProofs(exam:Exam,study:Study,lock:Lock,protocol:unknown,proof:Proofs,source?:(path:string)=>string){
  check(digest(exam)===lock.examHash&&study.examHash===lock.examHash&&
    digest(protocol)===lock.protocolHash&&digest(proof.inputs)===lock.materials,'sealed inputs changed')
  const inputs=Object.values(proof.inputs)
  check(inputs.length===study.runs.length&&new Set(inputs.map(x=>x.id)).size===inputs.length,'ambiguous inputs')
  const plans=new Map<string,string>()
  const cached=new Map<string,string[]>()
  for(const run of study.runs){
    const matches=inputs.filter(m=>m.arm===run.arm&&m.pair===run.pair)
    const meta=matches[0]
    check(matches.length===1&&meta.commit===exam.commit&&meta.digest===run.digest,'wrong snapshot or draft')
    check(/^[a-f0-9]{64}$/.test(meta.planHash)&&(!plans.has(run.pair)||plans.get(run.pair)===meta.planHash),'unmatched plans')
    plans.set(run.pair,meta.planHash)
    const a=proof.articles[meta.id]
    check(a&&digest(a.cards)===meta.digest,'anonymous article changed')
    const lines=new Map(a.cards.map(c=>[c.n,c.body]))
    check(lines.size===a.cards.length&&a.cards.every(c=>c.body.trim()&&Number.isSafeInteger(c.n)&&c.n>0),'invalid draft line')
    for(const ballot of Object.values(run.scores))for(const result of ballot)for(const v of result.votes)
      check(v.cited.every(i=>lines.has(i)),'invalid draft citation')
    check(a.samples.length===run.audit.length,'missing audit records')
    for(const row of run.audit){
      const hits=a.samples.filter(s=>s.id===row.id),item=hits[0]
      check(hits.length===1&&item.axis===row.axis&&item.text.trim()&&lines.get(item.n)?.includes(item.text),'untraceable claim')
      check(digest(row.votes)===digest(item.votes.map(v=>v.status)),'audit votes changed')
      for(const v of item.votes){
        check((v.status==='U')===(v.refs.length===0),'missing source citation')
        for(const r of v.refs){
          check(!r.path.includes(':')&&!r.path.includes('\\')&&r.path.split('/').every(s=>s&&s!=='.'&&s!=='..')&&
            Number.isSafeInteger(r.n)&&r.n>0,'invalid audit citation')
          if(source){
            if(!cached.has(r.path))cached.set(r.path,source(r.path).replace(/\r\n?/g,'\n').split('\n'))
            check(cached.get(r.path)![r.n-1]?.trim(),'empty audit source')
          }
        }
      }
    }
  }
  check(new Set(plans.values()).size===plans.size,'duplicate plan across repetitions')
}
