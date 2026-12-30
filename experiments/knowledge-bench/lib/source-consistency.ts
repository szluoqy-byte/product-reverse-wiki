import {axes,summarize,type Exam,type Study} from './source-blind.ts'
import {verifyProofs,type Proofs} from './source-proof.ts'
import type {Verdict} from './atomic-panel.ts'

interface Input {
  exam:Exam
  study:Study
  proofs:Proofs
  lock:Parameters<typeof verifyProofs>[2]
  protocol:unknown
}

// The anonymous text digest intentionally omits code addresses. A repeated
// source audit must additionally freeze the exact evidence for each sample.
export type EvidenceKeys=Record<string,Record<string,string>>
type Article=Proofs['articles'][string]
function article(a:Article){
  return {lines:new Map(a.cards.map(c=>[c.n,c.body])),bodies:new Set(a.cards.map(c=>c.body))}
}
type Index=ReturnType<typeof article>
type Change={axis:number;a:boolean;b:boolean;disagreed:boolean}

function unchanged(v:Verdict,from:Index,to:Index){
  const cited=new Set(v.votes.filter(x=>x.status==='H').flatMap(x=>x.cited))
  return !!cited.size&&[...cited].every(i=>to.bodies.has(from.lines.get(i)!))
}
function movement(rows:{a:boolean;b:boolean;identical?:boolean}[]){
  const gain=rows.filter(r=>!r.a&&r.b)
  const loss=rows.filter(r=>r.a&&!r.b)
  const count=rows.length
  return {count,gain:gain.length,loss:loss.length,delta:gain.length-loss.length,
    flipRate:count?(gain.length+loss.length)/count:null,
    binaryAgreement:count?rows.filter(x=>x.a===x.b).length/count:null,
    gainAlreadyPresent:gain.filter(x=>x.identical).length,lossStillPresent:loss.filter(x=>x.identical).length}
}

// Two modes. For an algorithm change, report exact quotations that survived a
// changed verdict. For an independent repeat, also measure within-sample flips.
// Neither mode rewrites primary votes or infers equivalence from similar prose.
export function consistency(input:Input,repeat?:EvidenceKeys){
  const {exam,study,proofs,lock,protocol}=input
  const {pairs}=summarize(exam,study)
  verifyProofs(exam,study,lock,protocol,proofs)
  const refs=Object.values(proofs.inputs)
  const facts:(Change&{identical:boolean;detail:boolean})[]=[]
  const samples:Change[]=[]
  for(const pair of pairs){
    const [x,y]=[study.baseline,study.current].map(arm=>study.runs.find(r=>r.arm===arm&&r.pair===pair)!)
    const [l,r]=[x,y].map(t=>refs.find(a=>a.pair===pair&&a.arm===t.arm)!.id)
    const left=proofs.articles[l],right=proofs.articles[r]
    const before=article(left),after=article(right)
    for(const q of exam.questions)for(const [n,u]of x.scores[q.id].entries()){
      const v=y.scores[q.id][n]
      const a=u.status==='H',b=v.status==='H'
      const identical=a!==b&&(a?unchanged(u,before,after):unchanged(v,after,before))
      facts.push({axis:q.axis,a,b,identical,detail:n>0,disagreed:u.status!==v.status})
    }
    if(!repeat)continue
    if(x.digest!==y.digest||x.tokens!==y.tokens||x.audit.length!==y.audit.length)throw Error('different text or run in repeat')
    for(const u of x.audit){
      const v=y.audit.find(j=>j.id===u.id)
      const p=left.samples.find(j=>j.id===u.id)!
      const q=right.samples.find(j=>j.id===u.id)
      const digest=repeat[l]?.[u.id]
      if(!v||!q||p.text!==q.text||p.n!==q.n||u.axis!==v.axis||!digest||
        !/^[0-9a-f]{64}$/.test(digest)||digest!==repeat[r]?.[u.id])throw Error('different sample or evidence in repeat')
      samples.push({axis:u.axis,a:u.status==='S',b:v.status==='S',disagreed:u.status!==v.status})
    }
  }
  return [0,...axes].map(axis=>{
    const a=facts.filter(v=>!axis||v.axis===axis)
    const b=samples.filter(v=>!axis||v.axis===axis)
    const support=movement(b)
    return {axis,coverage:movement(a),depth:movement(a.filter(v=>v.detail)),
      changedVerdicts:a.filter(v=>v.disagreed).length,
      ...repeat&&{support:{count:support.count,gain:support.gain,loss:support.loss,delta:support.delta,
        flipRate:support.flipRate,changedVerdicts:b.filter(v=>v.disagreed).length}}}
  })
}
