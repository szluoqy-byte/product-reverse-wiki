import assert from 'node:assert/strict'
import type {ServerResponse} from 'node:http'
import {test,type TestContext} from 'node:test'
import {setTimeout as delay} from 'node:timers/promises'
import {Response} from 'undici'
import {httpFailure,retryDelay,TemporaryModelError,transportFailure} from '../service/model-errors.ts'
import {complete,modelConfig} from '../service/models.ts'
import {provider} from './model-fixture.ts'
import {workspace} from './workspace-fixture.ts'

const connection={name:'本机测试',endpoint:'http://127.0.0.1:9999/v1',model:'fixture'}
const hidden='private-source-and-credentials'
async function setup(t:TestContext){
  const w=await workspace(t),peer=await provider(t)
  const model=await w.api('models',{...connection,endpoint:peer.endpoint,timeout:5})
  await w.api('models/'+model.id+'/test',{revision:model.revision})
  peer.requests.length=0
  const create=(maxCalls?:number)=>w.create({sources:[w.source],settings:{mode:'agent',localOnly:true,maxCalls}})
  return {w,peer,create}
}

test('新连接默认单次 300 秒，编辑保留原超时并校验范围',()=>{
  assert.equal(modelConfig(connection,null).config.timeout,300)
  const old=modelConfig({...connection,timeout:120},null).config
  assert.equal(modelConfig(connection,old).config.timeout,120)
  assert.equal(modelConfig({...connection,timeout:600},old).config.timeout,600)
  for(const timeout of [4,601,10.5])assert.throws(()=>modelConfig({...connection,timeout},null),/请求超时/)
})

test('复查后的首次转换在读取响应体时超时，仅重发该请求，保留原任务和单份预览',async t=>{
  const {peer,w,create}=await setup(t)
  let stall=true
  peer.intercept=(phase:string,res:ServerResponse)=>{
    if(phase!=='map'||!stall)return
    stall=false
    res.writeHead(200,{'content-type':'application/json'})
    res.write('{"choices":[')
    return true
  }
  const lib=await create(),job=await w.parse(lib)
  assert.equal(job.calls,7)
  assert.equal(job.tokens,null)
  assert.equal(job.knownTokens,6*13)
  assert.equal(job.missingUsage,1)
  assert.equal(job.buildIds.length,1)
  assert.equal((await w.current(lib)).current,null)
  assert.deepEqual(peer.requests.map(r=>r.phase),['plan','plan','write','review','map','map','map'])
  const maps=peer.requests.filter(r=>r.phase==='map')
  assert.deepEqual(maps[0].body,maps[1].body)
  assert.match(JSON.stringify(job.events),/转换知识结构.*map-0-1.*超时.*5 秒.*第 1 次重试/)
})

test('限流遵守 Retry-After，再遇网关故障时退避，同一复查只应用一次',async t=>{
  const {peer,w,create}=await setup(t)
  const at:number[]=[]
  peer.intercept=(phase:string,res:ServerResponse)=>{
    if(phase!=='review'||JSON.parse(peer.requests.at(-1)!.body.messages[1].content).name!=='review-1-bridge-1')return
    at.push(Date.now())
    if(at.length>2)return
    res.writeHead(at.length===1?429:503,{'Retry-After':'2'})
    res.end(JSON.stringify({error:{message:hidden}}))
    return true
  }
  const job=await w.parse(await create(8))
  assert.equal(job.calls,8)
  assert.equal(job.knownTokens,6*13)
  assert.equal(job.missingUsage,2)
  assert.equal(job.reviews.length,1)
  assert.equal(at.length,3)
  assert.ok(at[1]-at[0]>=1950&&at[2]-at[1]>=1950)
  assert.ok(!JSON.stringify(job).includes(hidden))
  assert.match(JSON.stringify(job.events),/HTTP 429.*第 1 次重试.*HTTP 503.*第 2 次重试/)
})

