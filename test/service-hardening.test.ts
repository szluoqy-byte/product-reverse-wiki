import {useHAuthor} from './author-fixture.ts'
import {test,type TestContext} from 'node:test'
import assert from 'node:assert/strict'
import type {ServerResponse} from 'node:http'
import {mkdirSync,renameSync,rmdirSync} from 'node:fs'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {Response} from 'undici'
import {workspace} from './workspace-fixture.ts'
import {provider} from './model-fixture.ts'
import {AgentContext} from '../service/agent-context.ts'
import {httpFailure,RateLimitError,TemporaryModelError,ContextLimitError} from '../service/model-errors.ts'
import {modelSession} from '../service/model-session.ts'
import {complete,modelConfig} from '../service/models.ts'
import {settings} from '../service/repositories.ts'
import {retryLocal} from '../src/local-io.ts'
import type {Payload} from '../shared/knowledge.ts'

const secret='must-not-appear-in-job'
const connection={name:'本地',model:'fixture'}
const answer=(content:string,finish_reason='stop')=>JSON.stringify({choices:[{finish_reason,message:{role:'assistant',content}}]})

async function setup(t:TestContext){
  const w=await workspace(t),peer=await provider(t)
  const model=await w.api('models',{...connection,endpoint:peer.endpoint})
  await w.api('models/'+model.id+'/test',{revision:model.revision})
  peer.requests.length=0
  const create=()=>w.create({sources:[w.source],settings:{mode:'agent',localOnly:true}})
  const lib=await create()
  const inputs=()=>peer.requests.map(r=>JSON.parse(r.body.messages[1].content))
  async function waiting(id:string){
    for(let i=0;i<180;i++){
      const job=await w.api('jobs/'+id)
      if(job.status==='queued'&&job.retryAt)return job
      await delay(30)
    }
    assert.fail('未进入限流等待')
  }
  return {w,peer,lib,create,inputs,waiting}
}

test('限流按服务端最长有效等待时间执行，明确欠费不重试，HTTP 200 中的错误不能当作正文',async t=>{
  const wait=await httpFailure(new Response('busy',{status:429,headers:{
    'retry-after':'0.25','retry-after-ms':'3500','x-ms-retry-after-ms':'4100',
    'x-ratelimit-remaining-requests':'0','x-ratelimit-reset-requests':'1m2s',
    'x-ratelimit-remaining-tokens':'1','x-ratelimit-reset-tokens':'2m'
  }}))
  assert.ok(wait instanceof RateLimitError)
  assert.equal(wait.retryAfterMs,62000)
  const peer=await provider(t)
  const {config}=modelConfig({...connection,endpoint:peer.endpoint},null)
  const send=(data:unknown)=>{
    peer.intercept=(_:string,res:ServerResponse)=>{res.end(JSON.stringify(data));return true}
    return complete(config,'',[{role:'system'},{role:'user',content:'{"phase":"plan"}'}],[])
  }
  await assert.rejects(send({error:{code:'insufficient_quota',message:secret}}),(e:Error)=>
    !(e instanceof TemporaryModelError)&&e.message.includes('额度不足')&&!e.message.includes(secret))
  await assert.rejects(send({error:{type:'rate_limit_error',message:secret}}),RateLimitError)
  await assert.rejects(send({error:{code:'overloaded_error'}}),TemporaryModelError)
  await assert.rejects(send({error:{message:'prompt is too long '+secret}}),ContextLimitError)
  const message=(m:unknown)=>send({choices:[{message:m}]})
  const call={id:'duplicate',function:{name:'read_source',arguments:'{}'}}
  await assert.rejects(message({tool_calls:[call,call]}),TemporaryModelError)
  await assert.rejects(message({content:[{type:'refusal',refusal:secret}]}),/拒绝/)
  const ok=await message({content:[{type:'text',text:'完整'},{type:'text',text:'正文'}]})
  assert.equal(ok.message.content,'完整正文')
})

test('连续限流独立退避，最多重试五次，用户请求预算仍然优先',async t=>{
  const peer=await provider(t)
  const {config}=modelConfig({...connection,endpoint:peer.endpoint},null)
  let fail=4
  peer.intercept=(_:string,res:ServerResponse)=>{
    if(fail-->0){res.writeHead(429);res.end();return true}
    res.end(answer('OK'));return true
  }
  const waits:number[]=[]
  const run=(maxCalls?:number)=>modelSession(config,'',settings({maxCalls}),()=>{},undefined,
    async until=>{waits.push(until-Date.now())})({
      name:'map',progress:{stage:'转换知识结构'},tools:[],review:false,finish:false,
      context:new AgentContext([{role:'system'},{role:'user',content:'{"phase":"map"}'}])
    })
  assert.equal((await run()).message.content,'OK')
  assert.equal(waits.length,4)
  assert.ok(waits.every((ms,i)=>ms>=1900*2**i))
  fail=50
  await assert.rejects(run(2),/请求上限/)
  assert.equal(peer.requests.length,7)
  await assert.rejects(run(),/已重试 5 次.*429/)
  assert.equal(peer.requests.length,13)
})

