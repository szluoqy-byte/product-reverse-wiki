import {useHAuthor,useV9Author} from './author-fixture.ts'
import {test,type TestContext} from 'node:test'
import type {ServerResponse} from 'node:http'
import assert from 'node:assert/strict'
import {existsSync,readFileSync,readdirSync,statSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {workspace} from './workspace-fixture.ts'
import {firstNumber,provider} from './model-fixture.ts'
import {legacyPromptVersion} from '../service/agent.ts'
import type {Payload} from '../shared/knowledge.ts'

const key='pinned-private-api-key'
async function setup(t:TestContext,settings:Payload={}){
  const w=await workspace(t),peer=await provider(t)
  const model=await w.api('models',{name:'断点验证',endpoint:peer.endpoint,model:'fixture',apiKey:key})
  await w.api('models/'+model.id+'/test',{revision:model.revision})
  peer.requests.length=0
  const lib=await w.create({sources:[w.source],settings:{mode:'agent',localOnly:true,...settings}})
  const dir=join(w.storage,'libraries',lib.id)
  const records=(job:Payload)=>join(dir,'jobs',job.id,'checkpoints')
  const retry=async(job:Payload,status='done',body:Payload={})=>{
    peer.requests.length=0
    const {id}=await w.api('jobs/'+job.id+'/retry',body)
    return w.wait(id,status)
  }
  const names=()=>peer.requests.map(r=>JSON.parse(r.body.messages[1].content).name)
  const failAt=(name:string)=>{peer.intercept=(_:string,res:ServerResponse)=>{
    if(names().at(-1)!==name)return
    res.writeHead(401);res.end('private');return true
  }}
  return {w,peer,model,lib,dir,records,retry,names,failAt}
}

test('H 兼容性 · 正文和转换连续失败后跨任务续跑，只计新增请求，仍使用原 Git 提交和原证据',async t=>{
  useHAuthor(t)
  const {w,peer,model,lib,dir,records,retry,names,failAt}=await setup(t)
  failAt('part-2-state')
  const first=await w.parse(lib,'failed')
  assert.equal(first.checkpoint.turns,3)
  assert.equal(first.checkpoint.batches,2)
  assert.equal(first.checkpoint.name,'part-1-actions')
  assert.deepEqual([first.phase,first.completed,first.total],['write',1,4])
  assert.deepEqual(first.writing.lines,[1])
  const files=readdirSync(records(first))
  assert.equal(files.length,3)
  for(const f of files){
    const path=join(records(first),f)
    if(process.platform!=='win32')assert.equal(statSync(path).mode&0o777,0o600)
    const raw=readFileSync(path,'utf8')
    for(const forbidden of [key,w.repo,'查看现有系统','return items.map','never-send','authorization','"messages"'])
      assert.ok(!raw.includes(forbidden))
  }
  assert.ok(!JSON.stringify(first).includes('showItems'))
  w.write('src/index.js','export const laterVersion = 2;\n')
  w.commit()
  await w.restart()
  await w.api('models',{...model,timeout:600})
  failAt('map-0-1')
  const second=await retry(first,'failed')
  assert.equal(second.input.model.timeout,600)
  assert.deepEqual(names(),['part-2-state','part-3-flows','part-4-edit','review',
    'review-1-inventory-1','review-1-support-1','review-1-trace-1','map-0-1'])
  assert.equal(second.restored,3)
  assert.equal(second.checkpoint.turns,10)
  assert.deepEqual([second.phase,second.completed,second.total],['map',0,1])
  assert.deepEqual(second.writing.lines,[1,0,0,1])
  assert.equal(second.calls,8)
  assert.deepEqual(readdirSync(records(second)).sort(),['10.json','4.json','5.json','6.json','7.json','8.json','9.json'])
  await w.restart()
  peer.intercept=null
  const last=await retry(second)
  assert.equal(last.retryOf,second.id)
  assert.equal(last.restored,10)
  assert.deepEqual(last.writing,second.writing)
  assert.deepEqual(last.conversion.steps,['extract','ownership','bind','properties','verify','journeys','fields'])
  assert.deepEqual(names(),['map-0-1','ownership-0-initial-1'])
  assert.equal(last.calls,2)
  assert.equal(last.tokens,26)
  assert.equal(last.input.config.repos.app.commit,w.first)
  const evidence=JSON.parse(readFileSync(join(dir,'builds',last.buildIds[0],'evidence.json'),'utf8'))
  assert.equal(evidence.snapshot.repos.app.commit,w.first)
  assert.ok(evidence.evidence.some((item:Payload)=>item.anchor.includes('showItems')))
  assert.equal((await w.current(lib)).current,null)
  const branch=await retry(first)
  assert.equal(branch.restored,3)
  assert.equal(names()[0],'part-2-state')
  assert.deepEqual(branch.buildIds,last.buildIds)
  const fresh=await w.parse(lib)
  assert.equal(fresh.restored,undefined)
  assert.equal(fresh.calls,12)
})

test('v9 兼容性 · 服务在第二个转换批次中断，重启恢复已落盘进度并跳过第一个转换批次',async t=>{
  useV9Author(t)
  const {w,peer,lib,records,retry,names}=await setup(t)
  peer.write=['showItems 查看商品名称 F1:1',...Array(31).fill('# 章节'),'showItems 查看详情 F1:1'].join('\n')
  let blocked=true
  peer.intercept=(_:string,res:ServerResponse)=>{
    if(names().at(-1)!=='map-0-2')return
    if(!blocked)res.end(JSON.stringify({choices:[{message:{role:'assistant',content:firstNumber(JSON.parse(peer.requests.at(-1)!.body.messages[1].content).input)+'|K|目录/详情|查看详情|showItems'}}]}))
    return true
  }
  const {id}=await w.run(lib,await w.check(lib))
  for(let i=0;i<200&&!names().includes('map-0-2');i++)await delay(25)
  assert.equal(names().at(-1),'map-0-2')
  const running=await w.api('jobs/'+id)
  assert.deepEqual(running.conversion.batches.extract,{completed:1,total:2})
  assert.deepEqual((await w.api('workspace')).jobs[0].conversion,running.conversion)
  const lastRequest=peer.requests.at(-1)!.body
  await w.restart(()=>{
    const file=join(w.storage,'workspace.json')
    const state=JSON.parse(readFileSync(file,'utf8'))
    const old=state.jobs[0]
    // Simulate the last atomic rename having completed before a hard stop
    // prevented the main thread from recording progress.
    old.status='running'
    old.checkpoint.turns=6
    writeFileSync(join(records(old),'8.json.partial.tmp'),'not a full response')
    writeFileSync(file,JSON.stringify(state))
  })
  const original=await w.wait(id,'interrupted')
  assert.equal(original.checkpoint.turns,7)
  assert.equal(names().filter(n=>n==='map-0-2').length,1)
  blocked=false
  const job=await retry(original)
  assert.equal(job.restored,7)
  assert.deepEqual(peer.requests[0].body,lastRequest)
  assert.deepEqual(names(),['map-0-2','ownership-0-initial-1'])
  assert.equal(job.checkpoint.batches,8)
  assert.equal(job.buildIds.length,1)
})

test('v9 兼容性 · 读码会话中断时重建窗口缩减及工具调用配对，失败请求不授予引证权限',async t=>{
  useV9Author(t)
  const {w,peer,lib,retry,names}=await setup(t)
  w.write('src/index.js',('showItems '+'x'.repeat(990)+'\n').repeat(20))
  w.commit()
  const read=(n:number)=>({content:null,tool_calls:[{id:'read-'+n,type:'function',function:{name:'read_source',
    arguments:JSON.stringify({repo:'app',path:'src/index.js',start:n,limit:n===1?16:1})}}]})
  let fail=true
  peer.plan=(messages:Payload[])=>{
    if(messages.length===2)return read(1)
    const page=JSON.parse(messages.at(-1)!.content)
    if(page.lines.length===16)return {status:400,error:{code:'context_length_exceeded'}}
    if(page.lines[0][0]===1)return read(20)
    return fail?{status:401}:{content:'继续生成'}
  }
  const before=await w.parse(lib,'failed')
  assert.equal(before.calls,4)
  assert.equal(before.checkpoint.turns,2)
  assert.equal(before.checkpoint.reading,true)
  const failed=peer.requests.at(-1)!.body
  fail=false
  peer.write='showItems 查阅目录 F1:20'
  const after=await retry(before)
  assert.deepEqual(peer.requests[0].body,failed)
  assert.equal(names().filter(n=>n==='plan').length,1)
  assert.equal(after.restored,2)
  peer.write='未交付的行 F1:16'
  assert.match((await retry(before,'failed')).error,/read_source/)
})

test('H 兼容性 · 复查补丁未通过校验时，保留前面正文，下次从复查开始',async t=>{
  useHAuthor(t)
  const {w,peer,lib,retry,names}=await setup(t,{rounds:3})
  peer.intercept=(phase:string,res:ServerResponse)=>{
    if(phase==='plan'&&peer.requests.at(-1)!.body.messages.some((m:Payload)=>m.role==='tool')){
      res.end(JSON.stringify({choices:[{message:{role:'assistant',content:'1|只用于定位的内部目标\n1｜分类\n2|搜索\n3|查看'}}]}))
      return true
    }
    if(phase!=='review')return
    res.end(JSON.stringify({choices:[{message:{role:'assistant',content:'无效补丁'}}]}))
    return true
  }
  const bad=await w.parse(lib,'failed')
  assert.match(bad.error,/复查/)
  assert.deepEqual(bad.writing.targets,[1,1,1,1])
  assert.ok(!JSON.stringify(bad).includes('只用于定位的内部目标'))
  assert.deepEqual([bad.phase,bad.completed,bad.total],['review',0,3])
  assert.equal(bad.checkpoint.name,'part-4-edit')
  peer.intercept=null
  const resumed=await retry(bad)
  assert.equal(resumed.restored,6)
  assert.equal(names()[0],'review')
})

test('一次返回超过 32 个读码调用后中断，续跑还原各组应答，末组引证可入库',async t=>{
  const {w,peer,lib,retry,names}=await setup(t)
  w.write('src/index.js',Array.from({length:33},(_,i)=>'showItems 目录条目 '+(i+1)).join('\n'))
  w.commit()
  const tool_calls=Array.from({length:33},(_,i)=>({id:'read-'+i,type:'function',
    function:{name:'read_source',arguments:JSON.stringify({repo:'app',path:'src/index.js',start:i+1,limit:1})}}))
  let fail=true
  peer.plan=(messages:Payload[])=>messages.length===2?{tool_calls}:fail?{status:401}:{content:'继续生成'}
  peer.write='showItems 查看商品名称 F1:33'
  const before=await w.parse(lib,'failed')
  assert.equal(before.checkpoint.turns,1)
  const failed=peer.requests.at(-1)!.body
  assert.deepEqual(failed.messages.filter((m:Payload)=>m.role==='assistant').map((m:Payload)=>m.tool_calls.length),[32,1])
  await w.restart()
  fail=false
  const after=await retry(before)
  assert.equal(after.restored,1)
  assert.equal(names().filter(n=>n==='plan').length,1)
  assert.deepEqual(peer.requests[0].body,failed)
  assert.equal(after.buildIds.length,1)
})

test('用户取消后沿用原请求上限，每次确认只对新增请求计数',async t=>{
  const {w,peer,lib,retry,names}=await setup(t,{maxCalls:3})
  peer.pause='write'
  const {id}=await w.run(lib,await w.check(lib))
  await peer.until('write')
  await w.api('jobs/'+id+'/cancel',{})
  const cancelled=await w.wait(id,'cancelled')
  assert.equal(cancelled.checkpoint.turns,2)
  peer.pause=null
  const limited=await retry(cancelled,'failed')
  assert.match(limited.error,/上限/)
  assert.equal(limited.restored,2)
  assert.equal(limited.calls,3)
  assert.deepEqual(names(),['part-1-scan','review-1-bridge-1','map-0-1'])
  const done=await retry(limited)
  assert.equal(done.restored,5)
  assert.equal(done.calls,1)
  assert.equal(done.input.settings.maxCalls,3)
  assert.deepEqual(names(),['ownership-0-initial-1'])
})

test('v9 兼容性 · 整轮转换被拒绝时回到该轮之前，多次中断也不复用已判无效的结果',async t=>{
  useV9Author(t)
  const {w,peer,lib,retry,names,failAt}=await setup(t,{rounds:0})
  peer.write=['showItems 查看名称 F1:1',...Array(31).fill('# 标题'),'showItems 查看详情 F1:1'].join('\n')
  peer.map='无法转换'
  failAt('map-0-2')
  const first=await w.parse(lib,'failed')
  assert.equal(first.checkpoint.name,'map-0-1')
  peer.intercept=null
  const rejected=await retry(first,'failed')
  assert.deepEqual(names(),['map-0-2','bind-0-1'])
  assert.equal(rejected.rejectedMapping,true)
  assert.equal(rejected.checkpoint.name,'part-3')
  await w.restart()
  peer.map=(prompt:string)=>firstNumber(prompt)+'|K|目录/商品展示|查看名称|showItems'
  failAt('map-0-2')
  const again=await retry(rejected,'failed')
  assert.deepEqual(names(),['map-0-1','map-0-2'])
  peer.intercept=null
  peer.map=(prompt:string)=>firstNumber(prompt)+'|K|目录/详情|查看详情|showItems'
  const done=await retry(again)
  assert.deepEqual(names(),['map-0-2','ownership-0-initial-1'])
  assert.equal(done.restored,first.checkpoint.turns)
})

test('v9 兼容性 · 缺少可见引证时不自动扣费，明确从头重试后重新读码',async t=>{
  useV9Author(t)
  const {w,peer,lib,retry}=await setup(t)
  peer.skipRead=true
  const bad=await w.parse(lib,'failed')
  assert.equal(bad.rejectedMapping,true)
  assert.equal(bad.checkpoint,undefined)
  peer.requests.length=0
  await w.api('jobs/'+bad.id+'/retry',{},409)
  assert.equal(peer.requests.length,0)
  peer.skipRead=false
  assert.equal((await retry(bad,'done',{resume:false})).calls,8)
})

test('H 兼容性 · 终稿已损坏时停止对比，不重新读码或扣除早期转换请求',async t=>{
  useHAuthor(t)
  const {w,peer,lib,dir}=await setup(t,{rounds:1})
  peer.revise=true
  const original=await w.parse(lib)
  peer.requests.length=0
  writeFileSync(join(dir,'builds',original.buildIds[0],'knowledge.json'),'{}')
  const history=await w.wait((await w.api('jobs/'+original.id+'/history',{})).id,'failed')
  assert.equal(history.calls,0)
  assert.equal(peer.requests.length,0)
})

test('旧策略任务仍逐版转换，重启后续跑跳过已经完成的早期版本',async t=>{
  const {w,peer,lib,retry,names,failAt}=await setup(t,{rounds:1})
  peer.revise=true
  failAt('plan')
  const empty=await w.parse(lib,'failed')
  await w.restart(()=>{
    const path=join(w.storage,'workspace.json')
    const state=JSON.parse(readFileSync(path,'utf8'))
    state.jobs[0].input.promptVersion=legacyPromptVersion
    writeFileSync(path,JSON.stringify(state))
  })
  failAt('map-1-1')
  const old=await retry(empty,'failed')
  assert.deepEqual([old.conversion.document,old.conversion.documents],[2,2])
  assert.deepEqual(old.conversion.batches,{extract:{completed:0,total:1}})
  assert.deepEqual(names().slice(-3),['map-0-1','ownership-0-initial-1','map-1-1'])
  await w.restart()
  peer.intercept=null
  const done=await retry(old)
  assert.deepEqual(names(),['map-1-1','ownership-1-initial-1'])
  assert.equal(done.buildIds.length,2)
  await w.api('jobs/'+done.id+'/history',{},409)
})

test('H 兼容性 · 完成所有转换后服务中断，复原多轮草稿不发模型请求也不自动发布',async t=>{
  useHAuthor(t)
  const {w,peer,lib,retry}=await setup(t,{rounds:3})
  peer.revise=true
  const original=await w.parse(lib)
  assert.equal(original.buildIds.length,1)
  const before=await w.wait((await w.api('jobs/'+original.id+'/history',{})).id)
  assert.equal(before.buildIds.length,2)
  await w.restart(()=>{
    // The worker wrote all its files. Simulate a stop before the catalog commit.
    const path=join(w.storage,'workspace.json')
    const state=JSON.parse(readFileSync(path,'utf8'))
    state.libraries[0].versions=[]
    const job=state.jobs[0]
    job.status='running'
    delete job.buildIds
    delete job.reviews
    writeFileSync(path,JSON.stringify(state))
  })
  peer.intercept=()=>assert.fail('所有模型请求均已完成')
  const after=await retry(before)
  assert.equal(after.calls,0)
  assert.equal(after.tokens,0)
  assert.equal(after.restored,before.calls+before.restored)
  assert.deepEqual(after.reviews,before.reviews)
  assert.deepEqual(after.buildIds,before.buildIds)
  assert.equal((await w.current(lib)).current,null)
})

test('损坏的断点不自动重发，允许显式从头重试，模型或凭据变化不能沿用旧结果',async t=>{
  const {w,peer,lib,model,retry,failAt,records}=await setup(t)
  failAt('review-1-bridge-1')
  const first=await w.parse(lib,'failed')
  const path=join(records(first),'2.json')
  const modified=JSON.parse(readFileSync(path,'utf8'))
  modified.entry.message.content='污染了原稿'
  writeFileSync(path,JSON.stringify(modified))
  peer.intercept=null
  const failed=await retry(first,'failed')
  assert.match(failed.error,/断点/)
  assert.equal(peer.requests.length,0)
  assert.equal(failed.calls,0)
  assert.equal((await w.current(lib)).versions.length,0)
  const fresh=await retry(failed,'done',{resume:false})
  assert.equal(fresh.calls,6)
  assert.equal(fresh.resumeAt,undefined)
  assert.ok(existsSync(join(records(fresh),'1.json')))
  const changed=await w.api('models',{...model,apiKey:'replaced-key'})
  await w.api('models/'+model.id+'/test',{revision:changed.revision})
  await w.api('jobs/'+first.id+'/retry',{},409)
})
