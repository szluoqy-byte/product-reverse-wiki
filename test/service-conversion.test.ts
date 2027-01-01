import {useV9Author,useCompactProjection,useSerialK} from './author-fixture.ts'
import {test,type TestContext} from 'node:test'
import {setTimeout as delay} from 'node:timers/promises'
import type {ServerResponse} from 'node:http'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {provider} from './model-fixture.ts'
import {workspace} from './workspace-fixture.ts'
import {acceptOwners} from './owner-fixture.ts'
import type {Payload} from '../shared/knowledge.ts'

async function setup(t:TestContext,rows=2,parallel=2,connectionLimit=2,maxCalls?:number){
  const w=await workspace(t),peer=await provider(t)
  const model=await w.api('models',{name:'转换',endpoint:peer.endpoint,model:'fixture',parallel:connectionLimit,timeout:5})
  await w.api('models/'+model.id+'/test',{revision:model.revision})
  peer.requests.length=0
  peer.write=Array.from({length:rows},(_,i)=>'showItems 查看商品名称'+(i+1)+' F1:1').join('\n')
  const lib=await w.create({sources:[w.source],settings:{mode:'agent',rounds:0,parallel,maxCalls}})
  const inputs=()=>peer.requests.map(p=>JSON.parse(p.body.messages[1].content))
  const names=()=>inputs().map(q=>q.name)
  const report=(job:Payload)=>JSON.parse(readFileSync(join(w.storage,'libraries',lib.id,'jobs',job.id,'mapping-0.json'),'utf8'))
  const retry=async (job:Payload,status='done')=>{
    peer.requests.length=0
    return w.wait((await w.api('jobs/'+job.id+'/retry',{})).id,status)
  }
  function intercept(fn:(name:string,prompt:string,res:ServerResponse)=>boolean|void){
    peer.intercept=(phase:string,res:ServerResponse)=>{
      if(phase!=='map')return
      const {name,input}=inputs().at(-1)
      if(fn(name,input,res))return true
      if(name.startsWith('map-'))return answer(res,primary(input))
    }
  }
  return {w,peer,lib,inputs,names,report,retry,intercept}
}
function primary(prompt:string){
  return [...prompt.split('本批原稿，行号带 * 的标题或空缺不得引用').at(-1)!.matchAll(/^(\d+)\|showItems 查看商品名称(\d+)/gm)]
    .map(([,n,item])=>n+'|K|目录/商品展示|查看商品名称'+item+'|showItems').join('\n')
}
function answer(res:ServerResponse,content:string,finish_reason='stop'){
  res.end(JSON.stringify({choices:[{finish_reason,message:{role:'assistant',content}}],usage:{total_tokens:13}}))
  return true
}
function fail(res:ServerResponse){
  res.writeHead(401)
  res.end('private')
  return true
}

test('v9 兼容性 · 转换进度排除整组标题，保留请求原编号和正在执行的批次',async t=>{
  useV9Author(t)
  const {w,lib,peer,intercept,names}=await setup(t,34)
  peer.write=('# 小节\n').repeat(32)+peer.write
  intercept((name,_,res)=>name==='map-0-3'&&fail(res))
  const failed=await w.parse(lib,'failed')
  assert.deepEqual(names().slice(5),['map-0-2','map-0-3'])
  assert.deepEqual(failed.conversion.batches.extract,{completed:1,total:2})
  assert.deepEqual([failed.completed,failed.total],[1,2])
})

test('主映射整批跳过仅纠正一次，续跑复用纠正结果且保留所有已知用量',async t=>{
  const {w,peer,lib,names,report,retry,intercept}=await setup(t)
  let attempts=0
  intercept((name,_,res)=>{
    if(name==='map-0-1'&&++attempts===1)return answer(res,'SKIP')
    if(name.startsWith('ownership-'))return fail(res)
  })
  const first=await w.parse(lib,'failed')
  assert.equal(attempts,2)
  assert.match(peer.requests[4].body.messages[0].content,/整批跳过/)
  assert.equal(first.knownTokens,5*13)
  assert.equal(first.missingUsage,1)
  assert.equal(first.checkpoint.name,'map-0-1')
  await w.restart()
  intercept(()=>{})
  const done=await retry(first)
  assert.deepEqual(names(),['ownership-0-initial-1'])
  assert.deepEqual(report(done).indexed,[1,2])
  assert.equal(done.tokens,13)
})

