import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import type {ServerResponse} from 'node:http'
import {workspace} from './workspace-fixture.ts'
import {provider} from './model-fixture.ts'

async function setup(t:import('node:test').TestContext,maxCalls=40) {
  const w=await workspace(t),peer=await provider(t)
  const model=await w.api('models',{name:'本机',model:'test',endpoint:peer.endpoint,parallel:3,stream:false})
  await w.api('models/'+model.id+'/test',{revision:model.revision})
  peer.requests.length=0
  const lib=await w.create({sources:[w.source],settings:{mode:'agent',parallel:3,rounds:0,maxCalls}})
  let release:(()=>void)|undefined
  peer.intercept=(phase:string,res:ServerResponse)=>{
    if(phase!=='write'||JSON.parse(peer.requests.at(-1)!.body.messages[1].content).name!=='part-1-scan')return
    release=()=>res.end(JSON.stringify({choices:[{message:{role:'assistant',content:'showItems 查看商品名称 F1:1'}}],usage:{total_tokens:13}}))
    return true
  }
  const {id}=await w.run(lib,await w.check(lib))
  const path='jobs/'+id
  for(let i=0;!release&&i<250;i++)await delay(30)
  const reply=release
  assert.ok(reply)
  const pause=async()=>{
    await w.api(path+'/pause',{})
    const held=await w.wait(id,'paused')
    assert.equal(held.inFlight,1)
    reply()
    for(let i=0;i<100;i++){
      const j=await w.api(path)
      if(!j.inFlight&&j.checkpoint?.turns===held.calls)break
      await delay(20)
    }
    await delay(120)
    const j=await w.wait(id,'paused')
    assert.equal(j.checkpoint.turns,held.calls)
    assert.equal(j.tokens,held.calls*13)
    assert.equal(peer.requests.length,held.calls)
    peer.intercept=undefined
    return j
  }
  return {w,lib,peer,id,path,pause}
}

test('暂停只拦下一次模型请求，继续沿用原编号、进度和预算。同库快照按下发顺序执行',async t=>{
  const {w,lib,peer,id,path,pause}=await setup(t)
  await w.api(path+'/delete',{},409)
  const paused=await pause()
  await w.api(path+'/delete',{},409)
  await w.api(path+'/pause',{},409)
  const next=await w.run(lib,await w.check(lib))
  const unrelated=await w.create()
  assert.equal((await w.parse(unrelated)).status,'done')
  assert.equal((await w.wait(id,'paused')).calls,paused.calls)
  const last=await w.run(lib,await w.check(lib))
  assert.equal((await w.wait(next.id,'queued')).calls,0)
  await w.api('jobs/'+last.id+'/cancel',{})
  await w.api('jobs/'+last.id+'/delete',{})
  w.write('src/index.js','// changed after dispatch')
  w.commit()
  assert.equal(peer.requests.length,paused.calls)
  await w.api(path+'/resume',{})
  const done=await w.wait(id)
  assert.equal(done.startedAt,paused.startedAt)
  assert.ok(done.pausedMs>0)
  assert.ok(done.calls>paused.calls)
  assert.equal(done.tokens,done.calls*13)
  const second=await w.wait(next.id)
  assert.ok(second.startedAt>=done.endedAt)
  assert.equal(second.input.config.repos.app.commit,w.first)
  assert.equal(second.calls+done.calls,peer.requests.length)
  await w.api(path+'/resume',{},409)
})

test('重启不会唤醒暂停任务，手动继续时复用已完成的结果且不重置用量',async t=>{
  const {w,id,path,peer,pause}=await setup(t)
  const paused=await pause()
  await w.restart()
  assert.equal((await w.wait(id,'paused')).calls,paused.calls)
  assert.equal(peer.requests.length,paused.calls)
  await w.api(path+'/resume',{})
  const done=await w.wait(id)
  assert.equal(peer.requests[paused.calls].phase,'map')
  assert.equal(done.calls,peer.requests.length)
  assert.equal(done.tokens,done.calls*13)
})

test('已暂停任务能取消。先保护被续跑复用的断点，删除后清理记录和文件但仍可阅读发布版本',async t=>{
  const {w,id,path,lib,pause}=await setup(t)
  await pause()
  await w.api(path+'/cancel',{})
  await w.wait(id,'cancelled')
  const retry=await w.api(path+'/retry',{})
  const done=await w.wait(retry.id)
  const published=await w.publish(lib,done.buildIds.at(-1),'首版')
  const folder=join(w.storage,'libraries',lib.id,'jobs')
  await w.api(path+'/delete',{},409)
  assert.ok(existsSync(join(folder,id,'checkpoints')))
  await w.api('jobs/'+retry.id+'/delete',{})
  await w.api(path+'/delete',{})
  for(const job of [id,retry.id]){
    assert.equal(existsSync(join(folder,job)),false)
    await w.api('jobs/'+job,undefined,404)
  }
  await w.restart()
  const after=await w.current(lib)
  assert.equal(after.versions[0].jobId,undefined)
  assert.equal(after.current,published.current)
  assert.deepEqual(after.history,published.history)
  assert.equal((await w.api('workspace')).jobs.length,0)
  const response=await fetch(w.url+'/read/'+lib.id+'/'+after.current)
  assert.equal(response.status,200)
  assert.equal((await w.parse(lib)).reused,true)
})

test('暂停期间已返回的请求也算入本次上限，继续不重新发放预算',async t=>{
  const {w,peer,id,path,pause}=await setup(t,3)
  const paused=await pause()
  assert.equal(paused.calls,3)
  await w.api(path+'/resume',{})
  const failed=await w.wait(id,'failed')
  assert.match(failed.error,/请求上限/)
  assert.equal(failed.calls,3)
  assert.equal(peer.requests.length,3)
  assert.equal(failed.tokens,39)
})

test('任务删除以目录索引写入为准，服务恢复只清理已提交删除的文件',async t=>{
  const w=await workspace(t),lib=await w.create(),job=await w.parse(lib)
  const marker=join(w.storage,'removing-job.json')
  const folder=join(w.storage,'libraries',lib.id,'jobs',job.id)
  const mark=()=>writeFileSync(marker,JSON.stringify({library:lib.id,id:job.id}))
  await w.restart(mark)
  assert.equal(existsSync(marker),false)
  assert.equal(existsSync(folder),true)
  await w.wait(job.id)
  await w.restart(()=>{
    mark()
    const file=join(w.storage,'workspace.json')
    const state=JSON.parse(readFileSync(file,'utf8'))
    state.jobs=[]
    delete state.libraries[0].versions[0].jobId
    writeFileSync(file,JSON.stringify(state))
  })
  assert.equal(existsSync(marker),false)
  assert.equal(existsSync(folder),false)
  assert.equal((await w.current(lib)).versions[0].id,job.buildIds[0])
})
