import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import type {ServerResponse} from 'node:http'
import type {Payload} from '../shared/knowledge.ts'
import {investigationVersions} from '../service/agent.ts'
import {provider} from './model-fixture.ts'
import {workspace} from './workspace-fixture.ts'

test('新任务默认使用 K，独立读码和补查按完成顺序保存、按来源顺序归并。中断后只重发缺失的批次',async t=>{
  const w=await workspace(t),peer=await provider(t)
  const m=await w.api('models',{model:'fixture',endpoint:peer.endpoint,parallel:2})
  await w.api('models/'+m.id+'/test',{revision:m.revision})
  const pad=('x'.repeat(780)+'\n').repeat(55)
  w.write('src/index.js','export function showItems(items) { return items.map(item => item.name) }\n'+pad)
  w.write('src/view.py','def showItems(): return "商品名称"\n'+pad)
  w.commit()
  const lib=await w.create({sources:[{...w.source,include:['src/index.js','src/view.py']}],settings:{mode:'agent',rounds:1,parallel:2}})
  peer.requests.length=0
  let fail='part-1-scan'
  const calls=()=>peer.requests.map(r=>JSON.parse(r.body.messages[1].content).name)
  const request=()=>peer.requests.at(-1)!.body
  peer.intercept=(phase:string,res:ServerResponse)=>{
    if(phase!=='write'&&phase!=='review')return
    const {name,input}=JSON.parse(request().messages[1].content)
    assert.ok(!request().tools?.length)
    if(name===fail){
      setTimeout(()=>{res.writeHead(401);res.end()},70)
      return true
    }
    const content=phase==='review'?'OK':input.includes('export function showItems')?
      'showItems 查看商品名称 F1:1\n? F1:1 `showItems` 另一端的标题':
      '目录显示商品名称 F2:1\n? F2:1 `showItems` 名称来源'
    res.writeHead(200,{'content-type':'application/json'})
    res.end(JSON.stringify({choices:[{message:{role:'assistant',content}}],usage:{total_tokens:13}}))
    return true
  }
  const retry=async(job:Payload,status='failed')=>{
    peer.requests.length=0
    return w.wait((await w.api('jobs/'+job.id+'/retry',{})).id,status)
  }
  const first=await w.parse(lib,'failed')
  assert.equal(first.input.promptVersion,investigationVersions.bridge)
  assert.equal(first.checkpoint.name,'part-2-scan')
  assert.equal(first.checkpoint.turns,3)
  const firstRequest=peer.requests.find(r=>r.phase==='write'&&JSON.parse(r.body.messages[1].content).name===fail)!.body
  await w.restart()
  fail='review-1-bridge-1'
  const second=await retry(first)
  assert.deepEqual(firstRequest,peer.requests[0].body)
  assert.equal(second.restored,3)
  assert.equal(second.checkpoint.name,'review-1-bridge-2')
  assert.equal(second.checkpoint.turns,5)
  assert.deepEqual(calls().sort(),['part-1-scan','review-1-bridge-1','review-1-bridge-2'])
  w.write('src/index.js','totallyDifferent()')
  w.commit()
  await w.restart()
  fail=''
  const done=await retry(second,'done')
  assert.equal(done.input.promptVersion,investigationVersions.bridge)
  assert.equal(done.restored,5)
  assert.equal(done.authorEnd.turns,6)
  assert.deepEqual(calls().filter(n=>n.startsWith('review')||n.startsWith('part')),['review-1-bridge-1'])
  assert.ok(!JSON.stringify(peer.requests).includes('totallyDifferent'))
  const doc=JSON.parse(readFileSync(join(w.storage,'libraries',lib.id,'jobs',done.id,'document.json'),'utf8'))
  assert.equal(doc.exploration.investigation.mode,'bridge')
  assert.deepEqual(doc.revisions[0].lines,['showItems 查看商品名称 F1:1','目录显示商品名称 F2:1'])
  assert.deepEqual(doc.revisions[1].lines,doc.revisions[0].lines)
  assert.deepEqual(done.writing.lines,[1,1])
  assert.equal(done.buildIds.length,1)
})

test('K 只转换补查后的终稿。重启后按需生成初稿对比，不重发读码或补查请求',async t=>{
  const w=await workspace(t),peer=await provider(t)
  const model=await w.api('models',{model:'fixture',endpoint:peer.endpoint})
  await w.api('models/'+model.id+'/test',{revision:model.revision})
  const lib=await w.create({sources:[w.source],settings:{mode:'agent',rounds:2}})
  peer.requests.length=0
  const names=()=>peer.requests.map(r=>JSON.parse(r.body.messages[1].content).name)
  peer.intercept=(phase:string,res:ServerResponse)=>{
    if(phase!=='review')return
    const request=peer.requests.at(-1)!.body
    assert.equal(request.tools,undefined)
    assert.match(request.messages[1].content,/showItems/)
    res.end(JSON.stringify({choices:[{message:{role:'assistant',content:'名称来自每条商品的 name 字段 F1:1'}}],usage:{total_tokens:13}}))
    return true
  }
  peer.map=(prompt:string)=>{
    const rows=prompt.split('本批原稿，行号带 * 的标题或空缺不得引用').at(-1)!
    return [...rows.matchAll(/^(\d+)\|(showItems 查看商品名称|名称来自每条商品)/gm)]
      .map(([,n,text])=>n+(text.startsWith('showItems')?'|K|商品目录|查看商品名称|showItems':'|K|商品字段|名称来源|name')).join('\n')
  }
  const task=await w.parse(lib)
  assert.equal(task.input.promptVersion,investigationVersions.bridge)
  assert.deepEqual(names(),['plan','plan','part-1-scan','review-1-bridge-1','map-1-1','ownership-1-initial-1'])
  assert.deepEqual(task.reviewEdits,[1])
  assert.equal(task.buildIds.length,1)
  const map=peer.requests.find(r=>r.phase==='map')!.body.messages[1].content
  assert.match(map,/名称来自每条商品/)
  assert.doesNotMatch(map,/待核对交接|export function/)
  await w.restart()
  peer.requests.length=0
  const history=await w.wait((await w.api('jobs/'+task.id+'/history',{})).id)
  assert.equal(history.input.promptVersion,task.input.promptVersion)
  assert.equal(history.restored,task.authorEnd.turns)
  assert.deepEqual(names(),['map-0-1','ownership-0-initial-1'])
  assert.equal(history.buildIds.length,2)
  assert.equal(history.buildIds.at(-1),task.buildIds[0])
  assert.equal((await w.current(lib)).current,null)
})
