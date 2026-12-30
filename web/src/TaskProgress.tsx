import type {Job,TaskPhase,Version} from '../../shared/domain'
import {useEffect,useState,type ReactNode,type Ref} from 'react'
import {Check,Clock3,Undo2,X} from 'lucide-react'
import {Alert,busy,Link,Spinner,Status,taskStatuses,time,useApp} from './core'
import {Snapshot} from './Snapshot'
import {duration,stageDuration,phaseNames,stepNames,surveyProgress,taskProgress,type StageRecord} from './task-progress'
import {jobOutcome,libraryQueue} from './workflow'
import {ModelToggle} from './TaskActions'

type State='past'|'current'|'future'|'stopped'
const stateOf=(job:Job,index:number,current:number):State=>
  index<current?'past':index!==current?'future':busy(job)?'current':'stopped'

function Marker({value,state}:{value:number;state:State}) {
  return <span className="step-mark" aria-hidden="true">{state==='past'?<Check/>:state==='stopped'?<X/>:value}</span>
}

function Elapsed({job}:{job:Job}){
  const active=busy(job)&&!job.pausedAt
  const [now,tick]=useState(Date.now)
  useEffect(()=>{
    if(!active)return
    const timer=setInterval(()=>tick(Date.now()),1000)
    return ()=>clearInterval(timer)
  },[active])
  const since=Date.parse(job.startedAt??job.createdAt)
  const end=job.pausedAt??job.endedAt
  return <span className="task-elapsed"><Clock3/>{busy(job)?job.startedAt?'已运行':'已等待':job.startedAt?'用时':'等待'}
    {' '}{duration((end?Date.parse(end):now)-since-(job.pausedMs??0))}</span>
}

function phaseStatus(job:Job,phase:TaskPhase,state:State){
  if(state==='future'){
    if(!busy(job))return '未执行'
    if(phase==='review')return '最多 '+job.input.settings.rounds+' 轮'
    return '待开始'
  }
  if(state==='stopped')return taskStatuses[job.status]
  if(state==='current'){
    if(job.status==='paused')return '已暂停'
    if(job.status==='queued'||job.retryAt)return '等待中'
    if(phase==='write'&&job.total&&job.completed!=null)return '第 '+Math.min(job.completed+1,job.total)+' / '+job.total+' 批'
    if(phase==='review'&&job.total&&job.completed!=null)return '第 '+Math.min(job.total,job.completed+1)+' 轮'
    if(phase==='map'&&job.conversion){
      const {steps,step}=job.conversion
      return '第 '+(steps.indexOf(step)+1)+' / '+steps.length+' 步'
    }
    return '进行中'
  }
  if(phase==='write'&&job.writing)return '完成 '+job.writing.lines.length+' 批'
  if(phase==='map'&&job.conversion)return '完成 '+job.conversion.steps.length+' 步'
  if(phase==='review'&&job.reviewEdits?.length)return '完成 '+job.reviewEdits.length+' 轮'
  if(phase==='restore'&&job.restored)return '复用 '+job.restored+' 次结果'
  return '已完成'
}

export function PhaseRail({job,selected,selectedButton,onSelect,onCancel}:{
  job:Job;selected?:TaskPhase;selectedButton:Ref<HTMLButtonElement>;onSelect:(phase?:TaskPhase)=>void;onCancel:()=>void
}) {
  const {phases,index,completed}=taskProgress(job)
  return <section className="panel phase-panel" aria-label="执行进度">
    <span className="sr-only" role="status">{taskStatuses[job.status]}{busy(job)&&'，'+jobOutcome(job)}</span>
    <div className="split phase-head">
      <div className="inline">
        <h2>执行进度</h2><span>已完成 {completed} / {phases.length} 个阶段</span>
        {completed>0&&<small className="phase-hint" aria-live="polite">
          {selected?'正在回看「'+phaseNames[selected]+'」':'点击已完成阶段查看详情'}
        </small>}
      </div>
      <div className="inline">
        <Elapsed job={job}/>
        <ModelToggle job={job} mode={job.input.settings.mode}/>
        {busy(job)&&<button className="text cancel-task" onClick={onCancel}>{job.status==='queued'&&!job.startedAt?'取消排队':'取消任务'}</button>}
      </div>
    </div>
    {job.status==='paused'&&<div className="pause-note" role="status">
      <strong>已暂停新的模型请求</strong>
      <span>{job.inFlight?job.inFlight+' 个已发出的请求仍在处理，可能产生用量。':'继续后沿用当前进度和剩余请求额度。'}</span>
    </div>}
    <ol className="phase-rail">{phases.map((phase,i)=>{
      const state=stateOf(job,i,index)
      const pressed=phase===selected
      const target=state==='past'&&!pressed?phase:undefined
      const label=<>
        <Marker value={i+1} state={state}/>
        <span><strong>{phaseNames[phase]}</strong><small>{phaseStatus(job,phase,state)}</small></span>
      </>
      return <li key={phase} className={state} aria-current={state==='current'?'step':undefined}>
        {state==='past'||(selected&&i===index)?
          <button type="button" ref={pressed?selectedButton:undefined} className="phase-node" aria-controls="phase-detail"
            aria-expanded={state==='past'?pressed:undefined}
            title={target?'查看「'+phaseNames[phase]+'」详情':pressed?'收起阶段详情':'返回任务进度'}
            onClick={()=>onSelect(target)}>{label}</button>:
          <span className="phase-node">{label}</span>}
      </li>
    })}</ol>
  </section>
}

