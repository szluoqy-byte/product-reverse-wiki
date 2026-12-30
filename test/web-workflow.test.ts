import {test} from 'node:test'
import assert from 'node:assert/strict'
import type {Check,Job,JobInput,Library,Model,Source,Version} from '../shared/domain.ts'
import {completedStage,duration,stageDuration,surveyProgress,taskProgress} from '../web/src/task-progress.ts'
import {scopeFilter} from '../shared/scope.ts'
import {busy,canPause,copyOptions,current,initialChoices,jobOutcome,matchesSelection,pendingVersion,readiness,selectedSources,validBudget} from '../web/src/workflow.ts'

const source:Source={key:'app',path:'/app',repository:'app',adapter:'source',github:false,include:[]}
const agent={mode:'agent',modelId:'',localOnly:false} as const
const model:Model={id:'a',name:'A',model:'local',endpoint:'http://localhost',local:true,enabled:true,
  revision:1,hasKey:false,parallel:2,timeout:300,testedAt:'2026-07-01'}
const info={defaultModel:model.id,models:[model]}
const taskInput=(rounds:number):JobInput=>({
  config:{product:'x',repos:{}},summary:{snapshot_id:'s',files:1,lines:1,chunks:1,reports:[]},
  settings:{...agent,rounds,parallel:1,maxCalls:null},model,promptVersion:null
})

test('三视角任务区分分组、调查笔记和合稿记录，保留旧版目标计数',()=>{
  const input=taskInput(1),writing={targets:Array(8).fill(1),lines:[2,0,3,4,1]}
  input.promptVersion='general-author.v2/typed-projection.v2.4/final.v1/index.v9'
  assert.equal(surveyProgress({input,writing}),undefined)
  input.promptVersion='general-author.v2/typed-projection.v2.4/final.v1/index.v12.views'
  assert.equal(surveyProgress({input}),undefined)
  const progress=surveyProgress({input,writing})!
  assert.deepEqual([progress.groups,progress.notes,progress.edited],[2,6,4])
  assert.equal(progress.items[1].detail,'0 条调查笔记')
  assert.deepEqual(progress.items[3],{label:'第 1 组 · 合稿',detail:'4 条合稿记录'})
  assert.equal(progress.items[4].label,'第 2 组 · 操作与反馈')
  assert.equal(progress.items[5].detail,undefined)
})

test('进度按解析方式、复查轮数、续跑和对比任务区分实际阶段',()=>{
  const input=taskInput(0)
  const job={input,events:[],stage:'等待解析',status:'queued' as const}
  assert.deepEqual(taskProgress(job),{phases:['snapshot','plan','write','map','validate'],index:-1,phase:undefined,completed:0})
  input.settings.rounds=3
  assert.deepEqual(taskProgress({...job,resumeAt:4,phase:'restore'}).phases,
    ['snapshot','restore','plan','write','review','map','validate'])
  input.comparison={source:'original',build:'final',edits:[2,0]}
  assert.deepEqual(taskProgress({...job,resumeAt:2}).phases,['snapshot','restore','map','validate'])
  delete input.comparison
  input.settings.mode='static'
  const done=taskProgress({...job,status:'done'})
  assert.deepEqual(done.phases,['snapshot','static','validate'])
  assert.equal(done.completed,3)
  assert.equal(done.phase,undefined)
  assert.equal(duration(61900),'1 分 1 秒')
})

test('历史失败记录只推断最后阶段，列表区分正文批次、复查上限和当前转换步骤',()=>{
  const input=taskInput(2)
  const events=['核对代码快照','转换知识结构（map-0-1） · 重试','解析失败'].map(stage=>({stage,at:''}))
  const old=taskProgress({input,status:'failed',stage:'解析失败',events})
  assert.equal(old.phase,'map')
  assert.equal(old.completed,4)
  const job={status:'running' as const,stage:'归纳产品知识',completed:1,total:3}
  assert.equal(jobOutcome({...job,phase:'write'}),'归纳产品知识 · 已完成 1 / 3 批')
  assert.equal(jobOutcome({...job,phase:'review'}),'复查正文 · 第 2 轮，最多 3 轮')
  assert.equal(jobOutcome({...job,phase:'map',conversion:{document:1,documents:1,step:'ownership',
    steps:['extract','ownership'],batches:{extract:{completed:8,total:8},ownership:{completed:1,total:2}}}}),
    '转换知识结构 · 核对条目归属 1 / 2 批')
})

