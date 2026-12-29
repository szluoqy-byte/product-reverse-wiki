import {test} from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync,readdirSync,statSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {Response} from 'undici'
import {provider} from './model-fixture.ts'
import {workspace} from './workspace-fixture.ts'
import {readChatReply} from '../service/model-stream.ts'
import {complete,modelConfig} from '../service/models.ts'
import {RateLimitError,TemporaryModelError} from '../service/model-errors.ts'
import type {ServerResponse} from 'node:http'

const apiKey='fixture-private-key'
const secret='Bearer fixture-alternate-key'
const config={
  model:'fixture',apiKey,stream:true,timeout:30,parallel:3,maxRetries:1,maxTokens:4096,
  headers:{aUThoriZation:secret,'X-Tenant':'tenant-a','X-API-Key':'custom-secret'},
  requestParameters:{temperature:0.2,top_p:0.9,options:{stop:['end'],thinking:false}}
}

test('新配置先测试不落盘，保存后直接解析，流式工具分片、用量和自定义参数贯穿所有阶段',async t=>{
  const w=await workspace(t),peer=await provider(t)
  const data={...config,endpoint:peer.endpoint+'/chat/completions/'}
  const result=await w.api('models/test',data)
  assert.equal(result.tokens,26)
  assert.ok(result.testReceipt)
  assert.equal((await w.api('workspace')).models.length,0)
  assert.equal(existsSync(join(w.storage,'credentials')),false)
  const saved=await w.api('models',{...data,testReceipt:result.testReceipt})
  assert.equal(saved.name,'fixture')
  assert.equal(saved.endpoint,peer.endpoint)
  assert.ok(saved.testedAt)
  assert.equal(peer.requests.length,2)
  assert.equal(saved.hasHeaders,true)
  assert.equal(saved.parameterCount,3)
  assert.equal(statSync(join(w.storage,'credentials',saved.id+'.json')).mode&0o777,0o600)
  await w.restart()
  const lib=await w.create({sources:[w.source],settings:{mode:'agent',localOnly:true}})
  const job=await w.parse(lib)
  assert.equal(job.tokens,8*13)
  assert.equal(job.calls,8)
  assert.equal(job.buildIds.length,1)
  assert.equal(peer.requests.length,10)
  for(const {headers,body,path} of peer.requests){
    assert.equal(path,'/v1/chat/completions')
    assert.equal(headers.authorization,secret)
    assert.equal(headers['x-tenant'],'tenant-a')
    assert.equal(headers['x-api-key'],'custom-secret')
    assert.equal(headers.accept,'text/event-stream')
    assert.equal(body.stream,true)
    assert.deepEqual(body.stream_options,{include_usage:true})
    assert.equal(body.max_tokens,4096)
    for(const [key,value] of Object.entries(config.requestParameters))assert.deepEqual(body[key],value)
  }
  const publicData=JSON.stringify([result,saved,job,await w.api('workspace'),readFileSync(join(w.storage,'workspace.json'),'utf8')])
  for(const text of [apiKey,secret,'custom-secret','tenant-a','temperature'])assert.ok(!publicData.includes(text))
  const detail=await w.api('models/'+saved.id)
  assert.deepEqual(detail.headers,{aUThoriZation:null,'X-API-Key':null,'X-Tenant':'tenant-a'})
  assert.deepEqual(detail.requestParameters,config.requestParameters)
  assert.ok(!JSON.stringify(detail).includes(apiKey))
})