function BatchMeter({label,completed,total}:{label:string;completed:number;total:number}) {
  return <span className="batch-meter">
    <progress aria-label={label+'已完成批次'} value={completed} max={total}/>
    <span>已完成 <b>{completed} / {total}</b> 批</span>
  </span>
}

type Step={label:string;detail?:string;count?:{completed:number;total:number}}
function Steps({job,items,current}:{job:Job;items:Step[];current:number}){
  return <ol className="execution-steps">{items.map(({label,detail,count},i)=>{
    const state=stateOf(job,i,current)
    const running=state==='current'&&job.status==='running'&&!job.retryAt
    const status=state==='past'?'已完成':state==='future'?(busy(job)?'待处理':'未执行'):state==='stopped'||job.status==='paused'?taskStatuses[job.status]:running?'进行中':'等待中'
    return <li key={label} className={state} aria-current={state==='current'?'step':undefined}>
      <Marker value={i+1} state={state}/>
      <span className="step-title">{label}{detail&&<small>{detail}</small>}</span>
      {count&&state!=='past'?<BatchMeter label={label} {...count}/>:count&&<small>{count.completed} 批</small>}
      <span className={state==='future'&&items.length>3?'sr-only':'step-state'}>{running&&<Spinner/>}{status}</span>
    </li>
  })}</ol>
}

function Conversion({job,complete=false}:{job:Job;complete?:boolean}){
  const {step,steps,document,documents,batches}=job.conversion!
  const at=complete?steps.length:steps.indexOf(step)
  return <>
    <div className="split step-heading">
      <h2>转换知识结构</h2>
      <small>{documents>1&&<>第 {document} / {documents} 份正文 · </>}{complete?'共 '+steps.length+' 步':'第 '+(at+1)+' / '+steps.length+' 步'}</small>
    </div>
    <Steps job={job} current={at} items={steps.map(key=>({label:stepNames[key],count:batches[key]}))}/>
  </>
}

function Writing({job,complete=false}:{job:Job;complete?:boolean}){
  const total=complete?job.writing!.lines.length:job.total!,completed=complete?total:job.completed??0
  const survey=surveyProgress(job)
  const items=survey?.items??Array.from({length:total},(_,i)=>{
    const targets=job.writing?.targets[i],lines=job.writing?.lines[i]
    const detail=[targets?targets+' 组目标':'',lines===0?'无新增正文':lines?'归纳 '+lines+' 行正文':''].filter(Boolean).join(' · ')
    return {label:'第 '+(i+1)+' 批',detail}
  })
  return <>
    <div className="split step-heading">
      <h2>归纳产品知识</h2>{complete?<small>共 {total} 批 · {survey?
        survey.notes.toLocaleString()+' 条调查笔记 · '+survey.edited.toLocaleString()+' 条合稿记录':
        job.writing!.lines.reduce((a,b)=>a+b,0).toLocaleString()+' 行正文'}</small>:
        <BatchMeter label="归纳产品知识" completed={completed} total={total}/>}
    </div>
    <Steps job={job} items={items} current={completed}/>
  </>
}

