import type {Project} from '../../../shared/knowledge.ts'
import type {DocumentRevision,Generate,Reading} from '../../../src/production/author.ts'
import {collectAnnotations,projectionVersion} from '../../../src/production/mapping.ts'
import {linkAnnotations} from '../../../src/production/linker.ts'
import {exposeFields} from './facets-v2.3.ts'
import {normalizeProperties} from '../../../src/production/properties.ts'
import {rebind} from '../../../src/production/rebind.ts'
import {ownershipCheck} from '../../../src/production/ownership.ts'

export const projectionRelease=projectionVersion+'.3'

// A pure projection of the sealed document. Nothing here can request more
// source, change a revision, read a benchmark or use the retrieval layer.
export async function projectDocument(project:Project,reading:Reading,revision:DocumentRevision,generate:Generate){
  if(reading.snapshot!==project.snapshot.snapshot_id)throw Error('正文与目标快照不符')
  const {proposals,...input}=await collectAnnotations(reading,revision,generate)
  const first=linkAnnotations(project,revision.lines,proposals)
  const eligible=input.cited.filter(n=>!input.unavailable.includes(n)&&!input.blocked.includes(n))
  const verify=ownershipCheck(project,revision,generate)
  const screened=await verify('initial',proposals,first)
  const {output:bound,current,attempts,alignment}=await rebind(project,revision,eligible,screened.rows,screened.output,generate)
  const {output:normalized,rows,properties}=await normalizeProperties(project,revision,current,bound,generate)
  const checked=await verify('repaired',rows,normalized)
  const ownership={initial:screened.audit,repaired:checked.audit}
  const {output:{suite,...output},fields}=await exposeFields(project,revision,checked.rows,checked.output,generate)
  const retained=new Set(output.accepted.flatMap(row=>output.converted[row.n-1].origins))
  const indexed=new Set(output.accepted.filter(r=>r.mode==='indexed').flatMap(row=>output.converted[row.n-1].origins))
  const report={version:projectionRelease,ownership,fields,...input,...output,attempts,alignment,properties,
    initial:{input_digest:first.input_digest,proposals:first.converted.length,issues:first.issues,accepted:first.accepted.length},
    unmapped:input.cited.filter(n=>!retained.has(n)),indexed:[...indexed].sort((a,b)=>a-b)}
  return {candidates:suite,report}
}