test('编辑时按字段保留、替换和清空凭据，跨地址不能沿用旧密钥和掩码',async t=>{
  const w=await workspace(t),peer=await provider(t)
  const saved=await w.api('models',{...config,endpoint:peer.endpoint})
  const path='models/'+saved.id
  await w.api(path+'/test',{revision:1})
  const unchanged=await w.api('models',{...saved,timeout:600})
  assert.ok(unchanged.testedAt)
  assert.equal(unchanged.resumeRevision,1)
  const moved={...unchanged,endpoint:peer.endpoint+'/other',clearKey:true}
  await w.api('models',moved,400)
  await w.api('models',{...moved,headers:{Authorization:null}},400)
  await w.api('models',{...unchanged,headers:{'X-Unknown':null}},400)
  const changed=await w.api('models',{...unchanged,headers:{Authorization:null,'X-Tenant':'tenant-b','X-API-Key':'new-secret'}})
  assert.equal(changed.testedAt,undefined)
  await w.api(path+'/test',{revision:changed.revision})
  assert.equal(peer.requests.at(-1)?.headers['x-tenant'],'tenant-b')
  assert.equal(peer.requests.at(-1)?.headers['x-api-key'],'new-secret')
  assert.equal(peer.requests.at(-1)?.headers.authorization,secret)
  await w.api('models',unchanged,409)
  const clear=await w.api('models',{...changed,clearKey:true,headers:{},requestParameters:{}})
  assert.equal(clear.hasHeaders,false)
  assert.equal(clear.hasKey,false)
  assert.equal(clear.parameterCount,0)
  assert.deepEqual(readdirSync(join(w.storage,'credentials')),[])
  await w.api(path+'/test',{revision:clear.revision})
  assert.equal(peer.requests.at(-1)?.headers.authorization,undefined)
  assert.equal(peer.requests.at(-1)?.body.temperature,undefined)
})

test('已保存配置只能试切响应方式，独立于原状态，成功后可保存，其他变更使测试凭证失效',async t=>{
  const w=await workspace(t),peer=await provider(t)
  const data={model:'fixture',endpoint:peer.endpoint,apiKey}
  const {testReceipt}=await w.api('models/test',data)
  const saved=await w.api('models',{...data,requestParameters:{temperature:0.2},testReceipt})
  assert.equal(saved.testedAt,undefined)
  const path='models/'+saved.id
  await w.api(path+'/test',{revision:1})
  assert.equal(peer.requests.at(-1)?.body.stream,false)
  assert.equal(peer.requests.at(-1)?.body.stream_options,undefined)
  const before=await w.api(path)
  await w.api(path+'/test',{revision:1,endpoint:peer.endpoint+'/other'},400)
  peer.fail='probe'
  await w.api(path+'/test',{revision:1,stream:true},400)
  assert.deepEqual(await w.api(path),before)
  peer.fail=''
  const tested=await w.api(path+'/test',{revision:1,stream:true})
  assert.equal(peer.requests.at(-1)?.body.stream,true)
  assert.deepEqual(await w.api(path),before)
  const updated=await w.api('models',{...saved,stream:true,testReceipt:tested.testReceipt})
  assert.ok(updated.testedAt)
  assert.equal(updated.resumeRevision,undefined)
  assert.equal(updated.stream,true)
  const modified=await w.api('models',{...updated,maxTokens:2048,testReceipt:tested.testReceipt})
  assert.equal(modified.testedAt,undefined)
})

test('自定义 Header、保留字段和运行参数在测试和保存时共用校验，不向上游发送无效请求',async t=>{
  const w=await workspace(t),peer=await provider(t)
  const data={model:'fixture',endpoint:peer.endpoint}
  for(const fields of [
    {headers:{Name:'a',name:'b'}},{headers:{'X-Key':'line\nbreak'}},{headers:{Host:'override'}},
    {headers:{'Content-Length':'100'}},{headers:{'X-API-Key':null}},{headers:{'X-Wiki-Client':'workspace'}},
    ...['Model','messages','stream','stream_options','max_tokens','response_format','tools','headers','api_key']
      .map(key=>({requestParameters:{[key]:'override'}})),
    {requestParameters:[]},{parallel:17},{maxRetries:6},{maxRetries:-1},{maxTokens:512},{maxTokens:131073}
  ]){
    await w.api('models/test',{...data,...fields},400)
    await w.api('models',{...data,...fields},400)
  }
  assert.equal(peer.requests.length,0)
  assert.equal((await w.api('workspace')).models.length,0)
})

