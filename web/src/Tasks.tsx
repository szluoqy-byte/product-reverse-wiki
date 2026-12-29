import type {Job,Id,Library} from '../../shared/domain'
import {useEffect, useState} from 'react'
import {useLocation} from 'react-router'
import {ArrowLeft, Layers, Plus, RefreshCcw, Search, Square} from 'lucide-react'
import {Actions, Alert, api, busy, Dialog, Empty, JobStatus, libUrl, Link, modes, ReaderLink, requestLimit, setupUrl, short, Spinner, Tabs, time, useAction, useApp, useListParams, usePage} from './core'
import {jobOutcome} from './workflow'
import {Snapshot} from './Snapshot'

const taskUrl=(job:Id)=>'/tasks/'+job.id
export function Tasks({lib}:{lib?:Library}) {
  const {info}=useApp()
  const {params,update}=useListParams()
  const location=useLocation()
  const filter=(['all','active','done','failed','cancelled'] as const).find(f=>f===params.get('filter'))??'all'
  const mode=params.get('mode')??''
  const query=params.get('q')??''
  const term=query.trim().toLowerCase()
  const libraries=new Map(info.libraries.map(l=>[l.id,l]))
  const list=info.jobs.filter(j=>!lib||lib.id===j.library)
  const groups={all:list,active:list.filter(busy),done:list.filter(j=>j.status==='done'),
    failed:list.filter(j=>j.status==='failed'||j.status==='interrupted'),cancelled:list.filter(j=>j.status==='cancelled')}
  const rows=groups[filter].filter(j=>(!mode||j.mode===mode)&&
    [libraries.get(j.library)?.name,j.id,j.modelName].join(' ').toLowerCase().includes(term))
  const {visible,pager}=usePage(rows)
  const reset=()=>update({filter:'',mode:'',q:''})
  return <>
    {!lib&&<div className="title-line"><h1>解析任务</h1>
      <Link className="btn primary" to={setupUrl()}><Plus/>新建任务</Link>
    </div>}
    {list.length>0&&<Tabs label="任务筛选" items={[['all','全部',list.length],['active','进行中',groups.active.length],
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
        const outcome=jobOutcome(job,owner)
        const version=owner?.versions.find(v=>v.id===job.buildIds?.at(-1))
        const back={from:location.pathname+location.search,library:!!lib,libraryList:location.state?.libraryList}
        return <tr key={job.id}>
          <td><Link className="record" to={taskUrl(job)} state={back}>{lib?short(job.id):owner?.name??job.library}</Link>
            <small>{!lib&&short(job.id)+' · '}{job.files.toLocaleString()} 个文件</small></td>
          <td data-label="解析方式">{job.comparisonOf?'复查对比':modes[job.mode]}{job.modelName&&<small>{job.modelName} · {job.calls} 次请求</small>}</td>
          <td data-label="状态与结果"><JobStatus job={job}/><small className="truncate" title={outcome}>{outcome}</small></td>
          <td data-label="创建时间"><time dateTime={job.createdAt}>{time(job.createdAt,true)}</time></td>
          <td className="ops"><div className="row-actions">
            <Link to={taskUrl(job)} state={back}>{busy(job)?'查看进度':'详情'}</Link>
            {owner&&version&&<ReaderLink lib={owner} version={version}/>}
          </div></td>
        </tr>
      })}</tbody>
    </table>{pager}</div>}
  </>
}

