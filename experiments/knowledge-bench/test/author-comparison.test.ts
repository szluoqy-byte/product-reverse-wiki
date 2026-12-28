import {test} from 'node:test'
import assert from 'node:assert/strict'
import {json,sha,root} from '../lib/core.ts'
import {join} from 'node:path'
import {type Item,assess,type Scores} from '../lib/atomic-panel.ts'
import {verifyReviews,lineNumbers,comparisonGroups,compareAuthors,produced,type ReceiptMap,type Materials} from '../lib/author-comparison.ts'
import {keys,replay,type Protocol,type Tape} from '../lib/atomic-audit.ts'
import {policy} from '../lib/runner.ts'
import {verifyCost,type Calls,type Meters} from '../lib/author-cost.ts'
import type {Anchor,Edition} from '../lib/anchor.ts'

const read=<T>(name:string)=>json<T>(join(root,'runs/mall-08-atomic',name+'.json'))
const p=read<Protocol>('protocol'),items=read<Item[]>('rubric')
const baseline=read<Tape>('recording')
const sample=items.slice(0,2)
const meta={model:p.model,effort:p.effort,cli:p.cli,usage:{input_tokens:99,output_tokens:11,cached_input_tokens:11,reasoning_output_tokens:3}}

test('同样材料的复算必须逐维得到原分。区分全题与产品行为、共同入库题',async()=>{
  const {scores}=await replay(items,p,baseline)
  const xs=comparisonGroups(items,scores,baseline.legacy,{raw:scores.raw,stored:scores.stored,current:scores.current})
  const result=compareAuthors(xs)
  const previous=read<typeof result>('metrics')
  for(const [i,a]of result.axes.entries()){
    const before=previous.axes[i]
    for(const scope of ['breadth','depth','total'] as const){
      for(const k of ['plain','codewiki','reverse','raw','stored','current']){
        const v=a[scope].stages[k]
        assert.equal(v.macro,before[scope].stages[k].macro)
        assert.equal(v.full,before[scope].stages[k].full)
      }
    }
  }
  assert.equal(result.product.total.n,134)
  assert.equal(result.focus.total.n,60)
  assert.equal(result.focus.depth.n,30)
  const targetAxes=[3,4,7].map(i=>result.axes[i].total.stages.raw)
  assert.equal(result.focus.total.stages.raw.H,targetAxes.reduce((s,x)=>s+x.H,0))
  assert.ok(Math.abs(result.focus.total.stages.raw.macro!-targetAxes.reduce((s,x)=>s+x.macro!,0)/3)<1e-10)
  assert.equal(result.total.n,160)
  assert.equal(result.total.pairs['prior-raw'].macroDelta,0)
  assert.equal(result.total.pairs['priorMcp-current'].atoms.lost,0)
  assert.equal(result.total.sameStorage.n,113)
  assert.equal(result.total.sameStorage.questions.kept,104)
  assert.equal(result.total.delivery.atoms.kept,403)
  assert.deepEqual(result.total.stages.prior,result.total.stages.raw)
  assert.deepEqual(Object.keys(scores),keys)
})

test('新判定绑定对应全文或逐题材料，编号相同但正文不同也拒绝',async()=>{
  const raw=[{n:1,body:'正文'}]
  const papers:Materials={raw,stored:[{n:1,body:'陈述'}],
    current:Object.fromEntries(sample.map((q,i)=>[q.id,[{n:i+1,body:'本题回复'}]]))}
  const requests:ReceiptMap={},expected:Record<string,Scores>={}
  for(const k of produced)expected[k]=await assess(papers[k],sample,async task=>{
    const text=task.items.map((q,i)=>[i+1,...q.atoms.map(()=>'-')].join(' ')).join('\n')
    const id=k+'-'+task.key
    requests[id]={...meta,text,prompt:sha(policy+'\n'+task.prompt),response:sha(text),receipt:sha(id)}
    return text
  })
  const lines=lineNumbers(papers),protocol={...p,questions:sha(sample)}
  assert.deepEqual(await verifyReviews(sample,protocol,lines,requests,papers),expected)
  assert.deepEqual(await verifyReviews(sample,protocol,lines,requests),expected)
  await assert.rejects(verifyReviews(sample,protocol,lines,requests,{...papers,raw:papers.stored}),/wrong response/)
  await assert.rejects(verifyReviews(sample,protocol,lines,{...requests,extra:requests['raw-1-1']}),/unused/)
  await assert.rejects(verifyReviews(sample,protocol,lines,requests,{...papers,current:raw}),/lines/)
})

test('成本核对区分评审与作者，缓存和推理不重复计入，预算超额或调用复用时拒绝',()=>{
  const anchor=json<Anchor>(join(root,'runs/mall-06/anchor.json'))
  const prev=json<Edition>(join(root,'runs/mall-08/edition.json'))
  for(const k of Object.values(anchor.references))k.tokens=550
  prev.cost.author=prev.cost.mapping=550
  const author={maxCalls:5,normalCalls:5,totalTokens:550,outputTokens:55,targets:[3,4,4,4,3],repairTarget:2}
  const counts=(k:string):Meters=>Object.fromEntries(['plan','part-1','part-2','part-3','review'].map((id,i)=>
    [id,{...meta,target:author.targets[i],ms:1000,prompt:sha(id),response:sha(id),receipt:sha(k+'-'+id)}]))
  const meters:Calls={plain:counts('a'),codewiki:counts('b'),reverse:counts('c'),prior:counts('d'),raw:counts('e'),
    priorMapping:counts('f'),mapping:counts('g')}
  const cost=verifyCost(anchor,prev,author,author,meters,{})
  assert.equal(cost.raw.gross,550)
  assert.equal(cost.raw.uncached,495)
  assert.equal(cost.assessment.gross,0)
  assert.throws(()=>verifyCost(anchor,prev,{...author,outputTokens:54},author,meters,{}),/budget/)
  assert.throws(()=>verifyCost(anchor,prev,author,author,{...meters,raw:meters.prior},{}),/repeated/)
  assert.throws(()=>verifyCost(anchor,prev,author,author,{...meters,raw:{}},{}),/incomparable/)
})
