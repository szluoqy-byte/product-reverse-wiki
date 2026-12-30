import test from 'node:test'
import assert from 'node:assert/strict'
import {contrast,type Comparison} from '../lib/source-contrast.ts'
import {consistency,type EvidenceKeys} from '../lib/source-consistency.ts'
import {axes,hash,verifyExam,type Exam,type Run} from '../lib/source-blind.ts'
import {resolve,type Vote} from '../lib/atomic-panel.ts'

const digest=(x:unknown)=>hash(JSON.stringify(x))
const exam:Exam={version:'source-exam.1',commit:'b'.repeat(40),questions:axes.map(axis=>({
  id:'D01-'+axis,axis,domain:'流程',dimension:'维度'+axis,q:'问题'+axis,
  facts:[1,2,3].map(n=>({text:'事实'+axis+'-'+n,sources:[{path:'src/a',first:1,last:1,sha256:hash('a')}]}))
}))}
function make(current:string,shift:number):Comparison{
  const inputs:Comparison['proofs']['inputs']={}
  const articles:Comparison['proofs']['articles']={}
  const runs:Run[]=[]
  for(const arm of ['control',current])for(const [i,pair] of ['a','b','c'].entries()){
    const id=arm+pair,cards=[{n:1,body:id}]
    const hit=arm==='control'?0:(i+shift)%3
    const scores=Object.fromEntries(exam.questions.map(q=>[q.id,[0,1,2].map(k=>{
      const v:Vote=k===hit?{status:'H',cited:[1]}:{status:'M',cited:[]}
      return resolve([v,v])
    })]))
    const vote={status:'S',refs:[{path:'src/a',n:1}]}
    inputs[id]={id,arm,pair,commit:exam.commit,digest:digest(cards),planHash:hash(pair)}
    articles[id]={cards,samples:[{id,axis:1,n:1,text:id,votes:[vote,vote]}]}
    runs.push({arm,pair,digest:digest(cards),tokens:100+i,scores,audit:[{id,axis:1,status:'S',votes:['S','S']}]})
  }
  const protocol={focus:['D01-1'],queries:hash('q')}
  const examHash=verifyExam(exam)
  return {exam,study:{examHash,runs,baseline:'control',current},protocol,proofs:{inputs,articles},
    lock:{protocolHash:digest(protocol),examHash,materials:digest(inputs)}}
}

test('对比多组时复用一份基线，按相同批次统计新增与丢失，区分并集和稳定命中',()=>{
  const a=make('a',0),b=make('b',1)
  b.study.runs.reverse()
  const result=contrast([a,b])
  assert.deepEqual(result.arms.map(r=>r.name),['control','a','b'])
  const [fixed,variable]=result.arms.map(r=>r.byAxis[0])
  assert.equal(fixed.coverage,variable.coverage)
  assert.equal(fixed.stability,1)
  assert.equal(variable.stability,0)
  assert.equal(variable.stableCoverage,0)
  assert.equal(variable.unionCoverage,1)
  assert.equal(fixed.unionCoverage,1/3)
  const moved=result.changes.find(v=>v.from==='a'&&v.to==='b')!.byAxis[1]
  assert.deepEqual([moved.kept,moved.added,moved.lost,moved.neither],[0,3,3,3])
  assert.equal(result.arms[1].byAxis[2].accuracy,null)
})

test('修改公共基线的调用量、规划或协议均不得混作配对结果',()=>{
  const a=make('a',0),b=make('b',1)
  assert.throws(()=>contrast([a,a]),/duplicate arm/)
  const cost=structuredClone(b)
  cost.study.runs[0].tokens++
  assert.throws(()=>contrast([a,cost]),/control or matched plan/)
  const altered=structuredClone(b)
  for(const m of Object.values(altered.proofs.inputs))if(m.pair==='b')m.planHash=hash('changed')
  altered.lock.materials=digest(altered.proofs.inputs)
  assert.throws(()=>contrast([a,altered]),/control or matched plan/)
  const change=structuredClone(b)
  change.protocol.queries=hash('new')
  change.lock.protocolHash=digest(change.protocol)
  assert.throws(()=>contrast([a,change]),/different comparison protocol/)
})

test('原文保留时识别判读变化，复评还需要逐条比对原稿、抽样证据和原运行',()=>{
  const data=make('repeat',1)
  const keys:EvidenceKeys={}
  assert.equal(consistency(data)[0].coverage.lossStillPresent,0)
  assert.throws(()=>consistency(data,keys),/different text/)
  for(const pair of ['a','b','c']){
    const old='control'+pair,now='repeat'+pair
    const entry=structuredClone(data.proofs.articles[old])
    data.proofs.articles[now]=entry
    const current=data.study.runs.find(x=>x.arm==='repeat'&&x.pair===pair)!
    current.digest=data.proofs.inputs[now].digest=data.proofs.inputs[old].digest
    current.audit=[{id:old,axis:1,status:'U',votes:['U','U']}]
    entry.samples[0].votes=[{status:'U',refs:[]},{status:'U',refs:[]}]
    keys[old]={[old]:hash('evidence'+pair)}
    keys[now]={...keys[old]}
  }
  data.lock.materials=digest(data.proofs.inputs)
  const original=digest(data.study)
  const [overall,first,second]=consistency(data,keys)
  assert.equal(overall.coverage.count,72)
  assert.equal(overall.coverage.gain,16)
  assert.equal(overall.coverage.loss,16)
  assert.equal(overall.coverage.lossStillPresent,16)
  assert.equal(overall.coverage.gainAlreadyPresent,16)
  assert.equal(overall.coverage.flipRate,32/72)
  assert.equal(first.support?.loss,3)
  assert.equal(second.support?.flipRate,null)
  assert.equal(digest(data.study),original)
  keys.repeata.controla=hash('different excerpt')
  assert.throws(()=>consistency(data,keys),/different sample/)
})
