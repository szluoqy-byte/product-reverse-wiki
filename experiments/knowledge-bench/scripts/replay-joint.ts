// Recreate both reader sessions against the same publication. Only the
// anonymized MCP packet may request judgments, using the recorded answers.
import {dirname,join,resolve} from 'node:path'
import {loadBuild} from '../../../src/build.ts'
import {discover} from '../../../service/wiki-discovery.ts'
import {jointV1} from '../versions/joint-v1.ts'
import {jointSearch} from '../versions/joint-v2.ts'
import {compareContent} from '../lib/content-audit.ts'
import {check,json,root,sha} from '../lib/core.ts'
import {stage,type Anchor,type Edition} from '../lib/anchor.ts'
import {auditReader,threshold} from '../lib/reader-audit.ts'
import {paper,readerPaper} from '../lib/delivery-panel.ts'
import {measureMcp} from '../lib/delivery.ts'
import {pinnedItems,evaluateRound} from '../lib/round.ts'
import {policy} from '../lib/runner.ts'
import type {Vote} from '../lib/types.ts'

interface Tape {
  anchor:string;parent:string;edition:string;report:string;stored:string;previous:string;current:string
  content?:string
  requests:Record<string,{prompt:string;response:string;text:string}>
}

const [project,product,file]=process.argv.slice(2)
check(project&&product&&file,'Usage: replay-joint.ts <project.json> <product-directory> <recording.json>')
const tape=json<Tape>(resolve(file)),path=dirname(resolve(file))
const read=<T>(name:string)=>json<T>(join(path,name+'.json'))
const anchor=read<Anchor>('anchor'),before=read<Edition>('parent'),now=read<Edition>('edition')
const series=json<{items:string;anchor:{sha:string};editions:{sha:string}[]}>(join(root,'runs/mall-series.json'))
check(sha(anchor)===series.anchor.sha&&sha(anchor)===tape.anchor&&sha(before)===tape.parent&&
  sha(now)===tape.edition&&series.editions.some(x=>x.sha===tape.parent),'Unpinned edition')
check(before.build===now.build&&sha(before.raw)===sha(now.raw)&&sha(before.stored)===sha(now.stored)&&
  before.cost.author===now.cost.author&&before.cost.mapping===now.cost.mapping,'Upstream changed')
const items=join(root,'runs',series.items),out=resolve(product)
const {queries}=pinnedItems(anchor,items)
const {knowledge,evidence}=loadBuild(out,now.build,{checkPages:true})
const notes=evidence.product!.statements!
const detail=read<{questions:{scored:{stored:Vote & {votes:Vote[]}}}[]}>('detail')
const stored=detail.questions.map(q=>q.scored.stored)
check(sha(stage(paper(notes.map(s=>s.body)),stored))===sha(now.stored)&&sha(stored)===tape.stored,'Stored votes changed')
// Older recordings compare pure text ranking against joint discovery.
// Content recordings keep the joint ranker and change only the previews.
const contentOnly=tape.content!==undefined
const previous=await measureMcp(out,before.build,queries,contentOnly?jointV1:discover)
check(sha(readerPaper(previous.answers))===before.mcp.paper,'Previous reader changed')
const prior=auditReader(knowledge,notes,stored,previous)
check(sha(prior)===tape.previous&&prior.stats.cards===before.cost.characters&&prior.stats.calls===before.cost.calls,'Prior audit mismatch')
const used=new Set<string>()
const results=await evaluateRound(anchor,before,{...anchor.protocol,...now.cost,id:now.id,file:resolve(project),
  items,out,build:now.build},async(phase,job,prompt)=>{
    const r=tape.requests[job]
    check(phase==='mcp'&&!used.has(job)&&r?.prompt===sha(policy+'\n'+prompt)&&r.response===sha(r.text),'Invalid receipt '+job)
    used.add(job)
    return r.text
  },contentOnly?jointSearch:jointV1)
check(used.size===Object.keys(tape.requests).length&&sha(results.edition)===tape.edition&&
  sha(results.report)===tape.report,'Scorecard mismatch')
const current=auditReader(knowledge,notes,stored,results.measured,contentOnly?evidence.evidence:undefined)
check(sha(current)===tape.current&&current.stats.cards<=prior.stats.cards&&
  current.stats.characters<=prior.stats.characters,'Audit or volume mismatch')
const content=contentOnly?compareContent(knowledge,notes,stored,previous,results.measured):undefined
if(content){
  const m=read<{recording:string;content:unknown;previous:unknown;current:unknown;report:unknown}>('metrics')
  check(sha(content)===tape.content&&sha(m.content)===tape.content&&sha(tape)===m.recording&&
    sha(m.previous)===sha(prior.stats)&&sha(m.current)===sha(current.stats)&&sha(m.report)===tape.report,
    'Different content audit or metrics')
}
console.log(JSON.stringify({snapshot:previous.snapshot,build:now.build,receipts:used.size,
  delta:results.report.delta.mcp.total,common:results.report.common.total,
  target:threshold(now.stored.grades,now.mcp.grades),
  excerpts:content?.delta.total,
  characters:[prior.stats.characters,current.stats.characters]},null,2))
