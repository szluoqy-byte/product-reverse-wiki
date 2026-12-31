import assert from 'node:assert/strict'
import {test} from 'node:test'
import {author,type Reading} from '../src/production/author.ts'
import {expandCitations,SourcePacket} from '../src/production/source-packet.ts'
import {reviewSupport} from '../src/production/support.ts'
import type {Mode} from '../src/production/inquiry.ts'
import {survey} from '../service/survey.ts'
import {snapshot} from './inventory-fixture.ts'

function sample(mode:Mode='completion',extra=''){
  const {project,files,visible,accept}=snapshot({
    client:{'store.custom':'option = "express"\nopenParcel(option)\npassword = "literal-test-sample"\nshowNext()'+extra},
    service:{'orders.rb':'def openParcel(key)\n  display(key, "明细")\nend','tests/mock.py':'openParcel("omitted-test")'}
  })
  const work=survey(project,files,p=>{
    accept(p)
    for(const [n] of p.lines)work.observe(p.key,n)
  },mode)
  const reading:Reading={mode:'tools',context:'',snapshot:'static',exploration:work,visible}
  return {work,reading}
}

test('每条陈述独立检查证据。补查缺项时重新取两仓原文，额外材料不提供给首次判读',async()=>{
  const {work,reading}=sample()
  work.start('先了解业务')
  const lines=['选择快车并打开明细 F1:2','进入下一步 F1:4']
  const result=await reviewSupport(lines,2,[],work.sources!,work,async({prompt,name},support)=>{
    assert.doesNotMatch(prompt,/literal-test-sample|omitted-test/)
    if(name==='review-2-support-1'){
      assert.equal(support?.evidenceOnly,true)
      assert.match(prompt,/openParcel\(option\)/)
      assert.doesNotMatch(prompt,/express|orders.rb/)
      assert.doesNotMatch(prompt.split('本项结束')[0],/showNext/)
      return '1|查|选项 express 和 openParcel 的接收、显示端\n2|足'
    }
    assert.equal(name,'review-2-trace-1')
    assert.ok(!support?.evidenceOnly)
    assert.match(prompt,/display\(key, "明细"\)/)
    assert.match(prompt,/option = "express"/)
    return '1|补|F1:1 F2:1-2\n2|补|F2:2'
  },2,reading.visible)
  assert.deepEqual(result.lines,['选择快车并打开明细 F1:2 F1:1 F2:1-2',lines[1]])
  assert.deepEqual(result.report.gaps,[1])
  assert.equal(result.confirmed.size,2)
  assert.equal(reading.visible('F1:3'),false)
})

test('来源合规时展开省略的文件号，数字文案、非法位置、隐藏行和越界不扩展引文',()=>{
  const text='入口和结果 F1:2,4-6，8 F2:8'
  const allowed=(r:string)=>['F1:2','F1:4-6','F1:8','F2:8'].includes(r)
  assert.equal(expandCitations(text,allowed),'入口和结果 F1:2 F1:4-6 F1:8 F2:8')
  for(const t of ['限制 F1:2，8种组合','F1:2,8.25','F1:2,5-4','F1:2,3','F1:2,9999999'])
    assert.equal(expandCitations(t,allowed),t)
  const p=new SourcePacket(100)
  for(const n of [1,3])p.add({key:'F1',n,text:'row'})
  assert.equal(p.includes('F1:1-3'),false)
  assert.equal(p.includes('F1:1-99999999'),false)
})

