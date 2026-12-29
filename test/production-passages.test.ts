import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {test} from 'node:test'
import type {Project} from '../shared/knowledge.ts'
import {analyze} from '../src/build.ts'
import {noteIndex} from '../src/notes.ts'
import {author} from '../src/production/author.ts'
import {addresses} from '../src/production/addresses.ts'
import {passages} from '../src/production/passages.ts'
import {projectDocument} from '../src/production/projection.ts'
import {inlineReading} from '../src/production/reading.ts'
import {hasTransferData} from '../src/production/transfer-passages.ts'
import {reviewEvidence} from '../service/review-evidence.ts'
import {acceptOwners,assignments} from './owner-fixture.ts'

function fixture():Project{
  const source=(path:string,text:string)=>({
    meta:{commit:'a'.repeat(40),repository:'entries',adapter:'source' as const,include:[path],github:false},
    blobs:new Map([[path,createHash('sha1').update(text).digest('hex')]]),files:new Map([[path,text]]),
    coverage:{tracked:1,selected:1,unmatched:[]}
  })
  const sources={
    ui:source('edit.js','submitName(value)\nopenSummary(id)\nreadSummary(id)\n'),
    api:source('service.py','@router.post("/entries")\r\ndef submitName(name):\r\n    return save(name)\r\napiKey = "private-value"\r\n'),
    second:source('Handler.java','@GetMapping("/summary")\nreturn readEntry(id);\n'),
    dependency:source('_vendor/views/index.js','api.post("/not-part-of-product")\n')
  }
  return {sources,snapshot:{product:'Entries',profile:'general',kind:'git',snapshot_id:'S-entries',
    release_verified:false,configuration:'unknown',runtime_observed:false,
    repos:Object.fromEntries(Object.entries(sources).map(([k,v])=>[k,v.meta]))}}
}

test('片段编号保留原文边界，拒绝越界、逆序、空编号和拼接',()=>{
  const body='字段值 v1.2 不变； 缺少编号时，不能提交。完成后返回结果。'
  const parts=passages(body)
  assert.equal(parts.select('1-2'),'字段值 v1.2 不变； 缺少编号时，不能提交。')
  assert.equal(parts.select('3'),'完成后返回结果。')
  assert.equal(passages(body,true).select('3'),'不能提交。')
  for(const key of ['0','01','1-4','2-1','-1','1,3','','1.2','1-'])assert.equal(parts.select(key),'')
})

test('复查片段跨仓选取，准备和失败不授予引用权，压缩后仍包含交付的源码',async()=>{
  const project=fixture(),files=noteIndex(project).files
  const seen=new Map([['F1',new Map([[1,'submitName(value)']])]])
  const received=new Set<string>()
  let prepared=0
  const reading={...inlineReading(project),mode:'tools' as const,context:'索引',
    reviewEvidence:(plan:string,lines:string[])=>{
      prepared++
      return reviewEvidence(project,files,seen,plan,lines,page=>{
        for(const [n] of page.lines)received.add(page.key+':'+n)
      })
    }}
  for(const outcome of ['off','invalid','valid']){
    let reviews=0
    const write=author(reading,async(g,support)=>{
      if(g.phase!=='review')return '保存后把名称传递给回调 F1:1'
      reviews++
      assert.equal(received.size,0)
      for(const text of [g.prompt,support!.compact!]){
        assert.match(text,/router.post/)
        assert.match(text,/GetMapping/)
        assert.doesNotMatch(text,/private-value|not-part-of-product/)
      }
      return outcome==='invalid'?'格式不正确':'+ 服务端保存名称 F2:2-3'
    },outcome==='off'?0:1)
    if(outcome==='invalid')await assert.rejects(write,/修改/)
    else await write
    assert.equal(reviews,outcome==='off'?0:1)
    if(outcome!=='valid')assert.equal(received.size,0)
  }
  assert.equal(prepared,2)
  assert.ok(received.has('F2:2')&&received.has('F3:1'))
  assert.ok(!received.has('F2:4')&& !received.has('F4:1'))
})