function Waiting({job}:{job:Job}){
  const {info}=useApp()
  const queue=libraryQueue(info.jobs,job.library)
  const position=queue.findIndex(j=>j.id===job.id)
  const ahead=position>0?queue[0]:info.jobs.findLast(j=>j.id!==job.id&&j.status==='running')
  const limit=job.status==='queued'||job.retryAt&&job.rateUntil&&job.rateUntil>=job.retryAt
  if(job.retryAt)return <Alert tone="warn">
    <strong>{limit?'模型服务限流':'模型请求暂时失败'}</strong> · 最早于 {time(new Date(job.retryAt).toISOString(),true)} 自动重试。已保存的进度会保留。
  </Alert>
  return <>
    <div className="split step-heading">
      <h2>{position>0?'前面还有 '+position+' 个同库任务':'排队中'}</h2>
      {position>0&&<strong>本库顺序 {position+1} / {queue.length}</strong>}
    </div>
    <p className="subtle">
      {ahead?.status==='paused'?'队首任务已暂停。等它结束或取消后，后续任务将依次开始。':'轮到本任务时将自动开始，排队期间不会调用模型。'}
      {ahead&&<> <Link to={'/tasks/'+ahead.id}>{ahead.status==='paused'?'查看暂停任务':'查看前面的任务'}</Link></>}
    </p>
    <Snapshot summary={job.input.summary}/>
    <p className="background-hint">已锁定以上代码提交。关闭页面不影响排队。</p>
  </>
}

const explanation:Record<TaskPhase,string>={
  snapshot:'核对仓库提交与选中的文件范围，确保与下发时一致。',restore:'正在校验上次保存的模型结果与读码证据。',
  plan:'正在查找用户入口、业务流程和相关代码，按业务目标分配归纳批次。',
  static:'从所选仓库提取页面、路由和接口规则。',write:'正在按业务目标分批整理产品知识。',
  review:'按原始代码复查正文，未发现需要修订的内容时提前结束。',
  map:'正在将已核对的正文转换为可检索的知识条目。',validate:'正在核对生成的页面和引用的代码证据。'
}

export function StageDetail({job}:{job:Job}){
  const {phase}=taskProgress(job)
  const waiting=job.status==='queued'&&!job.retryAt
  const reviewing=phase==='review'&&job.total&&job.completed!=null
  const stopped=!busy(job)
  if(stopped&&!(phase==='map'&&job.conversion||phase==='write'&&job.total||reviewing))return null
  return <section className="panel stage-detail">
    {(waiting||job.status!=='paused'&&busy(job)&&!!job.retryAt)&&<Waiting job={job}/>}
    {!waiting&&(phase==='map'&&job.conversion?<Conversion job={job}/>:
      phase==='write'&&job.total?<Writing job={job}/>:
      <>
        <div className="split step-heading"><h2>{phase?phaseNames[phase]:'准备解析'}</h2>
          {reviewing&&<strong>第 {Math.min(job.completed!+1,job.total!)} 轮 · 最多 {job.total} 轮</strong>}
        </div>
        {!stopped&&job.status!=='paused'&&phase&&<p className="subtle">{explanation[phase]}</p>}
        {reviewing&&<Steps job={job} current={job.completed!} items={Array.from({length:job.total!},(_,i)=>({label:'第 '+(i+1)+' 轮'}))}/>}
        {!phase&&<p className="subtle">{job.stage}</p>}
      </>)}
    {job.status==='running'&&!job.retryAt&&<p className="background-hint">{phase==='map'&&job.conversion?
      '各步的批次数随处理结果更新。关闭页面后任务仍会继续。':'关闭页面后，任务仍会在后台执行。'}</p>}
  </section>
}

