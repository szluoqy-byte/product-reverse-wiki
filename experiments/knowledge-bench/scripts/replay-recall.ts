// Offline by default. --full rereads exactly the two selectors on one build.
// This entry point never sends the reference questions or the archive to a model.
import {join,resolve} from 'node:path'
import {check,json,home,root,sha,sums,text} from '../lib/core.ts'
import {loadBuild} from '../../../src/build.ts'
import {jointSearch as priorSearch} from '../versions/joint-v2.ts'
import {archivedSearch} from '../versions/verify-search.ts'
import {aggregate} from '../lib/runner.ts'
import {pinnedItems} from '../lib/round.ts'
import {measureMcp} from '../lib/delivery.ts'
import {paper} from '../lib/delivery-panel.ts'
import {validateInputs,replay,type Protocol,type Source,type Tape,type Detail} from '../lib/atomic-audit.ts'
import {rules,type Material,type Item} from '../lib/atomic-panel.ts'
import {compareAuthors,comparisonGroups,type Materials} from '../lib/author-comparison.ts'
import type {Recording,Delivery,Baseline} from '../lib/ownership-comparison.ts'
import {subsetMetrics,recallScores,transitions,reviewUsage,volume,replies,type RecallTape} from '../lib/recall-comparison.ts'
import {supplement} from '../lib/recall-panel.ts'
import {fragments} from '../lib/recall-fragments.ts'
import {exportRecall,type Costs} from '../lib/recall-export.ts'
import type {Anchor,Edition} from '../lib/anchor.ts'

type Hashes=Record<string,string>
type Version={id:string;document:string;knowledge:string;statements:string}
type Result=Version&{protocol:string;scores:string;engine:string;metrics:string;tape:string;volume:ReturnType<typeof volume>}
type Lock=Version&Pick<Protocol,'model'|'cli'|'effort'|'policy'|'questions'>&{
  previous:string;before:string;terms:string;review:Hashes;service:Hashes
  volume:{calls:number;characters:number;cards:number}
}
type Prior={lock:{fixed:{service:Hashes;terms:string};production:Hashes;review:Hashes}}
const args=process.argv.slice(3)
const full=args.includes('--full')
const local=join(home,'out/comparison/mall-12'),here=join(root,'runs/mall-12')
const read=<T>(k:string)=>json<T>(join(here,k+'.json'))
const original=<T>(k:string)=>read<T>('../mall-08-atomic/'+k)
const old=<T>(k:string)=>read<T>('../mall-11/'+k)
const acq=<T>(k:string)=>full?json<T>(join(local,k+'.json')):undefined
const p=original<Protocol>('protocol'),items=original<Item[]>('rubric'),sources=original<Record<string,Source>>('sources')
const base=original<Tape>('recording'),first=original<{protocol:string;tape:string;grades:string}>('run')
const seed=read<Baseline>('../mall-09/recording'),author=read<{papers:string;tape:string;document:string}>('../mall-09/run')
const previous=old<Prior>('protocol'),last=old<Recording>('recording'),prior=old<Result&{papers:string}>('run')
const lock=read<Lock>('protocol'),next=read<RecallTape>('recording')
const run=read<Result&{cost:Costs;paper:string;paired:unknown;supplement:string;sensitivity:string}>('run')
const anchor=read<Anchor>('../mall-06/anchor')
const {queries}=pinnedItems(anchor,join(here,'../mall-03/items.json'))
const detail=acq<Detail>('../mall-08/detail'),seedDocs=acq<Materials>('../mall-09/papers')
const docs=acq<Delivery>('../mall-11/papers'),doc=acq<Material>('paper')
const prev=seedDocs&&docs?{raw:seedDocs.raw,...docs}:undefined
const unchanged=(base:string,files:Hashes)=>sha(sums(base,Object.keys(files)))===sha(files)

check(sha(rules)===sha(p.rules)&&sha(p)===first.protocol&&sha(base)===first.tape,'panel drift')
check(sha(seed)===author.tape&&prior.document===author.document&&sha(previous)===prior.protocol&&sha(last)===prior.tape,'old materials changed')
check(sha(prior)===lock.previous&&sha(lock)===run.protocol&&sha(next)===run.tape,'recording drift')
check(sha(text(join(here,'loss-before.csv')))===lock.before,'changed initial diagnosis')
check(sha(lock.review)===sha(previous.lock.review)&&unchanged(root,lock.review),'changed evaluator')
check(sha(queries)===lock.terms&&lock.terms===previous.lock.fixed.terms,'query drift')
for(const key of ['model','effort','cli','policy','questions'] as const)check(lock[key]===p[key],'changed '+key)
for(const key of ['id','document','knowledge','statements'] as const)
  check(prior[key]===lock[key]&&run[key]===prior[key],'different '+key)
