import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {get} from 'node:http'
import {networkInterfaces,tmpdir} from 'node:os'
import {join} from 'node:path'
import {workspace} from './workspace-fixture.ts'
import {startServer} from '../service/server.ts'

const headers={'X-Wiki-Client':'workspace','content-type':'application/json'}

function hostStatus(port:string,host:string) {
  return new Promise<number|undefined>((resolve,reject)=>{
    get('http://127.0.0.1:'+port+'/api/workspace',{headers:{...headers,host}},response=>{
      response.resume()
      resolve(response.statusCode)
    }).on('error',reject)
  })
}

test('默认仅监听回环地址，拒绝不支持的 HOST 和伪造的主机名',async t=>{
  const w=await workspace(t)
  const {hostname,port}=new URL(w.url)
  assert.equal(hostname,'127.0.0.1')
  assert.equal(await hostStatus(port,'localhost:'+port),200)
  assert.equal(await hostStatus(port,'0.0.0.0:'+port),403)
  assert.equal(await hostStatus(port,'other.example:'+port),403)
  await assert.rejects(startServer({...w.opts,host:'other.example'}),/HOST/)
})

test('监听所有 IPv4 网卡时可同源访问，仍拒绝未知主机、错误端口和跨站请求',async t=>{
  const w=await workspace(t,{host:'0.0.0.0'})
  const {port}=new URL(w.url)
  assert.equal(await hostStatus(port,'0.0.0.0:'+port),200)
  assert.equal(await hostStatus(port,'other.example:'+port),403)
  assert.equal(await hostStatus(port,'127.0.0.1:1'),403)
  assert.equal(await hostStatus(port,'192.0.2.1:'+port),403)
  const nic=Object.values(networkInterfaces()).flat().find(ip=>ip?.family==='IPv4'&&!ip.internal)
  const origin='http://'+(nic?.address??'127.0.0.1')+':'+port
  const url=origin+'/api/agent/wiki_list_baselines'
  const query=(origin:string)=>fetch(url,{method:'POST',headers:{...headers,origin},body:'{}'})
  assert.equal((await query('http://other.example:'+port)).status,403)
  assert.equal((await query('http://localhost:'+port)).status,403)
  assert.equal((await fetch(origin+'/api/workspace')).status,403)
  assert.equal((await query(origin)).status,200)
  assert.equal((await fetch(origin+'/api/workspace',{headers})).status,200)
})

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
