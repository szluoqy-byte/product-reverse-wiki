import assert from 'node:assert/strict'
import {test,type TestContext} from 'node:test'
import {readProjectConfig} from '../src/source.ts'
import {createRuntime} from '../service/agent.ts'
import {AgentContext,toolBatch,type Page} from '../service/agent-context.ts'
import {modelConfig,type Message} from '../service/models.ts'
import {settings} from '../service/repositories.ts'
import {provider} from './model-fixture.ts'
import {workspace} from './workspace-fixture.ts'

const task={phase:'plan',name:'plan',prompt:'保留这条原始任务',target:3000} as const
const done={content:'完成'}
const read=(start:number)=>({id:'read-'+start,type:'function',function:{name:'read_source',
  arguments:JSON.stringify({repo:'app',path:'src/index.js',start,limit:16})}})
const batch=(first:number,count:number)=>({content:'已核实第 '+first+' 行',
  tool_calls:Array.from({length:count},(_,i)=>read(first+i*16))})

async function setup(t:TestContext,row='x'.repeat(1000)){
  const peer=await provider(t),w=await workspace(t)
  w.write('src/index.js',Array.from({length:640},(_,i)=>String(i+1)+' '+row+'\n').join(''))
  const commit=w.commit()
  const project=readProjectConfig({product:'fixture',repos:{app:{path:w.repo,commit,repository:'app',include:w.source.include}}},w.root)
  const {config}=modelConfig({name:'local',model:'fixture',endpoint:peer.endpoint},null)
  const runtime=(maxCalls?:number)=>createRuntime(project,config,'',settings({maxCalls}),()=>{})
  const requests=()=>peer.requests.map(r=>r.body.messages as Message[])
  return {peer,runtime,requests}
}

test('默认运行时使用 K 组单次读码和集中补查，保留分段复查、阅读清单与旅程纠正',async t=>{
  const {runtime,peer}=await setup(t,'item')
  const {reading}=runtime()
  assert.ok(reading.exploration&&'mode'in reading.exploration)
  assert.equal(reading.exploration.mode,'bridge')
  assert.ok(reading.exploration.sources)
  assert.equal(reading.passages,true)
  assert.equal(typeof reading.reviewEvidence,'function')
  assert.ok(reading.inventory)
  assert.equal(reading.focusJourneys,true)
  assert.equal(reading.repairJourneys,true)
  assert.equal(peer.requests.length,0)
})

function responses(messages:Message[]){
  const result=[]
  for(let i=2;i<messages.length;i++){
    const m=messages[i]
    if(i===2&&m.role==='user')continue
    assert.equal(m.role,'assistant')
    assert.ok(m.tool_calls?.length)
    for(const call of m.tool_calls){
      const reply=messages[++i]
      assert.equal(reply.role,'tool')
      assert.equal(reply.tool_call_id,call.id)
      result.push(JSON.parse(reply.content!))
    }
  }
  return result
}

test('连续读码多次折叠，保留原始任务、近期完整对话和早期证据，阶段之间隔离',async t=>{
  const {peer,runtime,requests}=await setup(t)
  let n=0
  peer.plan=()=>n===10?done:batch(1+64*n++,4)
  const {generate,reading}=runtime()
  assert.equal(await generate(task),done.content)
  const sent=requests()
  assert.equal(sent.length,11)
  let folds=0
  for(const [i,messages] of sent.entries()){
    assert.deepEqual(messages.slice(0,2),sent[0])
    assert.ok(JSON.stringify(messages).length<=360000)
    if(i===0)continue
    const rows=responses(messages)
    assert.equal(rows.at(-1).lines.at(-1)[0],64*i)
    if(rows.length<responses(sent[i-1]).length)folds++
  }
  assert.ok(folds>=2)
  assert.match(sent.at(-1)![2].content!,/已核实第 1 行/)
  assert.match(sent.at(-1)![2].content!,/F1:1-16/)
  assert.ok(reading.visible('F1:1-16')&&reading.visible('F1:640'))
  await generate({...task,phase:'map',name:'map'})
  assert.equal(requests().at(-1)!.length,2)
  assert.equal(peer.requests.at(-1)!.body.tools,undefined)
})