test('同连接任务共同等待，静态任务可以先完成，取消限流任务不会启动被取消的重试',async t=>{
  const {w,peer,lib,create,waiting}=await setup(t)
  const other=await create(),local=await w.create()
  peer.intercept=(_:string,res:ServerResponse)=>{
    res.writeHead(429,{'retry-after':'120'});res.end(secret);return true
  }
  const job=await w.run(lib,await w.check(lib))
  const parked=await waiting(job.id)
  const second=await w.run(other,await w.check(other))
  assert.equal((await waiting(second.id)).retryAt,parked.retryAt)
  assert.equal((await w.parse(local)).status,'done')
  await w.api('jobs/'+job.id+'/pause',{})
  assert.equal((await w.wait(job.id,'paused')).calls,1)
  await w.api('jobs/'+job.id+'/resume',{})
  assert.equal((await waiting(job.id)).retryAt,parked.retryAt)
  await w.api('jobs/'+job.id+'/cancel',{})
  assert.equal((await w.wait(job.id,'cancelled')).calls,1)
  await w.api('jobs/'+job.id+'/delete',{})
  assert.equal((await waiting(second.id)).calls,0)
  await w.api('jobs/'+second.id+'/cancel',{})
  const third=await w.run(other,await w.check(other))
  assert.equal((await waiting(third.id)).retryAt,parked.retryAt)
  await w.api('jobs/'+third.id+'/cancel',{})
  assert.equal(peer.requests.length,1)
})

test('限流期间重启，按原快照续跑仍遵守等待截止时间并跳过已完成的正文',async t=>{
  const {w,peer,lib,waiting}=await setup(t)
  let until=0
  peer.intercept=(phase:string,res:ServerResponse)=>{
    if(phase!=='review'||until)return
    until=Date.now()+4000
    res.writeHead(429,{'retry-after-ms':'4000'});res.end(secret);return true
  }
  const first=await w.run(lib,await w.check(lib))
  const stopped=await waiting(first.id)
  assert.ok(stopped.rateUntil>=until)
  await w.restart()
  await w.wait(first.id,'interrupted')
  const received:{phase:string;at:number}[]=[]
  peer.intercept=(phase:string)=>{received.push({phase,at:Date.now()})}
  const {id}=await w.api('jobs/'+first.id+'/retry',{})
  const done=await w.wait(id)
  assert.equal(received[0].phase,'review')
  assert.ok(received[0].at>=until)
  assert.equal(done.restored,3)
  assert.equal(done.calls,3)
})

test('H 兼容性 · 复查固定输入过长、错误补丁和转换输出截断连续出现，成功修复后可跨重启复用',async t=>{
  useHAuthor(t)
  const {w,peer,lib,inputs}=await setup(t)
  let review=0,map=0
  peer.intercept=(phase:string,res:ServerResponse)=>{
    if(phase==='review'){
      if(++review===1){res.writeHead(400);res.end('input too long');return true}
      if(review===2){res.end(answer('补丁错误'));return true}
    }
    if(phase==='map'){
      if(++map===1){res.end(answer('1|K|不完整','length'));return true}
      if(map===3){res.writeHead(401);res.end(secret);return true}
    }
  }
  const job=await w.parse(lib,'failed')
  assert.equal(job.checkpoint.name,'map-0-1')
  const drafts=inputs().filter(p=>p.phase==='review'&&p.name==='review')
  assert.equal(drafts.length,3)
  assert.ok(drafts[1].input.length<drafts[0].input.length)
  for(const p of drafts)assert.match(p.input,/1\|showItems 查看商品名称 F1:1/)
  assert.match(peer.requests[8].body.messages[0].content,/交付格式/)
  assert.match(peer.requests.filter(r=>r.phase==='map')[1].body.messages[0].content,/输出上限/)
  const last=peer.requests.at(-1)!.body
  await w.restart()
  peer.intercept=null
  peer.requests.length=0
  const after=await w.wait((await w.api('jobs/'+job.id+'/retry',{})).id)
  assert.equal(after.calls,1)
  assert.deepEqual(peer.requests[0].body,last)
  assert.equal(after.restored,11)
  assert.ok(!JSON.stringify(after).includes(secret))
})

