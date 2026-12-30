import assert from 'node:assert/strict'
import {test} from 'node:test'
import {snapshot} from './inventory-fixture.ts'
import {breadthExploration} from '../service/breadth.ts'
import {exploration} from '../service/exploration.ts'
import {coverageReading} from '../service/coverage-reading.ts'
import {author,type Reading} from '../src/production/author.ts'

test('保留小仓和强信号，在不同计划间轮换外围片段，同一份规划可重现',()=>{
  const pages=Object.fromEntries(Array.from({length:300},(_,n)=>['view/'+n+'.custom','<button onClick={save}>编辑</button>']))
  const {project,files,seen,accept}=snapshot({ui:pages,api:{'list.py':'@route("/items")'},job:{'send.java':'notify("完成")'}})
  const plan='1|查看物品|F1'
  const old=exploration(project,files,seen,accept).start(plan).flatMap(t=>t.keys)
  const queue=breadthExploration(project,files,seen,accept)
  const tasks=queue.start(plan)
  const keys=tasks.flatMap(t=>t.keys)
  assert.ok(tasks.every(t=>t.keys.length<=12&&t.source()!.text.length<=42000))
  assert.equal(seen.size,0)
  assert.ok(keys.length>old.length)
  assert.equal(new Set(keys).size,keys.length)
  assert.deepEqual(new Set(files.filter(f=>keys.includes(f.key)).map(f=>f.repo)),new Set(['api','job','ui']))
  const second=queue.start('2|编辑物品|F1').flatMap(t=>t.keys)
  assert.ok(keys.some(k=>!second.includes(k)))
  assert.ok(keys.filter(k=>second.includes(k)).length>=keys.length/2)
  const replay=queue.start(plan)
  assert.deepEqual(replay.map(t=>t.keys),tasks.map(t=>t.keys))
  assert.deepEqual(replay.map(t=>t.source()!.text),tasks.map(t=>t.source()!.text))
})

function example(){
  const input=snapshot({
    app:{'index.ts':'<button onClick={transferItem}>移交</button>'},
    server:{'dest.custom':'function transferItem(id) {\npassword = "withheld-value"\n  return forward(id)\n}',
      'tests/setup.js':'function transferItem(id) {}','docs/guide.md':'transferItem','plain.java':'editItem()'}
  })
  const {project,files,seen,accept}=input
  const key=(name:string)=>files.find(f=>f.path===name)!.key
  const queue=breadthExploration(project,files,seen,accept)
  return {...input,queue,ui:key('index.ts'),dest:key('dest.custom'),plain:key('plain.java')}
}