test('32 个高转义开销的并行请求按整行分页，未发送的部分不可引证',async t=>{
  const {peer,runtime,requests}=await setup(t,'\\'.repeat(500))
  const {generate,reading}=runtime()
  peer.plan=(messages:Message[])=>messages.length===2?batch(1,32):done
  await generate(task)
  const messages=requests()[1],pages=responses(messages)
  assert.ok(JSON.stringify(messages).length<=360000)
  assert.equal(pages.length,32)
  for(const [i,{nextStart,lines}] of pages.entries()){
    const start=i*16+1
    assert.ok(lines.length>0&&lines.length<16)
    assert.equal(nextStart,start+lines.length)
    assert.equal(lines[0][0],start)
    assert.ok(reading.visible('F1:'+start+'-'+(nextStart-1)))
    assert.equal(reading.visible('F1:'+nextStart),false)
  }
})

test('模型一次提出 65 次读码时，按 32 项拆分并在一次请求中按序交付全部结果',async t=>{
  const {peer,runtime,requests}=await setup(t,'short')
  const calls=Array.from({length:65},(_,i)=>read(1+i*8))
  peer.plan=(messages:Message[])=>messages.length===2?{content:'保留一次进度',tool_calls:calls}:done
  const {generate,reading}=runtime(2)
  assert.equal(await generate(task),done.content)
  const sent=requests()
  assert.equal(sent.length,2)
  const groups=sent[1].filter(m=>m.role==='assistant')
  assert.deepEqual(groups.map(m=>m.tool_calls!.length),[32,32,1])
  assert.deepEqual(groups.flatMap(m=>m.tool_calls!),calls)
  assert.deepEqual(groups.map(m=>m.content).filter(Boolean),['保留一次进度'])
  const pages=responses(sent[1])
  assert.deepEqual(pages.map(p=>p.lines[0][0]),calls.map((_,i)=>1+i*8))
  assert.ok(reading.visible('F1:528'))
  assert.ok(!reading.visible('F1:529'))
})

test('跨组读码被上游拒绝时整体缩窗，未交付的尾行不能引证',async t=>{
  const {peer,runtime,requests}=await setup(t)
  let turn=0
  peer.plan=()=>[batch(1,33),{status:400,error:{code:'context_length_exceeded'}},done][turn++]
  const {generate,reading}=runtime(3)
  await generate(task)
  const [,original,retry]=requests()
  const before=responses(original),after=responses(retry)
  assert.equal(before.length,33)
  assert.equal(after.length,33)
  assert.ok(JSON.stringify(original).length<=360000)
  assert.ok(JSON.stringify(retry).length<JSON.stringify(original).length)
  for(const [i,page] of after.entries()){
    assert.ok(page.lines.length>0&&page.lines.length<before[i].lines.length)
    assert.equal(page.nextStart,1+i*16+page.lines.length)
    assert.ok(reading.visible('F1:'+page.lines[0][0]))
    assert.ok(!reading.visible('F1:'+page.nextStart))
  }
})

test('连工具参数都放不下时只执行能配对应答的前缀，提醒模型补读，缩窗不重复执行工具',()=>{
  const context=new AgentContext([{role:'system',content:'规则'},{role:'user',content:'任务'}])
  const calls=Array.from({length:100},(_,i)=>({...read(i+1),id:i+'-'+'c'.repeat(2200)}))
  const invoked:string[]=[]
  const pending=toolBatch({role:'assistant',tool_calls:calls},call=>{
    invoked.push(call.id)
    return {key:'F1',lines:[[invoked.length,'行']],total:100}
  })
  const original=context.request(pending)
  const first=invoked.length
  assert.ok(first>32&&first<calls.length)
  assert.deepEqual(invoked,calls.slice(0,first).map(c=>c.id))
  assert.ok(JSON.stringify(original.messages).length<=360000)
  assert.match(original.messages.at(-1)!.content!,/请分批重新请求/)
  assert.equal(responses(original.messages.slice(0,-1)).length,first)
  context.shrink(original.messages,2)
  const retry=context.request(pending)
  const sent=responses(retry.messages.slice(0,-1))
  assert.ok(sent.length>0&&sent.length<first)
  assert.equal(invoked.length,first)
  assert.deepEqual(retry.accept(),sent)
})

