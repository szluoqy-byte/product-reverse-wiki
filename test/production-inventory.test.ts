import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {test} from 'node:test'
import type {Project} from '../shared/knowledge.ts'
import {noteIndex} from '../src/notes.ts'
import {author} from '../src/production/author.ts'
import {inlineReading,parseLocation} from '../src/production/reading.ts'
import {allocateTargets,discoverTargets,plannedFiles,coverageIndex} from '../service/source-inventory.ts'
import {coverageReading} from '../service/coverage-reading.ts'
import type {Page,Seen} from '../service/review-evidence.ts'

function snapshot(repos:Record<string,Record<string,string>>){
  const sources:Project['sources']={}
  for(const [repo,contents] of Object.entries(repos)){
    const files=new Map(Object.entries(contents))
    sources[repo]={
      meta:{commit:'1'.repeat(40),repository:repo,adapter:'source',include:[...files.keys()],github:false},
      files,blobs:new Map([...files].map(([path,text])=>[path,createHash('sha1').update(text).digest('hex')])),
      coverage:{tracked:files.size,selected:files.size,unmatched:[]}}
  }
  const project:Project={sources,snapshot:{product:'Example',profile:'general',kind:'git',snapshot_id:'S-files',
    release_verified:false,configuration:'unknown',runtime_observed:false,
    repos:Object.fromEntries(Object.entries(sources).map(([key,v])=>[key,v.meta]))}}
  const files=noteIndex(project).files,seen:Seen=new Map(),pages:Page[]=[]
  const visible=(ref:string)=>{
    const loc=parseLocation(ref)
    if(!loc)return false
    const content=seen.get(loc.key)
    if(!content||loc.last-loc.first>=content.size)return false
    for(let n=loc.first;n<=loc.last;n++)if(!content.has(n))return false
    return true
  }
  const inventory=coverageReading(project,files,seen,visible,p=>{
    pages.push(p)
    seen.set(p.key,new Map([...seen.get(p.key)??[],...p.lines]))
  })
  return {project,files,seen,pages,visible,inventory}
}

test('目录以外的源码信号跨仓取样，未识别后缀也能定位，样例和依赖不参与',()=>{
  const {project,files}=snapshot({
    first:{'src/a.view':'<button onClick={save}>Save</button>','src/b.data':'max_length = 12',
      'src/c.jsx':'if (failed) toast("Invalid selection")','demo.test.py':'@app.post("/test")',
      'third_party/tool.java':'@GetMapping("/aux")','mocks/fixture.txt':'sendAlert("failed")'},
    second:{'entry.data':'rpc Store (Request) returns (Response)','lib/worker.py':'enqueue(message)',
      'api.java':'@PostMapping("/rows")','batch.rb':'redirect(result)',
      'notes.md':'@router.post("/example")','lib/ignored.txt':'a = 12'}
  })
  const a=discoverTargets(project,files)
  assert.equal(a.matched,7)
  assert.deepEqual(a,discoverTargets(project,files))
  assert.equal(new Set(a.targets.slice(0,2).map(t=>t.file.repo)).size,2)
  assert.deepEqual(new Set(a.targets.map(t=>t.kind)),new Set(['入口','约束','反馈','交接','接口']))
  assert.equal(a.targets.some(t=>/ignored|test|mock|third_party|notes/.test(t.file.path)),false)
})

test('计划文件号闭区间覆盖中间文件，行号、越界、跨仓、逆序引用都不能扩展范围',()=>{
  const {project,files}=snapshot({a:{a:'<button>',b:'<input>',c:'required = true'},b:{a:'<input>',b:'<label>'}})
  const plan='2|编辑|F1–F3\n3|回查|F2:4-5\n1|其他|F4\n缺批次|F5'
  const planned=plannedFiles(files,plan)
  assert.deepEqual([...planned.get('F2')!],[2,3])
  assert.deepEqual([...planned.keys()],['F1','F2','F3','F4'])
  assert.equal(plannedFiles(files,'1|无效|F1-F5 F3-F1 F2-F999 F0 F01').size,0)
  const queue=allocateTargets(files,discoverTargets(project,files).targets,plan)
  assert.equal(queue.find(t=>t.file.key==='F3')?.part,2)
  const extra=queue.find(t=>t.file.key==='F5')!
  assert.equal(extra.planned,false)
  assert.equal(extra.part,1)
  assert.equal(queue.length,5)
})

