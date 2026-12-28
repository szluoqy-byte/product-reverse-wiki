import {test} from 'node:test'
import assert from 'node:assert/strict'
import {author,nonemptyLines,type Generation,type Reading} from '../src/production/author.ts'
import {coverageHints} from '../src/production/discovery.ts'
import {parseLocation} from '../src/production/reading.ts'
import {engineVersion} from '../src/production/index.ts'
import {projectionRelease} from '../src/production/projection.ts'

const reading:Reading={mode:'tools',snapshot:'S-x',context:'catalog',visible(ref){
  const span=parseLocation(ref)
  return !!span&&['F1','F2','F3'].includes(span.key)&&span.last<=10
}}
const plan=[
  '1|作者与保存|前后端校验|F1:3-6 F2:5-7',
  '2|读者查看|回查|F2:8-10',
  '3|转告|接收|F3'
].join('\n')

test('同一文件的另一段、同号的另一个文件和不可见引文均不算触及，跨端缺口分别保留',()=>{
  const lines=['# 概览','保存 F1:6-8','读取 F2:2-4','入口 F3:1-12','结果不明']
  const hints=coverageHints(reading,plan,lines)
  assert.match(hints,/4 F3:1-12，5 无定位/)
  assert.match(hints,/2\(F2\) 3\(F3\)/)
  assert.match(hints,/1\(F2\)/)
  assert.equal(coverageHints(reading,plan,['跨文件 F1:3 F2:7-8','文件提示 F3:1']),'')
  assert.match(coverageHints(reading,plan,['读 F1:7 F3:5']),/1\(F1 F2\) 2\(F2\)/)
})

test('跨批提示只列较早的未触及计划，正文不自动获得计划里的引文和答案',async()=>{
  const tasks:Generation[]=[]
  const responses=[plan,'作者编辑 F1:3-5','读者查看 F2:8','通知接收 F3:1',
    '+ 确认提交 F2:5','OK']
  const doc=await author(reading,async request=>{
    tasks.push(request)
    return responses.shift()!
  },3)
  assert.equal(engineVersion,'general-author.v2/'+projectionRelease)
  assert.deepEqual(tasks.map(t=>t.target),[3000,3800,3800,3800,3200,3200])
  assert.deepEqual(tasks.map(t=>t.name),['plan','part-1','part-2','part-3','review','review-2'])
  for(const g of tasks){
    assert.match(g.prompt,/read_source/)
    assert.doesNotMatch(g.prompt,/mall|Q[1-8][BD]\d+|Token预算|评分标准|预期答案/)
  }
  assert.match(tasks[2].prompt,/本批索引行 2/)
  assert.match(tasks[2].prompt,/1\(F2\)/)
  assert.doesNotMatch(tasks[2].prompt,/3\(F3\)/)
  assert.match(tasks[3].prompt,/本批索引行 3/)
  assert.match(tasks[4].prompt,/1\(F2\)/)
  assert.doesNotMatch(tasks[5].prompt,/1\(F2\)/)
  assert.deepEqual(doc.revisions.map(r=>r.edits),[0,1,0])
  assert.deepEqual(doc.revisions[0].lines,['作者编辑 F1:3-5','读者查看 F2:8','通知接收 F3:1'])
  assert.doesNotMatch(doc.revisions.at(-1)!.lines.join('\n'),/校验|F2:5-7/)
})

test('任意语言和无结构计划均可继续，固定快照与批次目标保持不变',async()=>{
  const context='--- F1 interface/page.ts ---\n1|send(value)\n--- F2 service/main.rb ---\n1|receive value'
  const requests:Generation[]=[]
  const responses=['路径说明\n\n只有定位 F2:1','发起 F1:1','接收 F2:1','交接 F1:1 F2:1','OK']
  const result=await author({...reading,mode:'inline',context},async g=>{
    requests.push(g)
    return responses.shift()!
  },1)
  assert.equal(nonemptyLines(result.plan).length,2)
  assert.deepEqual(requests.map(x=>x.target),[3000,3800,3800,3800,3200])
  for(const {prompt} of requests){
    assert.equal(prompt.split(context).length,2)
    assert.doesNotMatch(prompt,/read_source|list_files/)
  }
  assert.equal(result.revisions.at(-1)!.lines.length,3)
  assert.equal(result.revisions.at(-1)!.edits,0)
})
