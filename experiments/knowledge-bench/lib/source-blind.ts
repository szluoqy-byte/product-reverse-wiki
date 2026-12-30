import {createHash} from 'node:crypto'
import {assess, resolve, type Item, type Card, type Job, type Scores} from './atomic-panel.ts'

// The reference is a standalone source exam. No wiki records, author output,
// tool output, version-specific identifiers or expected presentation format.
export type Locator={path:string; first:number; last:number; sha256:string}
export type Fact={text:string;sources:Locator[]}
export type Question={id:string;axis:number;dimension:string;domain:string;q:string;facts:Fact[]}
export type Exam={version:'source-exam.1';commit:string;questions:Question[]}
export type Audit={id:string;axis:number;votes:string[];status:string}
export type Run={pair:string;arm:string;digest:string;tokens:number;scores:Scores;audit:Audit[]}
export type Study={examHash:string;baseline:string;current:string;runs:Run[]}
export const hash=(text:string)=>createHash('sha256').update(text).digest('hex')
function requireValid(b:unknown,msg:string):asserts b{if(!b)throw Error(msg)}
const avg=(xs:number[])=>xs.reduce((a,b)=>a+b,0)/xs.length
export const axes=[1,2,3,4,5,6,7,8]
export function verifyExam(exam:Exam,source?:(file:string)=>string){
  requireValid(exam.version==='source-exam.1'&&/^[a-f0-9]{40}$/.test(exam.commit),'invalid source version')
  const ids=new Set<string>(),titles=new Set<string>(),dimensions=new Map<number,string>()
  const cache=new Map<string,string[]>()
  for(const x of exam.questions){
    requireValid(/^[A-Za-z][\w-]*$/.test(x.id)&&!ids.has(x.id)&&!titles.has(x.q.trim()),'duplicate or invalid question '+x.id)
    requireValid(axes.includes(x.axis)&&x.dimension.trim()&&x.domain.trim()&&x.q.trim(),'missing question scope')
    requireValid(!dimensions.has(x.axis)||dimensions.get(x.axis)===x.dimension,'inconsistent dimension')
    dimensions.set(x.axis,x.dimension);ids.add(x.id);titles.add(x.q.trim())
    requireValid(x.facts.length===3&&new Set(x.facts.map(f=>f.text.trim())).size===3,'expected three separate facts '+x.id)
    for(const f of x.facts){
      requireValid(f.text.trim()&&f.sources.length,'unreferenced fact '+x.id)
      for(const s of f.sources){
        requireValid(!s.path.includes('\\')&&!s.path.includes(':')&&s.path.split('/').every(p=>p&&p!=='.'&&p!=='..'),'invalid source path')
        requireValid(Number.isSafeInteger(s.first)&&Number.isSafeInteger(s.last)&&s.first>0&&s.last>=s.first&&/^[a-f0-9]{64}$/.test(s.sha256),'invalid range '+x.id)
        if(source){
          if(!cache.has(s.path))cache.set(s.path,source(s.path).replace(/\r\n?/g,'\n').split('\n'))
          const lines=cache.get(s.path)!
          requireValid(s.last<=lines.length&&hash(lines.slice(s.first-1,s.last).join('\n'))===s.sha256,'source drift '+x.id+' '+s.path)
        }
      }
    }
  }
  requireValid(new Set(dimensions.values()).size===8,'missing dimension')
  return hash(JSON.stringify(exam))
}

// Strip metadata from the judge packet. The two passes see the entire text,
// different question orders, and no results from the competing arm.
export async function grade(exam:Exam,material:Card[],call:(task:Job)=>Promise<string>){
  verifyExam(exam)
  requireValid(material.length&&new Set(material.map(c=>c.n)).size===material.length&&
    material.every(c=>Number.isSafeInteger(c.n)&&c.n>0&&c.body.trim()),'invalid material')
  const items:Item[]=exam.questions.map(x=>({id:x.id,q:x.q,atoms:x.facts.map(f=>f.text),
    axis:'',kind:'',scope:'',original:'',before:'',reason:'',refs:[]}))
  return assess(material,items,call)
}