test('补读限制总体积和单个窗口，已读位置与截断行不获得新的依据',()=>{
  const project=fixture()
  const original=project.sources.api
  project.sources={}
  for(let i=0;i<16;i++){
    const path='route-'+i+'.txt'
    const source=['rpc GetItem(request) {','x'.repeat(810),'return result',...Array(24).fill('x'.repeat(112))].join('\n')
    project.sources['s'+i]={...original,meta:{...original.meta,include:[path]},
      files:new Map([[path,source]]),blobs:new Map([[path,createHash('sha1').update(source).digest('hex')]])}
  }
  const files=noteIndex(project).files,seen=new Map([['F1',new Map([[1,'rpc GetItem(request) {']])]])
  const received:string[]=[]
  const packet=reviewEvidence(project,files,seen,'',[],page=>{
    received.push(page.key)
    assert.ok(page.lines.length<=22)
    assert.ok(page.lines.every(([n])=>n!==2))
    for(const line of page.lines)assert.ok(packet!.text.includes(JSON.stringify(line)))
  })
  assert.ok(packet)
  assert.ok(packet.text.length<12400)
  assert.equal(received.length,0)
  packet.delivered()
  assert.ok(received.length>1&&received.length<=9)
  assert.equal(received.length,new Set(received).size)
  assert.ok(!received.includes('F1'))
})

test('从单条交接原句依次取两段条件，终点只取末动作，其他组不受已有提议影响',async()=>{
  const project=fixture(),rev={round:0,edits:0,lines:[
    '成员填写名称保存，返回编号。 F1:1 F2:2',
    '成员按编号打开概览，选择详情。 F1:2',
    '详情显示对应名称。 F1:3 F3:2',
    '保存成功后携带编号打开概览；选择详情后按编号回查。 F1:1-3',
    '先保存再进入概览。 F1:1-2']}
  const [a,b,c,d,e]=[1,2,3,4,5].map(addresses(rev).key)
  const {report,candidates}=await projectDocument(project,{...inlineReading(project),binding:true,focusJourneys:true,passages:true},rev,async g=>{
    if(g.name.startsWith('map-'))return [
      a+'|A|条目|保存|成员|条目|编号|编辑页|填写名称|提交',
      b+'|A|条目|打开概览|成员|条目|编号|概览页|已保存|打开',
      c+'|A|条目|回查|成员|条目|编号|详情页|有编号|查看',
      d+'|R|编号|编辑页|已保存',e+'|R|概览|编辑页|保存时'].join('\n')
    if(g.name.startsWith('ownership-'))return acceptOwners(g)!
    if(g.name.startsWith('handoffs-'))return e+'|J|保存后概览|@'+a+'|先保存再进入概览|@'+b+'|选择详情'
    if(g.name.startsWith('verify-links-'))return assignments(g.prompt)[0].key+'|N'
    if(g.name.startsWith('journeys-')){
      assert.ok(!g.prompt.includes('交接原句 '+e+' '))
      const good=d+'|J|保存后回查|@'+a+'|S1{编号}|@'+b+'|S2|@'+c+'|E1'
      return [good,good.replace('S2','S1'),good.replace('E1','S1'),good.replace('E1','E8'),
        good.replace('{编号}','{名称}'),good.replace('@'+c,'@'+a),good.replace('S2','E1')].join('\n')
    }
    if(g.name.startsWith('verify-journeys-')){
      const checks=assignments(g.prompt)
      assert.equal(checks.length,1)
      return checks[0].key+'|Y'
    }
    return 'SKIP'
  })
  const {knowledge}=await analyze(project,'B-journey',candidates!)
  assert.deepEqual(report.handoffs?.selected.map(s=>s.kind),['J'])
  assert.equal(knowledge.journeys[0].steps.length,3)
  assert.deepEqual(knowledge.journeys[0].steps[0].carry,['编号'])
  assert.equal(knowledge.journeys[0].end,'详情显示对应名称。')
})

