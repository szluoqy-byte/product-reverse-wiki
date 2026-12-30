import assert from 'node:assert/strict'
import {test} from 'node:test'
import {author,type Reading} from '../src/production/author.ts'
import {authorEvidence,checkedReview} from '../src/production/grounding.ts'
import {closeGaps} from '../src/production/focus.ts'
import type {Chapter,Mode} from '../src/production/inquiry.ts'
import {survey} from '../service/survey.ts'
import {snapshot} from './inventory-fixture.ts'

function inventory(){
  const {project,files,accept,visible}=snapshot({
    a:{'ui.vue':'tap()\nrender()\npassword = "sensitive-value"\nretry()'},
    b:{'main.unusual':'respond("ticketReady")\nshow("完成清单")\nfetchScreen()','tests/support.py':'neverShowMe()'}
  })
  // The host observes lines when a tool or a handoff is accepted.
  const queue=survey(project,files,page=>{
    accept(page)
    for(const [n]of page.lines)queue.observe(page.key,n)
  },'focused')
  const reading:Reading={context:'',mode:'tools',snapshot:'source',visible,exploration:queue}
  const [dossier]=queue.start('')
  const chapter:Chapter={dossier,facts:[],questions:[],notes:[]}
  return {queue,chapter,reading}
}

test('只有完整展示的笔记证据可以随作者编号转交，未决、隐藏及越界片段都不授权',()=>{
  const {queue,chapter,reading}=inventory()
  chapter.dossier.contains=k=>k==='F1'
  chapter.notes.push({facts:['# 入口','操作 F1:1','结果 F2:1-2','不完整 F1:1 F2:4','未到达 F2:999'],questions:['F2:3 再读取']})
  const a=authorEvidence(queue.sources!,chapter)
  assert.match(a.source.text,/ticketReady/)
  assert.doesNotMatch(a.source.text,/fetchScreen|neverShowMe/)
  assert.equal(reading.visible('F2:1'),false)
  a.source.delivered()
  assert.equal(reading.visible('F2:1-2'),true)
  assert.equal(reading.visible('F2:3'),false)
  assert.equal(a.expand('完成【证1、证2】【证2】'),'完成 F1:1 F2:1-2')
  assert.equal(a.expand('结果 F2:1-2【证2】'),'结果 F2:1-2')
  assert.equal(a.expand('假引用 F1:1【证3】\n多写 F1:1【证1-3】').trim(),'')
  assert.deepEqual(a.stats(),{offered:2,resolved:2,invalid:2,missing:2})
})

test('相同调查与合稿，只有定向版本能单独发起有对端线索的核对，拒绝借用另一项引用',async()=>{
  async function run(mode:Mode){
    const {queue,reading}=inventory()
    queue.mode=mode
    const writes:string[]=[]
    const doc=await author(reading,async(request,support)=>{
      if(request.phase==='plan')return '查阅主体'
      if(request.phase==='review')return '+ 捏造 F9:1\n+ ? 疑点 F1:1\n-1'
      const {name,prompt}=request
      writes.push(prompt)
      if(name.endsWith('actions'))return '从入口发起 F1:1'
      if(name.endsWith('state'))return '查看入口 F1:2'
      if(name.endsWith('flows'))return '? F1:1 跟进 `ticketReady`'
      if(name.endsWith('edit'))return '# 操作\n用户打开 ticketReady【证1】\n# 其他\n查看入口【证2】'
      assert.equal(name,'part-5-focus')
      assert.equal(support!.work!.packetOnly,true)
      assert.match(prompt,/respond\("ticketReady"\)/)
      assert.doesNotMatch(prompt,/sensitive-value|neverShowMe/)
      return '=1 用户打开 ticketReady 后收到回应 F1:1 F2:1\n+1 不相关 F2:1\n+1 用户再次访问 ticketReady F1:1 F2:1\n=2 其他项 F1:2'
    },1)
    return {writes,doc}
  }
  const earlier=await run('grounded'),later=await run('focused')
  assert.deepEqual(earlier.writes,later.writes.slice(0,4))
  assert.deepEqual(earlier.doc.revisions[1].lines,['# 操作','用户打开 ticketReady F1:1','# 其他','查看入口 F1:2'])
  assert.deepEqual(later.doc.revisions[1].lines,['# 操作','用户打开 ticketReady 后收到回应 F1:1 F2:1',
    '用户再次访问 ticketReady F1:1 F2:1','# 其他','查看入口 F1:2'])
  const stats=later.doc.exploration!.investigation!
  assert.equal(stats.grounding!.rejectedReviews,3)
  assert.deepEqual(stats.focus,{examined:2,flagged:1,linked:1,packets:1,skipped:0,added:1,revised:1,rejected:2})
})

test('不跨空白、隐藏行和已结束的批次补证，无法定位的词不启动额外核对',async()=>{
  const {queue,chapter,reading}=inventory()
  chapter.facts=['无依据的猜测 `neverShowMe` F1:1','无处查找 `noSuchWord` F1:2','备注 F1:4']
  const sources=queue.sources!
  const run=async()=>closeGaps([chapter],sources,async()=>{throw Error('unexpected followup')},reading.visible)
  assert.equal((await run()).packets,0)
  assert.equal(sources.lookup('F1',3),undefined)
  assert.equal(sources.lookup('F1',5),undefined)
  assert.throws(()=>sources.deliver([{key:'F1',n:2,text:'altered'}]),/快照/)
  queue.begin()
  sources.deliver([sources.lookup('F1',2)!,sources.lookup('F1',4)!]).delivered()
  assert.equal(queue.presented('F1:2-4'),false)
  queue.begin()
  assert.equal(queue.presented('F1:2'),false)
})

test('原陈述可补对端引文，禁止重复替换、其他批次的证据和未附证据的新分支',async()=>{
  const {queue,chapter,reading}=inventory()
  chapter.facts=['打开 ticketReady F1:1']
  const run=(s:string)=>closeGaps([chapter],queue.sources!,async(_,packet)=>{
    queue.begin()
    packet.delivered()
    return s
  },r=>reading.visible(r)&&queue.presented(r))
  assert.equal((await run('=1 错改 F1:1 F2:1\n=1 重复改 F1:1\n+1 旧位置 F1:1\n+1 另一个目标 F2:1')).rejected,4)
  assert.equal((await run('=1 打开 ticketReady F1:1 F2:1')).revised,1)
  assert.deepEqual(chapter.facts,['打开 ticketReady F1:1 F2:1'])
  assert.equal((await run('OK')).flagged,0)
})

test('最终复查只放行有证据且对应原行的修改，不能借另一行换掉主题',()=>{
  const section=['# 标题','原始条件 F1:3','另一功能 F2:1']
  const a=checkedReview(section,'=2 变成了另一项 F2:1\n+ 观察结果 F1:2\n+ 虚构 F3:2\n-3',r=>r==='F1:2')
  assert.deepEqual(a.revision.lines,[...section,'观察结果 F1:2'])
  assert.equal(a.rejected,3)
  assert.equal(checkedReview(section,'=2 清楚的条件 F1:2-4',r=>r==='F1:2-4').revision.edits,1)
})