test('回看归纳沿用阶段起止时间，不受重试、转换推进或任务结束影响',()=>{
  const input=taskInput(2)
  const events=['自主发现与规划','归纳产品知识','归纳产品知识（part-2） · 重试','归纳产品知识','自主复查正文','转换知识结构']
    .map((stage,i)=>({stage,at:new Date(i*1000).toISOString()}))
  const job={input,events,status:'running',phase:'map',stage:'转换知识结构'} as const
  const writing={phase:'write',start:events[1].at,end:events[4].at}
  assert.deepEqual(completedStage(job,'write'),writing)
  assert.equal(taskProgress(job).phase,'map')
  for(const key of [null,'map','validate','static','restore','unknown'])assert.equal(completedStage(job,key),undefined)
  const validate={stage:'校验页面与证据',at:new Date(8000).toISOString()}
  const ended={...job,phase:'validate' as const,status:'done' as const,events:[...events,validate],endedAt:new Date(9000).toISOString()}
  assert.deepEqual(completedStage(ended,'write'),writing)
  assert.deepEqual(completedStage(ended,'map'),{phase:'map',start:events[5].at,end:validate.at})
  assert.deepEqual(completedStage(ended,'validate'),{phase:'validate',start:validate.at,end:ended.endedAt})
})

test('中断和断点恢复任务只开放已完成的阶段，跳过的阶段不编造用时',()=>{
  const input=taskInput(0)
  const events=['核对代码快照','恢复原快照与读码证据','已恢复 5 次模型结果','转换知识结构','服务中断']
    .map((stage,i)=>({stage,at:new Date(i*1000).toISOString()}))
  const job={input,events,status:'interrupted',stage:'服务中断',resumeAt:5} as const
  assert.deepEqual(completedStage(job,'write'),{phase:'write'})
  assert.deepEqual(completedStage(job,'restore'),{phase:'restore',start:events[1].at,end:events[3].at})
  for(const key of ['review','map','validate'])assert.equal(completedStage(job,key),undefined)
  assert.equal(completedStage({...job,events:[],status:'queued',stage:'等待解析'},'snapshot'),undefined)
  input.comparison={source:'source',build:'final',edits:[1,0]}
  assert.equal(completedStage(job,'write'),undefined)
})

test('任务只能进入允许范围的父目录，不能全选父目录或被排除的子树',()=>{
  const {visible,allows}=scopeFilter({include:['src/app','src/main.ts'],exclude:['src/app/config']})
  assert.equal(visible('src',false),true)
  assert.equal(visible('src',true),false)
  assert.equal(allows('src'),false)
  assert.equal(allows('src/main.ts'),true)
  assert.equal(allows('src/app'),true)
  assert.equal(allows('src/app/config2/page.ts'),true)
  assert.equal(visible('src/app/config',false),false)
  assert.equal(visible('src/app/config/secret',true),false)
  assert.equal(visible('src/app2',false),false)
  assert.equal(scopeFilter({include:[]}).allows('new/items.js'),true)
})

test('新任务只选择已配置的仓库，临时范围保留库内排除项，并拒绝不匹配的检查结果',()=>{
  const app={...source,include:['src'],exclude:['src/private']}
  const saved=[app,{...source,key:'api'},{...source,key:'old',path:''}]
  const choices=initialChoices(saved)
  assert.deepEqual(selectedSources(saved,choices).map(r=>r.key),['app','api'])
  assert.deepEqual(selectedSources(saved,choices.map(c=>({...c,selected:false}))),[])
  const selected=selectedSources(saved,[{...choices[0],include:['src/app'],exclude:['src/app/test']},{...choices[1],selected:false}])
  assert.deepEqual(selected,[{...app,include:['src/app'],exclude:['src/private','src/app/test']}])
  assert.deepEqual(initialChoices(saved),choices)
  const report={key:'app',adapter:source.adapter,commit:'abc',selected:1,tracked:3,unmatched:[],include:['src/app'],exclude:['src/app/test','src/private']}
  const check:Check={summary:{snapshot_id:'s',files:1,lines:1,chunks:1,reports:[report]},settings:{...agent,maxCalls:null,parallel:1,rounds:1}}
  assert.equal(matchesSelection(selected,check),true)
  assert.equal(matchesSelection([app],check),false)
  assert.equal(matchesSelection([{...selected[0],exclude:[]}],check),false)
  check.summary.reports.push({...report,key:'api'})
  assert.equal(matchesSelection(selected,check),false)
})

test('任务准备时分别提示仓库、解析器和连接问题，没有模型仍可在本机检查',()=>{
  const noModels={defaultModel:'',models:[]}
  assert.match(readiness([],agent,noModels).sourceIssue,/添加代码仓库/)
  assert.match(readiness([{...source,path:' '}],agent,info).sourceIssue,/app/)
  const result=readiness([source],agent,noModels)
  assert.equal(result.sourceIssue,'')
  assert.equal(result.parserIssue,'')
  assert.match(result.connectionIssue,/模型连接/)
  const local={...agent,mode:'static'} as const
  assert.match(readiness([source],local,noModels).parserIssue,/app/)
  assert.deepEqual(readiness([{...source,adapter:'openapi'}],local,noModels),
    {sourceIssue:'',parserIssue:'',connectionIssue:'',model:undefined})
})