test('主映射重复 SKIP 仍交给缺失行补绑，补绑和字段结果不触发整批纠正',async t=>{
  const {w,lib,names,intercept}=await setup(t)
  intercept((_,__,res)=>answer(res,'SKIP'))
  const job=await w.parse(lib,'failed')
  assert.equal(job.rejectedMapping,true)
  assert.deepEqual(names().slice(3),['map-0-1','map-0-1','bind-0-1'])
  assert.equal(job.checkpoint.name,'part-1-scan')
})

test('有多个可用行时，非流式响应体超时拆批。跨两次中断按原行号衔接，保留已成功子批',async t=>{
  const {w,lib,names,report,retry,intercept,inputs}=await setup(t,4)
  intercept((name,_,res)=>{
    if(name==='map-0-1'){
      res.writeHead(200)
      res.write('{"choices":[')
      return true
    }
    if(name==='map-0-1a')return fail(res)
  })
  const first=await w.parse(lib,'failed')
  assert.deepEqual(names().slice(3),['map-0-1','map-0-1a'])
  assert.match(JSON.stringify(first.events),/接收正文未完成.*拆分本批/)
  assert.equal(first.checkpoint.name,'part-1-scan')
  await w.restart()
  intercept((name,prompt,res)=>{
    if(name==='map-0-1b'){
      const prior=inputs().find(x=>x.name==='map-0-1a').input as string
      const ticket=prior.match(/^(\d+)\|showItems 查看商品名称1/m)![1]
      assert.ok(!prompt.includes('@'+ticket+' K 查看商品名称1'))
      assert.ok(!prompt.includes('\n'+ticket+'|showItems'))
      return fail(res)
    }
  })
  const second=await retry(first,'failed')
  assert.deepEqual(names(),['map-0-1a','map-0-1b'])
  assert.equal(second.checkpoint.name,'map-0-1a')
  assert.equal(second.phase,'map')
  assert.deepEqual(second.conversion.batches.extract,{completed:0,total:1})
  await w.restart()
  intercept((name,prompt,res)=>{
    if(name==='map-0-1b')return answer(res,primary(prompt)+'\n1|K|越界|错误声明|入口')
  })
  const done=await retry(second)
  assert.deepEqual(names(),['map-0-1b','ownership-0-initial-1'])
  assert.deepEqual(report(done).indexed,[1,2,3,4])
  assert.equal(report(done).rejected.length,1)
  assert.equal(done.restored,4)
  assert.deepEqual(done.conversion.batches.extract,{completed:1,total:1})
})

test('v9 兼容性 · 输出超限按有效原文分批，有效行以外的标题不产生空请求',async t=>{
  useV9Author(t)
  const {w,lib,peer,names,report,intercept}=await setup(t)
  peer.write='showItems 查看商品名称1 F1:1\n# 说明\n# 说明\nshowItems 查看商品名称4 F1:1'
  intercept((name,_,res)=>{
    if(name==='map-0-1')return answer(res,'1|K|不完整','length')
  })
  const done=await w.parse(lib)
  assert.deepEqual(names().slice(5),['map-0-1','map-0-1a','map-0-1b','ownership-0-initial-1'])
  assert.equal(done.tokens,done.calls*13)
  assert.deepEqual(report(done).indexed,[1,4])
})

