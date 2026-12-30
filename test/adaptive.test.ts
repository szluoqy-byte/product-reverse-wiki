import assert from 'node:assert/strict'
import {test} from 'node:test'
import {snapshot} from './inventory-fixture.ts'
import {exploration,sourceWindow} from '../service/exploration.ts'
import {coverageReading} from '../service/coverage-reading.ts'
import {discoverTargets,scanTargets} from '../service/source-inventory.ts'
import {mergeFacts} from '../src/production/adaptive.ts'
import {author,type Reading} from '../src/production/author.ts'

test('提纲漏掉的仓库和位置仍可入队，动态分批、独立增补和重放保持确定性',()=>{
  const items=Object.fromEntries(Array.from({length:180},(_,i)=>['area/'+i+'.custom','<button onClick={update}>']))
  const {project,files,seen,accept,visible}=snapshot({
    api:{'api.java':'@PostMapping("/start")'},
    web:items,worker:{'limit.py':'maximum = 18'},
  })
  const signals=scanTargets(project,files)
  assert.equal(signals.length,182)
  assert.deepEqual(discoverTargets(project,files).targets,signals.slice(0,108))
  const queue=exploration(project,files,seen,accept,signals)
  const plan='1|仅列出一个目标|F1\n未知批次|F2-F99999'
  const inventory=coverageReading(project,files,seen,visible,accept,queue.schedule)
  inventory.prepare(plan)
  const first=queue.start(plan)
  const keys=first.flatMap(x=>x.keys)
  assert.ok(first.length>3)
  assert.ok(first.every(x=>x.keys.length<=12&&x.source()!.text.length<=42000))
  assert.equal(keys.length,new Set(keys).size)
  assert.ok(keys.includes('F1')&&keys.includes(files.at(-1)!.key))
  assert.equal(seen.size,0)
  assert.deepEqual(queue.start(plan).map(x=>x.keys),first.map(x=>x.keys))
  first.forEach(x=>x.source()!.delivered())
  assert.equal(queue.remaining(),signals.length-keys.length)
  const more=queue.expand(['继续查明 F1 接收后能否操作'],['已读 F1:1'])
  assert.ok(more.length>0&&more.every(t=>t.followup))
  assert.ok(more.flatMap(x=>x.keys).some(k=>!keys.includes(k)))
  assert.ok(more.flatMap(x=>x.keys).includes('F1'))
  const audit=inventory.audit(['已读 F1:1'],[1])
  assert.equal(audit.entries.length,signals.length)
  assert.equal(audit.entries.filter(t=>t.supplied).length,keys.length)
  assert.ok(audit.entries.some(t=>t.part===0&&t.status==='unread'&&!t.supplied))
  assert.ok(audit.entries.some(t=>t.part>first.length&&!t.supplied))
  assert.equal(audit.entries.find(t=>t.key==='F1')?.status,'indexed')
})

test('窗口跨多个独立入口按真实行授予引用，长行、凭据、缺口与未交付位置不能引用',()=>{
  const contents=Array.from({length:152},(_,i)=>'unrelated '+i)
  contents[0]='<input required>'
  contents[1]='password = "secret-sample"'
  contents[2]='x'.repeat(810)
  contents[151]='if (failed) toast("Invalid selection")'
  const {project,files,visible,accept}=snapshot({a:{'src/entry.other':contents.join('\r\n')}})
  const src=sourceWindow(project,scanTargets(project,files)[0],880,accept)!
  assert.ok(src.text.length<=880)
  assert.match(src.text,/1 <input required>/)
  assert.match(src.text,/152 if \(failed\)/)
  assert.doesNotMatch(src.text,/secret-sample|xxxx/)
  assert.equal(visible('F1:1'),false)
  src.delivered()
  assert.ok(visible('F1:1')&&visible('F1:152'))
  assert.equal(visible('F1:1-4'),false)
})

test('只接纳已交付的事实，跨对象同文与不同引文保留，空标题、查漏提示均不进入正文',()=>{
  const lines=['- 创建 F1:1']
  const stats=mergeFacts(lines,[
    '# 空标题','• 创建 F1:1','无证据','不可见 F1:1 F8:4','# 补充','创建 F2:1','管理员创建 F1:1',
    '? F2 下游','- ？异常时的结果','OK'
  ].join('\n'),r=>['F1:1','F2:1'].includes(r))
  assert.deepEqual(lines,['- 创建 F1:1','# 补充','创建 F2:1','管理员创建 F1:1'])
  assert.deepEqual(stats,{leads:['F2 下游','异常时的结果'],added:2,repeated:1,unsupported:2})
})