test('模型连接沿用默认值，指定连接失效、停用、未测试或违反本机限制时都有提示',()=>{
  assert.equal(readiness([source],agent,info).model,model)
  assert.equal(readiness([source],agent,info).connectionIssue,'')
  assert.equal(readiness([source],{...agent,modelId:'removed'},info).model,undefined)
  const issue=(patch:Partial<Model>)=>readiness([source],{...agent,localOnly:true},
    {...info,models:[{...model,...patch}]}).connectionIssue
  assert.match(issue({enabled:false}),/停用/)
  assert.match(issue({testedAt:undefined}),/测试/)
  assert.match(issue({local:false}),/本机/)
})

test('不限请求次数需明确选择，填写一半的自定义上限不能视为不限',()=>{
  for(const n of [null,1,80,1000])assert.ok(validBudget(n))
  for(const n of ['',0,-1,1.1,1001,NaN] as const)assert.ok(!validBudget(n))
})

const version=(id:string,createdAt:string):Version=>({
  id,createdAt,mode:'static',snapshot:id,repos:[],gaps:[],gapCount:0,followUp:0,files:10,cited:5,
  counts:{capabilities:5,objects:0,journeys:1,contexts:0,rules:0,behaviors:0,relations:0,interactions:0}
})

test('已发布库保留默认阅读版本，单独显示新草稿，回退之后不再提示早期草稿',()=>{
  const draft=version('draft','2026-07-03')
  const live={...version('live','2026-07-01'),label:'V1',releasedAt:'2026-07-02'}
  const lib={versions:[draft,live,version('old','2026-06-30')],current:live.id,history:[]}
  assert.equal(current(lib),live)
  assert.equal(pendingVersion(lib),draft)
  const restore={at:'2026-07-04',id:live.id,previous:'v2',restore:true}
  assert.equal(pendingVersion({...lib,history:[restore]}),undefined)
})

test('任务显示零进度、续跑机会和最后一轮产出',()=>{
  assert.ok(busy({status:'queued'}))
  assert.equal(jobOutcome({status:'running',stage:'读码',completed:0,total:3}),'读码 · 0 / 3')
  const checkpoint={turns:2,batches:1,stage:'读码',name:'plan',reading:false}
  assert.match(jobOutcome({status:'failed',stage:'失败',error:'超时',checkpoint}),/断点.*超时/)
  assert.equal(jobOutcome({status:'done',stage:'完成',buildIds:['first','last'],reused:true},
    {versions:[version('last','2026-07-02')]}),'复用 · 5 项功能 · 1 条旅程')
})

test('暂停保留进行中的阶段和批次信息，静态解析和待启动任务没有暂停入口',()=>{
  const job={status:'paused',phase:'write',stage:'归纳产品知识',total:3,completed:2} as const
  const at=(ms:number)=>new Date(ms).toISOString()
  const events=[{stage:'暂停模型请求',at:at(500)},{stage:'继续模型请求',at:at(3000)}]
  assert.equal(stageDuration({events},at(100),at(4500)),1900)
  assert.equal(stageDuration({events},at(1000),at(4000)),1000)
  assert.ok(busy(job))
  assert.equal(jobOutcome(job),'归纳产品知识 · 已完成 2 / 3 批')
  assert.equal(taskProgress({...job,input:taskInput(0),events:[]}).phase,'write')
  assert.equal(canPause({status:'running'},'static'),false)
  assert.equal(canPause({status:'queued'},'agent'),false)
  assert.equal(canPause({status:'running',phase:'validate'},'agent'),false)
  assert.equal(canPause({status:'running',phase:'map'},'agent'),true)
})

test('复制只选原有仓库和范围，保留新的排除与本机限制，路径变化后拒绝套用',()=>{
  const input=taskInput(2)
  input.config.repos.app={...source,commit:'old',include:['src/widgets'],exclude:['src/internal','src/widgets/test']}
  const lib={id:'lib',revision:4,settings:{...input.settings,localOnly:true},sources:[
    {...source,include:['src'],exclude:['src/internal','src/secret']},{...source,key:'new'}
  ]} as Library
  const job={library:'lib',input} as Job
  const copied=copyOptions(lib,job)!
  assert.ok(copied.settings.localOnly)
  assert.equal(copied.settings.rounds,2)
  assert.deepEqual(selectedSources(lib.sources,copied.choices),[
    {...source,include:['src/widgets'],exclude:['src/internal','src/secret','src/widgets/test']}
  ])
  assert.equal(copyOptions({...lib,sources:[{...source,path:'/other'}]},job),undefined)
  assert.equal(copyOptions({...lib,sources:[{...source,include:['src/other']}]},job),undefined)
})