test('缺少裁决、重复表决、伪造新引用都不丢旧知识，待核实新发现不能混入正文',async()=>{
  const {reading}=sample()
  const doc=await author(reading,async({phase,name,prompt})=>{
    if(phase==='plan')return '1|查明细|F1:2'
    if(phase==='write')return '现有入口 F1:2\n旧事实 F1:4'
    if(name==='review')return 'OK'
    if(name.includes('-inventory-')){
      assert.match(prompt,/现有入口/)
      assert.doesNotMatch(prompt,/literal-test-sample|omitted-test/)
      return ['不存在的行 F1:2-4','跳出可见范围 F2:9','旧事实 F1:4','疑似新结果 F2:2','没有证据'].join('\n')
    }
    if(name.includes('-support-'))return '1|足\n1|查|有疑问\n3|查|范围不明'
    assert.match(name,/-trace-/)
    return '1|补|F1:3\n2|原\n2|补|F1:2\n3|疑'
  },1)
  const report=doc.exploration!.investigation!.completion!
  assert.equal(report.invalid,3)
  assert.equal(report.repeated,1)
  assert.equal(report.proposed,1)
  assert.equal(report.inserted,0)
  assert.deepEqual(report.support.pending,[1,2,3])
  assert.deepEqual(doc.revisions[1],{round:1,lines:doc.revisions[0].lines,edits:0})
})

