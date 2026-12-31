import assert from 'node:assert/strict'
import {test} from 'node:test'
import {snapshot} from './inventory-fixture.ts'
import {survey} from '../service/survey.ts'
import {author,type Reading} from '../src/production/author.ts'
import type {Mode} from '../src/production/inquiry.ts'
import {verifyStatements} from '../src/production/verification.ts'

function fixture(mode:Mode='verified'){
  const {project,files,visible,accept}=snapshot({
    client:{'reader.custom':'value = "express"\nopenDetails(value)\npassword = "private-sample"\nshowNext()'},
    service:{'stock.rb':'def openDetails(key)\n  render(key, "明细")\nend','tests/helper.py':'openDetails("test-only")'}
  })
  const queue=survey(project,files,p=>{
    accept(p)
    for(const [n] of p.lines)queue.observe(p.key,n)
  },mode)
  const reading:Reading={mode:'tools',context:'',snapshot:'fixture',exploration:queue,visible}
  return {queue,reading}
}

test('逐句检查从原引文里的标识追到另一仓的处理端，只在交付后接受此次实际展示的行',async()=>{
  const {queue,reading}=fixture()
  const lines=['# 详情','选择快车后打开明细〔F1:2〕','所有入口都打开明细 F1:1']
  const result=await verifyStatements(lines,queue.sources!,async({name,prompt,phase},support)=>{
    assert.equal(phase,'review')
    assert.equal(name,'review-2-evidence-1')
    assert.equal(support?.evidenceOnly,true)
    assert.equal(support.moreInRound,false)
    assert.match(prompt,/F2 "service\/stock.rb"/)
    assert.match(prompt,/render\(key, "明细"\)/)
    assert.doesNotMatch(prompt,/private-sample|test-only/)
    assert.equal(reading.visible('F2:1-2'),false)
    return '2|+|F1:2 F1:1 F2:1-2 F2:2\n3|!|F1:1-2 F2:1-2|所有入口都|选择快车时'
  },2)
  assert.equal(reading.visible('F2:1-2'),true)
  assert.equal(reading.visible('F1:3'),false)
  assert.equal(result.edits,2)
  assert.deepEqual(result.lines,['# 详情','选择快车后打开明细〔F1:2 F1:1 F2:1-2〕','选择快车时打开明细 F1:1 F1:1-2 F2:1-2'])
  assert.deepEqual(result.report.changes,[{row:3,before:'所有入口都',after:'选择快车时',refs:['F1:1-2','F2:1-2']}])
  assert.equal(lines[2],'所有入口都打开明细 F1:1')
})

test('重复、截断、隐藏行、伪造标号与非唯一短语均保留原句，不能阻断其他行补证',async()=>{
  const {queue}=fixture()
  const lines=Array.from({length:13},(_,i)=>'打开明细并打开目录'+i+' F1:1')
  lines[12]='从客户端打开明细 F1:2'
  lines.push('无定位的陈述','有隐藏行 F1:2-4','引用越界 F9:1')
  const result=await verifyStatements(lines,queue.sources!,async()=>[
    '1|+|F1:2','1|+|F2:1','2|+|F1:2-4','3|!|F1:1|打开|关闭',
    '4|!|F1:1|目录|订单 F2:1','5|!|F1:1|明细|','6|!|F1:1|F1:1|F2:1',
    '7|+|F2:1-99','8|+|F1:3','9|+|F3:1','10｜？','11|?','12|?|F1:2',
    '13|+|F2:1-2','14|+|F1:2','999|+|F1:2'
  ].join('\n'),1)
  assert.deepEqual(result.report.invalid,[1,2,3,4,5,6,7,8,9,10])
  assert.deepEqual(result.report.pending,[14,15,16,11,12])
  assert.deepEqual(result.lines.slice(0,11),lines.slice(0,11))
  assert.deepEqual(result.lines.slice(13),lines.slice(13))
  assert.equal(result.lines[11],lines[11]+' F1:2')
  assert.equal(result.lines[12],lines[12]+' F2:1-2')
  assert.equal(result.edits,2)
})

test('已交付给另一批次的行不授予引用权限，响应丢行可追溯，没有新增则不改动原稿',async()=>{
  const {project,files,accept}=snapshot({a:{'a.ext':'one()'},b:{'b.ext':'two()'}})
  const queue=survey(project,files,accept,'verified')
  const lines=Array.from({length:22},(_,i)=>'读取'+i+' F1:1').concat('回看 F2:1')
  let count=0
  const result=await verifyStatements(lines,queue.sources!,async({prompt},support)=>{
    if(++count===1){
      assert.equal(support?.moreInRound,true)
      assert.doesNotMatch(prompt,/two\(\)/)
      return lines.slice(1,22).map((_,i)=>(i+1)+'|=  ').join('\n')+'\n23|+|F1:1'
    }
    assert.equal(support?.moreInRound,false)
    assert.doesNotMatch(prompt,/one\(\)/)
    return '23|+|F1:1'
  },1)
  assert.deepEqual(result.report.invalid,[22,23])
  assert.equal(result.report.batches,2)
  assert.equal(result.report.inspected,21)
  assert.deepEqual(result.lines,lines)
  assert.equal(result.edits,0)
})

test('核实使用 C 组原始调查及复查请求，无额外修订轮次，复查为零不发核实请求',async()=>{
  async function run(mode:Mode,rounds:number){
    const {reading}=fixture(mode)
    const prompts:string[]=[]
    const doc=await author(reading,async({phase,name,prompt})=>{
      prompts.push(prompt)
      if(phase==='plan')return '查阅明细'
      if(phase==='write')return '选择快车后打开明细 F1:2'
      if(name==='review')return 'OK'
      assert.equal(name,'review-1-evidence-1')
      return '1|+|F1:1 F2:1-2'
    },rounds)
    return {prompts,doc}
  }
  const c=await run('views',1),candidate=await run('verified',1)
  assert.deepEqual(candidate.prompts.slice(0,-1),c.prompts)
  assert.deepEqual(candidate.doc.revisions[0],c.doc.revisions[0])
  assert.equal(candidate.doc.revisions.length,2)
  assert.equal(candidate.doc.revisions[1].edits,1)
  assert.equal(candidate.doc.exploration?.investigation?.verification?.inspected,1)
  assert.equal(candidate.doc.revisions[1].lines[0],'选择快车后打开明细 F1:2 F1:1 F2:1-2')
  const raw=await run('verified',0)
  assert.deepEqual(raw.prompts,c.prompts.slice(0,-1))
  assert.equal(raw.doc.exploration?.investigation?.verification,undefined)
})