test('流式解析兼容分割的 UTF-8、换行、多行事件、无空行、结束标记以及无标记的完整结束原因',async()=>{
  const chunks=[
    ': keep-alive\r\ndata: {"choices":[\r\ndata: {"delta":{"content":"产品"}}]}\r\n\r\n',
    'data: {"choices":[{"delta":{"content":"知识"}}]}\n',
    'data: {"choices":[{"finish_reason":"stop"}]}\n',
    'data: {"choices":[],"usage":{"total_tokens":30}}\n\n'
  ].join('')
  for(const end of ['','data: [DONE]\n\n']){
    const bytes=Buffer.from(chunks+end)
    const response=new Response(new ReadableStream({start(controller){
      for(const byte of bytes)controller.enqueue(Uint8Array.of(byte))
      controller.close()
    }}))
    const result=await readChatReply(response,true)
    assert.equal(result.choices?.[0].message?.content,'产品知识')
    assert.equal(result.usage?.total_tokens,30)
  }
})

test('提前断流、协议不符和 SSE 错误不交付残片，服务端限流仍可识别',async t=>{
  const peer=await provider(t)
  const {config:model}=modelConfig({endpoint:peer.endpoint,model:'m',stream:true},null)
  let body=''
  peer.intercept=(_:string,res:ServerResponse)=>{res.end(body);return true}
  const request=()=>complete(model,'',[{role:'system'},{role:'user',content:'{"phase":"plan"}'}],[])
  body='data: {"choices":[{"delta":{"content":"partial"}}]}\n\n'
  await assert.rejects(request(),TemporaryModelError)
  body='{"choices":[{"message":{"content":"ok"}}]}'
  await assert.rejects(request(),/非流式/)
  body='{"error":{"code":"rate_limit_exceeded","message":"private"}}'
  await assert.rejects(request(),RateLimitError)
  body='event: error\ndata: {"error":{"code":"rate_limit_exceeded","message":"private"}}\n\n'
  await assert.rejects(request(),(error:Error)=>error instanceof RateLimitError&&!error.message.includes('private'))
  body='data: {"choices":[{"delta":{"content":"cut"},"finish_reason":"length"}]}\n\n'
  await assert.rejects(request(),/输出达到/)
})

test('旧版只有 key 的凭据文件仍可使用，请求重试设为 0 后临时故障不自动重发',async t=>{
  const w=await workspace(t),peer=await provider(t)
  const m=await w.api('models',{model:'fixture',endpoint:peer.endpoint,apiKey,maxRetries:0})
  writeFileSync(join(w.storage,'credentials',m.id+'.json'),JSON.stringify({key:apiKey}))
  await w.api('models/'+m.id+'/test',{revision:1})
  assert.equal(peer.requests[0].auth,'Bearer '+apiKey)
  const lib=await w.create({sources:[w.source],settings:{mode:'agent',localOnly:true}})
  peer.intercept=(_:string,res:ServerResponse)=>{res.writeHead(503);res.end();return true}
  const result=await w.parse(lib,'failed')
  assert.match(result.error,/503/)
  assert.equal(result.calls,1)
})

test('环境连接可测试、切换响应和修改运行参数，密钥不落盘，环境变化后原测试失效',async t=>{
  const peer=await provider(t)
  const environmentModel={endpoint:peer.endpoint,model:'from-environment',apiKey,stream:true}
  const w=await workspace(t,{environmentModel})
  const path='models/environment',info=await w.api('workspace')
  assert.equal(info.defaultModel,'environment')
  const initial=await w.api(path)
  assert.equal(initial.name,'环境配置')
  assert.equal(initial.stream,true)
  assert.ok(!JSON.stringify(initial).includes(apiKey))
  const tested=await w.api(path+'/test',{revision:initial.revision,stream:false})
  assert.equal(peer.requests[0].auth,'Bearer '+apiKey)
  const changed=await w.api('models',{...initial,stream:false,timeout:500,testReceipt:tested.testReceipt})
  assert.ok(changed.testedAt)
  await w.api('models',{...changed,apiKey:'not-allowed'},400)
  await w.api('models',{...changed,endpoint:peer.endpoint+'/bad',clearKey:true},400)
  await w.api(path+'/remove',{revision:changed.revision},400)
  await w.restart()
  assert.deepEqual((await w.api('workspace')).models[0],changed)
  const dir=join(w.storage,'credentials')
  for(const f of readdirSync(dir))assert.ok(!readFileSync(join(dir,f),'utf8').includes(apiKey))
  environmentModel.apiKey='new-env-key'
  await w.restart()
  const next=await w.api(path)
  assert.ok(next.revision>changed.revision)
  assert.equal(next.testedAt,undefined)
  await w.api(path+'/test',{revision:next.revision})
  assert.equal(peer.requests.at(-1)?.auth,'Bearer new-env-key')
  await w.restart(()=>{Reflect.deleteProperty(w.opts,'environmentModel')})
  assert.deepEqual((await w.api('workspace')).models,[])
})