test('接口要求双方、有效传参与独立结果，不能仅凭路径、无效角色或肯定回执串联',async()=>{
  assert.ok(!hasTransferData('提交 `/v2/items/{id}`，'))
  assert.ok(!hasTransferData('POST /catalog'))
  assert.ok(hasTransferData('POST /catalog 携带商品编号'))
  const project=fixture(),rev={round:0,edits:0,lines:[
    '编辑页向保存接口提交名称，返回条目编号。 F1:1 F2:1-3',
    '编辑页向保存接口提交 /items，返回条目编号。 F1:2 F2:1-3']}
  const [a,b]=[1,2].map(addresses(rev).key)
  const {report,candidates}=await projectDocument(project,{...inlineReading(project),binding:true,passages:true},rev,async g=>{
    if(g.name.startsWith('map-'))return [a,b].map((n,i)=>n+'|A|条目|保存'+i+'|成员|条目|编号|编辑页|已填写|提交').join('\n')
    if(g.name.startsWith('ownership-'))return acceptOwners(g)!
    if(g.name.startsWith('interfaces-')){
      const line='|I|编辑页|保存接口|sync|1|2'
      const prefixed=(request:string,response:string)=>a+line.replace('1|2',request+'|'+response)
      return [prefixed(a+'.1',a+'.2'),prefixed(b+'.1',a+'.2'),prefixed(a+'.1',a+'.1'),
        prefixed(a+'.1-2',a+'.2'),prefixed(a+'.1',a+'.'+b+'.2'),b+line,
        a+line.replace('编辑页','其他来源'),a+line.replace('1|2','1|1'),a+line.replace('sync','unknown-mode')].join('\n')
    }
    if(g.name.startsWith('verify-journeys-'))return assignments(g.prompt).map(x=>x.key+'|Y').join('\n')
    return 'SKIP'
  })
  const {knowledge}=await analyze(project,'B-interfaces',candidates!)
  assert.equal(knowledge.interactions.length,1)
  assert.equal(report.handoffs?.grounded,2)
  assert.equal(report.handoffs?.missingPayload,1)
  assert.equal(report.handoffs?.selected.length,1)
})

test('跨句接口结果必须有重叠的源码位置，重复结果不从多个出处任选一个',async()=>{
  for(const mode of ['unique','disjoint','ambiguous']){
    const project=fixture(),rev={round:0,edits:0,lines:[
      '编辑页向保存接口提交名称。 F1:1 F2:1-2',
      '保存接口返回条目编号。 F2:'+(mode==='disjoint'?'3':'2-3'),
      '详情调用保存接口返回条目编号。 F2:'+(mode==='ambiguous'?'2':'3')]}
    const [a,b,c]=[1,2,3].map(addresses(rev).key)
    const {report}=await projectDocument(project,{...inlineReading(project),binding:true,passages:true},rev,async g=>{
      if(g.name.startsWith('map-'))return [
        a+'|A|条目|保存|成员|条目|编号|编辑页|已填写|提交',
        b+'|R|编号|编辑页|已保存',c+'|R|编号|详情页|已保存'].join('\n')
      if(g.name.startsWith('ownership-'))return acceptOwners(g)!
      if(g.name.startsWith('interfaces-')){
        assert.notEqual(mode,'disjoint')
        return a+'|I|编辑页|保存接口|sync|1|'+b+'.1'
      }
      if(g.name.startsWith('verify-journeys-'))return assignments(g.prompt).map(x=>x.key+'|Y').join('\n')
      return 'SKIP'
    })
    assert.equal(report.handoffs?.selected.length,mode==='unique'?1:0,mode)
  }
})

test('复合字段用原句片段和已核准的动作前提，拒绝跨操作借用和把展示当成来源或约束',async()=>{
  const project=fixture(),rev={round:0,edits:0,lines:[
    '成员从会话取得编号；名称不超过十字；重复时提示已存在。 F1:1 F2:1-3',
    '详情页展示序列号；状态只读。 F1:2 F3:1']}
  const [a,b]=[1,2].map(addresses(rev).key)
  const {report,candidates}=await projectDocument(project,{...inlineReading(project),binding:true,passages:true},rev,async g=>{
    if(g.name.startsWith('map-'))return [a+'|A|条目|保存|成员|条目|编号|编辑页|新建时|提交',
      b+'|A|条目|查看|成员|条目|编号|详情页|有编号|打开'].join('\n')
    if(g.name.startsWith('ownership-'))return acceptOwners(g)!
    if(g.name.startsWith('fields-')){
      const [a,b,c,d]=Array.from(g.prompt.matchAll(/^\[(\d+)\]/gm),m=>m[1])
      return [a+'|D|session|编号',b+'|R|名称|^',c+'|F|conflict|重复时',
        b+'|R|序列号|^','999999999|R|名称|^',d+'|F|success|^',a+'|D|session|^',
        d+'|D|existing|序列号',d+'|R|序列号|^'].join('\n')
    }
    if(g.name.startsWith('placement-'))return 'KEEP|1,2,3,5,6'
    return 'SKIP'
  })
  assert.equal(report.fields.proposed,6)
  assert.equal(report.fields.confirmed,5)
  assert.equal(report.fields.incomplete,2)
  assert.equal(report.fields.selected.length,3)
  const {knowledge}=await analyze(project,'B-bind-fields',candidates!)
  assert.equal(knowledge.contexts[0].data_dependencies![0].data,'编号')
  assert.equal(knowledge.rules[0].when,'新建时')
  assert.equal(knowledge.rules[0].effect,'名称不超过十字；')
  assert.equal(knowledge.behaviors[0].observations[0].outcome,'conflict')
  assert.equal(knowledge.behaviors[1].observations.length,0)
})