test('历史 K · 网关完全无响应时父子批共用等待额度，恢复后不重发父批',async t=>{
  useSerialK(t)
  const {w,lib,names,retry,intercept}=await setup(t,8)
  intercept(()=>true)
  const first=await w.parse(lib,'failed')
  assert.deepEqual(names().slice(3),['map-0-1','map-0-1a'])
  assert.match(first.error,/等待响应头.*两次请求时限/)
  assert.equal(first.missingUsage,2)
  intercept(()=>{})
  await retry(first)
  assert.deepEqual(names(),['map-0-1a','map-0-1b','ownership-0-initial-1'])
})

test('重复网关超时拆批，TLS 握手失败只重试，不展示上游原始错误',async t=>{
  const {w,lib,names,intercept}=await setup(t,4)
  let attempt=0
  intercept((name,_,res)=>{
    if(name==='map-0-1'){
      res.writeHead(504)
      res.end()
      return true
    }
    if(name==='map-0-1a'&&!attempt++){
      res.writeHead(500)
      res.end(JSON.stringify({error:{message:'private TLS handshake: EOF'}}))
      return true
    }
  })
  const done=await w.parse(lib)
  assert.deepEqual(names().slice(3),['map-0-1','map-0-1','map-0-1a','map-0-1a','map-0-1b','ownership-0-initial-1'])
  assert.match(JSON.stringify(done.events),/TLS 握手失败/)
  assert.doesNotMatch(JSON.stringify(done),/private TLS/)
  assert.equal(done.missingUsage,3)
})

test('并发核对后一个批次先成功，前一个失败。重启后只请求缺失批次，按原始顺序合并',async t=>{
  const {w,lib,intercept,names,retry,report}=await setup(t,62)
  let first:ServerResponse|undefined
  intercept((name,prompt,res)=>{
    if(name==='ownership-0-initial-1'){first=res;return true}
    if(name==='ownership-0-initial-2'){
      assert.ok(first)
      answer(res,acceptOwners({name,prompt})!)
      setTimeout(()=>fail(first!),120)
      return true
    }
  })
  const partial=await w.parse(lib,'failed')
  assert.equal(partial.checkpoint.name,'ownership-0-initial-2')
  assert.equal(partial.conversion.step,'ownership')
  assert.deepEqual(partial.conversion.batches.extract,{completed:2,total:2})
  assert.deepEqual(partial.conversion.batches.ownership,{completed:1,total:2})
  assert.equal(partial.knownTokens,6*13)
  assert.equal(partial.missingUsage,1)
  await w.restart()
  intercept(()=>{})
  const done=await retry(partial)
  assert.deepEqual(names(),['ownership-0-initial-1'])
  assert.equal(done.restored,6)
  assert.equal(done.phase,'validate')
  assert.deepEqual(done.conversion.batches.ownership,{completed:2,total:2})
  assert.deepEqual(done.conversion.steps,['extract','ownership','bind','properties','verify','journeys','fields'])
  assert.deepEqual(report(done).indexed,Array.from({length:62},(_,i)=>i+1))
  const again=await w.parse(lib)
  assert.deepEqual(again.buildIds,done.buildIds)
})

test('历史 K · 连接和任务并行上限取小值，主映射始终串行',async t=>{
  useSerialK(t)
  for(const [requested,limit] of [[1,3],[3,1],[3,2]]){
    const {w,lib,intercept}=await setup(t,116,requested,limit)
    let inflight=0,owners=0,maps=0
    intercept((name,prompt,res)=>{
      if(!/^(ownership|map)-/.test(name))return
      inflight++
      if(name.startsWith('map-'))maps=Math.max(maps,inflight)
      else owners=Math.max(owners,inflight)
      setTimeout(()=>{inflight--;answer(res,acceptOwners({name,prompt})??primary(prompt))},90)
      return true
    })
    await w.parse(lib)
    assert.equal(maps,1)
    assert.equal(owners,Math.min(requested,limit))
  }
})