export function Task({id}:Id) {
  const {info,mutate,go}=useApp()
  const {state}=useLocation()
  const [job,setJob]=useState<Job|null>(null)
  const [dialog,setDialog]=useState<'cancel'|'retry'|'history'|null>(null)
  const [restart,setRestart]=useState(false)
  const [loadError,setLoadError]=useState('')
  const {pending,error,run}=useAction()
  const row=info.jobs.find(j=>j.id===id)
  useEffect(()=>{
    const controller=new AbortController()
    api('job',{id},controller.signal).then(data=>{setJob(data);setLoadError('')}).catch(e=>{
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
  const close=()=>setDialog(null)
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
  const canRetry=!busy(job)&&!finished&&!lib.archived&&!info.jobs.some(j=>j.library===lib.id&&busy(j))
  return <>
    <Link className="back" to={state?.from??'/tasks'}><ArrowLeft/>{state?.library?'返回库内解析记录':'返回解析任务'}</Link>
    <div className="title-line internal">
      <div className="inline">
        <h1>{lib.name}{comparison?' · 复查对比':''}</h1><JobStatus job={job}/></div>
      <div className="tools">
        {busy(job)&&<button onClick={()=>setDialog('cancel')}><Square/>取消解析</button>}
        {canRetry&&<button onClick={()=>{setRestart(false);setDialog('retry')}}><RefreshCcw/>{retryTitle}</button>}
        {v&&<ReaderLink lib={lib} version={v} className="btn"/>}
        {finished&&v?<Link className="btn primary" to={libUrl(lib,'versions')+'?build='+v.id}>{v.label?'查看版本':'查看草稿'}</Link>:
          canRetry?<Link className="btn primary" to={setupUrl(lib)}>重新配置任务</Link>:
          <Link className="btn" to={libUrl(lib,lib.archived?'versions':'sources')}>{lib.archived?'版本管理':'代码来源'}</Link>}
      </div>
    </div>
    <p className="subtle wrap">任务 {short(id)} · {modes[job.input.settings.mode]} · {time(job.createdAt,true)} 创建
      {job.endedAt&&' · 用时 '+Math.max(0,(Date.parse(job.endedAt)-Date.parse(job.startedAt??job.createdAt))/1000).toFixed(1)+' 秒'}
    </p>
    {job.retryOf&&<Link to={'/tasks/'+job.retryOf}>查看原任务</Link>}
    {job.error&&<Alert message={job.error}/>}
    {job.rejectedMapping&&<p>{point?'最后一轮转换未生成可入库的知识，续跑时会重新执行该轮。':
      comparison?'早期草稿缺少可用引证，终稿不受影响。':'正文缺少可用引证，重试会从头解析原快照。'}</p>}
    {!finished&&point&&<p className="subtle wrap">已保存 {point.turns} 次模型结果
      {point.name&&<> · 已完成 {point.batches} 批 · {point.stage}（{point.name}）{point.reading?'读码中':'已完成'}</>}</p>}
    {job.restored!=null&&<p>已从原快照复用 {job.restored} 次模型结果，本次新增 {job.calls} 次请求。</p>}
    {finished&&v&&<Alert tone="success">{job.reused?'已复用相同构建':'已通过结构与证据校验'} · {v.counts.capabilities} 项功能 · {v.counts.objects} 个对象 · {v.counts.journeys} 条旅程。
      {v.label?'已发布为「'+v.label+'」。':'请预览草稿，核对后再发布。'}</Alert>}
    {busy(job)&&<Alert tone="info"><strong>{jobOutcome(job)}</strong>　{job.retryAt?
      <>预计最早于 {time(new Date(job.retryAt).toISOString(),true)} 继续，等待期间可取消任务。</>:
      '任务在后台执行，可关闭页面，稍后从解析任务中查看。'}</Alert>}
    <div className="task-columns">
      <section><h2>执行进度</h2>
        <ol className="events">{job.events.map((e,i)=><li key={i}><span>{e.stage}
          {busy(job)&&i===job.events.length-1&&<>{job.total?' '+job.completed+' / '+job.total:null} <Spinner/></>}</span>
          <time>{time(e.at,true).split(' ').at(-1)}</time></li>)}</ol>
        {job.buildIds&&job.buildIds.length>1&&<>
          <h3>之前的构建</h3>
          {job.buildIds.slice(0,-1).map((build,n)=>{
            const previous=lib.versions.find(v=>v.id===build)
            return previous&&<div key={build+n} className="split compact">
              <span>{n?'复查 '+n:'首轮'} · {previous.counts.capabilities} 项功能 · {previous.counts.journeys} 条旅程</span>
              <ReaderLink lib={lib} version={previous}/></div>
          })}
        </>}
        {deferred?<><h3>复查结果</h3>
          {job.reviewEdits?.map((n,i)=><p key={i} className="subtle">第 {i+1} 轮 · {n?'修订 '+n+' 条记录':'未提出新修订'}</p>)}
          {job.comparisonId?<Link to={taskUrl({id:job.comparisonId})}>查看复查对比任务</Link>:
            !lib.archived&&<button onClick={()=>setDialog('history')}>生成复查对比</button>}
        </>:job.reviews&&job.reviews.length>0&&<><h3>复查结果</h3>
            {job.reviews.map(r=><p key={r.round} className="subtle">第 {r.round} 轮 · {r.edits?'修订 '+r.edits+' 条记录':'未提出新修订'}<br/>
              复查线索减少 {r.cleared} 条，新增 {r.raised} 条，保留 {r.remaining} 条</p>)}
        </>}
      </section>
      <section>
        <h2>任务输入</h2>
        <dl className="facts">
          <dt>解析方式</dt><dd>{modes[settings.mode]}</dd>
          {model&&<>
            <dt>模型服务</dt><dd>{model.name}{model.name!==model.model?' · '+model.model:''}<small>{model.endpoint}</small></dd>
            <dt>模型配置</dt><dd>第 {model.revision} 版 · {model.stream?'流式':'非流式'} · {job.input.promptVersion}</dd>
            <dt>执行参数</dt><dd>单次超时 {model.timeout} 秒 · 临时故障重试 {model.maxRetries??2} 次{model.maxTokens?' · 输出上限 '+model.maxTokens+' Token':''} · 并行 {Math.min(settings.parallel,model.parallel)} · 复查上限 {settings.rounds} 轮</dd>
            <dt>请求用量</dt><dd>{settings.maxCalls==null?job.calls+' 次（不限）':job.calls+' / '+settings.maxCalls+' 次'} · {
              job.tokens!=null?job.tokens.toLocaleString()+' Token':job.knownTokens!=null?
                '已知 '+job.knownTokens.toLocaleString()+' Token':'Token 用量未知'}
              {!!job.missingUsage&&<small>{job.missingUsage} 次请求未返回用量</small>}</dd>
          </>}
        </dl>
        <Snapshot summary={summary}/>
        <details className="details"><summary>任务与快照编号</summary>
          <code className="block">{job.id}</code><code className="block">{summary.snapshot_id}</code>
        </details>
      </section>
    </div>
    {dialog==='history'&&<Dialog title="生成复查对比" busy={pending} onClose={close}>
      <p>将复用已保存的正文、复查结果和终稿，只转换先前的草稿。已发布版本不变。</p>
      {model&&<Alert tone="warn">将向 {model.endpoint} 发送早期草稿及相关索引，产生额外的模型用量。{requestLimit(settings.maxCalls)}。</Alert>}
      <Alert message={error}/>
      <Actions submit="确认生成" cancel="返回" onClose={close} busy={pending} onSubmit={act}/>
    </Dialog>}
    {dialog&&dialog!=='history'&&<Dialog title={dialog==='retry'?(resume?'按原快照续跑':'按原快照重试'):'取消解析'} busy={pending} onClose={close}>
      {dialog==='retry'?<><p>使用原任务的代码提交和解析参数创建新任务。当前分支和已发布版本不受影响。</p>
        {point&&<div className="retry-options">
          <label className="check"><input type="radio" name="retry" checked={!restart} onChange={()=>setRestart(false)}/>从断点继续</label>
          <label className="check"><input type="radio" name="retry" checked={restart} onChange={()=>setRestart(true)}/>{comparison?'重新转换早期草稿':'从头解析原快照'}</label>
        </div>}
        {resume&&<p>校验通过后复用已保存的 {point.turns} 次模型结果，从未完成的请求继续。复用部分不计入本次用量。</p>}
        {model&&<Alert tone="warn">新请求会向 {model.endpoint} 发送{comparison?'早期草稿及相关索引':'所选源码片段'}，单次超时 {connection?.timeout??model.timeout} 秒，{requestLimit(settings.maxCalls)}。</Alert>}</>:
        <p>将停止这次任务。保留已保存的断点，已发布版本不受影响。</p>}
      <Alert message={error}/>
      <Actions submit={dialog==='retry'?(resume?'确认续跑':'确认重试'):'停止解析'} cancel="返回" danger={dialog==='cancel'} onClose={close} busy={pending} onSubmit={act}/>
    </Dialog>}
  </>
}
