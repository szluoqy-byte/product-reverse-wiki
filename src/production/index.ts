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

export const withProjector=(projector:Projector,write:typeof author=author):ProductionEngine=>async function*({project,reading,generate,rounds,trace}){
  if(project.snapshot.snapshot_id!==reading.snapshot)throw Error('分析输入与项目快照不符')
  const document=await write(reading,generate,rounds)
  trace?.('document',document)
  let prior:Payload|undefined
  for(const revision of document.revisions){
    const {round,edits}=revision
    if(round&&prior&&!edits){
      yield {round,edits,candidates:prior}
      break
    }
    const {candidates,report}=await projector(project,reading,revision,generate)
    const rejected=!candidates&&revision===document.revisions.at(-1)
    trace?.('mapping-'+round,report,rejected?'rejected':undefined)
    if(!candidates){
      if(!rejected)continue
      throw Error('未得到可入库的能力。请确认 read_source 已读取引证范围，核查正文定位和转换回执。'+
        (report.issues[0]?.reason??report.rejected[0]?.reason??''))
    }
    prior=candidates
    yield {round,edits,candidates}
  }
}

export const produce=withProjector(projectDocument)