test('同一并发组共用请求预算，恢复时跳过预算耗尽前成功的请求',async t=>{
  const {w,lib,intercept,names,retry}=await setup(t,62,2,2,6)
  intercept(()=>{})
  const partial=await w.parse(lib,'failed')
  assert.equal(partial.calls,6)
  assert.equal(names().length,6)
  assert.match(partial.error,/请求上限/)
  const done=await retry(partial)
  assert.equal(done.calls,1)
  assert.deepEqual(names(),['ownership-0-initial-2'])
})

test('并发限流使用最长等待时间，所有在途请求完成后才交还队列',async t=>{
  const {w,lib,intercept}=await setup(t,116)
  const start=Date.now(),messages:number[]=[]
  intercept((name,_,res)=>{
    if(!name.startsWith('ownership'))return
    messages.push(Date.now()-start)
    if(messages.length<=2){
      res.writeHead(429,{'retry-after-ms':messages.length===1?'100':'2400'})
      res.end()
      return true
    }
  })
  const job=await w.run(lib,await w.check(lib))
  await delay(200)
  const done=await w.wait(job.id)
  assert.equal(messages.length,5)
  assert.ok(messages[2]-messages[1]>=2350)
  assert.equal(done.missingUsage,2)
  assert.equal(done.knownTokens,(done.calls-2)*13)
})

test('并行转换暂停后收齐在途结果，不再派发新批次，继续时不重复计费',async t=>{
  const {w,lib,intercept,names}=await setup(t,116,2,2)
  const release:(()=>void)[]=[]
  intercept((name,prompt,res)=>{
    if(!name.startsWith('ownership')||release.length>=2)return
    release.push(()=>answer(res,acceptOwners({name,prompt})!))
    return true
  })
  const {id}=await w.run(lib,await w.check(lib))
  const path='jobs/'+id
  for(let i=0;i<250&&release.length<2;i++)await delay(30)
  assert.equal(release.length,2)
  const before=names()
  await w.api(path+'/pause',{})
  assert.equal((await w.wait(id,'paused')).inFlight,2)
  release[1]()
  release[0]()
  for(let i=0;i<100&&(await w.api(path)).checkpoint?.turns!==before.length;i++)await delay(20)
  assert.equal((await w.wait(id,'paused')).tokens,before.length*13)
  assert.deepEqual(names(),before)
  await w.api(path+'/resume',{})
  const done=await w.wait(id)
  assert.ok(done.calls>before.length)
  assert.equal(done.calls,names().length)
  assert.equal(done.tokens,done.calls*13)
  assert.ok(names().slice(before.length).every(name=>!before.includes(name)))
  assert.equal(done.conversion.batches.ownership.completed,done.conversion.batches.ownership.total)
})

test('独立主映射按连接和任务中的较小上限调度，支持两路以上，按来源次序入库',async t=>{
  for(const [requested,limit] of [[1,3],[3,1],[3,3]]){
    const {w,lib,intercept,report}=await setup(t,103,requested,limit)
    let active=0,peak=0
    const order:string[]=[]
    intercept((name,prompt,res)=>{
      if(!name.startsWith('map-'))return
      peak=Math.max(peak,++active)
      setTimeout(()=>{active--;order.push(name);answer(res,primary(prompt))},name==='map-0-1'?170:20)
      return true
    })
    const done=await w.parse(lib)
    assert.equal(peak,Math.min(requested,limit))
    assert.equal(order.length,4)
    if(peak>1)assert.notEqual(order[0],'map-0-1')
    assert.deepEqual(report(done).accepted.map((r:Payload)=>r.n),Array.from({length:103},(_,i)=>i+1))
    assert.deepEqual(done.conversion.batches.extract,{completed:4,total:4})
  }
})