check(run.engine===prior.engine,'changed production')
validateInputs(items,sources,p,anchor,read<Edition>('../mall-07/edition'),read<Edition>('../mall-08/edition'),base,detail)
const originalScores=await replay(items,p,base,detail)
check(sha(originalScores.scores)===first.grades,'external comparisons changed')
const {before,after,affected}=await recallScores(items,p,seed,last,next,prev,doc)
check(sha(before)===prior.scores&&sha(after)===run.scores,'score drift')
const xs=comparisonGroups(items,{...originalScores.scores,...before},base.legacy,after)
const recovery=read<{strict:Hashes;protocol:string;material:string;affected:string[];supplement:unknown;logic:string}>('supplement')
check(sha(recovery)===run.supplement&&recovery.protocol===run.protocol&&recovery.material===run.paper&&
  sha(affected)===sha(recovery.affected)&&sha(recovery.supplement)===sha(supplement)&&
  recovery.logic===sha(text(join(root,'lib/recall-panel.ts'))),'missing or changed supplement')
const strict=Object.entries(next.requests).filter(([k])=>/^current-[12]-/.test(k))
check(strict.length===Object.keys(recovery.strict).length&&strict.every(([k,r])=>recovery.strict[k]===r.receipt),'invalid original round archive')
const sensitivity={unaffected:subsetMetrics(xs.filter(x=>!affected.includes(x.item.id))),
  affected:subsetMetrics(xs.filter(x=>affected.includes(x.item.id)))}
check(sha(sensitivity)===run.sensitivity&&sha(read('sensitivity'))===run.sensitivity,'subgroup drift')
const metrics=compareAuthors(xs),{rows,...paired}=transitions(xs)
check(sha(metrics)===run.metrics&&sha(read('metrics'))===run.metrics&&sha(paired)===sha(run.paired),'metrics drift')
for(const k of ['plain','codewiki','reverse','raw','mapping'] as const){
  const used=aggregate(Object.values(k==='mapping'?last.mapping:seed.meters[k]))
  check(sha(used)===sha(run.cost[k]),'cost drift '+k)
}
const oldVotes=Object.fromEntries(Object.entries(last.requests).filter(([name])=>name.startsWith('current-')))
check(sha(reviewUsage(oldVotes))===sha(run.cost.priorReview)&&sha(reviewUsage(next.requests))===sha(run.cost.review),'review cost drift')
check(sha(volume(next.prior,prior.volume.cards))===sha(prior.volume)&&
  sha(volume(next.current,run.volume.cards))===sha(run.volume),'different volume')
const cap=lock.volume
check(next.current.every(x=>x.calls<=cap.calls)&&run.volume.characters<=prior.volume.characters*cap.characters&&
  run.volume.cards<=prior.volume.cards*cap.cards,'reading limit exceeded')
const output=args.find(s=>s.startsWith('--export='))?.slice(9)
if(full){
  check(seedDocs&&docs&&prev&&doc&&sha(seedDocs)===author.papers&&sha(docs)===prior.papers&&sha(doc)===run.paper,'private archive drift')
  const production=Object.fromEntries(Object.entries(previous.lock.production).filter(([k])=>!k.startsWith('.local/')))
  check(unchanged(home,production)&&unchanged(home,archivedSearch(previous.lock.fixed.service))&&unchanged(home,lock.service),'selector or engine changed')
  check(JSON.stringify(doc).length===run.volume.cards&&JSON.stringify(docs.current).length===prior.volume.cards,'card volume drift')
  const dir=join(local,'previews'),data=loadBuild(dir,run.id,{checkPages:true})
  const notes=data.evidence.product?.statements
  check(notes&&sha(data.knowledge)===lock.knowledge&&sha(notes)===lock.statements&&
    sha(paper(notes.map(x=>x.body)))===sha(docs.stored),'stored paper drift')
  const [firstRead,secondRead]=await Promise.all([
    measureMcp(dir,run.id,queries,priorSearch),measureMcp(dir,run.id,queries)
  ])
  replies(firstRead,next.prior,prev.current)
  replies(secondRead,next.current,doc)
  if(output)fragments(resolve(output,'fragments.csv'),xs,data,firstRead,secondRead)
}
if(output)exportRecall(resolve(output),xs,sources,run.cost,next,last,affected,detail,prev,doc)
if(args.includes('--json'))console.log(JSON.stringify({run,metrics,rows,affected,sensitivity}))
else{
  const {n,kept,retained}=metrics.total.pairs['stored-current'].questions
  console.log('mall-12',full?'replayed both selectors on the same build':'offline ballots',run.id)
  console.log('Supplemental estimate. Smaller first-panel packets for',affected.length,'questions. Original pass incomplete.')
  console.log('Complete retention',kept,'/',n,(100*(retained??0)).toFixed(2)+'%',paired)
  console.table(metrics.axes.map(x=>({axis:x.axis,prior:x.total.stages.priorMcp.macro,
    current:x.total.stages.current.macro,depth:x.depth.stages.current.macro,kept:x.total.pairs['stored-current'].questions.kept})))
  console.table(run.cost)
}
