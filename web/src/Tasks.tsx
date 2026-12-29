import type {Job,Id,Library,TaskPhase} from '../../shared/domain'
import {useEffect, useRef, useState} from 'react'
import {useLocation,useNavigate} from 'react-router'
import {ArrowLeft, CircleCheck, Copy, Layers, LibraryBig, Plus, RefreshCcw, Search} from 'lucide-react'
import {Actions, Alert, api, busy, Dialog, Empty, JobStatus, libUrl, Link, modes, ReaderLink, requestLimit, setupUrl, short, Spinner, Tabs, time, useAction, useApp, useListParams, usePage} from './core'
import {jobOutcome,libraryQueue} from './workflow'
import {DeleteTask,ModelToggle} from './TaskActions'
import {Snapshot} from './Snapshot'
import {ExecutionLog,PastStage,PhaseRail,StageDetail} from './TaskProgress'
import {completedStage,phaseNames,taskProgress} from './task-progress'
import './task-detail.css'

const taskUrl=(job:Id)=>'/tasks/'+job.id
export function Tasks({lib}:{lib?:Library}) {
  const {info}=useApp()
  const {params,update}=useListParams()
  const location=useLocation()
  const filter=(['all','active','queued','paused','done','failed','cancelled'] as const).find(f=>f===params.get('filter'))??'all'
  const mode=params.get('mode')??''
  const query=params.get('q')??''
  const term=query.trim().toLowerCase()
  const libraries=new Map(info.libraries.map(l=>[l.id,l]))
  const list=info.jobs.filter(j=>!lib||lib.id===j.library)
  const groups={all:list,active:list.filter(j=>j.status==='running'),queued:list.filter(j=>j.status==='queued'),
    paused:list.filter(j=>j.status==='paused'),done:list.filter(j=>j.status==='done'),
    failed:list.filter(j=>j.status==='failed'||j.status==='interrupted'),cancelled:list.filter(j=>j.status==='cancelled')}
  const rows=groups[filter].filter(j=>(!mode||j.mode===mode)&&
    [libraries.get(j.library)?.name,j.id,j.modelName].join(' ').toLowerCase().includes(term))
  const {visible,pager}=usePage(rows)
  const reset=()=>update({filter:'',mode:'',q:''})
  return <>
    {!lib&&<div className="title-line"><h1>解析任务</h1>
      <Link className="btn primary" to={setupUrl()}><Plus/>新建任务</Link>
    </div>}
    {list.length>0&&<Tabs label="任务筛选" items={[['all','全部',list.length],['active','解析中',groups.active.length],
      ['queued','排队中',groups.queued.length],['paused','已暂停',groups.paused.length],
      ['done','已完成',groups.done.length],['failed','异常',groups.failed.length],['cancelled','已取消',groups.cancelled.length]]}
      value={filter} onChange={value=>update({filter:value==='all'?'':value})}>
      <div className="task-filters">
        <select aria-label="筛选解析方式" value={mode} onChange={e=>update({mode:e.target.value})}>
          <option value="">全部方式</option><option value="agent">全产品解析</option><option value="static">静态提取</option>
        </select>
        <label className="search"><Search/><input type="search" value={query} aria-label="搜索任务"
          placeholder={lib?'搜索任务编号或模型':'搜索知识库、编号或模型'} onChange={e=>update({q:e.target.value})}/></label>
      </div>
    </Tabs>}
    {!list.length?<Empty icon={Layers} title="还没有解析任务" actions={!lib&&<Link to="/" className="btn">管理知识库</Link>}>
      点击「新建任务」勾选仓库和解析范围，选择解析方式。确认下发后可在这里跟踪进度、预览草稿。
    </Empty>:!rows.length?<Empty icon={Search} title="没有匹配的任务" actions={<button onClick={reset}>清除筛选</button>}/>:
    <div className="table-wrap task-table"><table>
      <thead><tr><th>{lib?'任务编号':'知识库 / 任务编号'}</th><th>解析方式</th><th>状态与结果</th><th>创建时间</th><th>操作</th></tr></thead>
      <tbody>{visible.map(job=>{
        const owner=libraries.get(job.library)
        const waiting=job.status==='queued'&&!job.startedAt
        const position=waiting?libraryQueue(info.jobs,job.library).findIndex(j=>j.id===job.id):0
        const outcome=position>0?'前面还有 '+position+' 个同库任务':jobOutcome(job,owner)
        const version=owner?.versions.find(v=>v.id===job.buildIds?.at(-1))
        const back={from:location.pathname+location.search,library:!!lib,libraryList:location.state?.libraryList}
        return <tr key={job.id}>
          <td><Link className="record" to={taskUrl(job)} state={back}>{lib?short(job.id):owner?.name??job.library}</Link>
            <small>{!lib&&short(job.id)+' · '}{job.files.toLocaleString()} 个文件</small></td>
          <td data-label="解析方式">{job.comparisonOf?'复查对比':modes[job.mode]}{job.modelName&&<small>{job.modelName} · <span className="model-count">{job.calls} 次请求</span></small>}</td>
          <td data-label="状态与结果"><JobStatus job={job}/><small className={busy(job)?'task-progress-text':'truncate'} title={outcome}>{outcome}</small></td>
          <td data-label="创建时间"><time dateTime={job.createdAt}>{time(job.createdAt,true)}</time></td>
          <td className="ops"><div className="row-actions">
            <Link to={taskUrl(job)} state={back}>{busy(job)?'查看进度':'详情'}</Link>
            {owner&&version&&<ReaderLink lib={owner} version={version}/>}
            {busy(job)?<ModelToggle job={job} mode={job.mode} compact/>:<DeleteTask job={job} compact/>}
          </div></td>
        </tr>
      })}</tbody>
    </table>{pager}</div>}
  </>
}

