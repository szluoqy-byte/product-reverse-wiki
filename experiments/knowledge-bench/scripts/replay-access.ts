// Re-run a paired reader comparison from the frozen preview and review
// receipts. Neither Codex CLI nor the extraction models are invoked.
import {join,resolve,dirname} from 'node:path'
import {loadBuild} from '../../../src/build.ts'
import {discover} from '../../../service/wiki-discovery.ts'
import {home,root,check,json,sha} from '../lib/core.ts'
import {policy} from '../lib/runner.ts'
import {stage,type Anchor,type Edition} from '../lib/anchor.ts'
import {pinnedItems,evaluateRound} from '../lib/round.ts'
import {assessDelivery,readerPaper,paper} from '../lib/delivery-panel.ts'
import {measureMcp} from '../lib/delivery.ts'
import {searchCandidates,located,passageCandidates} from '../lib/access.ts'
import type {Vote} from '../lib/types.ts'

interface Tape {
  parent:string;edition:string;anchor:string;report:string;documents:Record<string,string>
  votes:Record<string,string>;located:Record<string,string>
  requests:Record<string,{prompt:string;response:string;text:string}>
}
const [project,prior,file]=process.argv.slice(2)
check(project&&prior&&file,'Usage: replay-access.ts <project.json> <prior-result-directory> <recording.json>')
const path=dirname(resolve(file))
const tape=json<Tape>(resolve(file))
const read=<T>(name:string)=>json<T>(join(path,name+'.json'))
const anchor=read<Anchor>('anchor'),before=read<Edition>('parent'),now=read<Edition>('edition')
check(sha(anchor)===tape.anchor&&sha(now)===tape.edition&&sha(before)===tape.parent,'Edition changed')
const items=join(root,'runs',json<{items:string}>(join(root,'runs/mall-series.json')).items)
const {gold,queries}=pinnedItems(anchor,items)
const used=new Set<string>()
async function reply(stage:string,job:string,message:string){
  const key='score-'+stage+'/'+job,r=tape.requests[key]
  check(!used.has(key)&&r?.prompt===sha(policy+'\n'+message)&&r.response===sha(r.text),'Bad receipt '+key)
  used.add(key)
  return r.text
}
for(const [key,arm] of Object.entries(anchor.references)){
  const doc=tape.documents[key]
  check(sha(doc)===arm.document,'Comparison document changed '+key)
  const rows=paper(doc.replace(/\n$/,'').split('\n'))
  const votes=await assessDelivery(gold,rows,anchor.protocol.seed,(job,prompt)=>reply('full-'+key,job,prompt))
  const expected=stage(rows,votes)
  check(sha(votes)===tape.votes[key]&&expected.paper===arm.paper&&sha(expected.grades)===sha(arm.grades),'Different votes '+key)
  check(sha(located(votes,passageCandidates(rows,queries)))===tape.located[key],'Different passage hits '+key)
}
const priorDir=resolve(prior),out=join(priorDir,'product')
const detail=json<{questions:{scored:{raw:Vote;stored:Vote & {votes:Vote[]}}}[];cards:{raw:ReturnType<typeof paper>}}>(join(priorDir,'detail.json'))
const statements=loadBuild(out,before.build,{checkPages:true}).evidence.product!.statements!
const rows=paper(statements.map(s=>s.body))
const stored=detail.questions.map(q=>q.scored.stored)
check(sha(stage(rows,stored))===sha(before.stored)&&sha(stored)===tape.votes.stored&&
  sha(stage(detail.cards.raw,detail.questions.map(q=>q.scored.raw)))===sha(before.raw),'Unpaired storage input')
check(sha(located(stored,passageCandidates(rows,queries)))===tape.located.stored,'Stored passage hits changed')
const old=await measureMcp(out,before.build,queries,({ordered})=>ordered)
const cards=readerPaper(old.answers)
check(sha(cards)===before.mcp.paper,'Prior reader changed')
const votes=await assessDelivery(gold,cards,anchor.protocol.seed,(job,prompt)=>reply('previous',job,prompt))
check(sha(votes)===tape.votes.previous&&sha(stage(cards,votes))===sha(before.mcp),'Prior votes changed')
const results=await evaluateRound(anchor,before,{...anchor.protocol,...now.cost,id:now.id,file:resolve(home,project),
  items,out,build:now.build},(phase,job,prompt)=>{
  check(phase==='mcp','Unexpected regrade of unchanged paper')
  return reply('current',job,prompt)
},discover)
check(sha(results.edition)===tape.edition&&sha(results.report)===tape.report,'Different scorecard')
for(const [key,result] of Object.entries({previous:old,current:results.measured})){
  check(sha(located(stored,searchCandidates(statements,result.answers)))===tape.located[key],'Different search hits '+key)
}
check(used.size===Object.keys(tape.requests).length,'Unused receipts')
console.log(JSON.stringify({snapshot:old.snapshot,build:old.build,receipts:used.size,delta:results.report.delta.mcp.total,
  common:results.report.common.total},null,2))
