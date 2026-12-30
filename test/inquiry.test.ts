import assert from 'node:assert/strict'
import {test} from 'node:test'
import {author,type Generate,type Reading} from '../src/production/author.ts'
import {parseFindings,type Chapter,type Mode} from '../src/production/inquiry.ts'
import {reconcile} from '../src/production/workspace.ts'
import {survey} from '../service/survey.ts'
import {snapshot} from './inventory-fixture.ts'

test('调查覆盖计划外的小仓、无框架语法与长文件，分片跨行可复现，工具不得借截断绕过过滤',()=>{
  const lines=Array.from({length:3100},(_,i)=>'entry '+i+' '+'x'.repeat(58))
  lines[57]='password = "withheld-value"'
  lines[63]='x'.repeat(1201)
  const {project,files,accept,visible}=snapshot({
    left:{'a.custom':lines.join('\r\n'),'tests/a.py':'private example','docs/start.ts':'do not publish'},
    small:{'rare.scala':'新对象的独立操作'},
    other:Object.fromEntries(Array.from({length:48},(_,i)=>['sub/'+i+'.unusual','word'+i]))
  })
  const queue=survey(project,files,accept,'views')
  assert.equal(queue.active,false)
  const packets=queue.start('没有文件引用的待查方向')
  assert.ok(queue.active)
  const main=files.find(f=>f.path==='a.custom')!.key
  assert.ok(packets.length>3)
  assert.ok(packets.every(p=>p.source.text.length<=74000&&p.keys.length<=20))
  assert.deepEqual(queue.start('其他计划').map(p=>p.source.text),packets.map(p=>p.source.text))
  assert.deepEqual(new Set(packets.flatMap(p=>p.keys)),new Set(files.filter(f=>!f.path.match(/^(tests|docs)\//)).map(f=>f.key)))
  assert.ok(!visible(main+':1'))
  for(const p of packets){
    queue.begin()
    p.source.delivered()
    assert.doesNotMatch(p.source.text,/withheld-value|private example|do not publish/)
    assert.equal(queue.presented(main+':3100'),p.contains(main,3100))
  }
  for(let i=1;i<=lines.length;i++){
    const expected=i!==58&&i!==64
    assert.equal(visible(main+':'+i),expected)
    assert.equal(queue.permitted(main,i),expected)
  }
  assert.equal(visible(main+':57-59'),false)
  queue.begin()
  assert.equal(queue.presented(main+':2'),false)
  queue.observe(main,2)
  assert.equal(queue.presented(main+':2'),true)
  assert.equal(queue.presented(main+':1-2'),false)
})

test('没有可交付源码时明确失败，隐藏行、问题与无出处结论不得混入正文',()=>{
  const {project,files,accept}=snapshot({x:{'test/a.txt':'guess','src/a.java':'password = "not-shared"'}})
  assert.throws(()=>survey(project,files,accept,'workspace').start(''),/没有可供调查/)
  const got=parseFindings('# 区域\n- ? 另一个入口 F9:33\n？另一个入口 F9:33\n已确认 F1:4\n可能 F1:4 F2:7\n无来源\nOK',r=>r==='F1:4')
  assert.deepEqual(got.questions,['另一个入口 F9:33'])
  assert.deepEqual(got.facts,['# 区域','已确认 F1:4'])
  assert.equal(got.counts.unsupported,2)
})

async function production(mode:Mode){
  const {project,files,accept,visible}=snapshot({client:{'screen.vue':'<button>提交</button>'},api:{'save.java':'commit(cart)'}})
  const queue=survey(project,files,accept,mode)
  const reading:Reading={snapshot:'example',mode:'tools',context:'files',guide:()=>'',exploration:queue,visible}
  const inputs:{name:string;prompt:string;inline:boolean}[]=[]
  const generate:Generate=async(r,support)=>{
    if(r.phase==='plan')return '1|查看信息|F1'
    if(r.phase==='review')return 'OK'
    inputs.push({name:r.name,prompt:r.prompt,inline:!!support?.work?.packetOnly})
    if(inputs.length===1)return '仅属首稿的描述 F1:1\n? 待证说法 F99:1'
    if(inputs.length===2)return '另一视角 F2:1'
    if(inputs.length===3)return '不可信的引用 F99:1'
    if(inputs.length===4)return '# 提交\n用户提交后保存 F1:1 F2:1'
    return 'OK'
  }
  const doc=await author(reading,generate,1)
  return {doc,inputs}
}

test('同样的三次调查和合稿，开放组接续前稿，多视角组互不可见，工作区组完整复用复查前的请求',async()=>{
  const open=await production('open'),views=await production('views'),workspace=await production('workspace')
  assert.equal(open.inputs.length,4)
  assert.equal(views.inputs.length,4)
  assert.equal(workspace.inputs.length,5)
  assert.match(open.inputs[1].prompt,/仅属首稿/)
  assert.doesNotMatch(views.inputs[1].prompt,/仅属首稿|待证说法/)
  assert.doesNotMatch(views.inputs[2].prompt,/另一视角/)
  assert.match(views.inputs[3].prompt,/仅属首稿/)
  assert.doesNotMatch(views.inputs[3].prompt,/不可信的引用/)
  assert.deepEqual(views.inputs,workspace.inputs.slice(0,4))
  assert.deepEqual(views.inputs.map(r=>r.inline),[false,false,false,true])
  assert.equal(views.doc.exploration!.investigation!.passes[2].unsupported,1)
  assert.deepEqual(workspace.doc.revisions.at(-1)!.lines,['# 提交','用户提交后保存 F1:1 F2:1'])
  assert.equal(workspace.doc.exploration!.pending,1)
})

test('只准引用本轮或实际移交的证据，其他会话读过的定位、未核实问题不等于引用许可',async()=>{
  const {project,files,accept,visible}=snapshot({client:{'a.sys':'a'.repeat(900).concat('\n').repeat(70)},
    api:{'b.sys':'b'.repeat(900).concat('\n').repeat(70)}})
  const queue=survey(project,files,accept,'views')
  const reading:Reading={snapshot:'example',mode:'tools',context:'files',exploration:queue,visible}
  const doc=await author(reading,async task=>{
    if(task.phase==='plan')return '目标'
    if(task.name==='part-1-actions'){
      const page={key:'F2',total:70,lines:[[1,'abc'],[2,'def']] as [number,string][]}
      accept(page)
      for(const [n]of page.lines)queue.observe(page.key,n)
      return '确认过的对端 F2:1\n? 去向 F2:2'
    }
    if(task.name==='part-2-state')return '独立会话猜测 F2:1'
    if(task.name==='part-4-edit')return '入口与对端 F1:1 F2:1\n问题被误采纳 F2:2'
    return 'OK'
  },0)
  assert.deepEqual(doc.revisions[0].lines,['入口与对端 F1:1 F2:1'])
  assert.deepEqual(doc.exploration!.batches.map(b=>b.unsupported),[0,1,0,1,0,0,0,0])
})

function chapter(first:number,last:number):Chapter{
  return {facts:['# 内容','已有 F1:'+first],questions:[],notes:[],
    dossier:{keys:['F1'],context:'',cues:[],related:[],source:{text:'',delivered(){}},
      contains:(k,n)=>k==='F1'&&first<=n&&n<=last}}
}

test('查漏能发现模型没有自报的证据缺口，沿新增证据跨分片跟进，重复回答及时停下',async()=>{
  const chapters=[chapter(1,30),chapter(31,60)]
  chapters[0].notes.push({facts:['候选限制 F1:15'],questions:[]})
  let calls=0
  const targets:number[]=[]
  const ledger=await reconcile(chapters,async task=>{
    if(++calls<=2)return {facts:[],questions:[]}
    if(calls===3){
      assert.match(task.previous!.join('\n'),/候选限制/)
      return {facts:['实际限制 F1:15'],questions:['另一端 F1:44']}
    }
    assert.equal(task.chapter,chapters[1])
    assert.match(task.previous!.join('\n'),/另一端 F1:44/)
    return {facts:['已有 F1:31'],questions:['同义重复 F1:45','无进展换位置 F1:58']}
  },targets,()=>true)
  assert.deepEqual(ledger.waves.map(w=>[w.tasks,w.added,w.omissions]),[[2,0,1],[1,1,0],[1,0,0]])
  assert.equal(targets.length,4)
  assert.equal(ledger.investigated,2)
  assert.equal(ledger.repeated,1)
  assert.ok(ledger.unresolved.includes('另一端 F1:44'))
  assert.deepEqual(chapters[0].facts,['# 内容','已有 F1:1','实际限制 F1:15'])
})

test('工作区修订只作用于所见版本的行号，拒绝无关替换及无效位置，等价改写不能持续触发新调查',async()=>{
  const c=chapter(1,30)
  const ledger=await reconcile([c],async({name})=>name==='audit'?{
    facts:['=1 改标题 F1:1','=2 其他入口 F1:24','=2 原入口 F1:1-2','=2 第二次改写 F1:1','+ 新的功能 F1:20','=3 覆写新增 F1:20'],
    questions:['查状态 F1:17','同一区域 F1:18','伪造 F1:50','隐藏 F1:5']
  }:{facts:['=2 原入口 F1:1-2'],questions:['另一种说法 F1:29']},[],r=>r!=='F1:5')
  assert.deepEqual(c.facts,['# 内容','原入口 F1:1-2','新的功能 F1:20'])
  assert.equal(ledger.rejected,4)
  assert.equal(ledger.investigated,1)
  assert.equal(ledger.waves.length,2)
  assert.equal(ledger.unresolved.length,5)
})