test('流式复查断开只重试本次请求，超出设置后从旧断点恢复，切换协议拒绝复用',async t=>{
  const w=await workspace(t),peer=await provider(t)
  const m=await w.api('models',{...config,endpoint:peer.endpoint})
  const path='models/'+m.id+'/test'
  await w.api(path,{revision:m.revision})
  const lib=await w.create({sources:[w.source],settings:{mode:'agent',localOnly:true}})
  peer.intercept=(phase:string,res:ServerResponse)=>{
    if(phase!=='review')return
    res.writeHead(200,{'content-type':'text/event-stream'})
    res.end('data: {"choices":[{"delta":{"content":"OK"}}]}\n\n')
    return true
  }
  const first=await w.parse(lib,'failed')
  assert.equal(first.calls,7)
  assert.equal(first.checkpoint.turns,5)
  assert.match(first.error,/流式响应提前中断/)
  assert.deepEqual(peer.requests.at(-1)?.body,peer.requests.at(-2)?.body)
  await w.restart()
  peer.intercept=undefined
  const retried=await w.wait((await w.api('jobs/'+first.id+'/retry',{})).id)
  assert.equal(retried.restored,5)
  assert.equal(retried.calls,3)
  const test=await w.api(path,{revision:m.revision,stream:false})
  const next=await w.api('models',{...m,stream:false,testReceipt:test.testReceipt})
  assert.ok(next.testedAt)
  await w.api('jobs/'+first.id+'/retry',{},409)
})

for(const parallel of [1,2])test('解析预留 '+parallel+' 个并发位置，连接测试结束可唤醒等待的任务',async t=>{
  const w=await workspace(t),peer=await provider(t)
  const m=await w.api('models',{model:'fixture',endpoint:peer.endpoint,parallel})
  const path='models/'+m.id+'/test'
  await w.api(path,{revision:1})
  const lib=await w.create({sources:[w.source],settings:{mode:'agent',localOnly:true}})
  const checked=await w.check(lib)
  peer.requests.length=0
  let paused:ServerResponse|undefined
  peer.intercept=(phase:string,res:ServerResponse)=>{
    if(phase!=='probe'||paused)return
    paused=res
    return true
  }
  const test=w.api(path,{revision:1})
  await peer.until('probe')
  if(parallel===1)await w.api(path,{revision:1},429)
  const {id}=await w.run(lib,checked)
  assert.equal((await w.api('jobs/'+id)).status,'queued')
  assert.equal(peer.requests.length,1)
  paused!.end(JSON.stringify({choices:[{message:{role:'assistant',tool_calls:[{id:'a',
    function:{name:'check_connection',arguments:'{"status":"ok"}'}}]}}]}))
  await test
  assert.equal((await w.wait(id)).status,'done')
  assert.deepEqual(peer.requests.slice(0,3).map(r=>r.phase),['probe','probe','plan'])
})

test('已运行的并行解析与连接测试共用上限，只允许使用预留外的空位',async t=>{
  const w=await workspace(t),peer=await provider(t)
  const m=await w.api('models',{model:'fixture',endpoint:peer.endpoint,parallel:2})
  const path='models/'+m.id+'/test'
  await w.api(path,{revision:1})
  peer.pause='plan'
  for(const parallel of [1,2]){
    const lib=await w.create({sources:[w.source],settings:{mode:'agent',parallel}})
    peer.requests.length=0
    const {id}=await w.run(lib,await w.check(lib))
    await peer.until('plan')
    await w.api(path,{revision:1},parallel===1?200:429)
    await w.api('jobs/'+id+'/cancel',{})
  }
})