// S = supported by source, X = contradicted, U = not decidable.
// Do not drop disputes, unsupported statements or unverified fragments.
export function decision(v:string[]){
  requireValid(v.every(s=>['S','X','U'].includes(s))&&v.length===(v[0]===v[1]?2:3),'invalid accuracy votes')
  return v.find(s=>v.filter(t=>s===t).length>=2)??'U'
}
export function validateScores(scores:Scores,questions:Question[]){
  requireValid(Object.keys(scores).length===questions.length,'incomplete ballot')
  for(const x of questions){
    const got=scores[x.id]
    requireValid(Array.isArray(got)&&got.length===3,'missing '+x.id)
    for(const cell of got){
      requireValid(cell.votes.every(v=>['M','H','X'].includes(v.status)&&Array.isArray(v.cited)&&
        v.cited.every(n=>Number.isSafeInteger(n)&&n>0)&&((v.status==='M')===(v.cited.length===0))),'invalid support')
      requireValid(resolve(cell.votes).status===cell.status,'mismatched tally')
    }
  }
}
function validate(run:Run,questions:Question[]){
  requireValid(run.pair&&run.arm&&/^[\da-f]{64}$/.test(run.digest)&&Number.isSafeInteger(run.tokens)&&run.tokens>0,'bad run')
  validateScores(run.scores,questions)
  requireValid(run.audit.length&&new Set(run.audit.map(a=>a.id)).size===run.audit.length,'missing or duplicate accuracy sample')
  for(const a of run.audit)requireValid(axes.includes(a.axis)&&decision(a.votes)===a.status,'invalid accuracy sample')
}
export function metrics(qs:Question[],runs:Run[],axis?:number){
  const rows=axis?qs.filter(q=>q.axis===axis):qs
  requireValid(rows.length&&runs.length,'empty group')
  const rate=(n:number,d:number)=>d?n/d:null
  const samples=runs.flatMap(r=>r.audit.filter(a=>!axis||a.axis===axis))
  const hits=runs.map(r=>rows.flatMap(q=>r.scores[q.id].map(v=>v.status==='H')))
  const cells=runs.flatMap(r=>rows.flatMap(q=>r.scores[q.id]))
  const sizes=hits.map(row=>row.filter(Boolean).length/row.length)
  const inAll=hits[0].filter((_,i)=>hits.every(h=>h[i])).length
  const either=hits[0].filter((_,i)=>hits.some(h=>h[i])).length
  const ious:number[]=[]
  for(const [i,a] of hits.entries())for(const b of hits.slice(i+1)){
    const union=a.filter((v,k)=>v||b[k]).length
    if(union)ious.push(a.filter((v,k)=>v&&b[k]).length/union)
  }
  const whole=runs.reduce((n,r)=>n+rows.filter(q=>r.scores[q.id].every(v=>v.status==='H')).length,0)
  const supported=samples.filter(v=>v.status==='S').length
  const contradicted=samples.filter(v=>v.status==='X').length
  const found=cells.filter(v=>v.status==='H').length
  const detail=cells.filter((v,i)=>i%3!==0&&v.status==='H').length
  const trials=rows.length*runs.length
  return {questions:rows.length,trials,hits:found,detail,whole,coverage:found/(3*trials),depth:detail/(2*trials),
    basic:(found-detail)/trials,complete:whole/trials,accuracy:rate(supported,samples.length),supported,contradicted,
    unknown:samples.length-supported-contradicted,checkedAccuracy:rate(supported,supported+contradicted),
    disputed:cells.filter(v=>v.votes.length===3).length,disputedClaims:samples.filter(v=>v.votes.length===3).length,
    sample:samples.length,intersection:inAll,union:either,stableCoverage:inAll/(3*rows.length),
    stability:ious.length?avg(ious):null,perRun:sizes}
}
export function summarize(exam:Exam,study:Study){
  requireValid(verifyExam(exam)===study.examHash,'exam digest changed')
  const {runs,baseline,current}=study
  const pairs=[...new Set(runs.map(r=>r.pair))].sort()
  requireValid(baseline!==current&&pairs.length>=3&&runs.length===pairs.length*2,'need three or more matched pairs')
  const group=(arm:string)=>pairs.map(p=>{
    const matches=runs.filter(r=>r.pair===p&&r.arm===arm)
    requireValid(matches.length===1,'unmatched run '+arm+p)
    validate(matches[0],exam.questions)
    return matches[0]
  })
  const a=group(baseline),b=group(current)
  const byAxis=[undefined,...axes].map(axis=>({axis:axis??0,
    before:metrics(exam.questions,a,axis),after:metrics(exam.questions,b,axis)}))
  return {pairs,byAxis,tokens:{before:a.map(r=>r.tokens),after:b.map(r=>r.tokens)}}
}
