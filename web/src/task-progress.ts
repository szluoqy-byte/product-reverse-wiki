import type {ConversionStep,Job,TaskPhase} from '../../shared/domain'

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
export function taskProgress(job:Pick<Job,'input'|'events'|'status'|'stage'|'phase'|'resumeAt'>){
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
  const lookup=(stage:string)=>historical[stage.split(/[（ ·]/)[0]]
  const last=job.phase??lookup(job.stage)??job.events.map(e=>lookup(e.stage)).findLast(Boolean)
  const index=job.status==='done'?phases.length:phases.indexOf(last)
  return {phases,index,phase:phases[index] as TaskPhase|undefined,completed:Math.max(0,index)}
}

export function duration(ms:number){
  const seconds=Math.max(0,Math.floor(ms/1000))
  if(seconds===0&&ms>0)return '不到 1 秒'
  if(seconds<60)return seconds+' 秒'
  if(seconds<3600)return Math.floor(seconds/60)+' 分 '+seconds%60+' 秒'
  return Math.floor(seconds/3600)+' 小时 '+Math.floor(seconds%3600/60)+' 分'
}
