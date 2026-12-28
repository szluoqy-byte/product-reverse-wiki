// Recompute the calibrated comparison without a provider. With --full, verify
// every prompt and rebuild the final document in a temporary, isolated library.
import {mkdtempSync,rmSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {exportAuthors} from '../lib/author-export.ts'
import {tmpdir} from 'node:os'
import {root,home,check,sha,sums,text,json} from '../lib/core.ts'
import {verifyArchive} from '../versions/verify-delivery.ts'
import {policy} from '../lib/runner.ts'
import type {Budget,Limits} from '../lib/types.ts'
import {pinnedItems} from '../lib/round.ts'
import type {Anchor,Edition} from '../lib/anchor.ts'
import {replay,validateInputs,type Tape,type Protocol,type Source,type Detail} from '../lib/atomic-audit.ts'
import {rules,type Item} from '../lib/atomic-panel.ts'
import {sourceChecks} from '../lib/atomic-source.ts'
import {comparisonGroups,compareAuthors,verifyReviews,compared,titles,type Locations,type Materials,type ReceiptMap} from '../lib/author-comparison.ts'
import {verifyCost,type Calls} from '../lib/author-cost.ts'
import {paper,readerPaper} from '../lib/delivery-panel.ts'
import {measureMcp} from '../lib/delivery.ts'
import {auditStorage} from '../lib/storage-audit.ts'
import {readProject} from '../../../src/source.ts'
import {build,loadBuild} from '../../../src/build.ts'
import {boundaryReport} from '../../../src/boundary.ts'
import {author,type Generation} from '../../../src/production/author.ts'
import {inlineReading} from '../../../src/production/reading.ts'
import {projectDocument} from '../versions/delivery-v2.1.ts'
import {archivedSearch} from '../versions/verify-search.ts'
import {jointSearch} from '../versions/joint-v2.ts'

interface Recording {lines:Locations; requests:ReceiptMap; meters:Calls}
interface Lock extends Pick<Protocol,'snapshot'|'model'|'effort'|'cli'|'policy'> {
  engineVersion:string; packet:string; production:Record<string,string>;fixed:Record<string,string>;budget:Budget
}
interface Registration {
  lock:Lock
  fixed:{protocol:string;anchor:string;terms:string;service:Record<string,string>;budget:Limits}
}

const args=process.argv.slice(2),full=args.includes('--full')
const runs=join(root,'runs'),dir=join(runs,'mall-09'),local=join(home,'out/comparison/mall-09')
const read=<T>(key:string)=>json<T>(join(dir,key+'.json'))
const baseline=<T>(key:string)=>read<T>('../mall-08-atomic/'+key)
const {lock,fixed}=read<Registration>('protocol')
const run=read<{id:string;engine:string;protocol:string;document:string;storage:unknown;knowledge:string;statements:string;
  counts:unknown;boundary:unknown;lines:number;edits:number;report:string;candidates:string;cost:unknown;
  tape:string;scores:string;metrics:string;papers:string;volume:{calls:number;cards:number;characters:number;bytes:number}}>('run')
const original=baseline<Protocol>('protocol'),items=baseline<Item[]>('rubric')
const frozen=baseline<Tape>('recording'),next=read<Recording>('recording')
const prior=baseline<{grades:string;inputs:string;protocol:string;tape:string}>('run')
const anchor=read<Anchor>('../mall-06/anchor'),a=read<Edition>('../mall-07/edition'),b=read<Edition>('../mall-08/edition')
const file=join(runs,'mall-03/project.json'),sources=baseline<Record<string,Source>>('sources')
const {queries}=pinnedItems(anchor,join(runs,'mall-03/items.json'))
const material=full?json<Materials>(join(local,'papers.json')):undefined
const detailFile=join(local,'../mall-08/detail.json')
const detail=full?json<Detail>(detailFile):undefined
const frozenFiles=(folder:string,files:Record<string,string>)=>sha(files)===sha(sums(folder,Object.keys(files)))
check(sha({lock,fixed})===run.protocol&&fixed.protocol===sha(lock)&&run.tape===sha(next),'recording drift')
check(sha(original)===prior.protocol&&sha(frozen)===prior.tape&&sha(rules)===sha(original.rules),'original panel drift')
check(fixed.terms===sha(queries)&&sha(anchor)===fixed.anchor&&lock.packet===anchor.protocol.packet&&
  lock.snapshot===original.snapshot&&lock.engineVersion===run.engine,'different source or terms')
check(original.logic===sha(text(join(root,'lib/atomic-panel.ts')))&&frozenFiles(root,lock.fixed),'changed evaluation')
for(const field of ['model','effort','cli','policy'] as const)check(original[field]===lock[field],'changed '+field)
if(full){
  check(sha(material)===run.papers&&sha(text(detailFile))===original.old,'wrong anonymized documents')
  check(frozenFiles(home,archivedSearch(fixed.service)),'retrieval code drift')
  // The host only generated receipts. It is deliberately outside offline replay.
  const code=Object.fromEntries(Object.entries(lock.production).filter(([k])=>!k.startsWith('.local/')))
  check(frozenFiles(home,verifyArchive(code,'2.1')),'production code drift')
  const checked=sourceChecks(file,lock.packet,items,sources)
  check(sha(checked)===prior.inputs,'reference source drift')
}
validateInputs(items,sources,original,anchor,a,b,frozen,detail)
const old=await replay(items,original,frozen,detail)
check(sha(old.scores)===prior.grades,'old scores drift')
const scores=await verifyReviews(items,original,next.lines,next.requests,material)
const cost=verifyCost(anchor,b,lock.budget,fixed.budget,next.meters,next.requests)
check(sha(scores)===run.scores&&sha(cost)===sha(run.cost),'score or cost drift')
const xs=comparisonGroups(items,old.scores,frozen.legacy,scores)
const metrics=compareAuthors(xs)
check(run.metrics===sha(metrics)&&run.metrics===sha(read('metrics')),'different scores')
if(material){
  const replies=json<Record<string,string>>(join(local,'production.json')),seen=new Set<string>()
  async function generate(request:Generation){
    const k=request.phase==='map'?'mapping':'raw',id=k+'/'+request.name
    const meter=next.meters[k][request.name],body=replies[id]
    check(!seen.has(id)&&meter&&meter.target===request.target&&meter.prompt===sha(policy+'\n'+request.prompt)&&
      typeof body==='string'&&sha(body)===meter.response,'unexpected production call '+id)
    seen.add(id)
    return body
  }
  const project=readProject(file),reading=inlineReading(project)
  check(sha(reading.context)===lock.packet&&reading.snapshot===lock.snapshot,'source drift')
  const doc=await author(reading,generate,1),revision=doc.revisions.at(-1)!
  check(sha(doc)===run.document&&revision.lines.length===run.lines&&revision.edits===run.edits&&
    sha(paper(revision.lines))===sha(material.raw),'author drift')
  const {report,candidates}=await projectDocument(project,reading,revision,generate)
  check(candidates&&sha(candidates)===run.candidates&&sha(report)===run.report,'projection drift')
  check(seen.size===Object.keys(replies).length&&seen.size===cost.mapping.calls+cost.raw.calls,'orphan request')
  const tmp=mkdtempSync(join(tmpdir(),'author-replay-'))
  try{
    const result=await build(file,tmp,{candidates,previewOnly:true})
    check(result.build_id===run.id,'different publication')
    const data=loadBuild(tmp,run.id,{project,checkPages:true})
    const {inspected:_,...audit}=auditStorage(project,reading,revision,report,data)
    const notes=data.evidence.product!.statements!
    const boundary=boundaryReport(data.knowledge,data.evidence)
    check(sha(data.manifest.counts)===sha(run.counts)&&sha(run.boundary)===sha({status:boundary.status,
      issues:boundary.issues.length,review:boundary.review.length}),'record counts or boundary checks drifted')
    check(sha(data.knowledge)===run.knowledge&&sha(notes)===run.statements&&sha(audit)===sha(run.storage),'different records')
    check(sha(paper(notes.map(s=>s.body)))===sha(material.stored),'different stored text')
    const actual=await measureMcp(tmp,run.id,queries,jointSearch)
    check(actual.volume.reduce((sum,row)=>sum+row.characters,0)===run.volume.characters&&
      actual.volume.reduce((sum,row)=>sum+row.bytes,0)===run.volume.bytes,'MCP volume drift')
    check(sha(readerPaper(actual.answers))===sha(material.current)&&actual.answers.every(x=>x.calls.length<=13)&&
      actual.answers.reduce((n,x)=>n+x.calls.length,0)===run.volume.calls&&JSON.stringify(material.current).length===run.volume.cards,
      'MCP output drift')
  }finally{rmSync(tmp,{recursive:true,force:true})}
}
const output=args.find(t=>t.startsWith('--export='))?.slice(9)
if(output)exportAuthors(resolve(output),xs,cost,sources,detail,material)
if(args.includes('--json'))console.log(JSON.stringify({metrics,cost}))
else{
  console.log('复算通过',items.length,'题',cost.assessment.calls,'份新增评审回执',full?'已重建原稿、入库和 MCP，已核对提示及源码':'仅用封存的回执与行号复算')
  const pct=(s:number|null)=>s===null?'—':(100*s).toFixed(1)+'%'
  console.table(compared.map((k,i)=>({材料:titles[i],八维:pct(metrics.total.stages[k].macro),
    广度:pct(metrics.breadth.stages[k].macro),深度:pct(metrics.depth.stages[k].macro),
    产品行为:pct(metrics.product.total.stages[k].macro),整题:metrics.total.stages[k].full})))
  console.table(Object.entries(cost).filter(([k])=>k!=='byStage').map(([k,v])=>({阶段:k,...v})))
}
