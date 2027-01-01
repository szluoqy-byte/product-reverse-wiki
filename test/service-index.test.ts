import {useHAuthor} from './author-fixture.ts'
import {test,type TestContext} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {directory,noteProgress,readingGuide} from '../service/agent-index.ts'
import {finalPromptVersion,journeyPromptVersion,passagePromptVersion,inventoryPromptVersion,journeyRepairPromptVersion,adaptivePromptVersion,breadthPromptVersion,investigationVersions} from '../service/agent.ts'
import {AgentContext} from '../service/agent-context.ts'
import type {Payload} from '../shared/knowledge.ts'
import {provider} from './model-fixture.ts'
import {workspace} from './workspace-fixture.ts'

const files=[
  {repo:'one',path:'src/list.js',lines:100,key:'F1'},
  {repo:'two',path:'src/list.js',lines:2,key:'F2'},
  {repo:'two',path:'src/details.py',lines:8,key:'F3'}
]
const call=(name:string,args:Payload,id='r')=>({id,type:'function' as const,function:{name,arguments:JSON.stringify(args)}})
async function setup(t:TestContext){
  const w=await workspace(t),peer=await provider(t)
  const m=await w.api('models',{model:'fixture',endpoint:peer.endpoint})
  await w.api('models/'+m.id+'/test',{revision:m.revision})
  w.write('src/index.js','export function showItems(items) { return items.map(item => item.name) }\n// unread-tail\n')
  w.commit()
  const lib=await w.create({sources:[w.source],settings:{mode:'agent',rounds:0}})
  peer.requests.length=0
  return {w,peer,lib}
}