test('并行主映射的拆分和另一组回执交错落盘，重启后只请求失败的右子批',async t=>{
  useCompactProjection(t)
  const {w,lib,intercept,retry,report,names}=await setup(t,62)
  let other:(()=>void)|undefined
  intercept((name,prompt,res)=>{
    if(name==='map-0-1'){
      setTimeout(()=>answer(res,'无效','length'),60)
      return true
    }
    if(name==='map-0-2'){other=()=>answer(res,primary(prompt));return true}
    if(name==='map-0-1a'){
      assert.ok(other)
      other()
      setTimeout(()=>answer(res,primary(prompt)),90)
      return true
    }
    if(name==='map-0-1b')return fail(res)
  })
  const partial=await w.parse(lib,'failed')
  assert.equal(partial.checkpoint.name,'map-0-1a')
  assert.deepEqual(partial.conversion.batches.extract,{completed:1,total:2})
  await w.restart()
  intercept(()=>{})
  const done=await retry(partial)
  assert.equal(names()[0],'map-0-1b')
  assert.deepEqual(names().filter(s=>s.startsWith('map-')),['map-0-1b'])
  assert.equal(done.restored,5)
  assert.deepEqual(done.conversion.batches.extract,{completed:2,total:2})
  assert.deepEqual(report(done).indexed,Array.from({length:62},(_,i)=>i+1))
})

test('连续超时只恢复当前子批，另一条通道的成功不能重置超时计数',async t=>{
  const {w,lib,intercept,names}=await setup(t,92)
  let child=0
  intercept((name,prompt,res)=>{
    if(name==='map-0-1'||name==='map-0-1a'&&!child++)return true
    if(name==='map-0-2'||name==='map-0-3'){
      setTimeout(()=>answer(res,primary(prompt)),3600)
      return true
    }
  })
  const task=await w.run(lib,await w.check(lib))
  await delay(6000)
  const done=await w.wait(task.id)
  assert.equal(done.missingUsage,2)
  assert.match(JSON.stringify(done.events),/连续超时.*自动恢复/)
  assert.deepEqual(names().filter(s=>s.startsWith('map-0-1')),['map-0-1','map-0-1a','map-0-1a','map-0-1b'])
  assert.deepEqual(done.conversion.batches.extract,{completed:3,total:3})
})

test('交接与字段使用同一已核准动作集合，字段先保存时重启只补交接，入库与串行相同',async t=>{
  const {w,lib,peer,intercept,names,retry,report}=await setup(t,1,3,2)
  peer.write='成员在目录新增条目，提交名称后返回编号。 F1:1'
  const mapping='1|A|目录|新增条目|成员|条目|编号|目录|打开目录|提交名称'
  let other:ServerResponse|undefined
  intercept((name,_prompt,res)=>{
    if(name.startsWith('map-'))return answer(res,mapping)
    if(name.startsWith('handoffs-')){other=res;return true}
    if(name.startsWith('fields-')){
      answer(res,'SKIP')
      if(other)setTimeout(()=>fail(other!),70)
      return true
    }
  })
  const partial=await w.parse(lib,'failed')
  assert.ok(other)
  assert.match(partial.checkpoint.name,/^fields-/)
  assert.deepEqual(partial.conversion.batches.fields,{completed:1,total:1})
  assert.deepEqual(partial.conversion.batches.journeys,{completed:0,total:1})
  await w.restart()
  const normal=(name:string,_prompt:string,res:ServerResponse)=>{
    if(name.startsWith('map-'))return answer(res,mapping)
    if(!name.startsWith('ownership-'))return answer(res,'SKIP')
  }
  intercept(normal)
  const resumed=await retry(partial)
  assert.ok(names().includes('handoffs-0-1'))
  assert.ok(!names().some(name=>name.startsWith('fields-')))
  assert.deepEqual(resumed.conversion.batches.fields,{completed:1,total:1})
  const serial=await w.create({sources:[w.source],settings:{mode:'agent',rounds:0,parallel:1}})
  const direct=await w.parse(serial)
  const otherReport=JSON.parse(readFileSync(join(w.storage,'libraries',serial.id,'jobs',direct.id,'mapping-0.json'),'utf8'))
  assert.deepEqual(report(resumed),otherReport)
})