test('持续故障最多重试两次，达到预算立即停止，取消等待后队列可继续',async t=>{
  const {peer,w,create}=await setup(t)
  let wait=false
  peer.intercept=(_:string,res:ServerResponse)=>{
    res.writeHead(502,wait?{'Retry-After':'60'}:{})
    res.end(hidden)
    return true
  }
  const lib=await create(),failed=await w.parse(lib,'failed')
  assert.equal(failed.calls,3)
  assert.match(failed.error,/自主发现与规划.*已重试 2 次.*502/)
  assert.ok(!JSON.stringify(failed).includes(hidden))
  assert.equal((await w.current(lib)).versions.length,0)
  wait=true
  const limited=await w.parse(await create(1),'failed')
  assert.equal(limited.calls,1)
  assert.match(limited.error,/502.*请求上限/)
  const run=await w.run(lib,await w.check(lib))
  for(let i=0;i<100;i++){
    const job=await w.api('jobs/'+run.id)
    if(job.stage.includes('60.0 秒后'))break
    await delay(40)
  }
  assert.match((await w.api('jobs/'+run.id)).stage,/60.0 秒后/)
  await w.api('jobs/'+run.id+'/cancel',{})
  peer.intercept=null
  assert.equal((await w.wait(run.id,'cancelled')).calls,1)
  assert.equal((await w.parse(lib)).calls,6)
  assert.equal(peer.requests.length,3+1+1+6)
})

test('辨别临时 HTTP 故障、明确欠费和永久配置错误，只传递安全的错误提示',async()=>{
  const statusError=(status:number,code='',after='')=>httpFailure(new Response(JSON.stringify({error:{code,message:hidden}}),
    {status,headers:{'Retry-After':after}}))
  for(const status of [408,429,500,502,503,504,529])assert.ok(await statusError(status) instanceof TemporaryModelError)
  for(const status of [400,401,403,404,422,501]){
    const error=await statusError(status)
    assert.ok(!(error instanceof TemporaryModelError)&&!error.message.includes(hidden))
  }
  const quota=await statusError(429,'insufficient_quota')
  assert.ok(!(quota instanceof TemporaryModelError))
  assert.match(quota.message,/额度不足/)
  const throttle=await statusError(429,'','301')
  assert.ok(throttle instanceof TemporaryModelError&&throttle.retryAfterMs===301000)
  assert.match((await statusError(429,'','3601')).message,/超过 1 小时/)
  const long=await statusError(503,'','301')
  assert.ok(!(long instanceof TemporaryModelError))
  assert.match(long.message,/超过 5 分钟/)
  const date=await statusError(503,'',new Date(Date.now()+30000).toUTCString())
  assert.ok(date instanceof TemporaryModelError&&retryDelay(date,1)>27000)
  const classify=(code:string)=>transportFailure(new Error(hidden,{cause:Object.assign(new Error(hidden),{code})}),new AbortController().signal,300)
  for(const code of ['EPIPE','ECONNRESET','ETIMEDOUT','EAI_AGAIN','UND_ERR_SOCKET'])assert.ok(classify(code) instanceof TemporaryModelError)
  for(const code of ['ENOTFOUND','CERT_HAS_EXPIRED','ERR_TLS_CERT_ALTNAME_INVALID']){
    const error=classify(code)
    assert.ok(!(error instanceof TemporaryModelError)&&!error.message.includes(hidden))
  }
})

test('响应中断、残缺或空消息可恢复，输出超限、拒答和协议不兼容立即报错',async t=>{
  const peer=await provider(t),{config}=modelConfig({...connection,endpoint:peer.endpoint},null)
  const call=()=>complete(config,'',[{role:'system'},{role:'user',content:'{"phase":"plan"}'}],[])
  peer.intercept=(_:string,res:ServerResponse)=>{res.destroy();return true}
  await assert.rejects(call(),TemporaryModelError)
  const reply=(body:string)=>{peer.intercept=(_:string,res:ServerResponse)=>{res.end(body);return true};return call()}
  for(const data of ['', '{"choices":[','{"choices":[]}', '{"choices":[{"message":{"content":""}}]}',
    '{"choices":[{"message":{"tool_calls":[{}]}}]}'])await assert.rejects(reply(data),TemporaryModelError)
  for(const finish_reason of ['error','tool_calls']){
    await assert.rejects(reply(JSON.stringify({choices:[{finish_reason,message:{content:'部分正文'}}]})),TemporaryModelError)
  }
  for(const item of [{finish_reason:'length'},{finish_reason:'content_filter'},{message:{refusal:hidden}}]){
    await assert.rejects(reply(JSON.stringify({choices:[item]})),(e:Error)=>!(e instanceof TemporaryModelError)&&!e.message.includes(hidden))
  }
  await assert.rejects(reply('{}'),/Chat Completions/)
})
