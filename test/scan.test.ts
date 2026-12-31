import {test} from 'node:test'
import assert from 'node:assert/strict'
import {author,type Generate,type Reading,type Generation} from '../src/production/author.ts'
import {survey} from '../service/survey.ts'
import {snapshot} from './inventory-fixture.ts'

function sample(mode:'scan'|'bridge'){
  // The two files cannot fit into the same packet. Only their literal
  // handoff key connects the producer to the consumer.
  const pad=('x'.repeat(750)+'\n').repeat(53)
  const {project,files,visible,accept}=snapshot({
    client:{'form.custom':'send("parcelEntered")\npassword = "literal-test-sample"\nrender("已发送")\n'+pad},
    service:{'events.rb':'receive("parcelEntered")\nshow("签收")\n'+pad+'privateTail()',
      'tests/demo.py':'should_not_appear("parcelEntered")'}
  })
  const work=survey(project,files,accept,mode)
  const reading:Reading={mode:'tools',snapshot:'static',context:'fixture',visible,exploration:work}
  return {reading}
}

async function produce(mode:'scan'|'bridge',rounds=1,gaps=true){
  const {reading}=sample(mode)
  const calls:Generation[]=[]
  const generate:Generate=async(t,support)=>{
    calls.push(t)
    if(t.phase==='plan')return '1|查阅|仅作线索|F1:2'
    assert.ok(support?.evidenceOnly)
    assert.doesNotMatch(t.prompt,/literal-test-sample|should_not_appear/)
    if(t.phase==='write'){
      assert.ok(support?.work?.packetOnly)
      if(t.prompt.includes('send("parcelEntered")'))return [
        '# 包裹','提交时发送变动 F1:1,3','提交时发送变动 F1:1 F1:3','不属于发送端的结论 F2:2',
        '不存在的定位 F1:4-99999999','跨隐藏行 F1:1-3','? F1:2 不可读位置',
        ...gaps?['? F1:1 `parcelEntered` 接收后显示什么','? F1:1 `parcelEntered` 接收后显示什么']:[]
      ].join('\n')
      return '收到变动后显示签收 F2:1-2\n跨前一份材料 F1:3'
    }
    assert.equal(t.phase,'review')
    assert.match(t.prompt,/send\("parcelEntered"\)/)
    assert.match(t.prompt,/receive\("parcelEntered"\)/)
    assert.doesNotMatch(t.prompt,/privateTail/)
    return ['提交后接收方显示签收 F1:1 F2:1-2','收到变动后显示签收 F2:1-2',
      '首轮已读但本批未收到的原文 F2:56','伪造行号 F3:1'].join('\n')
  }
  const doc=await author(reading,generate,rounds)
  return {doc,calls}
}

test('J 和 K 的首次读码逐字相同，按组限制引用，不把计划、问题或重复事实写入正文',async()=>{
  const j=await produce('scan'),k=await produce('bridge')
  assert.deepEqual(j.calls.map(c=>c.name),['plan','part-1-scan','part-2-scan'])
  assert.deepEqual(k.calls.slice(0,3),j.calls)
  assert.deepEqual(k.doc.revisions[0],j.doc.revisions[0])
  assert.deepEqual(j.doc.revisions[0].lines.filter(s=>!s.startsWith('#')).sort(),['提交时发送变动 F1:1 F1:3','收到变动后显示签收 F2:1-2'].sort())
  assert.equal(j.doc.revisions.length,1)
  assert.equal(j.doc.exploration?.pending,1)
})

test('K 集中补查同一交接，跨仓引用限定为本批实际交付的原文，保留全部旧行',async()=>{
  const {doc,calls}=await produce('bridge',3)
  assert.equal(calls.length,4)
  assert.equal(calls.at(-1)?.name,'review-1-bridge-1')
  assert.deepEqual(doc.revisions[1].lines,[...doc.revisions[0].lines,'提交后接收方显示签收 F1:1 F2:1-2'])
  assert.equal(doc.revisions[1].edits,1)
  assert.deepEqual(doc.exploration?.investigation?.bridges,[{packets:1,added:1,repeated:1,rejected:2}])
})

test('无有效缺口或关闭复查时，K 不额外调用模型',async()=>{
  for(const {doc,calls} of [await produce('bridge',0),await produce('bridge',2,false)]){
    assert.equal(calls.length,3)
    assert.deepEqual(doc.revisions.at(-1)!.lines,doc.revisions[0].lines)
  }
})

test('首轮和补查都剔除测试设计，重复出现的同一线索只发出一次请求',async()=>{
  const {reading}=sample('bridge')
  const lead='? F1:1 `parcelEntered` 接收后显示什么'
  let followups=0
  const generate:Generate=async task=>{
    if(task.phase==='plan')return '1|提交|导航|F1:1'
    if(task.phase==='write')
      return task.prompt.includes('send("parcelEntered")')
        ? ['提交发出消息 F1:1','测试步骤：选择提交并断言成功 F1:1',lead].join('\n')
        : '收到消息 F2:1'
    assert.equal(task.phase,'review')
    followups++
    return ['消息到达后显示签收 F1:1 F2:1-2','P0 必测：签收回归 F2:2',lead].join('\n')
  }
  const doc=await author(reading,generate,4)
  assert.equal(followups,1)
  const first=doc.revisions[0].lines
  assert.deepEqual(first.toSorted(),['提交发出消息 F1:1','收到消息 F2:1'].sort())
  assert.deepEqual(doc.revisions.at(-1)!.lines,[...first,'消息到达后显示签收 F1:1 F2:1-2'])
})
