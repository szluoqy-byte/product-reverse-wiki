import {test} from 'node:test'
import assert from 'node:assert/strict'
import {attachReferences,corroborate,type EvidencePacket} from '../src/production/corroboration.ts'
import {corroborateDraft,supportPackets} from '../service/source-corroboration.ts'
import {survey} from '../service/survey.ts'
import {snapshot} from './inventory-fixture.ts'

test('只增补本轮看到的有效定位，原句、既有引文、行号和不确定陈述保留',async()=>{
  const lines=['# 转账','转账发起（F1:1）','接收结果 F1:1','异步回查 F1:1','其他 F1:1','第三方 F1:1','补充路径 F1:1','另一条件 F1:1']
  const before=structuredClone(lines)
  const part:EvidencePacket={rows:[2,3,4,5,6,7,8],prompt:'证据',begin(){},witnessed:p=>p.key==='F1'}
  const report=await corroborate(lines,[part],async(_,opts)=>{
    assert.ok(opts?.evidenceOnly)
    return ['2|F1:1 F1:3-5','3|F2:1','4|?','5|F1:8','5|F1:9','6|修改这条 F1:2','7|F1:1-99','8|F1:1','1|F1:1'].join('\n')
  })
  const out=attachReferences(lines,report)
  assert.deepEqual(lines,before)
  assert.deepEqual(report.additions,[{row:2,refs:['F1:3-5']}])
  assert.deepEqual(report.pending,[3,4,5,6,7])
  assert.equal(out[1],'转账发起（F1:1 F1:3-5）')
  assert.deepEqual(out.slice(2),lines.slice(2))
  await assert.rejects(corroborate(lines,[part,part],async()=> 'OK'),/重复/)
})

test('跨仓稀有原文可用于补证，排除测试文件、凭据、未展示和空白位置',()=>{
  const s=snapshot({front:{'src/a.ts':'submit()\nregisterHandler()\n'},
    back:{'x.ext':'\npassword = "hidden-value"\nif paid itemReleased()\n\n'+('other\n'.repeat(30))+'silentReturn()',
      'tests/file.ext':'itemReleased() should not see'}})
  const id=(file:string)=>s.files.find(f=>f.path===file)!.key
  const f=id('src/a.ts'),b=id('x.ext')
  const [packet]=supportPackets(s.project,['# 使用','提交后 itemReleased 释放物品 '+f+':1'])
  assert.match(packet.prompt,/3 if paid itemReleased/)
  assert.doesNotMatch(packet.prompt,/hidden-value|should not see|silentReturn/)
  assert.ok(packet.witnessed({key:b,first:3,last:3}))
  for(const [first,last]of [[2,3],[4,4],[35,35],[3,99]])assert.ok(!packet.witnessed({key:b,first,last}))
})

test('每一批核对单独交付材料，码库快照与原稿不匹配时停止',async()=>{
  const s=snapshot({front:{'input.java':'send()'},back:{'finish.py':'finish()'}})
  const key=s.files.find(f=>f.path==='finish.py')!.key
  const input=s.files.find(f=>f.path==='input.java')!.key
  const queue=survey(s.project,s.files,s.accept,'workspace')
  const reading={mode:'tools' as const,snapshot:'S-files',visible:s.visible,context:'',exploration:queue}
  const lines=Array.from({length:19},(_,i)=>'发起操作'+i+' '+input+':1')
  const report=await corroborateDraft(s.project,lines,reading,async({name},opts)=>{
    assert.ok(!opts?.evidenceOnly)
    if(name==='review-1-sources-1'){
      queue.observe(key,1)
      return '1|'+key+':1'
    }
    return '19|'+key+':1'
  })
  assert.equal(report.packets,2)
  assert.equal(report.inspected,19)
  assert.deepEqual(report.additions,[{row:1,refs:[key+':1']}])
  assert.deepEqual(report.pending,[19])
  await assert.rejects(corroborateDraft(s.project,lines,{...reading,snapshot:'different'},async()=>'OK'),/快照不一致/)
})
