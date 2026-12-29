import type {Check, Job, JobSummary, Library, Model, Settings, Source, WorkspaceInfo} from '../../shared/domain'
import {scopeFilter} from '../../shared/scope.ts'
import {stepNames} from './task-progress.ts'

export const busy=(job?:Pick<Job,'status'>)=>job?.status==='running'||job?.status==='queued'||job?.status==='paused'

// Workspace rows are newest first, while the scheduler takes the oldest job.
export const libraryQueue=(jobs:JobSummary[],library:string)=>
  jobs.filter(j=>j.library===library&&busy(j)).reverse()

export function canPause(job:Pick<Job,'status'|'phase'|'startedAt'>,mode:Settings['mode']){
  return mode==='agent'&&job.phase!=='validate'&&(job.status==='running'||job.status==='queued'&&!!job.startedAt)
}
export const current=(lib:Pick<Library,'versions'|'current'>)=>lib.versions.find(v=>v.id===lib.current)
export const recent=(lib:Library)=>current(lib)??lib.versions[0]
export function pendingVersion(lib:Pick<Library,'versions'|'current'|'history'>) {
  const released=lib.history[0]?.at??current(lib)?.releasedAt
  return lib.versions.find(v=>!v.label&&(!released||v.createdAt>released))
}

export function validBudget(value:number|''|null):value is number|null {
  return value===null||value!==''&&Number.isInteger(value)&&value>=1&&value<=1000
}

export function modelIssue(model:Model|undefined,localOnly:boolean) {
  if(!model)return '请添加或选择模型连接'
  if(!model.enabled)return '连接已停用，请启用或更换连接'
  if(localOnly&&!model.local)return '仅允许本机模型，请更换连接'
  if(!model.testedAt)return '请先测试模型连接'
  return ''
}

// A local range check is still useful when the model is unavailable.
// The service remains responsible for validating the snapshot and issuing the ticket.
export function readiness(sources:Source[],settings:Pick<Settings,'mode'|'localOnly'|'modelId'>,
  info:Pick<WorkspaceInfo,'models'|'defaultModel'>) {
  const model=settings.mode==='agent'?info.models.find(m=>m.id===(settings.modelId||info.defaultModel)):undefined
  const missing=sources.find(s=>!s.path.trim())
  const parser=settings.mode==='static'&&sources.find(s=>s.adapter==='source')
  const sourceIssue=!sources.length?'请先添加代码仓库':missing?'请填写 '+(missing.key||'新仓库')+' 的仓库路径':''
  const parserIssue=parser?'请为 '+parser.key+' 选择静态解析器':''
  const connectionIssue=settings.mode==='agent'?modelIssue(model,settings.localOnly):''
  return {model,sourceIssue,parserIssue,connectionIssue}
}

type TaskResult=Pick<Job,'status'|'stage'|'phase'|'conversion'|'retryAt'|'total'|'completed'|'error'|'checkpoint'|'buildIds'|'reused'>

export function jobOutcome(job:TaskResult,lib?:Pick<Library,'versions'>) {
  if((job.status==='running'||job.status==='paused')&&!job.retryAt){
    const {phase,conversion,completed,total}=job
    if(phase==='map'&&conversion){
      const count=conversion.batches[conversion.step]
      return '转换知识结构 · '+stepNames[conversion.step]+(count?' '+count.completed+' / '+count.total+' 批':'')
    }
    if(phase==='write'&&total&&completed!=null)return '归纳产品知识 · 已完成 '+completed+' / '+total+' 批'
    if(phase==='review'&&total&&completed!=null)return '复查正文 · 第 '+Math.min(total,completed+1)+' 轮，最多 '+total+' 轮'
  }
  if(busy(job))return job.stage+(job.total&&job.completed!=null?' · '+job.completed+' / '+job.total:'')
  if(job.status!=='done'){
    if(job.checkpoint)return '可从断点继续'+(job.error?' · '+job.error:'')
    return job.error||(job.status==='cancelled'?'未保存断点':job.stage)
  }
  const version=lib?.versions.find(v=>v.id===job.buildIds?.at(-1))
  if(!version)return '解析完成'
  return (job.reused?'复用 · ':'')+version.counts.capabilities+' 项功能 · '+version.counts.journeys+' 条旅程'
}

export type TaskChoice=Pick<Source,'key'|'adapter'> & {
  selected:boolean
  include?:string[]
  exclude?:string[]
}

export const initialChoices=(sources:Source[]):TaskChoice[]=>
  sources.map(({key,path,adapter})=>({key,adapter,selected:!!path.trim()}))

// Only carry over task choices. Never overwrite a library path, loosen its
// exclusions, or implicitly select a repository added since the original run.
export function copyOptions(lib:Library,job:Job) {
  if(job.library!==lib.id||job.input.comparison)return
  const {settings,config:{repos}}=job.input
  const choices=initialChoices(lib.sources)
  for(const choice of choices)choice.selected=false
  for(const [key,repo] of Object.entries(repos)){
    const row=lib.sources.find(r=>r.key===key)
    const choice=choices.find(c=>c.key===key)
    if(!choice||!row||row.path!==repo.path||row.repository!==repo.repository)return
    if(!repo.include.length&&row.include.length)return
    choice.selected=true
    if(settings.mode==='static')choice.adapter=repo.adapter
    if(!samePaths(repo.include,row.include)){
      if(!repo.include.every(scopeFilter(row).allows))return
      choice.include=repo.include
    }
    const extra=repo.exclude?.filter(path=>!row.exclude?.includes(path))
    if(extra?.length)choice.exclude=extra
  }
  return {revision:lib.revision,choices,settings:{...settings,localOnly:lib.settings.localOnly||settings.localOnly}}
}

export function taskRange(source:Source,choice:TaskChoice) {
  return {include:choice.include??source.include,exclude:[...(source.exclude??[]),...(choice.exclude??[])]}
}

// Rejoin the choice with the saved repository. A task draft owns no local paths or credentials.
export function selectedSources(sources:Source[],choices:TaskChoice[]) {
  return sources.flatMap(source=>{
    const choice=choices.find(c=>c.key===source.key)
    return choice?.selected?[{...source,adapter:choice.adapter,...taskRange(source,choice)}]:[]
  })
}

export const samePaths=(a:string[]=[],b:string[]=[])=>JSON.stringify([...a].sort())===JSON.stringify([...b].sort())
export function matchesSelection(sources:Source[],check:Check) {
  const reports=check.summary.reports
  return reports.length===sources.length&&sources.every(s=>{
    const row=reports.find(r=>r.key===s.key)
    return row&&row.adapter===(check.settings.mode==='agent'?'source':s.adapter)&&samePaths(row.include,s.include)&&samePaths(row.exclude,s.exclude)
  })
}