export function Task({id}:Id) {
  const {info,mutate,go}=useApp()
  const {state}=useLocation()
  const navigate=useNavigate()
  const {params,update}=useListParams()
  const selectedButton=useRef<HTMLButtonElement>(null)
  const [job,setJob]=useState<Job|null>(null)
  const [dialog,setDialog]=useState<'cancel'|'retry'|'history'|null>(null)
  const [restart,setRestart]=useState(false)
  const [loadError,setLoadError]=useState('')
  const {pending,error,run,setError}=useAction()
  const row=info.jobs.find(j=>j.id===id)
  useEffect(()=>{
    if(!row){setLoadError('任务已删除或不存在');return}
    const controller=new AbortController()
    api('job',{id},controller.signal).then(data=>{
      setJob(data)
      setLoadError('')
      if(!busy(data))setDialog(current=>current==='cancel'?null:current)
    }).catch(e=>{
      if(e.name!=='AbortError')setLoadError(e.message)
    })
    return ()=>controller.abort()
  },[id,row])
  if(loadError)return <><Alert message={loadError}/><Link to="/tasks">返回任务列表</Link></>
  if(!job||job.id!==id)return <div className="loading"><Spinner/>读取任务</div>
  const lib=info.libraries.find(l=>l.id===job.library)
  if(!lib)return <Empty title="未找到知识库" actions={<Link to="/tasks">返回任务列表</Link>}/>
  const v=lib.versions.find(v=>v.id===job.buildIds?.at(-1))
  const {model,settings,summary,comparison}=job.input
  const point=job.checkpoint
  const retryTitle=point?'按原快照续跑':comparison?'重新生成对比':'按原快照重试'
  const resume=!!point&&!restart
  const connection=info.models.find(m=>m.id===model?.id)
  const close=()=>{setDialog(null);setError('')}
  const act=()=>run(async()=>{
    if(dialog==='history'){
      const response=await mutate('history',{id,body:{}},'已创建复查对比任务')
      close()
      go(taskUrl(response))
    }else if(dialog==='retry'){
      const response=await mutate('retry',{id,body:{resume}},resume?'已创建续跑任务':'已按原快照创建新任务')
      close()
      go(taskUrl(response))
    } else {
      await mutate('cancel',{id,body:{}},'已取消任务')
      close()
    }
  })
  const finished=job.status==='done'
  const deferred=finished&&!comparison&&job.reviewEdits?.some(Boolean)
  const ahead=libraryQueue(info.jobs,lib.id)
  const canRetry=!busy(job)&&!finished&&!lib.archived
  const copyUrl=setupUrl(lib)+'&copy='+job.id
  const queued=job.status==='queued'&&!job.startedAt
  const {phase}=taskProgress(job)
  const record=completedStage(job,params.get('phase'))
  const selectPhase=(phase?:TaskPhase)=>{
    if(!phase)selectedButton.current?.focus({preventScroll:true})
    update({phase:phase??''})
  }
  const cancelled=job.status==='cancelled'
  const returning=job.retryOf||comparison?.source
  const reviewContent=finished&&(deferred||!!job.reviews?.length||!!job.buildIds&&job.buildIds.length>1)&&<>
    {deferred?<>{job.reviewEdits?.map((n,i)=><p key={i} className="subtle">第 {i+1} 轮 · {n?'修订 '+n+' 条记录':'未提出新修订'}</p>)}
      {job.comparisonId?<Link to={taskUrl({id:job.comparisonId})}>查看复查对比任务</Link>:
        !lib.archived&&<button onClick={()=>setDialog('history')}>生成复查对比</button>}</>:
      job.reviews?.map(r=><p key={r.round} className="subtle">第 {r.round} 轮 · {r.edits?'修订 '+r.edits+' 条记录':'未提出新修订'}<br/>
        复查线索减少 {r.cleared} 条，新增 {r.raised} 条，保留 {r.remaining} 条</p>)}
    {job.buildIds&&job.buildIds.length>1&&<>
      <h3>之前的构建</h3>
      {job.buildIds.slice(0,-1).map((build,n)=>{
        const previous=lib.versions.find(v=>v.id===build)
        return previous&&<div key={build+n} className="split compact">
          <span>{n?'复查 '+n:'首轮'} · {previous.counts.capabilities} 项功能 · {previous.counts.journeys} 条旅程</span>
          <ReaderLink lib={lib} version={previous}/></div>
      })}
    </>}
  </>
  return <div className="task-detail">
    <nav className="detail-nav split" aria-label="任务导航">
      <Link className="back" to={state?.from??'/tasks'}><ArrowLeft/>{state?.library?'返回库内解析记录':'返回解析任务'}</Link>
      {!state?.library&&<Link to={libUrl(lib,lib.archived?'versions':'sources')}><LibraryBig/>进入知识库</Link>}
    </nav>
    <div className="title-line internal">
      <div className="inline"><h1>{lib.name}{comparison?' · 复查对比':''}</h1><JobStatus job={job}/></div>
      <div className="task-meta inline">
        <span>{modes[settings.mode]}</span>
        <span>任务 {short(id)}</span>
        <time dateTime={job.createdAt}>{time(job.createdAt,true)} 创建</time>
        {returning&&<Link to={taskUrl({id:returning})}>查看原任务</Link>}
      </div>
    </div>
    {finished&&v&&<section className="task-result panel">
      <div className="split">
        <h2><CircleCheck/>{job.reused?'已复用已有版本':v.label?'已发布为「'+v.label+'」':'草稿已生成'}</h2>
        <div className="tools">
          <Link to={libUrl(lib,'versions')+'?build='+v.id}>版本管理</Link>
          <ReaderLink lib={lib} version={v} label={v.label?'阅读已发布版本':'预览草稿'} className="btn primary"/>
        </div>
      </div>
      <dl className="result-stats">
        <div><dt>功能</dt><dd>{v.counts.capabilities}</dd></div>
        <div><dt>对象</dt><dd>{v.counts.objects}</dd></div>
        <div><dt>用户旅程</dt><dd>{v.counts.journeys}</dd></div>
        <div><dt>引用文件</dt><dd>{v.cited??'未记录'}</dd></div>
        <div><dt>待复查线索</dt><dd>{v.followUp}</dd></div>
      </dl>
      <small>已通过结构与证据校验。{!v.label&&'预览并核对内容后，可在版本管理中发布。'}</small>
    </section>}
    {!busy(job)&&!finished&&<section className={'panel task-recovery'+(cancelled?' stopped':'')}>
      <div>
        <h2>{phase?phaseNames[phase]+' · ':''}{cancelled?'任务已取消':job.status==='interrupted'?'任务中断':'解析失败'}</h2>
        {job.error&&<p role="alert">{job.error.replace(/^(?:归纳产品知识|转换知识结构|自主复查正文|自主发现与规划)（[\w-]+）/,'')}</p>}
        {job.rejectedMapping&&<p>{point?'最后一轮转换未生成可入库的知识，续跑时会重新执行该轮。':
          comparison?'早期草稿缺少可用引证，终稿不受影响。':'正文缺少可用引证，重试会从头解析原快照。'}</p>}
        {point&&<small>已保存 {point.turns} 次模型结果，续跑可复用通过校验的部分。</small>}
        {!!ahead.length&&<p>重试任务将排在本库现有的 {ahead.length} 个任务之后。 <Link to={taskUrl(ahead[0])}>查看当前任务</Link></p>}
      </div>
      {canRetry&&<div className="tools">
        {!comparison&&<Link to={copyUrl}>重新配置任务</Link>}
        <button className="primary" onClick={()=>{setRestart(false);setDialog('retry')}}><RefreshCcw/>{retryTitle}</button>
      </div>}
    </section>}
    <PhaseRail job={job} selected={record?.phase} selectedButton={selectedButton}
      onSelect={selectPhase} onCancel={()=>setDialog('cancel')}/>
    <div className="task-columns">
      <div className="task-main" id="phase-detail">
        {record?<PastStage key={record.phase} job={job} record={record} version={v}
          reviewContent={reviewContent} onReturn={()=>selectPhase()}/>:!finished&&<StageDetail job={job}/>}
        {record?.phase!=='review'&&reviewContent&&<section className="panel review-results">
          <h2>复查结果</h2>
          {reviewContent}
        </section>}
        <ExecutionLog job={job}/>
      </div>
      <aside className="panel task-overview">
        <h2>任务概览</h2>
        <dl className="facts">
          <dt>解析范围</dt><dd>{summary.reports.length===1?summary.reports[0].key:summary.reports.length+' 个仓库'} · {summary.files.toLocaleString()} 个文件</dd>
          {model&&<>
            <dt>模型</dt><dd>{model.name}{model.name!==model.model&&<small>{model.model}</small>}</dd>
            <dt>本次请求</dt><dd>{job.calls} 次{settings.maxCalls!=null&&' / 上限 '+settings.maxCalls+' 次'}</dd>
            {job.calls>0&&<><dt>Token 用量</dt><dd>{job.tokens!=null?job.tokens.toLocaleString():job.knownTokens!=null?
              '已知 '+job.knownTokens.toLocaleString():'暂未返回'}
              {!!job.missingUsage&&<small>{job.missingUsage} 次请求未返回用量</small>}</dd></>}
            {busy(job)&&point&&<><dt>断点</dt><dd>已保存，可续跑</dd></>}
            {job.restored!=null&&<><dt>断点复用</dt><dd>{job.restored} 次模型结果</dd></>}
          </>}
        </dl>
        {(!queued||!!job.retryAt)&&<details className="task-disclosure"><summary>仓库与文件范围</summary><Snapshot summary={summary}/></details>}
        <details className="task-disclosure"><summary>{model?'执行参数与编号':'任务与快照编号'}</summary>
          {model&&<dl className="facts">
            <dt>模型地址</dt><dd>{model.endpoint}</dd>
            <dt>模型配置</dt><dd>第 {model.revision} 版 · {model.stream?'流式':'非流式'}</dd>
            <dt>执行参数</dt><dd>单次超时 {model.timeout} 秒 · 最多重试 {model.maxRetries??2} 次{model.maxTokens?' · 输出上限 '+model.maxTokens+' Token':''} · 并行 {Math.min(settings.parallel,model.parallel)} · 复查上限 {settings.rounds} 轮 · {requestLimit(settings.maxCalls)}</dd>
            <dt>提示词版本</dt><dd>{job.input.promptVersion}</dd>
          </dl>}
          <small>任务编号</small><code className="block wrap">{job.id}</code>
          <small>快照编号</small><code className="block wrap">{summary.snapshot_id}</code>
        </details>
        <div className="task-options">
          {!comparison&&!lib.archived&&!canRetry&&<Link to={copyUrl}><Copy/>复制配置新建</Link>}
          {!busy(job)&&<DeleteTask job={job} after={()=>navigate(state?.from??'/tasks',{replace:true})}/>}
        </div>
      </aside>
    </div>
    {dialog==='history'&&<Dialog title="生成复查对比" busy={pending} onClose={close}>
      <p>将复用已保存的正文、复查结果和终稿，只转换先前的草稿。已发布版本不变。</p>
      {!!ahead.length&&<p>本库还有 {ahead.length} 个任务，确认后按顺序排队。</p>}
      {model&&<Alert tone="warn">将向 {model.endpoint} 发送早期草稿及相关索引，产生额外的模型用量。{requestLimit(settings.maxCalls)}。</Alert>}
      <Alert message={error}/>
      <Actions submit="确认生成" cancel="返回" onClose={close} busy={pending} onSubmit={act}/>
    </Dialog>}
    {dialog&&dialog!=='history'&&<Dialog title={dialog==='retry'?(resume?'按原快照续跑':'按原快照重试'):queued?'取消排队？':'取消当前任务？'} busy={pending} onClose={close}>
      {dialog==='retry'?<><p>使用原任务的代码提交和解析参数创建新任务。当前分支和已发布版本不受影响。</p>
        {!!ahead.length&&<p>本库还有 {ahead.length} 个任务，确认后按顺序排队。</p>}
        {point&&<div className="retry-options">
          <label className="check"><input type="radio" name="retry" checked={!restart} onChange={()=>setRestart(false)}/>从断点继续</label>
          <label className="check"><input type="radio" name="retry" checked={restart} onChange={()=>setRestart(true)}/>{comparison?'重新转换早期草稿':'从头解析原快照'}</label>
        </div>}
        {resume&&<p>校验通过后复用已保存的 {point.turns} 次模型结果，从未完成的请求继续。复用部分不计入本次用量。</p>}
        {model&&<Alert tone="warn">新请求会向 {model.endpoint} 发送{comparison?'早期草稿及相关索引':'所选源码片段'}，单次超时 {connection?.timeout??model.timeout} 秒，{requestLimit(settings.maxCalls)}。</Alert>}</>:
        <p>{queued?'将从队列中移除「'+lib.name+'」的这次任务。':'将停止「'+lib.name+'」的本次解析。'}{point?'保留已保存的断点，可稍后续跑。':'已发布版本不受影响。'}
          {ahead[0]?.id===id&&ahead.length>1&&'本库下一条任务将自动开始。'}</p>}
      <Alert message={error}/>
      <Actions submit={dialog==='retry'?(resume?'确认续跑':'确认重试'):'确认取消'} cancel={dialog==='cancel'?(queued?'继续等待':job.status==='paused'?'保持暂停':'继续解析'):'返回'} danger={dialog==='cancel'} onClose={close} busy={pending} onSubmit={act}/>
    </Dialog>}
  </div>
}
