// Offline replay. No credentials, model execution or user workspace access.
// The three pinned Git checkouts must be available in the supplied manifest.
import {mkdtempSync,rmSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {readProject} from '../../../src/source.ts'
import {inlineReading} from '../../../src/production/reading.ts'
import {withProjector} from '../../../src/production/index.ts'
import {author} from '../versions/author-v1.ts'
import {projectDocument as originalProjection} from '../versions/delivery-v1.ts'
import {runProduction} from '../../../src/production/preview.ts'
import {loadBuild} from '../../../src/build.ts'
import {measureMcp,eightDimensions,type Query} from '../lib/delivery.ts'
import {paper,readerPaper,assessDelivery} from '../lib/delivery-panel.ts'
import {policy} from '../lib/runner.ts'
import {sha,check,json} from '../lib/core.ts'
import type {Reference} from '../lib/types.ts'

interface Tape {
  gold:Reference[]
  queries:Query[]
  seed:string
  hashes:Record<string,string>
  requests:Record<string,{prompt:string;response:string;text:string}>
}
const [file,recording]=process.argv.slice(2)
check(file&&recording,'Usage: replay-delivery.ts <project.json> <recording.json>')
const tape=json<Tape>(resolve(recording))
const used=new Set<string>()
const expect=(name:string,value:unknown)=>check(tape.hashes[name]===sha(value),name+' changed')
async function replay(key:string,message:string){
  const request=tape.requests[key]
  check(!used.has(key)&&request?.prompt===sha(policy+'\n'+message)&&request.response===sha(request.text),
    'Prompt or response mismatch '+key)
  used.add(key)
  return request.text
}
const project=readProject(resolve(file)),reading=inlineReading(project)
expect('packet',reading.context)
const work=mkdtempSync(join(tmpdir(),'delivery-replay-'))
try {
  let lines:string[]=[]
  const result=await runProduction(resolve(file),work,{project,reading,rounds:1,
    generate:({phase,name,prompt})=>replay((phase==='map'?'mapping':'author')+'/'+name,prompt),
    trace:(name,data)=>{
      expect(name,data)
      if(name==='document')lines=(data as {revisions:{lines:string[]}[]}).revisions.at(-1)!.lines
    }},withProjector(originalProjection,author))
  const build=result.previews.at(-1)!
  const {evidence}=loadBuild(work,build,{project,checkPages:true})
  const statements=evidence.product!.statements!
  expect('statements',statements)
  expect('queries',tape.queries)
  const replies=await measureMcp(work,build,tape.queries,({ordered})=>ordered)
  const stages={raw:paper(lines),stored:paper(statements.map(x=>x.body)),retrieved:readerPaper(replies.answers)}
  expect('gold',tape.gold)
  async function assess(stage:keyof typeof stages){
    const input=stages[stage]
    expect('cards-'+stage,input)
    const votes=await assessDelivery(tape.gold,input,tape.seed,(name,prompt)=>replay('score-'+stage+'/'+name,prompt))
    expect('score-'+stage,votes)
    return votes
  }
  const report=eightDimensions(await assess('raw'),await assess('stored'),await assess('retrieved'))
  expect('metrics',report)
  check(used.size===Object.keys(tape.requests).length,'Unused model receipts')
  console.log(JSON.stringify({snapshot:reading.snapshot,build,receipts:used.size,...report.total},null,2))
}finally{rmSync(work,{recursive:true,force:true})}
