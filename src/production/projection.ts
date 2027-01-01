import type {Project} from '../../shared/knowledge.ts'
import type {ConversionStep} from '../../shared/domain.ts'
import type {DocumentRevision,Generate,Reading} from './author.ts'
import {collectAnnotations,projectionVersion} from './mapping.ts'
import {linkAnnotations} from './linker.ts'
import {prepareFields} from './facets.ts'
import {normalizeProperties} from './properties.ts'
import {closeGeneration,rebindLive} from './lineage.ts'
import {addresses} from './addresses.ts'
import {linkHandoffs} from './handoffs.ts'
import {ownershipCheck} from './ownership.ts'

export const projectionRelease=projectionVersion+'.4'

// A pure projection of the sealed document. Nothing here can request more
// source, change a revision, read a benchmark or use the retrieval layer.
export async function projectDocument(project:Project,reading:Reading,revision:DocumentRevision,generate:Generate){
  if(reading.snapshot!==project.snapshot.snapshot_id)throw Error('正文与目标快照不符')
  const step=(step:ConversionStep)=>generate.observe?.({type:'step',step})
  step('extract')
  const {proposals,...input}=await collectAnnotations(reading,revision,generate)
  const keys=reading.binding?addresses(revision):undefined
  const first=linkAnnotations(project,revision.lines,proposals)
  const eligible=input.cited.filter(n=>!input.unavailable.includes(n)&&!input.blocked.includes(n)&&!input.skipped?.includes(n))
  const verify=ownershipCheck(project,revision,generate)
  step('ownership')
  const screened=await verify('initial',proposals,first)
  const expected=reading.binding?new Set(proposals.filter(p=>p.cells[0]==='A'||p.cells[0]==='B').map(p=>p.origins[0])):undefined
  step('bind')
  const {output:bound,current,attempts,alignment,lineage,diagnostics}=await rebindLive(project,revision,eligible,screened.rows,screened.output,generate,keys,expected)
  step('properties')
  const {output:normalized,rows,properties}=await normalizeProperties(project,revision,current,bound,generate)
  step('verify')
  const checked=await verify('repaired',rows,normalized)
  const ownership={initial:screened.audit,repaired:checked.audit}
  const final=closeGeneration(project,revision,checked.rows,checked.output)
  if(keys)step('journeys')
  async function handoffs(host:Generate){
    const links=keys?await linkHandoffs(project,revision,eligible,keys,final.current,final.output,host,reading.focusJourneys,reading.passages,reading.repairJourneys):undefined
    step('fields')
    return links
  }
  const prepare=(host:Generate,state:Pick<typeof final,'current'|'output'>)=>
    prepareFields(project,revision,state.current,state.output,host,reading.passages)
  async function tail(){
    if(keys&&reading.passages&&generate.fork)
      return generate.fork('journeys',handoffs,'fields',host=>prepare(host,final))
    const links=await handoffs(generate)
    return [links,await prepare(generate,links??final)] as const
  }
  const [links,apply]=await tail()
  const {output:{suite,...output},fields}=apply(links?.current??final.current,links?.output??final.output)
  const retained=new Set(output.accepted.flatMap(row=>output.converted[row.n-1].origins))
  const indexed=new Set(output.accepted.filter(r=>r.mode==='indexed').flatMap(row=>output.converted[row.n-1].origins))
  // Keep diagnostics addressable, outside the live symbol table. A held
  // candidate must never be sent to the builder as an unattached statement.
  for(const issue of diagnostics.issues){
    const n=output.converted.push(diagnostics.converted[issue.n-1])
    output.issues.push({...issue,n})
  }
  for(const {origin,prior} of lineage.frozen){
    const original=diagnostics.adjustments.find(a=>a.n===prior&&a.kind==='rule_without_link')
    const current=final.current.findIndex(r=>r.origins[0]===origin&&r.cells[0]==='R'&&r.cells[1]==='-')
    if(original&&current>=0)output.adjustments.push({...original,n:current+1})
  }
  const coverage=reading.inventory?.audit(revision.lines,[...indexed])
  const report={version:projectionRelease,...coverage&&{coverage},...links&&{handoffs:links.audit},lineage:{...lineage,withdrawn:final.retired},ownership,fields,...input,...output,attempts,alignment,properties,
    initial:{input_digest:first.input_digest,proposals:first.converted.length,issues:first.issues,accepted:first.accepted.length},
    unmapped:input.cited.filter(n=>!retained.has(n)),indexed:[...indexed].sort((a,b)=>a-b)}
  return {candidates:suite,report}
}
