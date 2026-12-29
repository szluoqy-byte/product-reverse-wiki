import type {Payload,Project} from '../../shared/knowledge.ts'
import {author,type Generate,type Reading} from './author.ts'
import {projectDocument,projectionRelease} from './projection.ts'

export const engineVersion='general-author.v2/'+projectionRelease
export type Trace=(artifact:string,value:unknown,status?:'rejected')=>void
export interface ProductionInput {
  project:Project
  reading:Reading
  generate:Generate
  rounds:number
  // Offline hosts may still collect every preview. A comparison job reuses
  // the completed final build and projects only the preceding revisions.
  projection?:'final'|'earlier'
  trace?:Trace
}
export interface Submission {
  round:number
  edits:number
  // The only data passed to the existing product builder. No drafts, private
  // plans, quarantined facts or benchmark questions go to knowledge consumers.
  candidates:Payload
}
export type ProductionEngine=(input:ProductionInput)=>AsyncIterable<Submission>

type Projector=(project:Project,reading:Reading,revision:import('./author.ts').DocumentRevision,generate:Generate)=>
  Promise<{candidates:Payload|null;report:{issues:{reason:string}[];rejected:{reason:string}[]}}>

export const withProjector=(projector:Projector,write:typeof author=author):ProductionEngine=>async function*({project,reading,generate,rounds,trace,projection}){
  if(project.snapshot.snapshot_id!==reading.snapshot)throw Error('分析输入与项目快照不符')
  const document=await write(reading,generate,rounds)
  trace?.('document',document)
  let prior:Payload|undefined
  const effective=document.revisions.filter(r=>!r.round||r.edits)
  const selected=projection==='final'?effective.slice(-1):projection==='earlier'?effective.slice(0,-1):document.revisions
  const documents=selected.filter(r=>!r.round||r.edits).length
  let documentNumber=0
  for(const revision of selected){
    const {round,edits}=revision
    if(round&&prior&&!edits){
      yield {round,edits,candidates:prior}
      break
    }
    generate.observe?.({type:'document',document:++documentNumber,documents})
    const {candidates,report}=await projector(project,reading,revision,generate)
    const rejected=!candidates&&revision===selected.at(-1)
    trace?.('mapping-'+round,report,rejected?'rejected':undefined)
    if(!candidates){
      if(!rejected)continue
      throw Error('未得到可入库的能力。请确认 read_source 已读取引证范围，核查正文定位和转换回执。'+
        (report.issues[0]?.reason??report.rejected[0]?.reason??''))
    }
    prior=candidates
    yield {round,edits,candidates}
  }
  // A terminal OK still produces a review receipt, without mapping a copy.
  const last=document.revisions.at(-1)
  if(projection==='final'&&prior&&last?.round&&!last.edits)
    yield {round:last.round,edits:0,candidates:prior}
}

export const produce=withProjector(projectDocument)