test('只跟进来自已交付原文的字面词，不暴露凭据、不跨隔断授信，补查上下游在同一包',()=>{
  const {queue,ui,dest,plain,visible}=example()
  const [first]=queue.start('提纲没有可用文件号')
  const packet=first.source()!
  const lead=ui+':1 `transferItem` 去向'
  assert.deepEqual(queue.expand([lead],[]),[])
  packet.delivered()
  assert.deepEqual(queue.expand([plain+':1 `editItem`',ui+':1 `editItem`',ui+':1 `.*[`'],[]),[])
  const extra=queue.expand([lead,lead],[])
  assert.equal(extra.length,1)
  assert.deepEqual(extra[0].keys,[ui,dest])
  const data=extra[0].source()!
  assert.doesNotMatch(data.text,/withheld-value|tests\/|docs\//)
  assert.equal(visible(dest+':1'),false)
  data.delivered()
  assert.equal(visible(dest+':1'),true)
  assert.equal(visible(dest+':3'),true)
  assert.equal(visible(dest+':1-3'),false)
  assert.deepEqual(queue.expand([lead],[]),[])
})

test('定向补查和复查不重复目录和工具历史，复查只接收增量片段，未知引文不能入稿',async()=>{
  const {ui,dest,queue,visible,files,project,seen,accept}=example()
  const reading:Reading={mode:'tools',snapshot:'s',guide:()=>'<guide>',context:'<directory>',visible,
    inventory:coverageReading(project,files,seen,visible,accept,queue.schedule,true),exploration:queue}
  const calls:string[]=[]
  const output=await author(reading,async({name,phase,prompt},support)=>{
    calls.push(name)
    if(phase==='plan'){
      assert.match(prompt,/<directory>/)
      return '1|初始标题建议|'+ui
    }
    assert.doesNotMatch(prompt,/<directory>|<guide>|withheld-value|三批正文/)
    assert.equal(support?.compact,undefined)
    if(phase==='review'){
      assert.equal(support?.evidenceOnly,true)
      assert.match(prompt,/接收移交/)
      assert.doesNotMatch(prompt,/初始标题建议|虚构/)
      return 'OK'
    }
    assert.equal(support?.work?.packetOnly,true)
    if(name==='part-1')return '移交按钮 '+ui+':1\n虚构 '+dest+':1\n? '+ui+':1 `transferItem` 去向'
    assert.match(prompt,/移交按钮/)
    assert.match(prompt,/return forward/)
    return '接收移交 '+dest+':1 '+dest+':3'
  },1)
  assert.deepEqual(calls,['plan','part-1','part-2','review'])
  assert.deepEqual(output.exploration?.batches.map(b=>[b.followup,b.added,b.unsupported]),[[false,1,1],[true,1,0]])
  assert.equal(output.revisions.at(-1)?.lines.length,2)
})

test('非典型语言且无信号时仍可从明确的行号或只读目录开始',()=>{
  const {project,files,seen,accept}=snapshot({a:{'code.xyz':'go()\naccept()'}})
  const queue=breadthExploration(project,files,seen,accept)
  assert.equal(queue.start('未给位置')[0].source(),undefined)
  assert.match(queue.start('1|接收|F1:2')[0].source()!.text,/2 accept\(\)/)
})

test('多个交接线索不能挤占全部新入口，未命中框架规则的接收端也能被查到',()=>{
  const handlers=Object.fromEntries(Array.from({length:280},(_,i)=>['view/'+i+'.screen','<button onClick={handle_'+i+'()}>操作</button>']))
  const targets=Object.fromEntries(Array.from({length:280},(_,i)=>['server/'+i+'.lang','function handle_'+i+'() {}']))
  const {project,files,seen,accept}=snapshot({app:handlers,other:targets})
  const queue=breadthExploration(project,files,seen,accept)
  const first=queue.start('1|发现界面|F1')
  first.forEach(t=>t.source()!.delivered())
  const sources=new Set(first.flatMap(t=>t.keys))
  const leads=first.flatMap(t=>t.keys.slice(0,3)).map(key=>{
    const path=files.find(x=>x.key===key)!.path
    return key+':1 `handle_'+path.split('/')[1].split('.')[0]+'(` 处理结果'
  })
  const extra=queue.expand(leads,[])
  assert.equal(extra.length,Math.ceil(first.length/5))
  for(const t of extra){
    assert.ok(t.followup&&t.keys.length<=12)
    const packet=t.source()!
    assert.match(packet.text,/function handle_/)
    assert.ok(packet.text.length<=42000)
    const fresh=t.keys.filter(k=>!sources.has(k)&&files.find(f=>f.key===k)!.repo==='app')
    assert.ok(fresh.length>=6)
    packet.delivered()
  }
  const keys=extra.flatMap(t=>t.keys)
  assert.equal(new Set(keys).size,keys.length)
  assert.equal(queue.remaining(),280-sources.size-keys.filter(k=>!sources.has(k)&&files.find(f=>f.key===k)!.repo==='app').length)
})

test('大文件保留主锚点，同时让其他候选窗口随不同计划变化',()=>{
  const body=Array.from({length:900},(_,i)=>i%100===0?'<input required value="'+i+'"/>':' '.repeat(60)).join('\n')
  const run=(plan:string)=>{
    const {project,files,seen,accept,pages}=snapshot({app:{'form.ui':body}})
    const queue=breadthExploration(project,files,seen,accept)
    const [task]=queue.start(plan)
    task.source()!.delivered()
    const anchors=pages[0].lines.filter(([,text])=>text.includes('<input')).map(([n])=>n)
    assert.equal(anchors.length,3)
    assert.ok(anchors.includes(queue.schedule.signals[0].line))
    return anchors.join(',')
  }
  assert.ok(new Set(Array.from({length:8},(_,i)=>run('1|操作组 '+i+'|F1'))).size>1)
})
