import {test,type TestContext} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {directory,noteProgress,readingGuide} from '../service/agent-index.ts'
import {finalPromptVersion,journeyPromptVersion,passagePromptVersion,inventoryPromptVersion,journeyRepairPromptVersion} from '../service/agent.ts'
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
  assert.equal(first.input.promptVersion,'general-author.v2/typed-projection.v2.4/final.v1/index.v9')
  assert.equal(first.checkpoint.turns,2)
  const tools=peer.requests[1].body.messages.filter((m:Payload)=>m.role==='tool').map((m:Payload)=>JSON.parse(m.content))
  assert.deepEqual(tools[0].files.map((f:Payload)=>f.key),['F1'])
  assert.equal(tools[1].lines.length,1)
  assert.ok(tools.slice(2).every((p:Payload)=>p.error))
  const expected=peer.requests.at(-1)!.body
  const input=JSON.parse(expected.messages[1].content).input
  assert.match(input,/F1:1 export function showItems/)
  assert.doesNotMatch(input,/unread-tail|never-send/)
  await w.restart()
  peer.fail=null
  peer.requests.length=0
  const done=await w.wait((await w.api('jobs/'+first.id+'/retry',{})).id)
  assert.deepEqual(peer.requests[0].body,expected)
  assert.equal(done.restored,2)
  assert.ok(peer.requests.every(r=>r.phase!=='plan'))
  assert.ok(peer.requests.filter(r=>r.phase==='map').every(r=>!r.body.tools))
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

for(const version of [journeyPromptVersion,passagePromptVersion,inventoryPromptVersion,journeyRepairPromptVersion]){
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
    assert.equal(JSON.parse(review.body.messages[1].content).input.includes('return list_items()'),version!==journeyPromptVersion)
    const supplied=peer.requests.some(r=>r.phase==='write'&&JSON.parse(r.body.messages[1].content).input.includes('return list_items()'))
    assert.equal(supplied,version===journeyRepairPromptVersion||version===inventoryPromptVersion)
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