test('仅从核准反馈的重复整句中分出显式条件，保留原句、限定和后续分支',async()=>{
  const project=fixture()
  const lines=['无结果时，页面显示空列表，否则显示名称','页面实时显示名称','无结果时记录日志','无结果时不显示分页']
    .map((text,i)=>text+'；可继续编辑。 F1:'+(i%3+1)+' F2:1-3')
  const rev={lines,round:0,edits:0},keys=addresses(rev)
  const {report,candidates}=await projectDocument(project,{...inlineReading(project),binding:true,passages:true},rev,async g=>{
    if(g.name.startsWith('map-'))return lines.map((_,i)=>keys.key(i+1)+'|A|条目|查看'+i+'|成员|条目|编号|详情页|有编号|查看').join('\n')
    if(g.name.startsWith('ownership-'))return acceptOwners(g)!
    if(g.name.startsWith('fields-')){
      return Array.from(g.prompt.matchAll(/^\[(\d+)\] (.+)；$/gm),m=>m[1]+'|F|empty|'+m[2]).join('\n')
    }
    if(g.name.startsWith('placement-'))return 'KEEP|1,2,3'
    return 'SKIP'
  })
  assert.equal(report.fields.proposed,4)
  assert.equal(report.fields.confirmed,3)
  assert.equal(report.fields.separated,1)
  assert.equal(report.fields.incomplete,2)
  const {knowledge}=await analyze(project,'B-trigger',candidates!)
  const observations=knowledge.behaviors.flatMap(b=>b.observations)
  assert.equal(observations.length,1)
  assert.equal(observations[0].when,'无结果时')
  assert.equal(observations[0].what,'无结果时，页面显示空列表，否则显示名称；')
})

test('旅程仅在候选全部重复同一动作时纠正一次，纠正需独立终点和核实',async()=>{
  const project=fixture(),rev={round:0,edits:0,lines:[
    '成员填写名称保存，返回编号。 F1:1 F2:2',
    '保存成功后携带编号打开概览；概览显示对应名称。 F1:1-2']}
  const [a,b]=[1,2].map(addresses(rev).key)
  const self=b+'|J|保存后回查|@'+b+'|S1|@'+b+'|E2'
  const path=b+'|J|保存后回查|@'+a+'|S1{编号}|@'+b+'|E2'
  for(const mode of ['valid','legacy','skip','reject','again','repair']){
    let repairs=0,verified=0
    const {report}=await projectDocument(project,{...inlineReading(project),binding:true,passages:true,
      repairJourneys:mode!=='legacy'},rev,async g=>{
      if(g.name.startsWith('map-'))return [
        a+'|A|条目|保存|成员|条目|编号|编辑页|填写名称|提交',
        b+'|A|条目|打开概览|成员|条目|编号|概览页|已保存|打开'].join('\n')
      if(g.name.startsWith('ownership-'))return acceptOwners(g)!
      if(g.name.startsWith('journeys-'))return mode==='skip'?'SKIP':mode==='valid'?self+'\n'+path:self
      if(g.name.startsWith('repair-journeys-')){
        repairs++
        assert.ok(g.prompt.includes('必须从本组 @'+b+'、@'+a))
        assert.ok(g.prompt.includes('[E2]概览显示对应名称。'))
        return mode==='again'?self:[path,path.replace('E2','E1'),path.replace('E2','E1-2')].join('\n')
      }
      if(g.name.startsWith('verify-journeys-')){
        const checks=assignments(g.prompt)
        assert.equal(checks.length,1)
        verified++
        return checks[0].key+(mode==='reject'?'|N':'|Y')
      }
      return 'SKIP'
    })
    assert.equal(repairs,Number(['repair','reject','again'].includes(mode)),mode)
    assert.equal(verified,Number(['repair','reject','valid'].includes(mode)),mode)
    assert.equal(report.handoffs?.selected.filter(s=>s.kind==='J').length,Number(['repair','valid'].includes(mode)),mode)
  }
})