test('连续读同一行无进展时停止提供工具，只使用可见证据收尾',async t=>{
  const {w,peer,lib}=await setup(t)
  let n=0
  peer.plan=()=>peer.requests.at(-1)!.body.tools?{tool_calls:[{id:'read-'+(++n),type:'function',
    function:{name:'read_source',arguments:JSON.stringify({repo:'app',path:'src/index.js'})}}]}:{content:'完成计划'}
  const job=await w.parse(lib)
  const plans=peer.requests.filter(r=>r.phase==='plan')
  assert.equal(plans.length,8)
  assert.equal(plans.at(-1)!.body.tools,undefined)
  assert.match(plans.at(-1)!.body.messages[0].content,/停止调用工具/)
  assert.ok(job.events.some((e:Payload)=>e.stage.includes('无新内容')))
})

test('短暂文件占用可恢复，磁盘已满立即停止。写任务进度失败时服务仍可用且能恢复断点',async t=>{
  let n=0
  const simulate=(code:string)=>()=>{if(++n<3)throw Object.assign(new Error(),{code});return n}
  assert.equal(retryLocal(simulate('EBUSY')),3)
  n=0
  assert.throws(()=>retryLocal(simulate('ENOSPC')))
  assert.equal(n,1)
  const {w,peer,lib}=await setup(t)
  const path=join(w.storage,'workspace.json')
  let moved=false
  peer.intercept=(phase:string,res:ServerResponse)=>{
    if(phase!=='write')return
    if(moved)return true
    moved=true
    renameSync(path,path+'.original')
    mkdirSync(path)
    res.end(answer('showItems 查看商品名称 F1:1'));return true
  }
  const failed=await w.parse(lib,'failed')
  assert.match(failed.error,/保存任务进度失败/)
  assert.ok(failed.checkpoint.turns>=2)
  assert.equal((await w.current(lib)).versions.length,0)
  rmdirSync(path)
  renameSync(path+'.original',path)
  peer.intercept=null
  const done=await w.wait((await w.api('jobs/'+failed.id+'/retry',{})).id)
  assert.ok(done.restored>=2)
  assert.equal(done.buildIds.length,1)
})

test('解析中仓库被移动仍能从已核实的快照完成草稿，后续启动重新检查访问权限',async t=>{
  const {w,peer,lib}=await setup(t)
  let moved=false
  peer.intercept=(phase:string)=>{
    if(phase==='write'&&!moved){renameSync(w.repo,w.repo+'-moved');moved=true}
  }
  const done=await w.parse(lib)
  assert.equal(done.input.config.repos.app.commit,w.first)
  assert.equal((await w.current(lib)).current,null)
  await w.check(lib,400)
})

test('单个工具消息比整个窗口还大时要求重新交付，避免产生无法恢复的断点',async t=>{
  const {w,peer,lib}=await setup(t)
  let n=0
  peer.plan=()=>{
    n++
    if(n===3)return {content:'完成'}
    return {content:n===1?'x'.repeat(365000):null,tool_calls:[{id:'read',type:'function',
      function:{name:'read_source',arguments:JSON.stringify({repo:'app',path:'src/index.js'})}}]}
  }
  const done=await w.parse(lib)
  assert.equal(n,3)
  assert.equal(done.calls,7)
  assert.equal(done.checkpoint.turns,6)
  assert.match(peer.requests[1].body.messages[0].content,/输出上限/)
  assert.ok(peer.requests.every(r=>JSON.stringify(r.body.messages).length<=360000))
})

test('正文已过本地窗口时可用精简的同一任务保留全部行号，不能缩减时不发请求',async t=>{
  const peer=await provider(t)
  const {config}=modelConfig({...connection,endpoint:peer.endpoint},null)
  const fixed=(input:string)=>[{role:'system',content:'规则'},{role:'user',content:JSON.stringify({phase:'review',input})}]
  const required='1|完整正文 F1:1\n2|第二条 F1:2'
  const large=fixed('目录'.repeat(200000)+required)
  assert.throws(()=>new AgentContext(large),/单次输入上限/)
  assert.equal(peer.requests.length,0)
  const context=new AgentContext(large,fixed(required))
  await modelSession(config,'',settings({}),()=>{})({context,progress:{stage:'复查'},tools:[],name:'review',finish:false,review:true})
  assert.equal(JSON.parse(peer.requests[0].body.messages[1].content).input,required)
})