test('新分支需有本批证据并单独核实。修改条件的提议还需另一轮直接对照',async()=>{
  const {reading}=sample()
  const doc=await author(reading,async({phase,name,prompt})=>{
    if(phase==='plan')return '1|选择配送|F1:1'
    if(phase==='write')return '默认选择慢车 F1:1\n快车且可选时进入 F1:2'
    if(name==='review')return 'OK'
    if(name.includes('-inventory-'))return '选择 express 时调用打开操作 F1:1,2'
    if(name.includes('-support-'))return '1|查|默认值\n2|查|限定条件\n3|足'
    if(name.includes('-trace-'))return '1|改|F1:1|慢车|快车\n2|改|F1:1-2|且|或'
    assert.match(name,/-confirm-/)
    assert.match(prompt,/默认选择慢车/)
    assert.match(prompt,/默认选择快车/)
    return '1|是\n2|否'
  },1)
  const report=doc.exploration!.investigation!.completion!
  assert.equal(report.inserted,1)
  assert.deepEqual(report.support.declined,[2])
  assert.deepEqual(report.support.corrected,[{n:1,before:'慢车',after:'快车'}])
  assert.deepEqual(doc.revisions[1].lines,['默认选择快车 F1:1','选择 express 时调用打开操作 F1:1 F1:2','快车且可选时进入 F1:2 F1:1-2'])
  assert.equal(doc.revisions[0].lines[0],'默认选择慢车 F1:1')
  assert.doesNotMatch(JSON.stringify(doc),/拟议|限定条件|display\(key|待查 /)
})

test('大文件按不重叠的行段检查到末尾。其他批次的可见行不能成为本次发现的证明',async()=>{
  const body=Array.from({length:1111},(_,n)=>'\nrule_'+n+'('+('x'.repeat(100))+')').join('')
  const {reading}=sample('completion',body)
  const rows=new Set<string>()
  let batches=0
  const doc=await author(reading,async({phase,name,prompt})=>{
    if(phase==='plan')return '入口'
    if(phase==='write')return '现有入口 F1:1'
    if(name==='review')return 'OK'
    if(name.includes('-inventory-')){
      const labels=prompt.split('\n负责区间 ')[1].split('\n')[0]
      for(const [,k,a,b] of labels.matchAll(/(F\d+):(\d+)-(\d+)/g))for(let i=+a;i<=+b;i++){
        const r=k+':'+i
        assert.ok(!rows.has(r))
        rows.add(r)
      }
      batches++
      return batches===1?'OK':'使用过去的引文 F1:1'
    }
    return '1|足'
  },1)
  assert.ok(batches>5)
  assert.ok(rows.has('F1:1115'))
  assert.ok(!rows.has('F1:3'))
  assert.equal(rows.size,1117)
  assert.equal(doc.exploration!.investigation!.completion!.inserted,0)
  assert.deepEqual(doc.revisions[1].lines,['现有入口 F1:1'])
})

test('保留原始三视角调查和标准复查，用户选择零轮时不发新增模型请求',async()=>{
  async function run(mode:Mode,rounds:number){
    const {reading}=sample(mode),prompts:string[]=[]
    await author(reading,async({phase,name,prompt})=>{
      prompts.push(prompt)
      if(phase==='plan')return '入口'
      if(phase==='write')return '已选择快车 F1:1'
      if(name.includes('-support-'))return '1|足'
      return 'OK'
    },rounds)
    return prompts
  }
  const left=await run('views',1),right=await run('completion',1)
  assert.deepEqual(left,right.slice(0,left.length))
  assert.equal(right.length,left.length+2)
  assert.deepEqual(await run('views',0),await run('completion',0))
  assert.deepEqual(await run('views',0),await run('outcomes',0))
  const next=await run('outcomes',1)
  assert.deepEqual(right,next.slice(0,right.length))
  assert.equal(next.length,right.length+1)
})

test('从分支独立还原结果，旧稿不进入首次调查。对照只可选取候选，合入前单独核实两端',async()=>{
  const {reading}=sample('outcomes')
  const doc=await author(reading,async({phase,name,prompt},support)=>{
    assert.doesNotMatch(prompt,/literal-test-sample|omitted-test/)
    if(phase==='plan')return '先看寄送服务'
    if(phase==='write')return '运输方式提供快车 F1:1'
    if(name==='review'||name==='review-1-inventory-1')return 'OK'
    if(name==='review-1-support-1')return '1|足'
    if(name==='review-1-branch-1'){
      assert.equal(support?.evidenceOnly,true)
      assert.match(prompt,/openParcel\(option\)/)
      assert.doesNotMatch(prompt,/运输方式提供快车|先看寄送服务/)
      return [
        '运输方式提供快车 F1:1','快车是其中一种运输方式 F1:1',
        '打开快车寄件会显示明细 F1:1-2','存储格式 F2:1',
        '快车同时可选两个地址 F1:1','跨隐藏行 F1:1-4','虚构来源 F4:55',
        '含糊的建议 F1:4','未应答的候选 F1:4'
      ].join('\n')
    }
    if(name==='review-1-contrast-1'){
      assert.equal(support?.evidenceOnly,true)
      assert.match(prompt,/运输方式提供快车/)
      assert.doesNotMatch(prompt,/跨隐藏行|虚构来源|openParcel/)
      return '1|同\n2|留\n3|舍\n4|留\n5|留\n5|同\n6|留|改写文字\n17|留'
    }
    if(name==='review-1-verify-support-1'){
      assert.match(prompt,/打开快车寄件/)
      assert.doesNotMatch(prompt,/运输方式提供快车|改写文字|display\(/)
      return '1|查|接收方是否显示\n2|查|依据不足'
    }
    assert.equal(name,'review-1-verify-trace-1')
    assert.match(prompt,/display\(key, "明细"\)/)
    return '1|补|F2:1-2\n2|疑'
  },1)
  const result=doc.exploration!.investigation!.outcomes!
  const {support,...counts}=result
  assert.deepEqual(support.pending,[2])
  assert.deepEqual(counts,{examined:6,batches:1,comparisons:1,discovered:6,invalid:2,repeated:1,
    equivalent:1,excluded:1,unresolved:2,proposed:2,inserted:1})
  assert.deepEqual(doc.revisions[1],{round:1,edits:1,lines:['运输方式提供快车 F1:1','打开快车寄件会显示明细 F1:1-2 F2:1-2']})
})

test('结果核对逐段遍历大文件，不接受只有上个区间才可见的引文，不删除已有事实',async()=>{
  const {reading}=sample('outcomes','\n'+Array.from({length:700},(_,i)=>'showOption("'+i+'")').join('\n'))
  let n=0
  const doc=await author(reading,async({phase,name})=>{
    if(phase==='plan')return '先看业务数据'
    if(phase==='write')return '快车可用 F1:1'
    if(name==='review'||name.includes('-inventory-'))return 'OK'
    if(name==='review-1-support-1')return '1|足'
    assert.match(name,/-branch-/)
    return ++n===1?'OK':'旧范围中的结果 F1:1'
  },1)
  const r=doc.exploration!.investigation!.outcomes!
  assert.ok(n>1)
  assert.equal(r.examined,706)
  assert.equal(r.invalid,n-1)
  assert.equal(r.inserted,0)
  assert.deepEqual(doc.revisions[1].lines,['快车可用 F1:1'])
})
