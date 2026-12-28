import {acceptOwners,assignments} from './owner-fixture.ts'
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createHash} from 'node:crypto'
import type {Project} from '../shared/knowledge.ts'
import {author,patch,type Generation} from '../src/production/author.ts'
import {inlineReading} from '../src/production/reading.ts'
import {produce} from '../src/production/index.ts'
import {projectDocument} from '../src/production/projection.ts'
import {analyze} from '../src/build.ts'

async function collect<T>(items:AsyncIterable<T>){
  const rows:T[]=[]
  for await(const item of items)rows.push(item)
  return rows
}

function fixture():Project{
  const source=(path:string,text:string)=>({
    meta:{commit:'e'.repeat(40),repository:'store',adapter:'source' as const,include:[path],github:false},
    blobs:new Map([[path,createHash('sha1').update(text).digest('hex')]]),files:new Map([[path,text]]),
    coverage:{tracked:1,selected:1,unmatched:[]}
  })
  const sources={ui:source('edit.js','submit(label)\nshow(load(reply.id))\n'),
    api:source('main.py','return save(label)\nreturn get(id)\n'),
    options:source('settings.yml','name: store\npassword: SECRET\nready: true\n'),
    sql:source('data.sql','CREATE TABLE item (id int);\nINSERT INTO item VALUES (908);\n')}
  const repos=Object.fromEntries(Object.entries(sources).map(([k,v])=>[k,v.meta]))
  return {sources,snapshot:{product:'Store',profile:'general',kind:'git',snapshot_id:'S-test',
    release_verified:false,configuration:'unknown',runtime_observed:false,repos}}
}
const texts=['内部计划','提交名称并返回标识 F1:1 F2:1','展示对应记录 F1:2 F2:2','两步交接同一标识 F1:1-2 F2:1-2','OK']
const rows=[
  '1|O|条目|标识|-|名称',
  '1|A|目录/编辑|保存|用户|条目|编辑入口|填入名称|提交名称|返回标识',
  '2|A|目录/查看|展示|用户|条目|详情|取得标识|按标识查询|展示对应记录',
  '3|L|保存|展示|传递同一标识',
  '1,2,3|J|保存后回查|编辑入口|保存|沿用标识{标识}|展示|展示对应记录'
]
test('通用作者只见快照、目标及前序正文。原文和正式记录分离，跨仓引用按来源交付',async()=>{
  const project=fixture(),reading=inlineReading(project)
  const requests:Generation[]=[],trace=new Map<string,unknown>()
  const generate=async(g:Generation)=>{
    requests.push(g)
    if(g.name.startsWith('ownership-'))return acceptOwners(g)!
    return g.phase==='map'?rows.join('\n'):texts[requests.length-1]
  }
  const revisions=await collect(produce({project,reading,generate,rounds:3,trace:(k,v)=>trace.set(k,v)}))
  assert.deepEqual(requests.map(g=>g.phase),['plan','write','write','write','review','map','map'])
  for(const r of requests.slice(0,-2)){
    assert.match(r.prompt,/自主发现全产品功能/)
    assert.doesNotMatch(r.prompt,/notes\.v1|semantic\.v2|交接条件\{|review_intent/)
  }
  assert.match(requests[3].prompt,/展示对应记录/)
  assert.match(requests.at(-1)!.name,/^ownership-/)
  for(const req of requests.slice(-2))assert.doesNotMatch(req.prompt,/内部计划|edit\.js|submit\(label\)/)
  assert.deepEqual([...trace.keys()],['document','mapping-0'])
  assert.equal(revisions[0].candidates,revisions[1].candidates)
  const {knowledge,evidence}=await analyze(project,'B-check',revisions[0].candidates)
  assert.equal(knowledge.format,'product-wiki.v0.3')
  assert.equal(knowledge.journeys.length,1)
  assert.equal(knowledge.relations.length,1)
  assert.deepEqual(new Set(evidence.evidence.map(e=>e.repo)),new Set(['ui','api']))
  assert.ok(!JSON.stringify(knowledge).includes('内部计划'))
})
test('跳过无依据和越界的原文，拒绝转换时自填证据、挪用其他批次、设计指令和不存在的记录',async()=>{
  const project=fixture(),reading=inlineReading(project)
  assert.doesNotMatch(reading.context,/SECRET|908/)
  assert.equal(reading.visible('F3:1-3'),false)
  assert.equal(reading.visible('F3:3'),true)
  assert.equal(reading.visible('F4:2'),false)
  const lines=['标题','有据 F1:1','含越界 F1:2 F2:999','隐去 F3:2','省略 F4:2']
  const {report,candidates}=await projectDocument(project,reading,{lines,edits:0,round:0},async g=>acceptOwners(g)??[
    '2|K|标题/编辑|提交|编辑入口','1|K|标题|无依据|入口','3|K|标题|越界|入口',
    '2,4|K|标题|借用|入口','5|K|标题|省略|入口','2|K|标题|替换|入口|F1:2',
    '90|K|标题|其他批次|入口','2|L|提交|不存在|触发','2|K|标题|测试人员应准备测试账号。|入口'
  ].join('\n'))
  assert.deepEqual(report.unavailable,[3,4,5])
  assert.equal(report.accepted.length,1)
  assert.deepEqual(report.accepted[0].refs,['F1:1'])
  assert.equal(report.rejected.length,6)
  assert.equal(report.issues.length,2)
  assert.equal(candidates!.statements.length,1)
  assert.doesNotMatch(JSON.stringify(candidates),/测试人员|省略|借用|不存在|其他批次/)
})
test('原稿修改按初始行号原子执行，越界拒绝，零轮关闭复查，快照不符不请求模型',async()=>{
  assert.deepEqual(patch(['原一','原二'],'-1\n=2 改二\n+ 新行'),{lines:['改二','新行'],edits:3})
  assert.throws(()=>patch(['原一'],'=1 修改\n-1'))
  assert.throws(()=>patch(['原一'],'=2 修改'))
  const project=fixture(),reading=inlineReading(project)
  let calls=0
  const generate=async()=>texts[calls++]
  const doc=await author(reading,generate,0)
  assert.equal(calls,4)
  assert.deepEqual(doc.revisions[0].lines,texts.slice(1,4))
  await assert.rejects(collect(produce({project,generate,rounds:1,reading:{...reading,snapshot:'other'}})),/快照/)
  assert.equal(calls,4)
})

test('预览端可直接接受替换引擎，拒绝非产品提交及错版候选，绝不自动切换版本',async t=>{
  const {workspace}=await import('./workspace-fixture.ts')
  const {join}=await import('node:path')
  const {writeFileSync,existsSync}=await import('node:fs')
  const {readProject}=await import('../src/source.ts')
  const {compileNotes}=await import('../src/notes.ts')
  const {runProduction}=await import('../src/production/preview.ts')
  const {loadBuild}=await import('../src/build.ts')
  const w=await workspace(t),file=join(w.root,'project.json'),out=join(w.root,'temporary')
  writeFileSync(file,JSON.stringify({product:'目录',repos:{app:{
    repository:'app',path:w.repo,commit:w.first,include:['src/index.js'],adapter:'source'
  }}}))
  const project=readProject(file)
  const input={project,reading:inlineReading(project),rounds:0,generate:async()=>assert.fail('替换引擎无需调用默认模型')}
  const {suite}=compileNotes(project,{format:'notes.v1',snapshot_id:project.snapshot.snapshot_id,
    lines:['K|目录/商品|查看商品名称|showItems|F1:1']})
  assert.ok(suite)
  for(const invalid of [{...suite,format:'notes.v1'},{...suite,plan:{...suite.plan,snapshot_id:'old'}}]){
    await assert.rejects(runProduction(file,out,input,async function*(){
      yield {round:0,edits:0,candidates:invalid}
    }),/当前快照的 product.v1/)
  }
  assert.equal(existsSync(join(out,'builds')),false)
  const result=await runProduction(file,out,input,async function*(){
    yield {round:0,edits:0,candidates:suite}
  })
  assert.equal(result.previews.length,1)
  const {knowledge}=loadBuild(out,result.previews[0],{project,checkPages:true})
  assert.equal(knowledge.capabilities[0].name,'查看商品名称')
  assert.equal(existsSync(join(out,'current.json')),false)
})

async function projectRows(lines:string[],annotations:string[],binding='SKIP'){
  const project=fixture(),reading=inlineReading(project)
  const trace:Generation[]=[]
  const {candidates,report}=await projectDocument(project,reading,{round:1,edits:0,lines},async g=>{
    if(g.name.startsWith('ownership-'))return acceptOwners(g)!
    trace.push(g)
    if(g.name.startsWith('bind-'))return binding
    return annotations[Number(g.name.split('-').at(-1))-1]??'SKIP'
  })
  assert.ok(candidates)
  const bundle=await analyze(project,'B-native',candidates)
  return {...bundle,report,trace}
}

test('同名能力由领域区分，同名动作按主体绑定。引用按类型及原稿行解析，禁止选第一个',async()=>{
  const lines=['组以部门区分 F1:1','组以创始人区分 F2:1',
    '成员从菜单打开本部门组 F1:1','作者从卡片打开自建组 F2:1',
    '每个组的备注不能超过三行 F1:2','成员打开后可跳转到作者视图 F1:2 F2:2']
  const all=[
    '1|O|组|部门|-|^','2|O|组|创始人|-|^',
    '3|A|成员/目录|打开|成员|@1|菜单|所在部门|点击打开|^',
    '4|A|作者/目录|打开|作者|@2|卡片|已创建|点击打开|^',
    '5|R|打开|备注|组|填写|^','6|L|@3|@4|跳转到作者视图','6|L|打开|@4|不能猜测',
    '6|J|跨视图|菜单|@3|跳转到作者视图|@4|展示作者视图'
  ]
  for(const order of [all,all.toReversed()]){
    const {knowledge:k,evidence:e,report}=await projectRows(lines,[order.join('\n')])
    assert.equal(k.objects.length,2)
    assert.equal(k.capabilities.length,2)
    assert.equal(k.behaviors.length,2)
    assert.equal(k.relations.length,1)
    assert.equal(k.journeys.length,1)
    assert.equal(report.issues.length,1)
    assert.match(report.issues[0].reason,/歧义/)
    assert.ok(report.adjustments.some(r=>r.kind==='rule_without_link'))
    assert.equal(k.rules.length,1)
    for(const [j,id] of [k.relations[0].from_id,k.relations[0].to_id].entries()){
      const b=k.behaviors.find(x=>x.id===id)!
      assert.equal(k.objects.find(x=>x.id===b.object_id)?.identity[0],['部门','创始人'][j])
      assert.equal(k.capabilities.find(x=>x.id===b.capability_id)?.domain,['成员','作者'][j])
      assert.equal(b.rule_ids.length,0)
      assert.equal(k.journeys[0].steps[j].behavior_id,id)
    }
    assert.doesNotMatch(JSON.stringify([k,e]),/[\uE000\uE001]|@\d|不能猜测/)
  }
})
test('合并同一业务身份的跨仓字段，陈述不借用相邻证据，重名能力下保留多入口',async()=>{
  const lines=['条目归属账户，具有标题 F1:1','条目归属账户，具有别名 F2:2',
    '读者通过卡片打开标题。 F1:2','编辑通过工作台打开别名。 F2:1']
  const {knowledge:k,evidence:e,report}=await projectRows(lines,[[
    '1|O|条目|归属账户|只读|^','2|O|条目|归属账户|编辑中|^',
    '3|A|资料/目录|打开|读者|条目|卡片|有权限|点击|^',
    '4|A|资料/目录|打开|编辑|条目|工作台|有权限|点击|^'
  ].join('\n')])
  assert.equal(k.objects.length,1)
  assert.equal(k.objects[0].attributes?.length,2)
  assert.equal(k.objects[0].evidence_ids.length,2)
  const facts=e.product!.statements!
  assert.equal(facts.length,4)
  assert.deepEqual(facts.map(x=>x.evidence_ids.length),[1,1,1,1])
  assert.notEqual(facts[0].evidence_ids[0],facts[1].evidence_ids[0])
  assert.doesNotMatch(facts[0].body,/别名|编辑中/)
  assert.equal(k.capabilities.length,1)
  assert.deepEqual(new Set(k.capabilities[0].entries),new Set(['卡片','工作台']))
  assert.equal(k.behaviors.length,2)
  assert.equal(report.issues.length,0)
})

test('原句只能写入声明的正文栏，完整保留否定、数据、竖线与限定，不能注入一条新记录',async()=>{
  const source='当 x||y 不成立，入口显示“|K|”，至少 2 项时仍不会发送。'
  const {knowledge:k,evidence:e,report}=await projectRows(['工作台入口 F1:1',source+' F2:2','测试人员应准备测试账号。 F1:2'],[[
    '1|K|资料/读取|展示|工作台','2|R|-|入口|工作台|不成立时|^','2|K|入口|^|工作台',
    '1,2|R|-|规则|跨行|借用定位|^','3|R|-|企图洗白|某页|任意|^'
  ].join('\n')])
  assert.equal(k.rules[0].effect,source)
  assert.equal(k.capabilities.length,1)
  assert.deepEqual(report.blocked,[3])
  assert.equal(report.issues.length,2)
  assert.equal(e.product!.statements!.length,2)
  assert.doesNotMatch(JSON.stringify(e),/测试人员|跨行|企图洗白/)
})

test('分批声明可供后批精确引用，跨批证据与跨类型引用仍被拒绝',async()=>{
  const lines=['演示条目 F1:1',...Array<string>(31).fill('# 标题'),'打开条目，显示结果 F2:1']
  const {knowledge:k,evidence:e,trace,report}=await projectRows(lines,[
    '1|O|条目|名称|-|^',
    '33|A|目录/条目|打开|成员|@1|菜单|已有条目|点击|^\n1|R|-|借用|菜单|条件|^\n33|L|@1|@33|错误'
  ])
  assert.deepEqual(trace.map(x=>x.name),['map-1-1','map-1-2','fields-1-2'])
  assert.match(trace[1].prompt,/@1 O 条目/)
  assert.doesNotMatch(trace[2].prompt,/演示条目|借用|F1:1/)
  assert.equal(k.behaviors.length,1)
  assert.equal(k.relations.length,0)
  assert.equal(report.rejected.length,1)
  assert.equal(report.issues.length,1)
  assert.equal(e.product!.statements![1].evidence_ids.length,1)
  assert.equal(e.evidence.find(x=>x.id===e.product!.statements![1].evidence_ids[0])?.repo,'api')
})

test('一次重新绑定仅包含有效未挂接行，拒绝对其他行、旧声明或未读源码的干预',async()=>{
  const lines=['条目 F1:1','打开条目 F1:2','否定条件下不回写副本 F2:1','越界 F3:2','另一个条目 F2:2']
  const {knowledge:k,trace,report}=await projectRows(lines,[
    '1|O|条目|名称|-|^\n2|A|目录|打开|人员|条目|菜单|已命名|点击|^'
  ],'1|K|非法|回填|越界\n3|R|副本|写入|否定条件\n4|O|越界|不可见\n5|O|条目|归属')
  assert.equal(trace.length,2)
  assert.match(trace[1].name,/^bind-/)
  assert.doesNotMatch(trace[1].prompt,/打开条目|越界|^1\|/m)
  assert.equal(k.rules[0].effect,'否定条件下不回写副本')
  assert.equal(k.behaviors.length,1)
  assert.equal(k.objects.length,2)
  assert.equal(k.behaviors[0].object_id,k.objects.find(x=>x.identity.includes('名称'))?.id)
  assert.deepEqual(report.attempts.map(r=>[r.origin,r.status]),[[3,'indexed'],[5,'indexed']])
  assert.deepEqual(report.unmapped,[4])
})

test('同句第二个字段只可使用本行连续片段。错位旅程只能使用原先引用过的动作和交接',async()=>{
  const project=fixture(),reading=inlineReading(project)
  const lines=['以编号区分目录 F1:1','用户保存后返回编号，失败则提示重复 F1:1',
    '按编号打开目录并显示结果 F2:2','保存后返回编号，据此打开，显示对应目录。 F1:1 F2:2']
  const input=[
    '1|O|目录|编号|-|^','2|A|资料|保存|用户|@1|表单|填写名称|保存名称|^',
    '2|F|@2|conflict|表单|名称重复|^','3|A|资料|查看|用户|@1|详情|拿到编号|按编号打开|^',
    '4|J|回查|@2|@3|保存后返回编号|@3|显示对应目录'
  ]
  for(const correct of [false,true]){
    const {candidates,report}=await projectDocument(project,reading,{round:0,edits:0,lines},async g=>{
    if(g.name.startsWith('ownership-'))return acceptOwners(g)!
      if(g.name.startsWith('bind-'))return 'SKIP'
      if(g.name.startsWith('align-'))return correct?
        '3|失败则提示重复\n5|J|@2|保存后返回编号|@3|显示对应目录':
        '3|自动删除再保存\n5|J|@2|保存后返回编号|@9|显示对应目录'
      return input.join('\n')
    })
    const {knowledge:k}=await analyze(project,'B-lenses',candidates!)
    assert.equal(k.behaviors.find(r=>r.action==='保存')!.observations.length,Number(correct))
    assert.equal(k.journeys.length,Number(correct))
    assert.equal(report.alignment.selected.length,correct?2:0)
    if(correct){
      assert.equal(k.journeys[0].start,'表单')
      assert.equal(k.journeys[0].steps[0].next[0].when,'保存后返回编号')
      assert.equal(k.journeys[0].end,'显示对应目录')
    }
    assert.doesNotMatch(JSON.stringify(candidates),/自动删除再保存|@9/)
  }
})

test('限定性标签留在业务陈述，错位的对象、生命周期状态和规则条件只用同句校正',async()=>{
  const lines=[
    '成员页按团队查看成员档案，状态分为在职、已离开。`已实现；依赖环境` F1:1',
    '关闭时存在借用项不得提交。`部分实现` F2:1',
    '无关上下文 F1:2'
  ]
  const rows=[
    '1|O|人员管理|成员档案|人员管理用途|-|^',
    '1|A|人员管理|查看档案|主管|@1|成员页|已选团队|按团队查看|^',
    '2|R|@1|借用项|提交|部分实现|^',
    '3|K|展示|其他|其他入口'
  ]
  const project=fixture()
  for(const valid of [false,true]){
    const {candidates,report}=await projectDocument(project,inlineReading(project),{round:0,edits:0,lines},async task=>{
    if(task.name.startsWith('ownership-'))return acceptOwners(task)!
      if(!task.name.startsWith('properties-'))return rows.join('\n')
      assert.doesNotMatch(task.prompt,/无关上下文|F[12]:|已实现；依赖环境/)
      return valid?'1|O|2|按团队查看成员档案|在职|已离开\n3|R|关闭时存在借用项':
        '1|O|2|假身份|已实现\n3|R|条件不明\n3|R|关闭时\n4|O|1|-|不允许'
    })
    const {knowledge:k}=await analyze(project,'B-props',candidates!)
    assert.deepEqual(report.properties.asked,[1,3])
    const obj=k.objects[0]
    assert.equal(obj.name,valid?'成员档案':'人员管理')
    assert.deepEqual(obj.states.toSorted(),valid?['在职','已离开']:[])
    assert.equal(k.behaviors[0].object_id,obj.id)
    assert.equal(k.rules[0].when,valid?'关闭时存在借用项':'条件与规则合述')
    assert.match(k.rules[0].effect,/部分实现/)
    assert.match(k.behaviors[0].after,/已实现；依赖环境/)
    assert.doesNotMatch(JSON.stringify(k),/假身份|条件不明|不允许/)
  }
})

test('列表引用须逐项消歧，保留全名和首对象索引，不能把声明地址写进产品',async()=>{
  const {knowledge:k,report}=await projectRows(['清单条目 F1:1','条目附件 F2:1','合并查看 F1:2'],[[
    '1|O|条目|编号|-|^','2|O|附件|文件名|-|^',
    '3|A|目录|查看清单|读者|条目、附件|详情|打开清单|点击|^',
    '3|A|目录|查看未知|读者|@1、@99|详情|打开清单|点击|错误'
  ].join('\n')])
  assert.equal(k.behaviors.length,1)
  assert.equal(k.objects.find(x=>x.id===k.behaviors[0].object_id)?.name,'条目')
  assert.match(k.behaviors[0].input,/条目、附件/)
  assert.equal(report.issues.length,1)
  assert.doesNotMatch(JSON.stringify(k),/@[0-9]|查看未知|\uE000/)
})

test('回读审计拒绝仅剩旁路陈述、错绑原文、借用其他行出处，并区分跨维命中',async()=>{
  const {auditStorage,inspectPlacement}=await import('../experiments/knowledge-bench/lib/storage-audit.ts')
  const lines=['按编号区分清单 F1:1','在列表选择编号后打开清单 F1:2 F2:2']
  const data=await projectRows(lines,[[
    '1|O|清单|编号|-|^','2|A|目录|打开|访客|@1|列表|已有编号|选择编号|^'
  ].join('\n')])
  const project=fixture()
  const audit=()=>auditStorage(project,inlineReading(project),{round:1,edits:0,lines},data.report,data)
  assert.equal(audit().exactInFields,2)
  const raw=[{id:'Q8D01',cited:[1],agreed:true,status:'H'}]
  assert.equal(inspectPlacement(raw,raw,raw,data).both,1)
  assert.equal(inspectPlacement(raw,raw,raw,data).direct[7],0)
  const row=data.knowledge.behaviors[0],after=row.after
  row.after='已打开'
  assert.throws(audit,/designated field/)
  row.after=after
  data.report.converted[0].origins=[2]
  assert.throws(audit,/borrowed reference/)
  data.report.converted[0].origins=[1]
  lines[0]='随意改写 F1:1'
  assert.throws(audit,/duplicated narrative/)
})

test('把一个清单中的多组入口和复合操作拆回实际业务栏，拒绝改写、串行借用或臆造',async()=>{
  const project=fixture()
  const lines=['工作区左侧有收藏和概览，底栏有搜索和消息。 F1:1',
    '带编号的消息 F2:1','成员从会话取得账户编号，无权限时显示拒绝，有权限时打开消息。 F1:2 F2:2']
  const {report,candidates}=await projectDocument(project,inlineReading(project),{round:0,edits:0,lines},async task=>{
    if(task.name.startsWith('ownership-'))return acceptOwners(task)!
    if(task.name.startsWith('placement-'))return 'KEEP|1,2,3,4,999'
    if(task.name.startsWith('fields-')){
      assert.doesNotMatch(task.prompt,/F1:|带编号的消息/)
      return ['1|K|左侧有收藏和概览','1|K|底栏有搜索和消息','1|K|底栏有搜索和消息',
        '1|K|有权限时打开消息','3|D|session|账户编号|从会话取得账户编号',
        '3|F|denied|无权限时|显示拒绝','3|F|failure|有权限时|不可用',
        '3|I|成员|虚构平台|打开消息|sync|账户编号|显示拒绝','3|K|账户编号',
        '2|D|existing|消息|带编号的消息','3|R|消息|无权限时|恶意改写 F2:2'].join('\n')
    }
    return ['1|K|目录|工作区|工作区','2|O|消息|编号|-|^',
      '3|A|目录|查看消息|成员|@2|消息区|已登录|打开消息|^'].join('\n')
  })
  assert.equal(report.fields.selected.length,4)
  const {knowledge:k,evidence:e}=await analyze(project,'B-fields',candidates!)
  assert.deepEqual(k.capabilities.find(x=>x.name==='工作区')!.entries,['工作区','左侧有收藏和概览','底栏有搜索和消息'])
  assert.equal(k.contexts[0].data_dependencies![0].source,'从会话取得账户编号')
  assert.equal(k.behaviors[0].observations[0].outcome,'denied')
  assert.equal(k.behaviors[0].observations[0].where,'消息区')
  assert.equal(k.behaviors[0].observations[0].what,'显示拒绝')
  assert.equal(k.interactions.length,0)
  assert.equal(k.rules.length,0)
  assert.deepEqual(e.product!.statements!.slice(-2).map(x=>x.evidence_ids.length),[2,2])
  assert.doesNotMatch(JSON.stringify(k),/恶意改写|虚构平台|不可用/)
})

test('保留同名动作的精确对象绑定，协作双方、数据和结果必须同时来自本行',async()=>{
  const project=fixture()
  const lines=['目录按编号存储 F2:1','客户端把目录编号发送到查询服务，查询服务返回匹配项。 F1:1 F2:1',
    '工作台按目录名称查找。 F2:2']
  const {candidates}=await projectDocument(project,inlineReading(project),{round:1,edits:0,lines},async task=>{
    if(task.name.startsWith('ownership-'))return acceptOwners(task)!
    if(task.name.startsWith('placement-'))return 'KEEP|1'
    if(task.name.startsWith('fields-'))return [
      '2|I|客户端|查询服务|发送|unknown|目录编号|返回匹配项',
      '2|I|客户端|查询服务|发送|unknown|目录名称|返回匹配项',
      '2|I|查询服务|查询服务|发送|sync|目录编号|返回匹配项',
      '2|I|客户端|查询服务|发送|wrong|目录编号|返回匹配项'
    ].join('\n')
    return ['1|O|目录|编号|-|^','2|A|目录|查找|使用者|@1|客户端|已有编号|发送编号|^',
      '3|A|目录|查找|管理员|@1|工作台|已有名称|输入名称|^'].join('\n')
  })
  const {knowledge:k}=await analyze(project,'B-operation',candidates!)
  assert.equal(k.interactions.length,1)
  assert.equal(k.interactions[0].behavior_id,k.behaviors.find(b=>b.entry==='客户端')!.id)
  assert.deepEqual(k.interactions[0].mapping,['目录编号'])
  assert.equal(k.interactions[0].result,'返回匹配项')
})

test('字段复核只可删减候选，不能改写动作，更不能用角色名称充当协作结果',async()=>{
  const project=fixture(),lines=['目录以代码区分 F1:1','工作台从会话读取代码，传给服务，服务返回成功。 F2:1']
  for(const answer of ['KEEP|999','KEEP|1\n2|F|success|注入|错误','KEEP|2']){
    const {candidates,report}=await projectDocument(project,inlineReading(project),{round:0,lines,edits:0},async g=>{
      if(g.name.startsWith('ownership-'))return acceptOwners(g)!
      if(g.name.startsWith('placement-')){
        assert.doesNotMatch(g.prompt,/候选 3|F2:|目录以代码区分/)
        return answer
      }
      if(g.name.startsWith('fields-'))return [
        '2|I|工作台|服务|传给|unknown|代码|服务',
        '2|D|session|代码|从会话读取代码','2|F|success|传给服务|服务返回成功'
      ].join('\n')
      return '1|O|目录|代码|-|^\n2|A|展示|查询|读者|@1|工作台|打开|发送代码|^'
    })
    assert.equal(report.fields.examined,2)
    const {knowledge:k}=await analyze(project,'B-guarded',candidates!)
    assert.equal(k.behaviors[0].observations.length,Number(answer==='KEEP|2'))
    assert.match(k.behaviors[0].after,/传给服务，服务返回成功/)
    assert.equal(k.interactions.length,0)
    assert.equal(k.contexts[0].data_dependencies,undefined)
    assert.doesNotMatch(JSON.stringify(k),/注入/)
  }
})

test('照抄原句仍可归错主题。只向未覆盖的原句发起修复，写回前复核修复后的内容',async()=>{
  const lines=['部门名称最长八个字 F1:1','列表按编号区分 F2:1']
  for(const decision of ['Y','U']){
    const project=fixture(),checked:string[]=[]
    const {report,candidates}=await projectDocument(project,inlineReading(project),{round:2,lines,edits:0},async g=>{
      if(g.name.startsWith('map-'))return '1|R|-|批量归档|列表|归档时|^\n2|K|目录|按编号浏览|列表'
      if(g.name.startsWith('ownership-')){
        assert.doesNotMatch(g.prompt,/F1:|F2:|SECRET|submit\(label\)/)
        return assignments(g.prompt).toReversed().map(({key,source,target})=>{
          checked.push(source[0])
          if(source[0]===lines[1].split(' ')[0])return key+'|Y'
          assert.deepEqual(source,['部门名称最长八个字'])
          assert.match(target,/〈原句〉/)
          if(g.name.includes('initial')){
            assert.match(target,/批量归档/)
            return key+'|N'
          }
          assert.match(target,/部门名称/)
          return key+'|'+decision
        }).join('\n')
      }
      if(g.name.startsWith('bind-')){
        assert.doesNotMatch(g.prompt,/列表按编号|批量归档/)
        return '1|R|部门名称|表单|填写时'
      }
      return 'SKIP'
    })
    assert.deepEqual(checked,['列表按编号区分','部门名称最长八个字','部门名称最长八个字'])
    assert.deepEqual(report.ownership.initial.rejected.map(r=>r.decision),['mismatch'])
    assert.equal(report.ownership.repaired.checked,1)
    assert.deepEqual(report.indexed,decision==='Y'?[1,2]:[2])
    assert.deepEqual(report.unmapped,decision==='Y'?[]:[1])
    assert.doesNotMatch(JSON.stringify(candidates),/批量归档|〈原句〉|\|Y|\|U/)
    if(decision==='Y')assert.match(JSON.stringify(candidates),/部门名称最长八个字/)
    else assert.doesNotMatch(JSON.stringify(candidates),/部门名称/)
  }
})

test('复核拒绝缺项、重复、跨批凭据及额外列，重试同一错配不复用其他项的通过意见',async()=>{
  const project=fixture()
  const lines=['甲','乙','丙','丁','戊'].map(x=>x+'按编号区分 F1:1')
  const {report}=await projectDocument(project,inlineReading(project),{round:1,lines,edits:0},async g=>{
    if(g.name.startsWith('map-'))return lines.map((s,i)=>i===4?'5|K|目录|按编号浏览|戊':(i+1)+'|O|'+s[0]+'|编号|-|^').join('\n')
    if(g.name.startsWith('ownership-')){
      if(g.name.includes('-retry-')){
        const units=assignments(g.prompt)
        assert.equal(units.length,4)
        assert.ok(units.every(x=>x.key.startsWith('r')&&!x.source[0].startsWith('戊')))
        return 'k1_wrong|Y'
      }
      const [a,b,,d,e]=assignments(g.prompt).map(x=>x.key)
      return [e+'|Y',b+'|Y',b+'|Y',d+'|Y|附加字段',a+'x|Y','k999_00000|Y'].join('\n')
    }
    if(g.name.startsWith('bind-'))return '1|O|甲|编号'
    return 'SKIP'
  })
  assert.equal(report.ownership.initial.retried,4)
  assert.equal(report.ownership.initial.calls,2)
  assert.deepEqual(report.ownership.initial.rejected.map(v=>v.decision),Array(4).fill('invalid'))
  assert.equal(report.ownership.repaired.calls,0)
  assert.deepEqual(report.indexed,[5])
})

test('归属校验看解析后的动作与对象。删除动作不能使它的规则自动变成已获认可的独立规则',async()=>{
  const project=fixture(),lines=['列表按编号区分 F1:1','展示列表 F2:2','允许展示三项 F1:2']
  const {report,candidates}=await projectDocument(project,inlineReading(project),{round:0,lines,edits:0},async g=>{
    if(g.name.startsWith('map-'))return [
      '1|O|列表|编号|-|^','2|A|目录|清空|用户|@1|菜单|选中列表|点击|^','3|R|@2|数量|列表|展示时|^'
    ].join('\n')
    if(g.name.startsWith('ownership-')){
      const cards=assignments(g.prompt)
      assert.match(cards[1].target,/列表/)
      assert.match(cards[2].target,/清空/)
      return cards.map(({key},i)=>key+(i===1?'|N':'|Y')).join('\n')
    }
    return 'SKIP'
  })
  assert.deepEqual(report.indexed,[1])
  assert.deepEqual(report.ownership.initial.changed,[[3]])
  assert.doesNotMatch(JSON.stringify(candidates),/展示三项|清空/)
})

test('仅重审无法对应的回执，不得翻转明确拒绝或不确定意见。小批凭据不可借用',async()=>{
  const project=fixture(),lines=['成员','单位','编码','简称','头像'].map(x=>x+'入口 F1:1')
  const {report}=await projectDocument(project,inlineReading(project),{round:0,lines,edits:0},async g=>{
    if(g.name.startsWith('map-'))return lines.map((s,i)=>(i+1)+'|K|工作台|'+s.slice(0,2)+'|入口').join('\n')
    if(g.name.startsWith('ownership-')){
      const units=assignments(g.prompt)
      if(!g.name.includes('-retry-')){
        const [a,b,c,d,e]=units.map(x=>x.key)
        return [a+'|Y',b+'|U',c+'|N',d+'|Y',d+'|N',e+'x|Y'].join('\n')
      }
      assert.deepEqual(units.map(x=>x.source[0]),['简称入口','头像入口'])
      return units[1].key+'|N\n'+units[0].key+'|Y'
    }
    return 'SKIP'
  })
  assert.equal(report.ownership.initial.retried,2)
  assert.deepEqual(report.ownership.initial.rejected.map(x=>x.decision),['uncertain','mismatch','mismatch'])
  assert.deepEqual(report.indexed,[1,4])
})

test('撤销旧声明后复用原行，旧动作和反馈都不能借用新对象。只保护已通过的绑定',async()=>{
  const project=fixture()
  const lines=['分类按编码区分 F1:1','提交报告后显示编号 F2:1','编号为空时不提交 F2:2','打开目录 F1:2']
  const initial=[
    '1|O|报告|名称|-|^','2|A|编辑|提交报告|作者|@1|编辑页|已填写|点击提交|^',
    '3|F|@2|invalid|编辑页|编号空|^','4|K|资料|打开目录|菜单'
  ]
  for(const reply of [true,false]){
    const {report,candidates}=await projectDocument(project,inlineReading(project),{round:0,lines,edits:0},async g=>{
      if(g.name.startsWith('map-'))return initial.join('\n')
      if(g.name.startsWith('ownership-')){
        const units=assignments(g.prompt)
        if(g.name.includes('repaired'))assert.ok(units.every(u=>!u.target.includes('编辑页')))
        return units.map(u=>u.key+(u.target.startsWith('对象 报告，标识依据 名称')?'|N':'|Y')).join('\n')
      }
      if(g.name.startsWith('bind-')){
        assert.doesNotMatch(g.prompt,/打开目录/)
        return '1|O|分类|编码'+(reply?'\n2|A|文档|提交报告|作者|报告|编号|提交页|有报告|提交\n3|R|编号|提交页|编号为空':'')
      }
      return 'SKIP'
    })
    assert.ok(candidates)
    const {knowledge:k,evidence:e}=await analyze(project,'B-life',candidates)
    assert.deepEqual(report.indexed,reply?[1,2,3,4]:[1,4])
    assert.equal(k.behaviors.length,reply?1:0)
    assert.ok(report.lineage.retired.some(r=>r.origins.includes(2)))
    assert.doesNotMatch(JSON.stringify(e.product),/编辑页/)
    if(reply)assert.equal(k.objects.find(x=>x.id===k.behaviors[0].object_id)?.name,'报告')
    assert.equal(e.product!.statements!.filter(r=>!r.record_ids.length).length,0)
  }
})

test('独立规则保留原句，后续出现同名动作也不会擅自加回旧边',async()=>{
  const lines=['文件按目录定位 F1:1','导出限制五份 F1:2','导出文件 F2:1','目录菜单 F2:2']
  const {knowledge:k,report}=await projectRows(lines,[
    '1|O|文件|目录|-|^\n2|R|导出文件|份数|文件|导出时|最多五份\n4|K|导航|打开目录|菜单'
  ],'3|A|文件|导出文件|成员|文件|目录|文件页|选中文件|导出')
  assert.equal(k.rules[0].effect,'导出限制五份')
  assert.deepEqual(k.behaviors[0].rule_ids,[])
  assert.equal(k.behaviors.length,1)
  assert.equal(report.lineage.frozen.length,1)
})

test('新位置无法成立时不发布脱离对象的旧标题，复核后的补录保留出处和限定',async()=>{
  const project=fixture(),lines=['站点入口 F1:1','栏目由名称和编码组成，编码不可为空。 F2:1']
  for(const confirmed of [true,false]){
    const {report,candidates}=await projectDocument(project,inlineReading(project),{round:0,lines,edits:0},async g=>{
      if(g.name.startsWith('map-'))return '1|K|资料|打开|站点入口\n2|A|资料|修改头像|成员|用户|编辑|有权限|点击|^'
      if(g.name.startsWith('ownership-'))return assignments(g.prompt).map(u=>
        u.key+(confirmed||!u.target.includes('栏目')?'|Y':'|U')).join('\n')
      if(g.name.startsWith('recover-')){
        assert.doesNotMatch(g.prompt,/修改头像|站点入口/)
        return '1|O|错位|编号\n2|O|栏目|名称和编码'
      }
      return 'SKIP'
    })
    assert.ok(candidates)
    assert.deepEqual(report.indexed,confirmed?[1,2]:[1])
    assert.equal(report.lineage.recovery[0].origin,2)
    assert.doesNotMatch(JSON.stringify(candidates),/修改头像|错位/)
    assert.ok(report.accepted.every(r=>r.ids.length))
    if(confirmed){
      assert.deepEqual(report.accepted.at(-1)!.refs,['F2:1'])
      assert.match(report.accepted.at(-1)!.text,/编码不可为空/)
    }
  }
})

test('压缩后的唯一规则恢复原句及例外，复核不通过则不入库',async()=>{
  const project=fixture(),lines=['工作台 F1:1','新建最多三个分组，但试用账号只能建一个。 F2:1']
  for(const code of ['Y','N']){
    const {report,candidates}=await projectDocument(project,inlineReading(project),{round:0,lines,edits:0},async g=>{
      if(g.name.startsWith('map-'))return '1|K|桌面|打开|工作台\n2|R|-|分组数量|分组|创建时|最多三个'
      if(g.name.includes('repaired')){
        const [unit]=assignments(g.prompt)
        assert.match(unit.target,/〈原句〉/)
        return unit.key+'|'+code
      }
      return acceptOwners(g)??'SKIP'
    })
    assert.deepEqual(report.lineage.expanded,[2])
    assert.equal(report.ownership.repaired.checked,1)
    assert.equal(JSON.stringify(candidates).includes('但试用账号只能建一个'),code==='Y')
    assert.deepEqual(report.indexed,code==='Y'?[1,2]:[1])
  }
})

test('不同语言的译名缺少共同片段时只触发审查，不能直接否定既有绑定',async()=>{
  const project=fixture(),lines=['资料以编号区分 F1:1','Read the stored data F2:2']
  let inspected=0
  const {report,candidates}=await projectDocument(project,inlineReading(project),{round:0,lines,edits:0},async g=>{
    if(g.name.startsWith('map-'))return '1|O|资料|编号|-|^\n2|A|目录|查看资料|读者|@1|详情|已登录|打开|^'
    if(g.name.startsWith('recover-')){
      inspected++
      assert.match(g.prompt,/查看资料 · 资料 · 详情/)
      return '2|SKIP'
    }
    return acceptOwners(g)??'SKIP'
  })
  assert.equal(inspected,1)
  assert.deepEqual(report.indexed,[1,2])
  assert.match(JSON.stringify(candidates),/Read the stored data/)
})