test('并行目录和检索页从原始偏移量续读，短结果不被等分预算截短',()=>{
  const file=(n:number)=>({repo:'app',key:'F'+n,path:'src/'+n+'x'.repeat(145)})
  const files=Array.from({length:80},(_,i)=>({...file(i+31),lines:100}))
  const matches=Array.from({length:15},(_,i)=>({...file(i+21),line:1,text:'"'.repeat(440)}))
  const pages:Page[]=Array.from({length:32},(_,i)=>i%2?{total:90,matches,nextStart:36}:{total:110,files})
  pages[0]={total:1,lines:[[1,'短行']],key:'F1'}
  const tool_calls=pages.map((_,i)=>({id:String(i),function:{
    name:i===0?'read_source':i%2?'search_source':'list_files',arguments:JSON.stringify({term:'词',...file(1)})}}))
  const context=new AgentContext([{role:'system',content:'规则'},{role:'user',content:'任务'}])
  const request=context.request({assistant:{role:'assistant',tool_calls},pages})
  const sent=responses(request.messages)
  assert.ok(JSON.stringify(request.messages).length<=360000)
  assert.deepEqual(request.accept(),sent)
  assert.deepEqual(sent[0],pages[0])
  for(const [index,page] of sent.entries()){
    if(!index)continue
    const rows=page.files??page.matches
    const original=index%2?matches:files
    assert.ok(rows.length>0&&rows.length<original.length)
    assert.deepEqual(rows,original.slice(0,rows.length))
    assert.equal(page.nextStart,(index%2?21:31)+rows.length)
  }
})

test('上游拒绝大请求后缩小同批重送，只承认成功应答的行，受请求上限约束',async t=>{
  const {peer,runtime,requests}=await setup(t)
  const reject={status:400,error:{code:'context_length_exceeded',message:'private-source'}}
  let n=0
  peer.plan=()=>[batch(1,1),reject,done][n++]
  const {generate,reading}=runtime()
  await generate(task)
  const [,original,retry]=requests()
  assert.equal(responses(original)[0].lines.length,16)
  const page=responses(retry)[0]
  assert.ok(page.lines.length>8&&page.lines.length<16)
  assert.equal(page.nextStart,page.lines.length+1)
  assert.ok(reading.visible('F1:1'))
  assert.equal(reading.visible('F1:'+page.nextStart),false)
  peer.plan=(messages:Message[])=>messages.length===2?batch(1,1):reject
  const limited=runtime(2)
  await assert.rejects(limited.generate(task),/模型请求上限/)
  assert.equal(limited.reading.visible('F1:1'),false)
  assert.equal(requests().length,5)
  await assert.rejects(runtime().generate(task),/上下文窗口不足/)
  assert.equal(requests().length,10)
})

test('网络故障与上下文溢出交替发生时共用重试上限，不把未成功交付的行当作证据',async t=>{
  const {peer,runtime,requests}=await setup(t)
  const busy={status:503},overflow={status:400,error:{code:'context_length_exceeded'}}
  let n=0
  peer.plan=()=>[batch(1,1),busy,overflow,overflow,busy,done][n++]
  const {generate,reading}=runtime()
  await assert.rejects(generate(task),/已重试 3 次.*HTTP 503/)
  const sent=requests()
  assert.equal(sent.length,5)
  assert.deepEqual(sent[1],sent[2])
  assert.ok(responses(sent[4])[0].lines.length<responses(sent[3])[0].lines.length)
  assert.equal(reading.visible('F1:1'),false)
})

test('固定任务过长、非上下文 400 或没有可折叠内容时不盲目重试或回显上游正文',async t=>{
  const {peer,runtime,requests}=await setup(t)
  await assert.rejects(runtime().generate({...task,prompt:'文'.repeat(360000)}),/任务说明/)
  assert.equal(requests().length,0)
  peer.plan=()=>({status:413})
  await assert.rejects(runtime().generate(task),/上下文窗口不足/)
  assert.equal(requests().length,1)
  peer.plan=(messages:Message[])=>messages.length===2?batch(1,1):{status:400,error:{message:'private-source'}}
  await assert.rejects(runtime().generate(task),(e:Error)=>e.message.includes('HTTP 400')&&!e.message.includes('private-source'))
  assert.equal(requests().length,3)
})
