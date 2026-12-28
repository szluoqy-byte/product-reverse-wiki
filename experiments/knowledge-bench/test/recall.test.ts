import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {json,root} from '../lib/core.ts'
import {traceQuotes,transitions,reviewUsage,volume} from '../lib/recall-comparison.ts'
import type {Group} from '../lib/atomic-metrics.ts'
import type {Item,Job,Verdict} from '../lib/atomic-panel.ts'
import {initial,supplemental} from '../lib/recall-panel.ts'
import type {Recording} from '../lib/ownership-comparison.ts'

const template=json<Item[]>(join(root,'runs/mall-08-atomic/rubric.json'))[0]
function group(id:string,stored:string,priorMcp:string,current:string):Group{
  function cell(s:string){
    const atoms=Array.from(s,status=>({status:status as Verdict['status'],votes:[]}))
    return {old:'M',atoms}
  }
  return {item:{...template,id,atoms:['一','二']},stages:{stored:cell(stored),priorMcp:cell(priorMcp),current:cell(current)}}
}

test('Only complete stored questions can enter the retention denominator. Atom and question changes are distinct',()=>{
  const {rows,...summary}=transitions([
    group('a','HH','MH','HH'),group('b','HH','HH','HM'),
    group('c','HH','MH','HM'),group('d','HM','MM','HH'),group('e','HH','HH','HH')
  ])
  assert.deepEqual(summary,{eligible:4,stable:1,restored:1,lost:1,incomplete:1,regainedFacts:3,droppedFacts:2})
  assert.deepEqual(rows[2].recovered,[1])
  assert.deepEqual(rows[2].lost,[2])
  assert.equal(rows[3].eligible,false)
})

test('A matching source line cannot cross cards or override a model grade',()=>{
  const x=group('case','HM','MM','MM')
  x.stages.stored.atoms[0].votes=[{status:'H',cited:[1]},{status:'M',cited:[]},{status:'H',cited:[1,2]}]
  const record=json<Recording>(join(root,'runs/mall-11/recording.json'))
  const raw=record.owners.rows.after.slice(0,2).map((row,i)=>({n:row.origins[0],body:i?'预约完成':'申请失败'}))
  const split={case:[{n:1,body:'申请'},{n:2,body:'失败'}]}
  const separate={case:[{n:1,body:'申请 失败'}]}
  const before={raw,stored:raw,current:split}
  const [trace]=traceQuotes([x],record,before,separate)
  assert.deepEqual([trace.old,trace.now,trace.current],['未见','部分','M'])
  record.owners.rows.after[0].origins.push(100)
  assert.throws(()=>traceQuotes([x],record,before,separate),/ambiguous/)
})

test('Response budgets include every question and evaluations count cached and reasoning tokens once',()=>{
  const row={id:'a',calls:13,characters:11,bytes:12}
  assert.equal(volume([row,{...row,id:'b',characters:12}],10).characters,23)
  assert.throws(()=>volume([{...row,calls:14}],10),/budget/)
  const r={receipt:'',cli:'',effort:'',model:'',prompt:'',response:'',text:'',
    usage:{input_tokens:20,cached_input_tokens:10,output_tokens:7,reasoning_output_tokens:3}}
  const c=reviewUsage({'current-3-1-r1':r})
  assert.deepEqual([c.gross,c.uncached,c.repairs,c.adjudication],[27,17,1,1])
})


test('The supplementary evaluation preserves all valid ballots, applies the same parser and adjudicates only disagreements',async()=>{
  const items=Array.from({length:6},(_,i)=>({...template,id:'q'+i,atoms:['a']}))
  const material=Object.fromEntries(items.map((x,i)=>[x.id,[{n:i+1,body:'entry'}]]))
  const calls:string[]=[]
  const valid=async(t:Job)=>t.items.map(({id},i)=>(i+1)+' '+material[id][0].n).join('\n')
  const result=await supplemental(material,items,async t=>{
    calls.push(t.key)
    if(t.key.startsWith('1-'))return 'wrong format'
    if(t.key.startsWith('2-'))return (await valid(t)).replace(/^1 \d+/,'1 -')
    if(t.key.startsWith('supplement'))assert.ok(t.items.length<=5)
    return valid(t)
  })
  assert.deepEqual(calls.slice(0,4),['1-1','1-1-r1','1-1-r2','1-1-r3'])
  assert.equal(calls.filter(k=>k.startsWith('supplement')).length,2)
  assert.equal(calls.filter(k=>k.startsWith('2-')).length,1)
  assert.equal(result.affected.length,6)
  assert.equal(Object.values(result.scores).filter(([a])=>a.votes.length===3).length,1)
  assert.ok(Object.values(result.scores).every(([a])=>a.status==='H'))
  await assert.rejects(supplemental(material,items,valid),/must not run/)
  await assert.rejects(initial(material,items,async t=>t.key==='1-1'?(await valid(t)).split('\n')[0]:'-'),/discard/)
})
