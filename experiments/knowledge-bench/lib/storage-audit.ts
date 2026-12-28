import {dimensions,type Bundle,type IndexedFact,type Project} from '../../../shared/knowledge.ts'
import {noteIndex} from '../../../src/notes.ts'
import {refsOf,type DocumentRevision,type Reading} from '../../../src/production/author.ts'
import {businessText} from '../../../src/production/linker.ts'
import type {projectDocument} from '../../../src/production/projection.ts'
import {parseLocation} from '../../../src/production/reading.ts'
import {checkStatements} from '../../../src/statements.ts'
import {check,sha} from './core.ts'

type Report=Pick<Awaited<ReturnType<typeof projectDocument>>['report'],
  'accepted'|'converted'|'verbatim'|'indexed'|'cited'|'unavailable'|'blocked'>
const sorted=(values:string[])=>[...new Set(values)].sort()
const fields:Record<string,(row:IndexedFact)=>string[]>={
  A:r=>r.after?[r.after]:[],B:r=>r.after?[r.after]:[],O:r=>r.attributes??[],
  R:r=>r.effect?[r.effect]:[],F:r=>r.observations?.map(x=>x.what)??[],
  D:r=>r.data_dependencies?.map(x=>x.source)??[],E:r=>r.effects?.map(x=>x.detail)??[],
  L:r=>r.reason?[r.reason]:[],I:r=>r.result?[r.result]:[]
}

// Work backwards from the persisted build. A shared record can have several
// sources. Each individual statement must have exactly its own line ranges.
// This proves physical attribution, not semantic entailment.
export function auditStorage(project:Project,reading:Reading,revision:DocumentRevision,report:Report,bundle:Pick<Bundle,'knowledge'|'evidence'>){
  const {knowledge:k,evidence:e}=bundle
  check(reading.snapshot===k.snapshot_id&&reading.snapshot===project.snapshot.snapshot_id,'Wrong snapshot for audit')
  checkStatements(k,e,project)
  const index=noteIndex(project).files
  const toLocation=(ref:string)=>{
    const loc=parseLocation(ref)
    check(loc&&reading.visible(ref),'Invisible attribution '+ref)
    const {repo,path}=index[Number(loc.key.slice(1))-1]
    return JSON.stringify([repo,path,loc.first,loc.last])
  }
  const locations=new Map(e.evidence.map(x=>[x.id,JSON.stringify([x.repo,x.path,...x.lines])]))
  const records=new Map<string,IndexedFact>(dimensions.flatMap(d=>k[d].map(x=>[x.id,x] as const)))
  const statements=e.product?.statements
  check(statements,'No persisted statements')
  const key=(type:string,text:string,ids:string[],sources:string[])=>sha([type,text,ids,sorted(sources)])
  const persisted=new Map(statements.map((s,i)=>[key(s.type,s.body,s.record_ids,s.evidence_ids.map(id=>locations.get(id)!)),i+1]))
  const linked=new Set<string>(),quoted=new Set<number>()
  const inspected=report.accepted.map(r=>{
    const {origins}=report.converted[r.n-1]
    const expected=sorted(origins.flatMap(line=>refsOf(revision.lines[line-1])))
    check(sha(sorted(r.refs))===sha(expected),'Lost or borrowed reference '+r.n)
    const body=r.text.slice(0,-1-r.refs.join(' ').length)
    const row=persisted.get(key(r.type,body,r.ids,expected.map(toLocation)))
    check(row,'Missing or altered persisted statement '+r.n)
    for(const id of r.ids){
      check(records.has(id),'Missing typed record '+r.n)
      linked.add(id)
    }
    const exact=report.verbatim.includes(r.n)
    if(exact){
      const text=businessText(revision.lines[origins[0]-1])
      check(origins.length===1&&!quoted.has(origins[0])&&body.includes(text),'Lost or duplicated narrative '+r.n)
      quoted.add(origins[0])
      if(r.ids.length)check(r.ids.some(id=>fields[r.type]?.(records.get(id)!).includes(text)),
        'Original not in its designated field '+r.n)
    }
    return {row,origins,exact,indexed:!!r.ids.length}
  })
  check(new Set(inspected.map(x=>x.row)).size===statements.length,'Unexplained persisted statement')
  check(linked.size===records.size,'Unattributed typed record')
  const head=new Set(inspected.filter(x=>x.indexed).flatMap(x=>x.origins))
  check(sha([...head].sort((a,b)=>a-b))===sha(report.indexed),'Incorrect indexed line count')
  const exact=inspected.filter(x=>x.exact&&x.indexed)
  return {snapshot:k.snapshot_id,statements:statements.length,records:records.size,
    attached:statements.filter(x=>x.record_ids.length).length,uniqueRanges:locations.size,
    cited:report.cited.length,unavailable:report.unavailable,blocked:report.blocked,indexed:head.size,
    exact:quoted.size,exactInFields:exact.length,inspected}
}

// Placement is a separate diagnostic. A fact may survive via an explicit
// chain of behaviors even when no journey record appears in the citation.
type Judgment={id:string;status:string;cited:(string|number)[];agreed:boolean}
export function inspectPlacement(raw:Judgment[],stored:Judgment[],native:Judgment[],bundle:Pick<Bundle,'knowledge'>){
  const order=dimensions.flatMap(d=>bundle.knowledge[d].map(()=>d))
  const results=[stored,native].map(v=>new Map(v.map(x=>[x.id,x])))
  const kept=raw.filter(v=>v.status==='H').map(({id})=>{
    const [a,b]=results.map(r=>r.get(id))
    check(a&&b,'Missing judgment '+id)
    const target=dimensions[Number(id[1])-1]
    const citations=b.cited.map(x=>order[Number(x)-1])
    check(target&&citations.every(Boolean),'Unknown citation dimension '+id)
    return {id,stored:a.status==='H',native:b.status==='H',agreed:a.agreed,fieldAgreed:b.agreed,
      direct:b.status==='H'&&citations.includes(target)}
  })
  const count=(predicate:(r:typeof kept[number])=>boolean)=>kept.filter(predicate).length
  return {both:count(r=>r.stored&&r.native),storedOnly:count(r=>r.stored&&!r.native),
    nativeOnly:count(r=>!r.stored&&r.native),neither:count(r=>!r.stored&&!r.native),
    unanimousStored:count(r=>r.stored&&r.agreed),unanimousNative:count(r=>r.native&&r.fieldAgreed),
    direct:dimensions.map((_,i)=>count(r=>r.direct&&Number(r.id[1])===i+1))}
}