test('候选位置的四个阶段互斥，不能用同文件其他引用、不可见范围或定位提示凑覆盖',()=>{
  const {files,seen,visible,project}=snapshot({a:{a:'<button>',b:'<button>\nother',c:'<button>',d:'<button>'}})
  for(const key of ['F2','F3','F4'])seen.set(key,new Map([[1,'<button>']]))
  seen.get('F2')!.set(2,'other')
  const all=allocateTargets(files,discoverTargets(project,files).targets,'1|目标|F1-F4')
  const lines=['甲 F1:1','乙 F2:2','乙 F2:1-9','丙 F3:1','丁 F4:1','丁 F4:1']
  const index=coverageIndex(seen,visible,lines,[1,2,3,6])
  const marks=index.entries(all)
  const goals=index.goals(files,'说明\n1|选择|F1-F4\n2|缺省\n3|反馈|F2:1 F2:2 F2:2')
  assert.deepEqual(goals.map(g=>g.row),[2,3,4])
  assert.deepEqual(goals[0].positions.map(p=>p.status),['unread','indexed','unindexed','indexed'])
  assert.deepEqual(goals[1].positions,[])
  assert.deepEqual(goals[2].positions.map(p=>p.status),['uncited','indexed'])
  assert.deepEqual(marks.map(m=>m.status),['unread','uncited','unindexed','indexed'])
  assert.deepEqual(marks.map(m=>m.rows),[[],[],[4],[5,6]])
})

test('正文中的数值遗漏触发复核，不把引用行号当数值，不把候选文字写进知识',async()=>{
  const {project,inventory,visible,pages}=snapshot({a:{'cmd.run':'maximum = 1\nprint("available")'}})
  const reading={...inlineReading(project),mode:'tools' as const,context:'',scoped:true,visible,inventory}
  const document=await author(reading,async(g,s)=>{
    if(g.phase==='plan')return '1|选择|F1'
    if(g.name==='part-1'){
      assert.ok(!visible('F1:1'))
      for(const input of [g.prompt,s!.compact!])assert.match(input,/maximum = 1/)
      return '可选择可用项目 F1:1-2'
    }
    if(g.phase==='write')return '# 其他操作'
    assert.ok(visible('F1:1'))
    for(const input of [g.prompt,s!.compact!])assert.match(input,/复核正文 1 的适用范围和数值限制/)
    return 'OK'
  },1)
  assert.equal(pages.length,2)
  assert.equal(inventory.pick('review',['最多 1 项 F1:1-2']),undefined)
  assert.doesNotMatch(JSON.stringify(document),/maximum|未读|数值限制/)
  assert.equal(inventory.audit(document.revisions[0].lines,[1]).entries[0].status,'indexed')
})

test('长行和疑似凭据阻断连续片段，请求失败不登记位置',async()=>{
  const {project,inventory,visible,pages}=snapshot({a:{'cli.lang':'x'.repeat(900)+'\n<item required>\npassword = "secret-sample"\nother\n'}})
  await assert.rejects(author({...inlineReading(project),mode:'tools',context:'',inventory,visible},async g=>{
    if(g.phase==='plan')return '1|录入|F1'
    assert.match(g.prompt,/<item required>/)
    assert.doesNotMatch(g.prompt,/secret-sample|x{900}/)
    throw Error('请求失败')
  },0),/请求失败/)
  assert.equal(pages.length,0)
  const p=inventory.pick(1,[])!
  p.delivered()
  assert.deepEqual(pages[0].lines,[[2,'<item required>']])
  assert.ok(visible('F1:2')&&!visible('F1:1-2')&&!visible('F1:2-3'))
})

test('大仓按固定预算取样，预取清单上的其他位置不能作为新证据',()=>{
  const items=Object.fromEntries(Array.from({length:160},(_,i)=>['commands/'+i+'.run','<input required>\n'+('a'.repeat(205)+'\n').repeat(9)]))
  const {inventory,pages}=snapshot({a:items,b:{'standalone.xyz':'rpc Run(Request)'}})
  inventory.prepare('1|应用|F1-F80 F81-F160 F161')
  const p=inventory.pick(1,[])!
  assert.ok(p.text.length<21000)
  assert.match(p.text,/其他候选/)
  p.delivered()
  const report=inventory.audit([],[])
  assert.equal(report.matched,161)
  assert.equal(report.entries.length,108)
  assert.ok(pages.length<=24)
  assert.ok(report.entries.some(t=>t.key==='F161'&&t.supplied))
  assert.ok(report.entries.some(t=>t.status==='unread'&&!t.supplied))
  assert.equal(report.entries.filter(t=>t.supplied).length,pages.length)
})
