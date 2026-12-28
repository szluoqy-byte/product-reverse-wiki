import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {sha,json,root} from '../lib/core.ts'
import {assess,job,parse,resolve,rules,type Item,type Vote,type Material} from '../lib/atomic-panel.ts'
import {pair,chain,groups,overlap,fraction,type Group} from '../lib/atomic-metrics.ts'
import {inventory,validateInputs,type Protocol,type Source,type Tape} from '../lib/atomic-audit.ts'
import type {Anchor,Edition} from '../lib/anchor.ts'

const item=(id:string,atoms=['申请可提交','申请可撤销']):Item=>({
  id,axis:'操作',kind:'广度',scope:'业务',original:'原题',q:'有哪些操作',before:'原答案',
  atoms,refs:['F1:2-4'],reason:'分开判定'
})
const items=[item('q1'),item('q2')]
const doc={q1:[{n:13,body:'用户可提交申请'}],q2:[{n:17,body:'不能撤销'}]}
test('题内编号约束，拒绝借用其他题、重复行、错列、缺证与越界引用',()=>{
  const v=parse(doc,items,'1 13 -\n2 - !17')
  assert.deepEqual(v.q1,[{status:'H',cited:[13]},{status:'M',cited:[]}])
  assert.equal(v.q2[1].status,'X')
  for(const line of ['1 17 -','1 13','1 13 - -','1 13,17 -','1 ! -','1 13 -\n1 - -','1 0 -']){
    assert.deepEqual(parse(doc,items,line),{})
  }
  const msg=job(doc,items,'hidden-name').prompt
  for(const t of ['hidden-name','原题','原答案','F1:2-4','分开判定'])assert.ok(!msg.includes(t))
})
test('两次独立评审，重试只补无效题，第三票只影响争议原子',async()=>{
  const calls:string[]=[]
  const result=await assess(doc,items,async x=>{
    calls.push(x.key)
    if(x.key==='1-1-r1')assert.deepEqual(x.items.map(q=>q.id),['q2'])
    if(x.key==='3-1')assert.deepEqual(x.items.map(q=>q.id),['q1'])
    return x.items.map((q,i)=>{
      const response=q.id==='q1'?({'1-1':'13 -','2-1':'13 13','3-1':'- !13'} as Record<string,string>)[x.key]
        :x.key==='1-1'?'13 13':'17 -'
      return (i+1)+' '+response
    }).join('\n')
  })
  assert.deepEqual(calls.sort(),['1-1','1-1-r1','2-1','3-1'])
  assert.equal(result.q1[0].status,'H')
  assert.equal(result.q1[0].votes.length,2)
  assert.equal(result.q1[1].status,'U')
  assert.equal(result.q2[0].votes.length,2)
  await assert.rejects(()=>assess(doc,items,async()=>''),/invalid rows/)
})
const verdict=(s:string)=>{
  const v:Vote={status:s==='1'?'H':'M',cited:s==='1'?[1]:[]}
  return resolve([v,v])
}
const sample=(a:string,b:string,c:string):Group=>({item:item('x'),stages:Object.fromEntries(
  [a,b,c].map((x,i)=>['abc'[i],{old:'H',atoms:x.split('').map(verdict)}]))})
test('交集、反向新增、三段和题均分按固定分母统计，恢复不能抵消丢失',()=>{
  const rows=[sample('11','10','11'),sample('01','11','10'),sample('0001','1010','1100')]
  assert.equal(fraction(rows[2].stages.a),.25)
  assert.deepEqual(pair(rows,'a','b').atoms,{n:4,kept:2,lost:2,additional:3,retained:.5,at85:false})
  assert.equal(pair(rows,'a','b').questions.kept,0)
  assert.equal(chain(rows,['a','b','c']).questions.kept,0)
  assert.equal(chain(rows,['a','b','c']).atoms.kept,1)
  assert.equal(overlap([],[]).retained,null)
  assert.equal(overlap(Array(20).fill(true),Array.from({length:20},(_,i)=>i<17)).at85,true)
  assert.throws(()=>overlap([true],[]))
  assert.throws(()=>groups(items,{a:{}},{a:{}}))
})
test('校准分支保留旧问题和两版基线，不能替换评分或改动参照',()=>{
  const read=<T>(p:string)=>json<T>(join(root,'runs',p+'.json'))
  const anchor=read<Anchor>('mall-06/anchor'),prev=read<Edition>('mall-07/edition'),now=read<Edition>('mall-08/edition')
  const q=read<Item[]>('mall-08-atomic/rubric'),p=read<Protocol>('mall-08-atomic/protocol')
  const src=read<Record<string,Source>>('mall-08-atomic/sources')
  const legacy={...Object.fromEntries(Object.entries(anchor.references).map(([k,r])=>[k,r.grades])),
    raw:now.raw.grades,stored:now.stored.grades,current:{...now.mcp.grades},previous:prev.mcp.grades}
  const tape:Tape={legacy,lines:{},requests:{}}
  assert.equal(sha(p.rules),sha(rules))
  assert.equal(q.length,160)
  assert.equal(q.flatMap(t=>t.atoms).length,531)
  validateInputs(q,src,p,anchor,prev,now,tape)
  assert.throws(()=>validateInputs(q.slice(1),src,p,anchor,prev,now,tape))
  legacy.current[q[0].id]='!'
  assert.throws(()=>validateInputs(q,src,p,anchor,prev,now,tape))
  const shared:Material=[{n:1,body:'a'},{n:3,body:'b'}]
  assert.throws(()=>inventory({questions:[],cards:{plain:shared}}))
})

test('相同原句、受阻引用、未检出片段和原样复现分别核对，诊断不改分',async()=>{
  const {traceLosses}=await import('../lib/atomic-trace.ts')
  const good=verdict('1'),bad=verdict('0'),a={old:'H',atoms:[good]},b={old:'M',atoms:[bad]}
  const x:Group={item:item('q',['状态达成']),stages:{raw:a,stored:b,previous:a,current:b}}
  const p={q:{cards:{1:[4]},calls:{1:[7]},direct:[]}}
  const trace={rawIssues:[{n:1,valid:[],issues:[]}],rawMap:{},fragmentDigests:[],
    packets:{current:p,previous:p},same:{q:{1:[4]}}}
  const result=traceLosses([x],trace)
  assert.equal(result.conversion.blocked,1)
  assert.equal(result.version.unchanged,1)
  const y={...x,stages:{...x.stages,stored:a}}
  const before=sha(y)
  assert.equal(traceLosses([y],trace).retrieval.present,1)
  assert.equal(traceLosses([y],{...trace,packets:{previous:p,current:{q:{cards:{},calls:{},direct:[]}}}}).retrieval.missing,1)
  assert.equal(sha(y),before)
  assert.equal(traceLosses([x],{...trace,rawIssues:[],rawMap:{1:[3]}}).conversion.copied,1)
})
