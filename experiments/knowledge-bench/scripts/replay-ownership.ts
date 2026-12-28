// Offline. The short path reconstructs all ballots from anonymized receipts.
// The full path also checks both physical projections and reads the new one
// through the unchanged MCP server. Never switches the active product.
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {exportOwnership} from '../lib/ownership-export.ts'
import {root,home,check,sha,sums,text,json} from '../lib/core.ts'
import {policy} from '../lib/runner.ts'
import {pinnedItems} from '../lib/round.ts'
import type {Anchor,Edition} from '../lib/anchor.ts'
import type {Budget,Limits} from '../lib/types.ts'
import {replay,validateInputs,type Tape,type Protocol,type Source,type Detail} from '../lib/atomic-audit.ts'
import {rules,type Item} from '../lib/atomic-panel.ts'
import {sourceChecks} from '../lib/atomic-source.ts'
import {comparisonGroups,compareAuthors,type Materials} from '../lib/author-comparison.ts'
import {verifyCost,type Meters} from '../lib/author-cost.ts'
import {ownershipPaper,spec} from '../lib/ownership-panel.ts'
import {withDelivery,replayDelivery,replayAssignments,ownershipCost,type Correction,type OwnerPapers,type Baseline,type Delivery,type Recording} from '../lib/ownership-comparison.ts'
import {paper,readerPaper} from '../lib/delivery-panel.ts'
import {measureMcp} from '../lib/delivery.ts'
import {auditStorage} from '../lib/storage-audit.ts'
import {readProject} from '../../../src/source.ts'
import {build,loadBuild} from '../../../src/build.ts'
import {boundaryReport} from '../../../src/boundary.ts'
import {author,type Generation} from '../../../src/production/author.ts'
import {inlineReading} from '../../../src/production/reading.ts'
import {verifyArchive} from '../versions/verify-delivery.ts'
import {projectDocument as v21} from '../versions/delivery-v2.1.ts'
import {projectDocument as v23} from '../versions/delivery-v2.3.ts'
import {projectDocument as v24} from '../../../src/production/projection.ts'
import {engineVersion} from '../../../src/production/index.ts'
import {archivedSearch} from '../versions/verify-search.ts'
import {jointSearch} from '../versions/joint-v2.ts'