test('先交付源码，线索再触发补查，最后按业务语义复查，计划与线索不给事实授信',async()=>{
  const {project,files,seen,accept,visible}=snapshot({web:{'view.js':'<button>提交</button>'},api:{'worker.xyz':'send()'}})
  const key=files.find(f=>f.repo==='web')!.key,other=files.find(f=>f.repo==='api')!.key
  const reading:Reading={mode:'tools',snapshot:'fixed',context:'directory',visible,
    exploration:exploration(project,files,seen,accept)}
  const names:string[]=[]
  const result=await author(reading,async({phase,name,prompt},s)=>{
    names.push(name)
    if(phase==='plan')return '提纲无有效分组'
    if(name==='part-1'){
      assert.equal(s?.work?.packetOnly,true)
      assert.equal(visible(key+':1'),false)
      assert.equal(s?.compact,undefined)
      return '提交 '+key+':1\n? 查请求 '+other+'\n完成 '+other+':1'
    }
    if(name==='part-2'){
      assert.equal(s?.work?.packetOnly,false)
      assert.ok(visible(key+':1')&&!visible(other+':1'))
      assert.match(prompt,/查请求/)
      assert.match(s!.compact!,/send\(\)/)
      return '发起请求 '+other+':1\n? 核实最终结果'
    }
    assert.equal(phase,'review')
    assert.match(prompt,/核实最终结果/)
    return 'OK'
  },1)
  assert.deepEqual(names,['plan','part-1','part-2','review'])
  assert.equal(result.exploration?.batches[0].unsupported,1)
  assert.deepEqual(result.revisions[0].lines,['提交 '+key+':1','发起请求 '+other+':1'])
})

test('无静态信号时仍可用工具探索，整轮没有一条可回源的事实时阻止空文档入库',async()=>{
  const {project,files,seen,accept,visible}=snapshot({lib:{'data.xyz':'read()'}})
  const reading:Reading={mode:'tools',snapshot:'fixed',context:'directory',visible,
    exploration:exploration(project,files,seen,accept)}
  let n=0
  await assert.rejects(author(reading,async({phase},s)=>{
    if(phase==='plan')return 'unstructured'
    n++
    assert.equal(s?.work?.packetOnly,false)
    return '无依据 F1:1'
  },0),/未得到可回源/)
  assert.equal(n,2)
})

test('超长原稿按段复查，每段的行号彼此独立，段外线索只读，同轮只产生一份修订',async()=>{
  const rows=Array.from({length:80},(_,i)=>'动作'+i+' '+('文'.repeat(970))+' F1:1')
  rows.splice(50,0,'# 第二节')
  const seen:string[]=[]
  const reading:Reading={mode:'tools',snapshot:'example',context:'folder',visible:r=>r==='F1:1',
    exploration:{
      start:()=>[{keys:['F1'],goals:['目标'],source:()=>undefined}],
      expand:()=>[],remaining:()=>0
    }}
  const result=await author(reading,async({phase,name,prompt},s)=>{
    if(phase==='plan')return '1|功能|F1'
    if(phase==='write')return rows.join('\n')
    seen.push(name)
    assert.match(prompt,/其他段落涉及相同文件/)
    assert.ok(prompt.length<70000)
    if(name==='review-1-part-1'){
      assert.equal(s?.moreInRound,true)
      assert.match(prompt,/1\|动作0 /)
      return '-2'
    }
    assert.ok(!s?.moreInRound)
    assert.match(prompt,/1\|# 第二节\n2\|动作50 /)
    assert.throws(()=>s?.validate?.('-60'),/行号/)
    return '=2 新动作 F1:1'
  },1)
  assert.deepEqual(seen,['review-1-part-1','review-1-part-2'])
  assert.equal(result.revisions.length,2)
  assert.equal(result.revisions[1].edits,2)
  assert.deepEqual(result.revisions[0].lines,rows)
  assert.deepEqual(result.revisions[1].lines,[rows[0],...rows.slice(2,51),'新动作 F1:1',...rows.slice(52)])
})
