// Offline paired storage replay. The frozen replies must match every prompt.
// No live model, working library, external service or product-specific code.
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {readProject} from '../../../src/source.ts'
import {build,loadBuild} from '../../../src/build.ts'
import type {Generate} from '../../../src/production/author.ts'
import {author} from '../versions/author-v1.ts'
import {inlineReading} from '../../../src/production/reading.ts'
import {projectDocument as v1} from '../versions/delivery-v1.ts'
import {projectDocument as v2} from '../versions/delivery-v2.ts'
import {projectDocument,projectionRelease} from '../versions/delivery-v2.1.ts'
import {nativePaper,compareStorage} from '../lib/storage.ts'
import {auditStorage,inspectPlacement} from '../lib/storage-audit.ts'
import {measureMcp,type Query} from '../lib/delivery.ts'
import {paper,assessDelivery,readerPaper} from '../lib/delivery-panel.ts'
import {check,sha,json} from '../lib/core.ts'
import {policy} from '../lib/runner.ts'
import type {Reference} from '../lib/types.ts'
import type {Payload} from '../../../shared/knowledge.ts'

interface Tape {
  gold:Reference[]
  queries:Query[]
  seed:string
  rounds:number
  release?:string
  hashes:Record<string,string>
  requests:Record<string,{prompt:string;response:string;text:string}>
}
const [source,recording]=process.argv.slice(2)
check(source&&recording,'Usage: replay-storage.ts <project.json> <recording.json>')
const file=resolve(source),tape=json<Tape>(resolve(recording))
const expect=(key:string,x:unknown)=>check(sha(x)===tape.hashes[key],key+' changed')
const used=new Set<string>()
async function reply(key:string,message:string){
  const receipt=tape.requests[key]
  check(!used.has(key)&&receipt?.prompt===sha(policy+'\n'+message)&&receipt.response===sha(receipt.text),
    'Prompt or reply mismatch '+key)
  used.add(key)
  return receipt.text
}

const mapper=(folder:string):Generate=>({name,phase,prompt})=>{
  check(phase==='map','Unexpected upstream task')
  return reply(folder+'/'+name,prompt)
}
const project=readProject(file),reading=inlineReading(project)
expect('packet',reading.context)
const doc=await author(reading,({name,prompt})=>reply('author/'+name,prompt),tape.rounds)
expect('document',doc)
const final=doc.revisions.at(-1)!
const left=await v1(project,reading,final,mapper('v1'))
check(!tape.release||tape.release===projectionRelease,'Unsupported projection recording')
const projector=tape.release?projectDocument:v2
const right=await projector(project,reading,final,mapper('mapping'))
expect('previous-report',left.report)
expect('report',right.report)
const dir=mkdtempSync(join(tmpdir(),'storage-replay-'))
try{
  async function persist(key:string,candidates:Payload|null){
    check(candidates,'No submission '+key)
    const result=await build(file,dir,{candidates,previewOnly:true})
    const b=loadBuild(dir,result.build_id,{project,checkPages:true})
    expect(key+'-knowledge',b.knowledge)
    expect(key+'-statements',b.evidence.product?.statements)
    return b
  }
  const old=await persist('old',left.candidates),next=await persist('new',right.candidates)
  const audit=auditStorage(project,reading,final,right.report,next)
  expect('audit',audit)
  const papers={
    raw:paper(final.lines),
    old:paper(old.evidence.product!.statements!.map(s=>s.body)),before:nativePaper(old.knowledge),
    stored:paper(next.evidence.product!.statements!.map(s=>s.body)),native:nativePaper(next.knowledge)
  }
  expect('gold',tape.gold)
  async function judge(stage:keyof typeof papers){
    expect('cards-'+stage,papers[stage])
    const decisions=await assessDelivery(tape.gold,papers[stage],tape.seed,(job,prompt)=>reply('score-'+stage+'/'+job,prompt))
    expect('score-'+stage,decisions)
    return decisions
  }
  const raw=await judge('raw'),stored=await judge('stored'),native=await judge('native')
  const main=compareStorage(raw,await judge('old'),stored),fields=compareStorage(raw,await judge('before'),native)
  const placement=inspectPlacement(raw,stored,native,next)
  expect('comparison',{main,fields,placement})
  expect('queries',tape.queries)
  const result=await measureMcp(dir,next.knowledge.build_id,tape.queries,({ordered})=>ordered)
  expect('answers',readerPaper(result.answers))
  check(used.size===Object.keys(tape.requests).length,'Unused receipts')
  console.log(JSON.stringify({snapshot:reading.snapshot,build:next.knowledge.build_id,
    receipts:used.size,questions:result.answers.length,main:main.total,fields:fields.total,placement},null,2))
}finally{rmSync(dir,{recursive:true,force:true})}