type Hashes=Record<string,string>
type Fixed={terms:string;anchor:string;service:Hashes;budget:Limits}
type Runtime=Pick<Protocol,'snapshot'|'model'|'effort'|'cli'|'policy'>&{production:Hashes;packet:string}
interface Registration {
  lock:Runtime&{engineVersion:string;correction?:Correction;previous:string;document:string;fixed:Fixed;review:Hashes;budget:Limits;reused:string[]}
  owners:{protocol:string;old:string;eligible:number[];logic:string;rubric:unknown}
}
interface Run {
  id:string;engine:string;protocol:string;document:string;storage:{attached:number;statements:number};knowledge:string;statements:string
  counts:unknown;boundary:unknown;report:string;candidates:string;cost:unknown
  tape:string;scores:string;metrics:string;papers:string;volume:{calls:number;cards:number;characters:number;bytes:number}
}
const args=process.argv.slice(2),full=args.includes('--full')
const lineage=args[0]==='mall-lineage'
const edition=lineage?'mall-11':'mall-10'
const here=join(root,'runs',edition),local=join(home,'out/comparison',edition)
const previous=lineage?v23:v21,projectDocument=lineage?v24:v23
const read=<T>(key:string)=>json<T>(join(here,key+'.json'))
const old=<T>(key:string)=>read<T>('../mall-09/'+key)
const original=<T>(key:string)=>read<T>('../mall-08-atomic/'+key)
const p=original<Protocol>('protocol'),items=original<Item[]>('rubric'),base=original<Tape>('recording')
const first=original<{protocol:string;tape:string;grades:string;inputs:string}>('run')
const sources=original<Record<string,Source>>('sources')
const {lock,owners}=read<Registration>('protocol'),initial=old<Run>('run')
const prior=lineage?read<Run&{cards:string;assignments:string}>('../mall-10/run'):initial
const inherited=lineage?read<Registration>('../mall-10/protocol'):undefined
const oldProtocol=old<{lock:Runtime&{budget:Budget;fixed:Hashes};fixed:Fixed}>('protocol')
const run=read<Run&{cards:string;assignments:string}>('run')
const seed=old<Baseline>('recording'),next=read<Recording>('recording')
const last=lineage?read<Recording>('../mall-10/recording'):undefined
const prev=last?withDelivery(seed,last):seed
const anchor=read<Anchor>('../mall-06/anchor'),a=read<Edition>('../mall-07/edition'),b=read<Edition>('../mall-08/edition')
const file=join(here,'../mall-03/project.json'),{queries}=pinnedItems(anchor,join(here,'../mall-03/items.json'))
const fromLocal=<T>(key:string)=>full?json<T>(join(local,key+'.json')):undefined
const seedPapers=fromLocal<Materials>('../mall-09/papers'),papers=fromLocal<Delivery>('papers')
const lastPapers=lineage?fromLocal<Delivery>('../mall-10/papers'):undefined
const originalPapers=seedPapers&&lastPapers?{raw:seedPapers.raw,...lastPapers}:seedPapers
const cards=fromLocal<OwnerPapers>('ownership-papers'),detail=fromLocal<Detail>('../mall-08/detail')
const unchanged=(folder:string,h:Hashes)=>sha(h)===sha(sums(folder,Object.keys(h)))
check(sha(p)===first.protocol&&sha(base)===first.tape&&sha(rules)===sha(p.rules),'panel drift')
check(sha(oldProtocol)===initial.protocol&&sha(seed)===initial.tape&&sha(prior)===lock.previous,'previous edition changed')
if(inherited){
  check(sha(initial)===inherited.lock.previous&&sha(inherited)===prior.protocol&&sha(last)===prior.tape&&
    inherited.lock.document===lock.document&&sha(inherited.owners.eligible)===sha(owners.eligible)&&
    sha(inherited.lock.fixed)===sha(lock.fixed)&&sha(inherited.lock.review)===sha(lock.review),'inconsistent projection baseline')
}
check(Boolean(lock.correction)!==lineage,'unexpected registration type')
check(sha({lock,owners})===run.protocol&&sha(lock)===owners.protocol&&sha(next)===run.tape,'recording drift')
check(sha(lock.fixed)===sha(oldProtocol.fixed)&&sha(lock.budget)===sha(lock.fixed.budget)&&
  sha(lock.review)===sha(oldProtocol.lock.fixed)&&unchanged(root,lock.review),'changed delivery or review')
check((lock.correction??inherited?.lock.correction)?.ownerSpec===sha(spec)&&owners.logic===sha(text(join(root,'lib/ownership-panel.ts')))&&sha(spec)===sha(owners.rubric),'assignment rubric changed')
check(sha(queries)===lock.fixed.terms&&sha(anchor)===lock.fixed.anchor&&lock.packet===anchor.protocol.packet&&
  lock.snapshot===p.snapshot&&lock.document===prior.document&&run.document===prior.document&&run.engine===lock.engineVersion,'changed inputs')
