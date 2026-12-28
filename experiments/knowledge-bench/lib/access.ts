import type {ProductStatement} from '../../../shared/knowledge.ts'
import {rankText} from '../../../service/wiki-discovery.ts'
import type {Vote} from './types.ts'
import type {Query,measureMcp} from './delivery.ts'
import {check} from './core.ts'

type Verdict=Vote & {votes:Vote[]}
type Answers=Awaited<ReturnType<typeof measureMcp>>['answers']
type Line={n:number;body:string}

// Collect the candidates without ever taking grades, reference text, question
// prose, statement labels, repository names or source locations as inputs.
export function passageCandidates(rows:Line[],queries:Query[]) {
  const bodies=rows.map(r=>r.body)
  return new Map(queries.map(({id,terms})=>{
    const ids=new Set<number>()
    let used=0
    for(const {i} of rankText(bodies,terms)){
      if(ids.size===12)break
      const size=Array.from(rows[i].body).length
      if(used+size>1600)continue
      ids.add(rows[i].n)
      used+=size
    }
    return [id,ids]
  }))
}

export function searchCandidates(statements:ProductStatement[],answers:Answers) {
  // Use only the canonical action for A/B. A shared feature or context
  // cannot stand in for an action. For R use the rule, not its parent.
  const target=statements.map(s=>(s.type==='A'||s.type==='B'?s.record_ids[2]:s.record_ids[0])??s.id)
  return new Map(answers.map(({id,calls})=>{
    const searches=calls.slice(0,2)
    check(searches.length===2&&searches.every(c=>c.tool==='wiki_search'&&c.args.limit===6)&&
      !searches[0].args.kind&&searches[1].args.kind==='detail','Changed search budget')
    const ids=new Set(searches.flatMap(c=>c.results.map(r=>r.id)))
    return [id,new Set(target.flatMap((key,i)=>ids.has(key)?[i+1]:[]))]
  }))
}

// Sensitivity check only. Do not cut an observation in half, reorder
// returned facts, or claim that these prefixes were independently graded.
export function prefixCandidates(packs:Record<string,Line[]>,limit:number) {
  return new Map(Object.entries(packs).map(([id,rows])=>{
    const included=new Set<number>()
    let used=0
    for(const row of rows){
      used+=Array.from('@'+row.n+' '+row.body).length+(included.size?1:0)
      if(used>limit)break
      included.add(row.n)
    }
    return [id,included]
  }))
}

// Diagnostic only. Finding a record is not the same as answering a question.
// Do not require the union of redundant citations made by different judges.
export function located(votes:Verdict[],candidates:Map<string,Set<number>>) {
  check(candidates.size===votes.length&&new Set(votes.map(v=>v.id)).size===votes.length,'Unpaired searches')
  return Object.fromEntries(votes.map(v=>{
    const ids=candidates.get(v.id)
    check(ids,'Missing search result')
    const found=v.status==='H'&&v.votes.some(ballot=>ballot.status==='H'&&ballot.cited.length&&
      ballot.cited.every(n=>ids.has(Number(n))))
    return [v.id,found?'H':'M']
  }))
}
