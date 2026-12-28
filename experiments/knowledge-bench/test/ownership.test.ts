import {test} from 'node:test'
import assert from 'node:assert/strict'
import {sha} from '../lib/core.ts'
import {policy} from '../lib/runner.ts'
import {spec,assessOwners,summarizeOwners,union,type OwnershipRow,type Case} from '../lib/ownership-panel.ts'
import {archive,replayAssignments} from '../lib/ownership-comparison.ts'
import type {Protocol} from '../lib/atomic-audit.ts'
import type {ReceiptMap} from '../lib/author-comparison.ts'

const card=(name:string):Case=>({owner:[name],source:['查看列表'],claim:'查看列表'})
const good=card('列表'),bad=card('删除'),unknown=card('条目')
const key=(x:Case)=>sha(x)
const row=(i:number,n:number,x:Case|null):OwnershipRow=>({row:i,origins:[n],exact:true,kind:'K',key:x&&key(x)})
const before={contents:{[key(good)]:good,[key(bad)]:bad},rows:[row(1,1,good),row(2,1,bad),row(3,2,null)]}
const after={contents:{[key(good)]:good,[key(unknown)]:unknown},rows:[row(1,1,good),row(2,2,unknown)]}

test('两版共享相同内容的盲票。初评冲突才裁决，三种判断各一票时降为未决',async()=>{
  const papers={before,after},records:ReceiptMap={}
  const all=union(before.contents,after.contents)
  const protocol={model:'example',cli:'fake',effort:'low'} as Protocol
  const vote=await assessOwners(all,async(id,prompt)=>{
    const panel=Number(id.split('-')[1])
    const cards=prompt.slice(spec.rubric.length+1).split('\n')
    assert.equal(cards.length,panel===3?1:3)
    assert.doesNotMatch(prompt,/before|after|priorMcp|current/)
    const text=cards.map(line=>{
      const i=line.indexOf(' '),v=key(JSON.parse(line.slice(i+1)))
      return line.slice(0,i)+' '+(v===key(good)?'H':v===key(bad)?'X':['H','X','U'][panel-1])
    }).join('\n')
    records[id]={...protocol,text,prompt:sha(policy+'\n'+prompt),response:sha(text),receipt:sha(id),
      usage:{input_tokens:2,cached_input_tokens:0,output_tokens:1,reasoning_output_tokens:0}}
    return text
  })
  assert.deepEqual(vote[key(unknown)],{status:'U',votes:['H','X','U']})
  const hidden=archive(papers),eligible=[1,2,3]
  const full=await replayAssignments(protocol,eligible,hidden,records,papers)
  assert.deepEqual(full,await replayAssignments(protocol,eligible,hidden,records))
  assert.equal(full.shared,1)
  assert.equal(full.unique,3)
  assert.equal(full.before.all.accuracy,0.5)
  assert.deepEqual(full.before.sources,{n:3,H:0,X:1,U:0,M:2,rate:0})
  assert.deepEqual(full.after.sources,{n:3,H:1,X:0,U:1,M:1,rate:1/3})
  assert.deepEqual(full.transitions,{'X→H':1,'M→U':1,'M→M':1})
  assert.throws(()=>summarizeOwners(before.rows,vote,[1]),/cohort/)
  assert.throws(()=>union({[key(bad)]:good}),/digest/)
  const r=Object.values(records)[0]
  r.prompt=sha('changed')
  await assert.rejects(replayAssignments(protocol,eligible,hidden,records,papers),/invalid assignment vote/)
  r.text+='changed'
  await assert.rejects(replayAssignments(protocol,eligible,hidden,records),/invalid assignment vote/)
})

test('缺票或重复项只重审有问题的卡片，禁止把少数已返回的票外推到整组',async()=>{
  const cards=before.contents
  let repairs=0
  const votes=await assessOwners(cards,async(id,prompt)=>{
    if(id.includes('-r')){
      repairs++
      assert.equal(prompt.slice(spec.rubric.length+1).split('\n').length,1)
      return '1 H'
    }
    return '1 H\n2 H\n2 X'
  })
  assert.equal(repairs,2)
  assert.ok(Object.values(votes).every(x=>x.status==='H'))
  await assert.rejects(assessOwners(cards,async()=>''),/incomplete/)
})

test('复用封存的归属判定只看完整材料摘要，新位置即使正文相同也要重新评审',async()=>{
  const protocol={model:'example',cli:'fake',effort:'low'} as Protocol
  const frozen={rows:before.rows,grades:await assessOwners(before.contents,async()=> '1 H\n2 H')}
  const papers={before,after},eligible=[1,2]
  const saved=archive(papers),records:ReceiptMap={}
  await assessOwners({[key(unknown)]:unknown},async(id,prompt)=>{
    assert.ok(prompt.includes(JSON.stringify(unknown)))
    assert.ok(!prompt.includes(JSON.stringify(good)))
    const text='1 X'
    records[id]={...protocol,text,prompt:sha(policy+'\n'+prompt),response:sha(text),receipt:sha(id),
      usage:{input_tokens:2,cached_input_tokens:0,output_tokens:1,reasoning_output_tokens:0}}
    return text
  })
  const result=await replayAssignments(protocol,eligible,saved,records,papers,frozen)
  assert.equal(result.after.all.X,1)
  assert.equal(result.after.all.H,1)
  assert.deepEqual(result,await replayAssignments(protocol,eligible,saved,records,undefined,frozen))
  await assert.rejects(replayAssignments(protocol,eligible,saved,records,papers,{...frozen,rows:after.rows}),/different previous/)
  await assert.rejects(replayAssignments(protocol,eligible,saved,{},papers,frozen),/invalid ownership/)
  const allOld={before,after:before}
  const same=await replayAssignments(protocol,eligible,archive(allOld),{},allOld,frozen)
  assert.equal(same.after.all.H,2)
})
