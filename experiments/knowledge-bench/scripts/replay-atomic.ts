// Replay only. No provider, producer, storage conversion or search service.
import {join,resolve} from 'node:path'
import {root,sha,check,json,text} from '../lib/core.ts'
import type {Anchor,Edition} from '../lib/anchor.ts'
import {pinnedItems} from '../lib/round.ts'
import {rules,type Item} from '../lib/atomic-panel.ts'
import {traceLosses,type Trace} from '../lib/atomic-trace.ts'
import {groups,summarize} from '../lib/atomic-metrics.ts'
import {replay,validateInputs,type Tape,type Protocol,type Source,type Detail,keys} from '../lib/atomic-audit.ts'
import {exportReview} from '../lib/atomic-export.ts'
import {sourceChecks} from '../lib/atomic-source.ts'

const base=join(root,'runs'),dir=join(base,'mall-08-atomic')
const read=<T>(name:string)=>json<T>(join(dir,name+'.json'))
const p=read<Protocol>('protocol'),q=read<Item[]>('rubric'),sources=read<Record<string,Source>>('sources')
const run=read<{trace:string;losses:string;protocol:string;inputs:string;tape:string;grades:string;metrics:string;cost:unknown}>('run')
const anchor=read<Anchor>('../mall-06/anchor'),a=read<Edition>('../mall-07/edition'),b=read<Edition>('../mall-08/edition')
const tape=read<Tape>('recording'),args=process.argv.slice(2)
const dest=args.find(x=>x.startsWith('--export='))?.slice(9)
const detailFile=args.find(x=>!x.startsWith('--'))
if(detailFile)check(sha(text(resolve(detailFile)))===p.old,'changed old answers')
const detail=detailFile?json<Detail>(resolve(detailFile)):undefined
check(run.protocol===sha(p)&&run.inputs===sha(read('source-check'))&&run.tape===sha(tape),'input or recording changed')
check(p.logic===sha(text(join(root,'lib/atomic-panel.ts')))&&sha(p.rules)===sha(rules),'judge changed')
validateInputs(q,sources,p,anchor,a,b,tape,detail)
const {gold,queries}=pinnedItems(anchor,join(base,'mall-03/items.json'))
check(q.every((x,i)=>x.before===gold[i][1]&&gold[i][2].every(r=>x.refs.includes(r))&&x.original===queries[i].q&&
  (!detail||sha(queries[i].terms)===sha(detail.questions[i].terms))),'queries or prior reference drift')
if(args.includes('--sources')){
  const current=sourceChecks(join(base,'mall-03/project.json'),anchor.protocol.packet,q,sources)
  check(sha(current)===run.inputs,'source validation failed')
}
const {scores,total,costs}=await replay(q,p,tape,detail)
check(sha(scores)===run.grades&&sha({total,papers:costs})===sha(run.cost),'vote or cost drift')
const xs=groups(q,scores,tape.legacy),trace=read<Trace>('trace'),losses=traceLosses(xs,trace)
check(sha(trace)===run.trace&&sha(losses)===run.losses&&sha(read('losses'))===run.losses,'evidence audit changed')
const result=summarize(xs)
check(sha(result)===run.metrics&&sha(read('metrics'))===run.metrics,'metrics drift')
if(dest)exportReview(resolve(dest),xs,sources,result,losses,detail)
if(args.includes('--json'))console.log(JSON.stringify(result,null,2))
else{
  console.log('验证通过',total.calls,'份模型回执',q.length,'题',q.flatMap(x=>x.atoms).length,'项',
    detail?'已核对完整提示和全部材料':'仅核对票据、行号范围与成绩',
    args.includes('--sources')?'已核对源码':'未重读源码')
  const pct=(x:number|null)=>x===null?'—':(100*x).toFixed(1)+'%'
  console.table(keys.map(k=>{
    const s=result.total.stages[k]
    return {阶段:k,旧完整:s.old,新完整:s.full,命中事实:s.H,题均覆盖:pct(s.macro),明确冲突:s.X,存在分歧:s.disputes}
  }))
  console.table(['raw-stored','stored-previous','stored-current','previous-current'].map(k=>{
    const {questions:a,atoms:b}=result.total.pairs[k]
    return {环节:k,整题保留:a.kept+'/'+a.n,整题率:pct(a.retained),事实保留:b.kept+'/'+b.n,事实率:pct(b.retained)}
  }))
}