test('紧凑目录保留跨仓同名文件和原编号，超大快照提示各段和末尾仓库',()=>{
  const small=directory(files)
  assert.match(small,/one\/src\/ F1=list.js/)
  assert.match(small,/two\/src\/ F2=list.js F3=details.py/)
  const huge=directory(Array.from({length:20000},(_,n)=>({
    repo:n===9913?'small':n<9913?'one':'two',key:'F'+(n+1),path:'modules/'+n+'/index.ts',lines:9
  })))
  assert.ok(huge.length<24000)
  assert.match(huge,/从 one\//)
  assert.match(huge,/F9914–F9914 从 small\//)
  assert.match(huge,/–F20000 从 two\//)
  assert.match(huge,/list_files/)
})

test('分批索引只携带已交付且由该批定位的原文，目录与索引不扩展可见范围',()=>{
  const seen=new Map([['F1',new Map([[1,'seen'],[2,'also-seen'],[5,'not-requested']])],
    ['F2',new Map([[1,'other-batch']])]])
  const plan='1|目标一|F1:1-3 F3:1-999999999 F1:1 F9999:1\n2|目标二|F2:1'
  const first=readingGuide(files,seen,plan,1)
  assert.match(first,/F1 one\/src\/list.js .*已读 1-2,5/)
  assert.match(first,/F1:1 seen\nF1:2 also-seen/)
  assert.match(first,/F3 two\/src\/details.py/)
  assert.doesNotMatch(first,/F1:3|F9999|F3:1|not-requested|other-batch/)
  assert.equal(first.match(/F1:1 seen/g)?.length,1)
  assert.doesNotMatch(readingGuide(files,seen,plan),/also-seen|other-batch/)
  assert.equal(seen.size,2)
})

test('调整起点和页长、重复命中同一源码均不计新进展，完整行可补足截短的搜索结果',()=>{
  const seen=new Set<string>()
  noteProgress({total:3,files},seen)
  noteProgress({total:3,files:files.slice(1)},seen)
  noteProgress({total:0,matches:[]},seen)
  noteProgress({error:'找不到'},seen)
  assert.equal(seen.size,3)
  const match={...files[0],line:2,text:'…partial'}
  noteProgress({total:1,matches:[match]},seen)
  assert.equal(seen.size,4)
  noteProgress({key:'F1',total:100,lines:[[1,'x'],[2,'complete']]},seen)
  noteProgress({key:'F1',total:100,lines:[[2,'complete']]},seen)
  noteProgress({total:1,matches:[{...match,text:'complete'}]},seen)
  assert.equal(seen.size,6)
})

test('规划时折叠较早的工具原文，保留文件号、行号和最新完整应答，文件号调用无需路径',()=>{
  const context=new AgentContext([{role:'user',content:'计划'}],undefined,6000)
  const ask=(n:number)=>context.request({
    assistant:{role:'assistant',content:'进度'+n,tool_calls:[call('read_source',{key:'F1',start:n})]},
    pages:[{key:'F1',total:30,lines:[[n,'数据'+n+'x'.repeat(1200)]]}]
  })
  for(let i=1;i<=6;i++)ask(i).accept()
  const text=JSON.stringify(ask(7).messages)
  assert.match(text,/进度1/)
  assert.match(text,/F1:1-1/)
  assert.doesNotMatch(text,/数据1|undefined\//)
  assert.match(text,/数据7x{1200}/)
})

test('同一批反复读取已见行的不同子区间仍会收尾，保留首轮交付的证据',async t=>{
  const {w,peer,lib}=await setup(t)
  w.write('src/index.js',Array.from({length:12},(_,i)=>'showItems '+(i+1)).join('\n'))
  w.commit()
  let start=0
  peer.plan=()=>{
    if(!peer.requests.at(-1)!.body.tools)return {content:'1|商品查询|显示名称|F1:1'}
    assert.ok(start<8,'变换页长不应导致无限读取')
    return {tool_calls:[call('read_source',{key:'F1',start:++start,limit:13-start})]}
  }
  const job=await w.parse(lib)
  assert.equal(start,7)
  assert.ok(job.events.some((e:Payload)=>e.stage.includes('无新内容')))
  assert.equal(job.buildIds.length,1)
})

test('按文件号查阅和路径查找受快照限制，重启后复用规划回答与已读原文',async t=>{
  const {w,peer,lib}=await setup(t)
  let count=0
  peer.plan=()=>count++?{content:'1|浏览|显示商品|F1:1-2'}:{content:null,tool_calls:[
    call('list_files',{term:'INDEX'},'list'),
    call('read_source',{key:'F1',limit:1},'good'),
    call('read_source',{key:'F1',path:'other.js'},'mismatch'),
    call('read_source',{key:'F01'},'invalid'),
    call('read_source',{key:'F2'},'outside')
  ]}
  peer.fail='write'
  const first=await w.parse(lib,'failed')
  assert.equal(first.input.promptVersion,'general-author.v2/typed-projection.v2.4/final.v1/index.v17.bridge/parallel.v2')
  assert.equal(first.checkpoint.turns,2)
  const tools=peer.requests[1].body.messages.filter((m:Payload)=>m.role==='tool').map((m:Payload)=>JSON.parse(m.content))
  assert.deepEqual(tools[0].files.map((f:Payload)=>f.key),['F1'])
  assert.equal(tools[1].lines.length,1)
  assert.ok(tools.slice(2).every((p:Payload)=>p.error))
  const expected=peer.requests.at(-1)!.body
  const input=JSON.parse(expected.messages[1].content).input
  assert.match(input,/1 export function showItems/)
  assert.match(input,/2 \/\/ unread-tail/)
  assert.doesNotMatch(input,/never-send/)
  await w.restart()
  peer.fail=null
  peer.requests.length=0
  const done=await w.wait((await w.api('jobs/'+first.id+'/retry',{})).id)
  assert.deepEqual(peer.requests[0].body,expected)
  assert.equal(done.restored,2)
  assert.ok(peer.requests.every(r=>r.phase!=='plan'))
  assert.ok(peer.requests.filter(r=>r.phase==='map').every(r=>!r.body.tools))
})

test('H 兼容性 · 三次独立调查，合稿中断后重启只重发合稿，结构转换只看成稿',async t=>{
  useHAuthor(t)
  const {w,peer,lib}=await setup(t)
  const steps=['part-1-actions','part-2-state','part-3-flows','part-4-edit']
  const markers=['调查甲','调查乙','调查丙']
  peer.writer=({name}:Payload)=>({content:(markers[steps.indexOf(name)]??'合稿')+' showItems 查看商品名称 F1:1'})
  peer.intercept=(phase:string,res:import('node:http').ServerResponse)=>{
    if(phase!=='write'||JSON.parse(peer.requests.at(-1)!.body.messages[1].content).name!==steps.at(-1))return
    res.writeHead(401)
    res.end()
    return true
  }
  const failed=await w.parse(lib,'failed')
  assert.equal(failed.input.promptVersion,investigationVersions.completion)
  const bodies=peer.requests.filter(r=>r.phase==='write').map(r=>r.body)
  assert.deepEqual(bodies.map(b=>JSON.parse(b.messages[1].content).name),steps)
  for(const b of bodies.slice(0,3)){
    assert.ok(b.tools?.length)
    assert.doesNotMatch(JSON.stringify(b.messages),/调查[甲乙丙]/)
  }
  const edit=bodies[3]
  assert.equal(edit.tools,undefined)
  for(const marker of markers)assert.ok(edit.messages[1].content.includes(marker))
  await w.restart()
  peer.intercept=undefined
  peer.requests.length=0
  const done=await w.wait((await w.api('jobs/'+failed.id+'/retry',{})).id)
  assert.equal(done.restored,5)
  assert.deepEqual(peer.requests.filter(r=>r.phase!=='map').map(r=>r.body),[edit])
  assert.deepEqual(done.writing.lines,[1,1,1,1])
  const maps=JSON.stringify(peer.requests.filter(r=>r.phase==='map'))
  assert.match(maps,/合稿 showItems/)
  assert.doesNotMatch(maps,/调查[甲乙丙]/)
  const path=join(w.storage,'libraries',lib.id,'jobs',done.id,'document.json')
  const {investigation}=JSON.parse(readFileSync(path,'utf8')).exploration
  assert.equal(investigation.mode,'completion')
  assert.deepEqual(Object.keys(investigation).sort(),['mode','passes'])
})

test('K 组单次读码无法引用快照外的行，无可回源事实时停止在转换之前',async t=>{
  const {w,peer,lib}=await setup(t)
  peer.write='showItems 查看商品名称 F1:99'
  const failed=await w.parse(lib,'failed')
  assert.match(failed.error,/没有可回源的产品事实/)
  assert.ok(!peer.requests.some(r=>r.phase==='map'))
  assert.equal(failed.buildIds,undefined)
})

test('终稿核实途中中断后逐批恢复，沿用原快照和复查，不向转换模型传递核实过程',async t=>{
  const {w,peer}=await setup(t)
  const lib=await w.create({name:'终稿核实',sources:[w.source],settings:{mode:'agent',rounds:1}})
  peer.fail='plan'
  const seed=await w.parse(lib,'failed')
  await w.restart(()=>{
    const path=join(w.storage,'workspace.json')
    const state=JSON.parse(readFileSync(path,'utf8'))
    state.jobs.find((j:Payload)=>j.id===seed.id).input.promptVersion=investigationVersions.verified
    writeFileSync(path,JSON.stringify(state))
  })
  peer.fail=null
  peer.write=Array.from({length:23},(_,i)=>'showItems 查看商品名称'+i+' F1:1').join('\n')
  peer.intercept=(phase:string,res:import('node:http').ServerResponse)=>{
    if(phase!=='review')return
    const {name}=JSON.parse(peer.requests.at(-1)!.body.messages[1].content)
    if(name==='review-1-evidence-2'){res.writeHead(401);res.end();return true}
    if(name!=='review-1-evidence-1')return
    const content=Array.from({length:22},(_,i)=>i===0?'1|+|F1:2':(i+1)+'|=').join('\n')
    res.writeHead(200,{'content-type':'application/json'})
    res.end(JSON.stringify({choices:[{message:{role:'assistant',content}}],usage:{total_tokens:13}}))
    return true
  }
  const failed=await w.wait((await w.api('jobs/'+seed.id+'/retry',{})).id,'failed')
  const expected=peer.requests.at(-1)!.body
  assert.equal(JSON.parse(expected.messages[1].content).name,'review-1-evidence-2')
  assert.equal(expected.tools,undefined)
  assert.equal(failed.checkpoint.name,'review-1-evidence-1')
  w.write('src/index.js','changedSnapshot()')
  w.commit()
  await w.restart()
  peer.intercept=null
  peer.requests.length=0
  const done=await w.wait((await w.api('jobs/'+failed.id+'/retry',{})).id)
  assert.deepEqual(peer.requests.filter(r=>r.phase!=='map').map(r=>r.body),[expected])
  assert.equal(done.restored,failed.checkpoint.turns)
  assert.deepEqual(done.reviewEdits,[1])
  const artifact=join(w.storage,'libraries',lib.id,'jobs',done.id,'document.json')
  const doc=JSON.parse(readFileSync(artifact,'utf8'))
  assert.equal(doc.revisions[1].lines[0],'showItems 查看商品名称0 F1:1 F1:2')
  assert.equal(doc.exploration.investigation.verification.batches,2)
  assert.doesNotMatch(JSON.stringify(peer.requests.filter(r=>r.phase==='map')),/逐行核实原稿|changedSnapshot|1\|\+\|F1:2/)
})

test('升级前的终稿任务重试沿用旧目录、工具定义和提示，复用校验通过的断点',async t=>{
  const {w,peer,lib}=await setup(t)
  peer.fail='plan'
  const empty=await w.parse(lib,'failed')
  await w.restart(()=>{
    const path=join(w.storage,'workspace.json')
    const state=JSON.parse(readFileSync(path,'utf8'))
    state.jobs[0].input.promptVersion=finalPromptVersion
    writeFileSync(path,JSON.stringify(state))
  })
  peer.fail='write'
  peer.requests.length=0
  const old=await w.wait((await w.api('jobs/'+empty.id+'/retry',{})).id,'failed')
  const body=peer.requests[0].body
  assert.deepEqual(body.tools[1].function.parameters.required,['repo','path'])
  assert.doesNotMatch(JSON.parse(body.messages[1].content).input,/完整目录按仓库/)
  const expected=peer.requests.at(-1)!.body
  await w.restart()
  peer.fail=null
  peer.requests.length=0
  const done=await w.wait((await w.api('jobs/'+old.id+'/retry',{})).id)
  assert.equal(done.restored,2)
  assert.deepEqual(peer.requests[0].body,expected)
})

for(const version of [journeyPromptVersion,passagePromptVersion,inventoryPromptVersion,journeyRepairPromptVersion,adaptivePromptVersion,breadthPromptVersion]){
  test('复查按原版本供给证据，重启后从转换继续 '+version.split('/').at(-1),async t=>{
    const {w,peer}=await setup(t)
    w.write('src/items.py','@router.get("/items")\ndef items():\n    return list_items()\n')
    w.commit()
    const lib=await w.create({name:'复查',sources:[{...w.source,include:['src/index.js','src/items.py']}],
      settings:{mode:'agent',rounds:1}})
    peer.fail='plan'
    const empty=await w.parse(lib,'failed')
    await w.restart(()=>{
      const path=join(w.storage,'workspace.json')
      const state=JSON.parse(readFileSync(path,'utf8'))
      state.jobs.find((j:Payload)=>j.id===empty.id).input.promptVersion=version
      writeFileSync(path,JSON.stringify(state))
    })
    peer.fail='map'
    const first=await w.wait((await w.api('jobs/'+empty.id+'/retry',{})).id,'failed')
    const review=peer.requests.find(r=>r.phase==='review')!
    if(version===adaptivePromptVersion||version===breadthPromptVersion){
      const packet=peer.requests.find(r=>r.phase==='write')!
      assert.ok(!packet.body.tools)
      if(version===breadthPromptVersion){
        assert.ok(!review.body.tools)
        assert.match(JSON.parse(review.body.messages[1].content).input,/仅依据所附片段/)
      }else assert.match(JSON.parse(review.body.messages[1].content).input,/独立审查各批事实/)
    }else assert.equal(JSON.parse(review.body.messages[1].content).input.includes('return list_items()'),version!==journeyPromptVersion)
    const supplied=peer.requests.some(r=>r.phase==='write'&&JSON.parse(r.body.messages[1].content).input.includes('return list_items()'))
    assert.equal(supplied,[breadthPromptVersion,adaptivePromptVersion,journeyRepairPromptVersion,inventoryPromptVersion].includes(version))
    assert.doesNotMatch(JSON.stringify(review.body),/never-send-/)
    const expected=peer.requests.at(-1)!.body
    w.write('src/items.py','return replacement()\n')
    w.commit()
    await w.restart()
    peer.fail=null
    peer.requests.length=0
    const done=await w.wait((await w.api('jobs/'+first.id+'/retry',{})).id)
    assert.equal(done.restored,first.checkpoint.turns)
    assert.deepEqual(peer.requests[0].body,expected)
    assert.ok(peer.requests.every(r=>r.phase==='map'))
  })
}

test('动态批次中断后按原快照恢复，只统计实际接纳的正文和新排入的补查',async t=>{
  const {w,peer}=await setup(t)
  const include=['src/index.js']
  for(let i=1;i<=35;i++){
    const path='src/view'+i+'.js'
    w.write(path,'<button onClick={change}>Change '+i+'</button>\n')
    include.push(path)
  }
  w.commit()
  const lib=await w.create({name:'动态分工',sources:[{...w.source,include}],settings:{mode:'agent',rounds:0}})
  peer.fail='plan'
  const seed=await w.parse(lib,'failed')
  await w.restart(()=>{
    const path=join(w.storage,'workspace.json')
    const state=JSON.parse(readFileSync(path,'utf8'))
    state.jobs.find((j:Payload)=>j.id===seed.id).input.promptVersion=adaptivePromptVersion
    writeFileSync(path,JSON.stringify(state))
  })
  peer.fail=null
  peer.write='showItems 查看商品名称 F1:1\n- showItems 查看商品名称 F1:1\n未知操作 F9999:1\n? 补查后续影响'
  let written=0
  peer.intercept=(phase:string,res:import('node:http').ServerResponse)=>{
    if(phase!=='write'||++written!==2)return
    res.writeHead(401);res.end()
    return true
  }
  const interrupted=await w.wait((await w.api('jobs/'+seed.id+'/retry',{})).id,'failed')
  const expected=peer.requests.at(-1)!.body
  assert.equal(JSON.parse(expected.messages[1].content).name,'part-2')
  assert.equal(interrupted.writing.targets.length,4)
  assert.deepEqual(interrupted.writing.lines,[1])
  w.write(include[1],'<div>replacement</div>')
  w.commit()
  await w.restart()
  peer.requests.length=0
  const done=await w.wait((await w.api('jobs/'+interrupted.id+'/retry',{})).id)
  assert.equal(done.restored,interrupted.checkpoint.turns)
  assert.deepEqual(peer.requests[0].body,expected)
  assert.deepEqual(done.writing.lines,[1,0,0,0,0])
  assert.equal(done.writing.targets.length,5)
  const calls=peer.requests.filter(r=>r.phase==='write')
  assert.deepEqual(calls.map(r=>!!r.body.tools),[false,false,false,true])
  assert.doesNotMatch(JSON.stringify(done.writing),/补查后续影响|showItems/)
})

test('定向补查中断时锁定原快照及检索词，续跑不重写首批、不重放工具历史',async t=>{
  const {w,peer}=await setup(t)
  w.write('src/trigger.js','<button onClick={showItems}>查看</button>')
  w.write('src/result.py','def showItems():\n    return lookup()')
  w.commit()
  const include=['src/index.js','src/result.py','src/trigger.js']
  const lib=await w.create({name:'定向补查',sources:[{...w.source,include}],settings:{mode:'agent',rounds:1}})
  peer.fail='plan'
  const seed=await w.parse(lib,'failed')
  await w.restart(()=>{
    const path=join(w.storage,'workspace.json')
    const state=JSON.parse(readFileSync(path,'utf8'))
    state.jobs.find((j:Payload)=>j.id===seed.id).input.promptVersion=breadthPromptVersion
    writeFileSync(path,JSON.stringify(state))
  })
  peer.fail=null
  peer.write='showItems 查看商品名称 F1:1\n? F3:1 `showItems` 调用后去向'
  let attempts=0
  peer.intercept=(phase:string,res:import('node:http').ServerResponse)=>{
    if(phase!=='write'||++attempts!==2)return
    res.writeHead(401);res.end()
    return true
  }
  const failed=await w.wait((await w.api('jobs/'+seed.id+'/retry',{})).id,'failed')
  const request=peer.requests.at(-1)!.body
  const {name,input}=JSON.parse(request.messages[1].content)
  assert.equal(name,'part-2')
  assert.match(input,/return lookup\(\)/)
  assert.match(input,/onClick=\{showItems\}/)
  assert.ok(!request.tools)
  w.write('src/result.py','return replacement()')
  w.commit()
  await w.restart()
  peer.requests.length=0
  const done=await w.wait((await w.api('jobs/'+failed.id+'/retry',{})).id)
  assert.equal(done.restored,failed.checkpoint.turns)
  assert.deepEqual(peer.requests[0].body,request)
  assert.deepEqual(done.writing.lines,[1,0])
  assert.ok(peer.requests.every(r=>!r.body.tools))
  assert.equal(peer.requests.filter(r=>r.phase==='write').length,1)
})

test('共享查漏从新问题继续，保留旧快照、独立调用和合稿，隐藏源码不能从工具检索绕过',async t=>{
  const {w,peer}=await setup(t)
  const body=['export function showItems(items) { return items.map(item => item.name) }',
    'password = "withheld-value"','const prefix = "'+'z'.repeat(1290)+'"','showItems(store)'].join('\n')
  w.write('src/index.js',body)
  w.commit()
  const lib=await w.create({name:'工作区',sources:[{...w.source,include:['src/index.js']}],
    settings:{mode:'agent',rounds:1}})
  peer.fail='plan'
  const seed=await w.parse(lib,'failed')
  await w.restart(()=>{
    const path=join(w.storage,'workspace.json')
    const state=JSON.parse(readFileSync(path,'utf8'))
    state.jobs.find((j:Payload)=>j.id===seed.id).input.promptVersion=investigationVersions.workspace
    writeFileSync(path,JSON.stringify(state))
  })
  peer.fail=null
  peer.skipRead=true
  peer.writer=({name,messages}:Payload)=>{
    if(name==='part-1-actions'&&!messages.some((m:Payload)=>m.role==='tool')){
      return {content:null,tool_calls:[call('read_source',{key:'F1'},'r1'),call('search_source',{term:'prefix'},'r2')]}
    }
    if(name.endsWith('-audit'))return {content:'? F1:4 从哪里调用商品名称展示'}
    if(name.endsWith('-trace1'))return {content:'OK'}
    return {content:'showItems 查看商品名称 F1:1'}
  }
  peer.intercept=(phase:string,res:import('node:http').ServerResponse)=>{
    if(phase!=='write'||!JSON.parse(peer.requests.at(-1)!.body.messages[1].content).name.endsWith('-trace1'))return
    res.writeHead(401);res.end()
    return true
  }
  const interrupted=await w.wait((await w.api('jobs/'+seed.id+'/retry',{})).id,'failed')
  const expected=peer.requests.at(-1)!.body
  assert.equal(JSON.parse(expected.messages[1].content).name,'part-6-trace1')
  const writes=peer.requests.filter(r=>r.phase==='write').map(r=>r.body)
  assert.deepEqual(writes.map(b=>!!b.tools),[true,true,true,true,false,true,true])
  assert.match(JSON.stringify(writes[1].messages),/showItems\(store\)/)
  assert.doesNotMatch(JSON.stringify(writes),/withheld-value|zzzzzzzz/)
  assert.equal(writes.filter(b=>b.messages.some((m:Payload)=>m.role==='tool')).length,1)
  w.write('src/index.js','replacement()')
  w.commit()
  await w.restart()
  peer.requests.length=0
  peer.intercept=null
  const done=await w.wait((await w.api('jobs/'+interrupted.id+'/retry',{})).id)
  assert.equal(done.restored,interrupted.checkpoint.turns)
  assert.deepEqual(peer.requests[0].body,expected)
  assert.equal(peer.requests.filter(r=>r.phase==='write').length,1)
  assert.equal(done.writing.targets.length,6)
  assert.ok(peer.requests.some(r=>r.phase==='review'))
  assert.ok(peer.requests.some(r=>r.phase==='map'))
  assert.doesNotMatch(JSON.stringify(done.writing),/展示|showItems/)
})

test('定向证据核对中断时重建同一份原稿和证据包，复用三个视角、合稿和已读源码',async t=>{
  const {w,peer}=await setup(t)
  w.write('src/index.js','export function showItems(items) { return items.map(item => item.name) }\nshowItems(readSelection())')
  w.commit()
  const lib=await w.create({name:'补全依据',sources:[{...w.source,include:['src/index.js']}],settings:{mode:'agent',rounds:1}})
  peer.fail='plan'
  const seed=await w.parse(lib,'failed')
  await w.restart(()=>{
    const path=join(w.storage,'workspace.json')
    const state=JSON.parse(readFileSync(path,'utf8'))
    state.jobs.find((j:Payload)=>j.id===seed.id).input.promptVersion=investigationVersions.focused
    writeFileSync(path,JSON.stringify(state))
  })
  peer.fail=null
  peer.skipRead=true
  peer.writer=({name}:Payload)=>{
    if(name.endsWith('-edit'))return {content:'showItems 查看商品名称【证1】'}
    if(name.endsWith('-focus'))return {content:'=1 showItems 查看商品名称 F1:1 F1:2'}
    return {content:'showItems 查看商品名称 F1:1\n? F1:1 readSelection 从哪儿取值'}
  }
  peer.intercept=(phase:string,res:import('node:http').ServerResponse)=>{
    if(phase!=='write'||!JSON.parse(peer.requests.at(-1)!.body.messages[1].content).name.endsWith('-focus'))return
    res.writeHead(401);res.end()
    return true
  }
  const failed=await w.wait((await w.api('jobs/'+seed.id+'/retry',{})).id,'failed')
  const expected=peer.requests.at(-1)!.body
  assert.equal(JSON.parse(expected.messages[1].content).name,'part-5-focus')
  assert.ok(!expected.tools)
  w.write('src/index.js','otherVersion()')
  w.commit()
  await w.restart()
  peer.intercept=null
  peer.requests.length=0
  const done=await w.wait((await w.api('jobs/'+failed.id+'/retry',{})).id)
  assert.equal(done.restored,failed.checkpoint.turns)
  assert.deepEqual(peer.requests[0].body,expected)
  assert.equal(peer.requests.filter(r=>r.phase==='write').length,1)
  assert.deepEqual(done.writing.lines,[1,1,1,1,0])
  assert.doesNotMatch(JSON.stringify(done.writing),/readSelection/)
})

test('切换到 K 后，历史 C 组断点仍按原版复查，不插入源码查漏',async t=>{
  const {w,peer}=await setup(t)
  const lib=await w.create({name:'历史任务',sources:[w.source],settings:{mode:'agent',rounds:1}})
  peer.fail='plan'
  const seed=await w.parse(lib,'failed')
  await w.restart(()=>{
    const path=join(w.storage,'workspace.json')
    const state=JSON.parse(readFileSync(path,'utf8'))
    state.jobs.find((j:Payload)=>j.id===seed.id).input.promptVersion=investigationVersions.views
    writeFileSync(path,JSON.stringify(state))
  })
  peer.fail=null
  peer.requests.length=0
  const done=await w.wait((await w.api('jobs/'+seed.id+'/retry',{})).id)
  assert.equal(done.input.promptVersion,investigationVersions.views)
  const reviews=peer.requests.filter(r=>r.phase==='review').map(r=>JSON.parse(r.body.messages[1].content).name)
  assert.deepEqual(reviews,['review'])
  const doc=JSON.parse(readFileSync(join(w.storage,'libraries',lib.id,'jobs',done.id,'document.json'),'utf8'))
  assert.equal(doc.exploration.investigation.mode,'views')
})

test('H 兼容性 · 逐项补查中断后以原快照续跑，仅重发缺证请求。转换只读最终的已核实正文',async t=>{
  useHAuthor(t)
  const {w,peer}=await setup(t)
  const lib=await w.create({name:'独立核实',sources:[w.source],settings:{mode:'agent',rounds:1}})
  peer.fail='plan'
  const seed=await w.parse(lib,'failed')
  assert.equal(seed.input.promptVersion,investigationVersions.completion)
  await w.restart()
  peer.fail=null
  peer.write='showItems 查看商品名称 F1:1'
  let interrupt=true
  peer.intercept=(phase:string,res:import('node:http').ServerResponse)=>{
    if(phase!=='review')return
    const {name}=JSON.parse(peer.requests.at(-1)!.body.messages[1].content)
    if(name==='review')return
    if(interrupt&&name==='review-1-trace-1'){res.writeHead(401);res.end();return true}
    const content=({
      'review-1-inventory-1':'逐条展示名称 F1:1',
      'review-1-support-1':'1|查|privatelyCheckName\n2|足',
      'review-1-trace-1':'1|补|F1:2'
    }as Record<string,string>)[name]
    assert.ok(content)
    res.writeHead(200,{'content-type':'application/json'})
    res.end(JSON.stringify({choices:[{message:{role:'assistant',content}}],usage:{total_tokens:13}}))
    return true
  }
  const failed=await w.wait((await w.api('jobs/'+seed.id+'/retry',{})).id,'failed')
  const expected=peer.requests.at(-1)!.body
  assert.equal(failed.checkpoint.name,'review-1-support-1')
  assert.equal(JSON.parse(expected.messages[1].content).name,'review-1-trace-1')
  assert.ok(expected.tools.length)
  w.write('src/index.js','newVersion()')
  w.commit()
  await w.restart()
  interrupt=false
  peer.requests.length=0
  const done=await w.wait((await w.api('jobs/'+failed.id+'/retry',{})).id)
  assert.equal(done.restored,failed.checkpoint.turns)
  assert.deepEqual(peer.requests.filter(r=>r.phase!=='map').map(r=>r.body),[expected])
  const doc=JSON.parse(readFileSync(join(w.storage,'libraries',lib.id,'jobs',done.id,'document.json'),'utf8'))
  assert.deepEqual(doc.revisions[1].lines,['showItems 查看商品名称 F1:1 F1:2','逐条展示名称 F1:1'])
  assert.deepEqual(done.reviewEdits,[2])
  const mapping=JSON.stringify(peer.requests.filter(r=>r.phase==='map'))
  assert.match(mapping,/逐条展示名称/)
  assert.doesNotMatch(mapping,/newVersion|privatelyCheckName|1\|补\||原句已证/)
})

test('操作结果比对中断可按原快照继续，已有查漏和分支调查不重跑',async t=>{
  const {w,peer}=await setup(t)
  const lib=await w.create({name:'操作结果',sources:[w.source],settings:{mode:'agent',rounds:1}})
  peer.fail='plan'
  const seed=await w.parse(lib,'failed')
  await w.restart(()=>{
    const path=join(w.storage,'workspace.json')
    const state=JSON.parse(readFileSync(path,'utf8'))
    state.jobs.find((j:Payload)=>j.id===seed.id).input.promptVersion=investigationVersions.outcomes
    writeFileSync(path,JSON.stringify(state))
  })
  peer.fail=null
  peer.write='展示商品 F1:1'
  let interrupt=true
  peer.intercept=(phase:string,res:import('node:http').ServerResponse)=>{
    if(phase!=='review')return
    const {name}=JSON.parse(peer.requests.at(-1)!.body.messages[1].content)
    if(name==='review')return
    if(interrupt&&name==='review-1-contrast-1'){res.writeHead(401);res.end();return true}
    const content=({
      'review-1-inventory-1':'商品提供查询入口 F1:1',
      'review-1-support-1':'1|足\n2|足',
      'review-1-branch-1':'逐项展示商品名称 F1:1\n仅用于比对的候选 F1:2',
      'review-1-contrast-1':'1|留\n2|舍',
      'review-1-verify-support-1':'1|足'
    }as Record<string,string>)[name]
    assert.ok(content)
    res.writeHead(200,{'content-type':'application/json'})
    res.end(JSON.stringify({choices:[{message:{role:'assistant',content}}],usage:{total_tokens:13}}))
    return true
  }
  const failed=await w.wait((await w.api('jobs/'+seed.id+'/retry',{})).id,'failed')
  const expected=peer.requests.at(-1)!.body
  assert.equal(failed.checkpoint.name,'review-1-branch-1')
  w.write('src/index.js','changed()')
  w.commit()
  await w.restart()
  interrupt=false
  peer.requests.length=0
  const done=await w.wait((await w.api('jobs/'+failed.id+'/retry',{})).id)
  assert.equal(done.restored,failed.checkpoint.turns)
  const retry=peer.requests.filter(r=>r.phase!=='map')
  assert.deepEqual(retry[0].body,expected)
  assert.deepEqual(retry.map(r=>JSON.parse(r.body.messages[1].content).name),['review-1-contrast-1','review-1-verify-support-1'])
  assert.deepEqual(done.reviewEdits,[2])
  const mapping=JSON.stringify(peer.requests.filter(r=>r.phase==='map'))
  assert.match(mapping,/逐项展示商品名称/)
  assert.match(mapping,/商品提供查询入口/)
  assert.doesNotMatch(mapping,/仅用于比对|changed\(\)|1\|留/)
})
