import type {ConversionStep,Job,TaskPhase} from '../../shared/domain'

// Each source group has three independent sets of notes and one editorial pass.
// These counters precede deduplication and review, so none is a Wiki fact count.
const surveyPasses=['操作与反馈','对象与规则','协作与旅程','合稿']
export function surveyProgress({input,writing}:Pick<Job,'input'|'writing'>){
  const width=surveyPasses.length
  if(!input.promptVersion?.endsWith('/index.v12.views')||!writing?.targets.length||writing.targets.length%width)return
  let notes=0,edited=0
  const items=writing.targets.map((_,i)=>{
    const count=writing.lines[i],edit=i%width===width-1
    if(edit)edited+=count??0
    else notes+=count??0
    return {label:'第 '+(Math.floor(i/width)+1)+' 组 · '+surveyPasses[i%width],
      detail:count===undefined?undefined:count+(edit?' 条合稿记录':' 条调查笔记')}
  })
  return {groups:items.length/width,notes,edited,items}
}

export const phaseNames:Record<TaskPhase,string>={
  snapshot:'核对快照',restore:'恢复断点',static:'静态提取',plan:'发现与规划',write:'归纳产品知识',
  review:'复查正文',map:'转换知识结构',validate:'校验页面与证据'
}
export const stepNames:Record<ConversionStep,string>={
  extract:'提取知识条目',ownership:'核对条目归属',bind:'补齐缺失关联',properties:'整理对象与规则属性',
  verify:'复核修订后的归属',journeys:'关联操作与用户旅程',fields:'补充条目字段'
}

// Older jobs persisted stage changes only. Match the actual last event, without
// interpreting a checkpoint's cumulative batch count as the current step.
const historical:Record<string,TaskPhase>={
  '核对代码快照':'snapshot','恢复原快照与读码证据':'restore','静态提取入口与规则':'static',
  '自主发现与规划':'plan','归纳产品知识':'write','自主复查正文':'review','转换知识结构':'map','校验页面与证据':'validate'
}
const lookup=(stage:string)=>historical[stage.split(/[（ ·]/)[0]]
type JobProgress=Pick<Job,'input'|'events'|'status'|'stage'|'phase'|'resumeAt'>

export function taskProgress(job:JobProgress){
  const {settings,comparison}=job.input
  const phases:TaskPhase[]=['snapshot']
  if(job.resumeAt||comparison)phases.push('restore')
  if(settings.mode==='static')phases.push('static')
  else {
    if(!comparison){
      phases.push('plan','write')
      if(settings.rounds>0)phases.push('review')
    }
    phases.push('map')
  }
  phases.push('validate')
  const last=job.phase??lookup(job.stage)??job.events.map(e=>lookup(e.stage)).findLast(Boolean)
  const index=job.status==='done'?phases.length:phases.indexOf(last)
  return {phases,index,phase:phases[index] as TaskPhase|undefined,completed:Math.max(0,index)}
}

export type StageRecord={phase:TaskPhase;start?:string;end?:string}

// The displayed phase can stay fixed while the worker moves on. A retry
// within a phase is not the end of that phase. Restored work may have no
// event of its own, so never substitute the start time of the whole task.
export function completedStage(job:JobProgress&Pick<Job,'endedAt'>,requested:string|null):StageRecord|undefined {
  if(!requested)return
  const {phases,completed}=taskProgress(job)
  const phase=phases.slice(0,completed).find(p=>p===requested)
  if(!phase)return
  const first=job.events.findIndex(e=>lookup(e.stage)===phase)
  if(first===-1)return {phase}
  const next=job.events.find((event,i)=>{
    if(i<=first)return false
    const other=lookup(event.stage)
    return other&&other!==phase
  })
  const end=next?.at??(phase==='validate'&&job.status==='done'?job.endedAt:undefined)
  return {phase,start:job.events[first].at,end}
}

// The task clock and the historical phase view both exclude manual pauses.
export function stageDuration(job:Pick<Job,'events'>,start:string,end:string){
  const from=Date.parse(start),to=Date.parse(end)
  let total=to-from,pausedAt:number|undefined
  for(const event of job.events){
    if(event.stage==='暂停模型请求')pausedAt=Date.parse(event.at)
    if(event.stage==='继续模型请求'&&pausedAt!=null){
      total-=Math.max(0,Math.min(to,Date.parse(event.at))-Math.max(from,pausedAt))
      pausedAt=undefined
    }
  }
  if(pausedAt!=null)total-=Math.max(0,to-Math.max(from,pausedAt))
  return total
}

export function duration(ms:number){
  const seconds=Math.max(0,Math.floor(ms/1000))
  if(seconds===0&&ms>0)return '不到 1 秒'
  if(seconds<60)return seconds+' 秒'
  if(seconds<3600)return Math.floor(seconds/60)+' 分 '+seconds%60+' 秒'
  return Math.floor(seconds/3600)+' 小时 '+Math.floor(seconds%3600/60)+' 分'
}