for(const k of ['model','effort','cli','policy'] as const)check(lock[k]===p[k]&&oldProtocol.lock[k]===p[k],'changed '+k)
for(const [key,value] of Object.entries(inherited?.lock.production??oldProtocol.lock.production)){
  if(key==='src/production/projection.ts'||lineage&&/^src\/production\/(facets|placement)\.ts$/.test(key))continue
  check(value===lock.production[key],'non-projection change '+key)
}
validateInputs(items,sources,p,anchor,a,b,base,detail)
const reference=await replay(items,p,base,detail)
check(sha(reference.scores)===first.grades,'reference drift')
check(sha(verifyCost(anchor,b,oldProtocol.lock.budget,lock.budget,seed.meters,seed.requests))===sha(initial.cost),'prior cost drift')
const {before,after}=await replayDelivery(items,p,prev,next,originalPapers,papers)
check(sha(before)===prior.scores&&sha(after)===run.scores,'different votes')
const cost=ownershipCost(p,lock.budget,prev,next,lock.reused,lock.correction)
async function previousDecisions(){
  if(!last||!inherited)return
  check(sha(ownershipCost(p,lock.budget,seed,last,inherited.lock.reused,inherited.lock.correction))===sha(prior.cost),'previous mapping cost drift')
  const oldCards=fromLocal<OwnerPapers>('../mall-10/ownership-papers')
  if(oldCards)check(sha(oldCards)===(prior as typeof run).cards&&sha(oldCards.after)===owners.old,'previous owner cards drift')
  const history=await replayAssignments(p,owners.eligible,last.owners,last.audit,oldCards)
  check(sha(history)===(prior as typeof run).assignments,'previous votes changed')
  return {rows:last.owners.rows.after,grades:history.grades}
}
const assignments=await replayAssignments(p,owners.eligible,next.owners,next.audit,cards,await previousDecisions())
for(const [set,version] of [[assignments.before,prior],[assignments.after,run]] as const){
  check(set.all.n===version.storage.attached&&set.all.n+set.unattached===version.storage.statements,'denominator drift')
}
check(sha(cost)===sha(run.cost)&&sha(assignments)===run.assignments,'cost or assignment drift')
const xs=comparisonGroups(items,{...reference.scores,...before},base.legacy,after)
const metrics=compareAuthors(xs)
check(sha(metrics)===run.metrics&&sha(read('metrics'))===run.metrics,'different metrics')
if(papers&&seedPapers&&originalPapers&&cards){
  const code=Object.fromEntries(Object.entries(lock.production).filter(([k])=>!k.startsWith('.local/')))
  const live=lineage?code:verifyArchive(code,'2.3')
  const oldCode=Object.fromEntries(Object.entries(inherited?.lock.production??oldProtocol.lock.production).filter(([k])=>!k.startsWith('.local/')))
  check(unchanged(home,live)&&unchanged(home,verifyArchive(oldCode,lineage?'2.3':'2.1'))&&
    unchanged(home,archivedSearch(lock.fixed.service))&&(!lineage||engineVersion===run.engine),'production drift')
  check(sha(seedPapers)===initial.papers&&sha(lastPapers??seedPapers)===prior.papers&&sha(papers)===run.papers&&sha(cards)===run.cards&&
    sha(cards.before)===owners.old&&sha(text(join(local,'../mall-08/detail.json')))===p.old,'different papers')
  check(sha(sourceChecks(file,lock.packet,items,sources))===first.inputs,'source drift')
  function reader(path:string,maps:Meters,raw?:Meters){
    const replies=json<Record<string,string>>(join(local,path)),seen=new Set<string>()
    async function generate(job:Generation){
      const isMap=job.phase==='map',id=(isMap?'mapping/':'raw/')+job.name
      const meter=(isMap?maps:raw)?.[job.name],reply=replies[id]
      check(!seen.has(id)&&meter&&meter.target===job.target&&meter.prompt===sha(policy+'\n'+job.prompt)&&
        typeof reply==='string'&&sha(reply)===meter.response,'unexpected call '+id)
      seen.add(id)
      return reply
    }
    const done=()=>check(seen.size===Object.keys(replies).length&&
      seen.size===Object.keys(maps).length+Object.keys(raw??{}).length,'unused calls')
    return {generate,done}
  }
  const raw=reader('../mall-09/production.json',seed.meters.mapping,seed.meters.raw)
  const one=last?reader('../mall-10/production.json',last.mapping):raw
  const two=reader('production.json',next.mapping)
  const project=readProject(file),reading=inlineReading(project)
  check(sha(reading.context)===lock.packet&&reading.snapshot===lock.snapshot,'different source packet')
  const doc=await author(reading,raw.generate,1),revision=doc.revisions.at(-1)!
  check(sha(doc)===run.document&&sha(paper(revision.lines))===sha(originalPapers.raw),'different author')
  if(last){
    const seedResult=await v21(project,reading,revision,raw.generate)
    raw.done()
    check(sha(seedResult.report)===initial.report&&sha(seedResult.candidates)===initial.candidates,'original run drift')
  }
  const tmp=mkdtempSync(join(tmpdir(),'ownership-replay-'))
  try{
    for(const [projector,recorder,version,grading,stored] of [
      [previous,one,prior,cards.before,originalPapers.stored],[projectDocument,two,run,cards.after,papers.stored]
    ] as const){
      const {report,candidates}=await projector(project,reading,revision,recorder.generate)
      recorder.done()
      check(candidates&&sha(candidates)===version.candidates&&sha(report)===version.report,'different projection')
      const eligible=report.cited.filter(n=>!report.unavailable.includes(n)&&!report.blocked.includes(n))
      check(sha(eligible)===sha(owners.eligible),'different eligible set')
      const buildId=(await build(file,tmp,{candidates,previewOnly:true})).build_id
      check(buildId===version.id,'different publication')
      const data=loadBuild(tmp,buildId,{project,checkPages:true})
      const {inspected,...storage}=auditStorage(project,reading,revision,report,data)
      const notes=data.evidence.product!.statements!,boundary=boundaryReport(data.knowledge,data.evidence)
      check(sha(data.manifest.counts)===sha(version.counts)&&sha(version.boundary)===sha({status:boundary.status,
        issues:boundary.issues.length,review:boundary.review.length}),'record counts or boundary drift')
      check(sha(data.knowledge)===version.knowledge&&sha(notes)===version.statements&&sha(storage)===sha(version.storage),'different records')
      check(sha(paper(notes.map(x=>x.body)))===sha(stored)&&sha(ownershipPaper(data,inspected,revision.lines))===sha(grading),'different grading inputs')
    }
    const actual=await measureMcp(tmp,run.id,queries,jointSearch)
    check(actual.volume.reduce((s,x)=>s+x.characters,0)===run.volume.characters&&
      actual.volume.reduce((s,x)=>s+x.bytes,0)===run.volume.bytes,'reader volume drift')
    check(sha(readerPaper(actual.answers))===sha(papers.current)&&actual.answers.every(x=>x.calls.length<=13)&&
      actual.answers.reduce((s,x)=>s+x.calls.length,0)===run.volume.calls&&JSON.stringify(papers.current).length===run.volume.cards,
      'MCP output drift')
  }finally{rmSync(tmp,{recursive:true,force:true})}
}
const output=args.find(s=>s.startsWith('--export='))?.slice(9)
if(output)exportOwnership(resolve(output),xs,sources,cost,assignments,next.owners,detail,originalPapers,papers,cards,lineage)
if(args.includes('--json'))console.log(JSON.stringify({metrics,cost,assignments}))
else{
  const pct=(v:number|null)=>v==null?'—':(100*v).toFixed(2)+'%'
  console.log('复算通过',items.length,'题',assignments.unique,'组唯一归属',full?'已核对原文、两版入库和新版 MCP':'仅用封存回执、行号和长度复算')
  console.table([assignments.before,assignments.after].map((v,i)=>({版本:i?'新版':'上版',挂载:v.all.n,
    归属准确:pct(v.all.accuracy),直接原文:pct(v.direct.accuracy),原句全对:pct(v.sources.rate),未挂载原句:v.sources.M})))
  console.table([...metrics.axes,{axis:'合计',total:metrics.total,depth:metrics.depth}].map(({axis,total,depth})=>({
    维度:axis,上版MCP:pct(total.stages.priorMcp.macro),新版MCP:pct(total.stages.current.macro),
    新版深度:pct(depth.stages.current.macro),事实保留:pct(total.pairs['stored-current'].atoms.retained),
    整题保留:pct(total.pairs['stored-current'].questions.retained)})))
  console.table(cost)
}
