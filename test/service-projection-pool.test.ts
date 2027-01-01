import assert from 'node:assert/strict'
import {test} from 'node:test'
import {setTimeout as delay} from 'node:timers/promises'
import {projectionPool} from '../service/projection-pool.ts'
import {conversionProgress} from '../service/conversion-progress.ts'
import type {Generation} from '../src/production/document.ts'
import type {ConversionProgress} from '../shared/domain.ts'

const task=(name:string):Generation=>({name,phase:'map',prompt:name,target:20})
test('交接、子核对与字段共用并发上限，乱序完成时分别计数，保持各组输入顺序',async()=>{
  for(const limit of [1,2,4]){
    let active=0,peak=0,progress:ConversionProgress|undefined
    const began:string[]=[]
    const observe=conversionProgress(true,p=>{progress=p.conversion},()=>false)
    observe({type:'document',document:1,documents:1})
    observe({type:'step',step:'journeys'})
    const fork=projectionPool(limit,async t=>{
      began.push(t.name)
      peak=Math.max(peak,++active)
      await delay(t.name==='h1'?20:3)
      active--
      return t.name
    },observe,{repairLinks:true})
    const results=await fork('journeys',async g=>{
      assert.equal(g.projection?.repairLinks,true)
      const h=await g.batch!(['h1','h2','h3'].map(task))
      const x=await g.fork!('journeys',left=>left(task('verify')),'journeys',right=>right(task('next')))
      return [...h,...x]
    },'fields',async g=>g.batch!(['f1','f2','f3'].map(task)))
    assert.deepEqual(results,[['h1','h2','h3','verify','next'],['f1','f2','f3']])
    assert.equal(peak,limit)
    assert.deepEqual(began.slice(0,2),['h1','f1'])
    assert.deepEqual(progress?.batches,{journeys:{completed:5,total:5},fields:{completed:3,total:3}})
  }
})

test('依照交织断点恢复子核对，后续只发送缺失的字段批次，非法前缀不再请求模型',async()=>{
  for(const bad of [false,true]){
    const history=['h2','h1','verify',bad?'invalid':'f2']
    const calls:string[]=[]
    const fork=projectionPool(3,async t=>{
      if(history.length)assert.equal(history.shift(),t.name)
      else calls.push(t.name)
      return t.name
    },()=>{},undefined,{get replaying(){return !!history.length},get nextName(){return history[0]}})
    const run=fork('journeys',async g=>{
      await g.batch!(['h1','h2'].map(task))
      return g(task('verify'))
    },'fields',g=>g.batch!(['f1','f2','f3'].map(task)))
    if(bad)await assert.rejects(run,/断点/)
    else assert.deepEqual(await run,['verify',['f1','f2','f3']])
    assert.deepEqual(calls,bad?[]:['f1','f3'])
  }
})

test('分支失败不再领取工作，等待其他在途响应写入再返回错误',async()=>{
  const started:string[]=[],finished:string[]=[]
  const fork=projectionPool(2,async t=>{
    started.push(t.name)
    if(t.name==='h1')throw Error('故障')
    await delay(25)
    finished.push(t.name)
    return t.name
  },()=>{},undefined)
  await assert.rejects(fork('journeys',g=>g.batch!(['h1','h2'].map(task)),
    'fields',g=>g.batch!(['f1','f2'].map(task))),/故障/)
  assert.deepEqual(started,['h1','f1'])
  assert.deepEqual(finished,['f1'])
})
