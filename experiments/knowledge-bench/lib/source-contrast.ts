import {axes as dimensions,hash,metrics,summarize,type Exam,type Run,type Study} from './source-blind.ts'
import {verifyProofs,type Proofs} from './source-proof.ts'
import {deliverySummary,type Delivery} from './source-delivery.ts'

export interface Comparison {
  exam:Exam
  study:Study
  proofs:Proofs
  lock:Parameters<typeof verifyProofs>[2]
  protocol:Parameters<typeof deliverySummary>[3]
  delivery?:Delivery
}

const digest=(x:unknown)=>hash(JSON.stringify(x))
const byPair=(a:{pair:string},b:{pair:string})=>a.pair.localeCompare(b.pair)
function requireSame(ok:boolean,message:string){if(!ok)throw Error(message)}

// Reports only. No new model calls, knowledge inputs, votes or scoring rules.
// Compare like-for-like trials even when two arms have equal aggregate hits.
function transitions(exam:Exam,a:Run[],b:Run[],axis:number){
  const items=exam.questions.filter(q=>!axis||q.axis===axis)
  const perPair=a.map((left,i)=>{
    const right=b[i]
    let kept=0,lost=0,added=0,neither=0
    for(const item of items)for(const [j,x] of left.scores[item.id].entries()){
      const y=right.scores[item.id][j]
      if(x.status==='H')y.status==='H'?kept++:lost++
      else y.status==='H'?added++:neither++
    }
    return {pair:left.pair,kept,lost,added,neither}
  })
  const sum=(k:'kept'|'lost'|'added'|'neither')=>perPair.reduce((n,p)=>n+p[k],0)
  return {axis,kept:sum('kept'),lost:sum('lost'),added:sum('added'),neither:sum('neither'),perPair}
}

// Each bundle compares a candidate with a common sealed control. Reject a
// different exam, differently paired plans, re-graded controls or missing runs.
export function contrast(inputs:Comparison[]){
  if(inputs.length<2)throw Error('need at least two paired comparisons')
  const {exam,study,lock,delivery}=inputs[0]
  const {baseline}=study
  const names=[baseline,...inputs.map(x=>x.study.current)]
  requireSame(new Set(names).size===names.length,'duplicate arm')
  const axes=[0,...dimensions]
  const groups:Run[][]=[]
  let fingerprint=''
  const stages:ReturnType<typeof deliverySummary>[number]['before'][][]=[]
  for(const item of inputs){
    const {study:s,proofs,protocol}=item
    summarize(item.exam,s)
    verifyProofs(item.exam,s,item.lock,protocol,proofs)
    requireSame(s.examHash===study.examHash&&item.lock.protocolHash===lock.protocolHash&&
      s.baseline===baseline&&!!delivery===!!item.delivery,'different comparison protocol')
    const control=s.runs.filter(r=>r.arm===baseline).sort(byPair)
    const current=s.runs.filter(r=>r.arm===s.current).sort(byPair)
    const plans=Object.values(proofs.inputs).filter(m=>m.arm===baseline).sort(byPair).map(m=>m.planHash)
    const prior=item.delivery?.runs.filter(r=>r.arm===baseline).sort(byPair)
    const signature=digest({control,plans,prior})
    if(!groups.length){
      fingerprint=signature
      groups.push(control)
    }else requireSame(fingerprint===signature,'control or matched plan changed')
    groups.push(current)
    if(item.delivery){
      const results=deliverySummary(item.exam,s,item.delivery,protocol)
      if(!stages.length)stages.push(results.map(x=>x.before))
      stages.push(results.map(x=>x.after))
    }
  }
  const arms=groups.map((runs,k)=>({
    name:names[k],
    perPair:runs.map(r=>({pair:r.pair,draftTokens:r.tokens,...metrics(exam.questions,[r])})),
    byAxis:axes.map((axis,j)=>{
      const result=metrics(exam.questions,runs,axis)
      return {axis,...result,unionCoverage:result.union/(3*result.questions),delivery:stages[k]?.[j]}
    })
  }))
  const changes=groups.flatMap((left,i)=>groups.slice(i+1).map((right,j)=>({
    from:names[i],to:names[i+j+1],byAxis:axes.map(axis=>transitions(exam,left,right,axis))
  })))
  return {examHash:study.examHash,arms,changes}
}