function PhaseResult({job,phase,version,reviewContent}:{
  job:Job;phase:TaskPhase;version?:Version;reviewContent:ReactNode
}){
  if(phase==='write'&&job.writing?.lines.length)return <Writing job={job} complete/>
  if(phase==='map'&&job.conversion)return <Conversion job={job} complete/>
  const heading=<h2>{phaseNames[phase]}</h2>
  const {summary}=job.input
  if(phase==='snapshot')return <>{heading}<Snapshot summary={summary}/></>
  if(phase==='restore'&&job.restored)return <>{heading}
    <p className="subtle">从原快照复用 {job.restored} 次模型结果，复用部分不计入本次请求用量。</p>
  </>
  if(phase==='plan'){
    const survey=surveyProgress(job)
    if(survey)return <>{heading}<p className="subtle">源码分为 {survey.groups} 组，每组进行三次独立调查和一次合稿。</p></>
    const targets=job.writing?.targets
    if(targets?.some(Boolean))return <>
      <div className="split step-heading">{heading}<small>共 {targets.reduce((a,b)=>a+b,0)} 组目标</small></div>
      <dl className="phase-targets">{targets.map((n,i)=><div key={i}><dt>第 {i+1} 批</dt><dd>{n?n+' 组目标':'未单独列出'}</dd></div>)}</dl>
    </>
  }
  if(phase==='review'){
    const rounds=job.reviewEdits?.length?job.reviewEdits.map((edits,i)=>({round:i+1,edits})):job.reviews
    if(rounds?.length)return <>
      <div className="split step-heading">{heading}<small>实际 {rounds.length} 轮 · 上限 {job.input.settings.rounds} 轮</small></div>
      {reviewContent||<Steps job={job} current={rounds.length} items={rounds.map(({round,edits})=>({
        label:'第 '+round+' 轮',detail:edits?'修订 '+edits+' 条记录':'未提出新修订'
      }))}/>}
    </>
    if(reviewContent)return <>{heading}{reviewContent}</>
  }
  if(phase==='static')return <>{heading}
    <p className="subtle">已从 {summary.reports.length} 个仓库的 {summary.files.toLocaleString()} 个文件提取入口与规则。</p>
    <dl className="facts">{summary.reports.map(r=><div key={r.key}>
      <dt>{r.key}</dt><dd>{r.adapter==='angular'?'Angular':r.adapter==='openapi'?'OpenAPI':'源码'} · {r.selected} 个文件</dd>
    </div>)}</dl>
  </>
  if(phase==='validate')return <>{heading}
    <p className="subtle">生成的页面与代码证据已通过校验。{version&&Number.isFinite(version.cited)&&
      <>本次产出包含 {version.counts.capabilities} 项功能，引用 {version.cited} 个文件。</>}</p>
  </>
  return <>{heading}<p className="subtle">本次任务没有保存该阶段的详细数据。</p></>
}

export function PastStage({job,record,version,reviewContent,onReturn}:{
  job:Job;record:StageRecord;version?:Version;reviewContent:ReactNode;onReturn:()=>void
}){
  const {phase,start,end}=record
  const elapsed=start&&end?stageDuration(job,start,end):undefined
  const active=busy(job)
  const label=active?'回到当前阶段':job.status==='done'?'收起详情':job.status==='failed'?'回到失败阶段':'回到停止位置'
  return <section className="panel stage-detail past-detail" aria-label={phaseNames[phase]+'详情'}>
    <div className="split phase-context">
      <div className="inline">
        <Status tone="green">已完成</Status>
        {start?<time dateTime={start}>{time(start,true)} 开始</time>:!!job.restored&&<span>沿用原任务记录</span>}
        {elapsed!=null&&elapsed>=0&&<span>用时 {duration(elapsed)}</span>}
      </div>
      <button type="button" className="text" onClick={onReturn}>{job.status==='done'?<X/>:<Undo2/>}{label}</button>
    </div>
    <PhaseResult job={job} phase={phase} version={version} reviewContent={reviewContent}/>
    {active&&job.status!=='paused'&&(job.retryAt?<Waiting job={job}/>:<p className="background-hint live-stage">
      <Spinner/>正在执行<span>{jobOutcome(job)}</span>
    </p>)}
  </section>
}

export function ExecutionLog({job}:{job:Job}){
  const written=job.writing&&job.writing.lines.length===job.writing.targets.length&&!job.input.comparison&&job.phase!=='write'
  const converted=job.conversion&&(job.phase==='validate'||job.status==='done')
  return <details className="panel task-disclosure">
    <summary>执行记录 <small>{job.events.length} 条</small></summary>
    {written&&<Writing job={job} complete/>}
    {converted&&<Conversion job={job} complete/>}
    {(written||converted)&&<h3>阶段时间</h3>}
    <ol className="events">{job.events.map((e,i)=><li key={i}><span>{e.stage}</span>
      <time dateTime={e.at}>{time(e.at,true)}</time></li>)}</ol>
    {job.error&&<small className="wrap">{job.error}</small>}
    {job.checkpoint&&<small className="wrap">最近断点 · {job.checkpoint.stage} {job.checkpoint.name} · 已保存 {job.checkpoint.turns} 次模型结果</small>}
  </details>
}
