import {axes,hash,summarize,validateScores,type Exam,type Study} from './source-blind.ts'
import type {Card,Scores} from './atomic-panel.ts'
import type {Query} from './delivery.ts'

interface Stage<T> {cards:T;scores:Scores;digest:string}
export interface Delivery {
  examHash:string
  queries:Query[]
  focus:string[]
  runs:{arm:string;pair:string;draft:string;build:string;stored:Stage<Card[]>;mcp:Stage<Record<string,Card[]>>}[]
}
const digest=(x:unknown)=>hash(JSON.stringify(x))
function insist(value:unknown,reason:string):asserts value {if(!value)throw Error(reason)}

function checkCards(cards:Card[],scores:Scores,id:string){
  const ids=new Set(cards.map(c=>c.n))
  insist(ids.size===cards.length&&cards.every(c=>Number.isSafeInteger(c.n)&&c.n>0&&c.body.trim()),'invalid article')
  for(const cell of scores[id])for(const ballot of cell.votes)
    insist(ballot.cited.every(n=>ids.has(n)),'citation outside question '+id)
}

// Retention is conditional on the same question and fact being supported
// upstream. A new positive at a later stage cannot offset a loss elsewhere.
function compare(a:boolean[],b:boolean[]){
  const before=a.filter(Boolean).length,after=b.filter(Boolean).length
  const kept=a.filter((v,i)=>v&&b[i]).length
  return {before,after,kept,lost:before-kept,added:after-kept,retention:before?kept/before:null}
}

export function deliverySummary(exam:Exam,study:Study,d:Delivery,protocol:{focus:string[];queries:string}){
  summarize(exam,study)
  insist(d.examHash===study.examHash&&digest(d.queries)===protocol.queries&&digest(d.focus)===digest(protocol.focus),'delivery input drift')
  const qids=new Set(d.focus)
  const selected=exam.questions.filter(q=>qids.has(q.id))
  insist(qids.size===d.focus.length&&selected.length===d.focus.length&&axes.every(i=>selected.some(q=>q.axis===i)),'invalid scope')
  const queries=new Map(d.queries.map(q=>[q.id,q]))
  insist(queries.size===d.queries.length&&queries.size===exam.questions.length,'invalid query inventory')
  for(const q of exam.questions){
    const query=queries.get(q.id)
    insist(query&&query.q===q.q&&query.terms.length&&query.terms.every(t=>t.trim()&&q.q.includes(t)),'query outside question')
  }
  insist(d.runs.length===study.runs.length,'incomplete comparison')
  const paired=study.runs.map(run=>{
    const hits=d.runs.filter(s=>s.pair===run.pair&&s.arm===run.arm)
    const s=hits[0]
    insist(hits.length===1&&s.draft===run.digest&&s.build,'unmatched delivery')
    for(const stage of [s.stored,s.mcp]){
      insist(stage.digest===digest(stage.cards),'material changed')
      validateScores(stage.scores,selected)
    }
    insist(Object.keys(s.mcp.cards).length===selected.length,'incorrect packet count')
    for(const q of selected){
      checkCards(s.stored.cards,s.stored.scores,q.id)
      checkCards(s.mcp.cards[q.id],s.mcp.scores,q.id)
    }
    return {arm:run.arm,raw:run.scores,stored:s.stored.scores,mcp:s.mcp.scores}
  })
  const group=(arm:string,axis:number)=>{
    const questions=selected.filter(q=>!axis||q.axis===axis)
    const flags=(key:'raw'|'stored'|'mcp')=>paired.filter(s=>s.arm===arm).flatMap(r=>
      questions.map(q=>r[key][q.id].map(v=>v.status==='H')))
    const raw=flags('raw'),stored=flags('stored'),mcp=flags('mcp')
    const stage=(rows:boolean[][])=>({
      facts:rows.flat().filter(Boolean).length,depth:rows.flatMap(a=>a.slice(1)).filter(Boolean).length,
      whole:rows.filter(row=>row.every(Boolean)).length
    })
    const joint=(a:boolean[][],b:boolean[][])=>({
      facts:compare(a.flat(),b.flat()),
      whole:compare(a.map(t=>t.every(Boolean)),b.map(t=>t.every(Boolean)))
    })
    return {trials:raw.length,raw:stage(raw),stored:stage(stored),mcp:stage(mcp),
      toStorage:joint(raw,stored),toMcp:joint(stored,mcp),endToEnd:joint(raw,mcp)}
  }
  return [0,...axes].map(axis=>({axis,before:group(study.baseline,axis),after:group(study.current,axis)}))
}
