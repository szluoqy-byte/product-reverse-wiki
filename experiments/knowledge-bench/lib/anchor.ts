// Persistent comparison of like-for-like, independently adjudicated questions.
// Only final grades, not reference text or search terms, enter the scorecard.
import {check,sha} from './core.ts'
import {eightDimensions} from './delivery.ts'

type Grade={id:string;status:string}
export type Scores=Record<string,string>
export type Stage={paper:string;grades:Scores}
export interface Anchor {
  protocol:{
    snapshot:string;packet:string;gold:string;queries:string;seed:string;model:string;effort:string;cli:string;
    evaluator:string;renderer:string;policy:string;client:string
  }
  ids:string[]
  references:Record<string,Stage & {name:string;tokens:number;document:string}>
}
export interface Edition {
  id:string;anchor:string;parent:string|null;build:string
  raw:Stage;stored:Stage;mcp:Stage
  cost:{author:number;mapping:number;calls:number;characters:number}
}

const fingerprint=(s:string)=>/^[a-f0-9]{64}$/.test(s)
const entries=(rows:Scores)=>Object.entries(rows).map(([id,status])=>({id,status}))
export function stage(paper:unknown,grades:Grade[]):Stage {
  const scores=Object.fromEntries(grades.map(g=>[g.id,g.status]))
  check(Object.keys(scores).length===grades.length,'Duplicate judgment')
  return {paper:sha(paper),grades:scores}
}

export function verifyAnchor(anchor:Anchor){
  check(Object.keys(anchor.references).length>=3,'Missing comparison documents')
  const ids=new Set(anchor.ids)
  check(ids.size===anchor.ids.length&&anchor.ids.every(id=>/^Q[1-8][BD]\d+$/.test(id)),'Invalid reference IDs')
  for(let i=1;i<=8;i++)for(const label of ['B','D']){
    check(anchor.ids.filter(x=>x.startsWith('Q'+i+label)).length===10,'Need 10 questions per stratum')
  }
  for(const ref of Object.values(anchor.references)){
    check(fingerprint(ref.document)&&ref.name&&ref.tokens>0,'Incomplete reference')
    verifyStage(anchor.ids,ref)
  }
}
function verifyStage(ids:string[],stage:Stage) {
  check(fingerprint(stage.paper)&&Object.keys(stage.grades).length===ids.length&&
    ids.every(id=>typeof stage.grades[id]==='string'&&/^[HPMX]$/.test(stage.grades[id])),
    'Missing, extra or invalid grade')
}
const stages=['raw','stored','mcp'] as const
export function verifyEdition(anchor:Anchor,v:Edition) {
  check(v.anchor===sha(anchor),'Different evaluation cohort')
  check(/^[a-z0-9_-]+$/.test(v.id)&&/^B-[0-9a-f]{24}$/.test(v.build),'Invalid edition')
  for(const k of stages)verifyStage(anchor.ids,v[k])
  const {author,mapping,calls,characters}=v.cost
  check([author,mapping,calls,characters].every(n=>Number.isSafeInteger(n)&&n>=0)&&
    calls>=2*anchor.ids.length&&calls<=13*anchor.ids.length,'Invalid cost or query budget')
}

// Compare H to H, never P to H. Keep direction, gains and losses even
// when the net change is zero. Percentages always use the whole stratum.
export function paired(before:Scores,after:Scores){
  const ids=Object.keys(before)
  check(ids.length===Object.keys(after).length&&ids.every(id=>Object.hasOwn(after,id)),'Unpaired questions')
  function subset(group:string[]) {
    const left=group.filter(id=>before[id]==='H'),right=group.filter(id=>after[id]==='H')
    const gain=right.filter(id=>before[id]!=='H').length
    const loss=left.filter(id=>after[id]!=='H').length
    return {n:group.length,before:left.length,now:right.length,gain,loss,net:gain-loss,
      pp:group.length?Number(((gain-loss)*100/group.length).toFixed(3)):null}
  }
  const summary=(group:string[])=>({total:subset(group),breadth:subset(group.filter(id=>id[2]==='B')),
    depth:subset(group.filter(id=>id[2]==='D'))})
  return {...summary(ids),axes:Array.from({length:8},(_,i)=>({axis:i+1,...summary(ids.filter(id=>+id[1]===i+1))}))}
}

export function scoreRound(anchor:Anchor,previous:Edition,current:Edition) {
  verifyAnchor(anchor)
  for(const v of [previous,current])verifyEdition(anchor,v)
  check(previous.id!==current.id&&current.parent===sha(previous),'Not the immediate predecessor')
  for(const key of stages)if(current[key].paper===previous[key].paper) {
    check(anchor.ids.every(id=>current[key].grades[id]===previous[key].grades[id]),'Unchanged paper was regraded')
  }
  const report=(v:Edition)=>eightDimensions(entries(v.raw.grades),entries(v.stored.grades),entries(v.mcp.grades))
  const external=Object.fromEntries(Object.entries(anchor.references).map(([key,r])=>[key,{
    name:r.name,raw:paired(r.grades,current.raw.grades),stored:paired(r.grades,current.stored.grades)
  }]))
  const delta=Object.fromEntries(stages.map(key=>[key,paired(previous[key].grades,current[key].grades)]))
  // Stored knowledge may itself change. Compare retrieval on common
  // storage successes separately, with the same denominator for both.
  const common=anchor.ids.filter(id=>previous.stored.grades[id]==='H'&&current.stored.grades[id]==='H')
  const restrict=(v:Edition)=>Object.fromEntries(common.map(id=>[id,v.mcp.grades[id]]))
  return {previous:previous.id,current:current.id,external,delta,
    common:paired(restrict(previous),restrict(current)),before:report(previous),now:report(current)}
}
