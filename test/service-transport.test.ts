import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {workspace} from './workspace-fixture.ts'
import {startServer} from '../service/server.ts'

const headers={'X-Wiki-Client':'workspace','content-type':'application/json'}

test('本机服务保留管理页深链接、HEAD 与浏览器隔离响应头',async t=>{
  const dist=mkdtempSync(join(tmpdir(),'wiki-dist-'))
  t.after(()=>rmSync(dist,{recursive:true,force:true}))
  writeFileSync(join(dist,'index.html'),'<main>workspace</main>')
  const w=await workspace(t,{dist})
  for(const path of ['/','/agent','/models','/tasks/example','/libraries/example/settings','/libraries/example/versions?build=B-1']){
    const response=await fetch(w.url+path)
    assert.equal(response.status,200,path)
    assert.equal(response.headers.get('cache-control'),'no-store')
    assert.equal(response.headers.get('x-frame-options'),'DENY')
    assert.match(response.headers.get('content-security-policy')!,/default-src 'self'/)
    assert.equal(await response.text(),'<main>workspace</main>')
  }
  const head=await fetch(w.url+'/api/workspace',{method:'HEAD',headers})
  assert.equal(head.status,200)
  assert.equal(await head.text(),'')
  assert.equal((await fetch(w.url+'/api/agent/wiki_list_baselines',{headers})).status,405)
  assert.equal((await fetch(w.url+'/api/workspace',{headers,method:'PUT'})).status,405)
  assert.equal((await fetch(w.url+'/api/workspace',{headers:{'X-Wiki-Client':'agent'}})).status,403)
})

test('HTTP 请求按共享类型校验，不转换字段类型，拒绝无效和超大 JSON 后工作区不变',async t=>{
  const w=await workspace(t)
  const before=await w.api('workspace')
  for(const [body,status] of [['{',400],['[]',400],['null',400],
    ['{"name":"example","settings":{"parallel":"2"}}',400],
    ['{"name":"example","sources":[null]}',400],
    [JSON.stringify({name:'a'.repeat(1024*1024)}),413]] as const){
    const result=await fetch(w.url+'/api/libraries',{headers,body,method:'POST'})
    assert.equal(result.status,status)
    assert.equal(typeof (await result.json()).error,'string')
  }
  assert.deepEqual(await w.api('workspace'),before)
  const lib=await w.create()
  const saved=await w.api('libraries/'+lib.id,{revision:lib.revision,name:'命名变更',current:'fake',release:99})
  assert.equal(saved.name,'命名变更')
  assert.equal(saved.current,null)
  assert.equal(saved.release,0)
})

test('端口冲突不遗留工作区锁',async t=>{
  const w=await workspace(t)
  const options={...w.opts,storage:join(w.root,'separate')}
  await assert.rejects(startServer({...options,port:Number(new URL(w.url).port)}),{code:'EADDRINUSE'})
  const app=await startServer(options)
  await app.close()
})
