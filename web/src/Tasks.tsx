import type {Job,Id,Library} from '../../shared/domain'
import {useEffect, useState} from 'react'
import {ArrowLeft, Layers, RefreshCcw, Square} from 'lucide-react'
import {Actions, Alert, api, busy, Dialog, Empty, JobStatus, libUrl, Link, modes, ReaderLink, requestLimit, short, Spinner, Tabs, time, useAction, useApp} from './core'
import {Snapshot} from './Snapshot'

const taskUrl=(job:Id)=>'/tasks/'+job.id
export function Tasks({lib}:{lib?:Library}) {
  const {info}=useApp()
  const [filter,setFilter]=useState<'all'|'active'|'done'|'stopped'>('all')
  const list=info.jobs.filter(j=>!lib||lib.id===j.library)
  const groups={all:list,active:list.filter(busy),done:list.filter(j=>j.status==='done'),
    stopped:list.filter(j=>!busy(j)&&j.status!=='done')}
  const rows=groups[filter]
  return <>
    {!lib&&<div className="title-line"><h1>解析任务</h1></div>}
    {!lib&&list.length>0&&<Tabs label="任务筛选" items={[['all','全部',list.length],['active','进行中',groups.active.length],
      ['done','已完成',groups.done.length],['stopped','未完成',groups.stopped.length]]} value={filter} onChange={setFilter}/>}
    {!list.length?<Empty icon={Layers} title="还没有解析任务" actions={lib?
      <Link className="btn primary" to={libUrl(lib)}>前往代码来源</Link>:<Link to="/" className="btn primary">前往知识库</Link>}>
      {lib?'配置代码来源后，点击「检查并解析」启动任务。':'进入知识库，检查代码范围并启动解析。'}
    </Empty>:!rows.length?<Empty icon={Layers} title="没有匹配的任务"/>:<div className="table-wrap list-table"><table>
      <thead><tr><th>{lib?'任务编号':'知识库'}</th><th>解析方式</th><th>状态</th><th>创建时间</th><th>操作</th></tr></thead>
      <tbody>{rows.map(job=>{
        const owner=info.libraries.find(l=>l.id===job.library)
        return <tr key={job.id}>
          <td><strong>{lib?short(job.id):owner?.name}</strong><small>{job.files} 个文件</small></td>
          <td>{modes[job.mode]}{job.modelName&&<small>{job.modelName}</small>}</td>
          <td><JobStatus job={job}/>{busy(job)&&<small>{job.stage}</small>}</td>
          <td>{time(job.createdAt,true)}</td>
          <td><Link to={taskUrl(job)}>查看详情</Link></td>
        </tr>
      })}</tbody>
    </table></div>}
  </>
}

export function Task({id}:Id) {
  const {info,mutate,go}=useApp()
  const [job,setJob]=useState<Job|null>(null)
  const [dialog,setDialog]=useState<'cancel'|'retry'|null>(null)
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
  const {model,settings,summary}=job.input
  const point=job.checkpoint
  const retryTitle=point?'按原快照续跑':'按原快照重试'
  const resume=!!point&&!restart
  const connection=info.models.find(m=>m.id===model?.id)
  const close=()=>setDialog(null)
  const act=()=>run(async()=>{
    if(dialog==='retry'){
      const response=await mutate('retry',{id,body:{resume}},resume?'已创建续跑任务':'已按原快照创建新任务')
      close()
      go(taskUrl(response))
    } else {
      await mutate('cancel',{id,body:{}},'已取消任务')
      close()
    }
  })
  const finished=job.status==='done'
  const canRetry=!busy(job)&&!finished&&!lib.archived&&!info.jobs.some(j=>j.library===lib.id&&busy(j))
  return <>
    <div className="title-line internal">
      <div className="inline">
        <Link className="icon-btn" to={libUrl(lib,'jobs')} title="返回库内解析记录" aria-label="返回库内解析记录"><ArrowLeft/></Link>
        <h1>{lib.name}</h1><JobStatus job={job}/></div>
      <div className="tools">
        {busy(job)&&<button onClick={()=>setDialog('cancel')}><Square/>取消解析</button>}
        {canRetry&&<button onClick={()=>{setRestart(false);setDialog('retry')}}><RefreshCcw/>{retryTitle}</button>}
        {v&&<ReaderLink lib={lib} version={v} className="btn"/>}
        {finished&&job.buildIds?<Link className="btn primary" to={libUrl(lib,'versions')+'?build='+job.buildIds.at(-1)}>查看版本</Link>:
          <Link className="btn" to={libUrl(lib)}>返回库设置</Link>}
      </div>
    </div>
    <p className="subtle wrap">{time(job.createdAt,true)} 创建
      {job.endedAt&&' · 用时 '+Math.max(0,(Date.parse(job.endedAt)-Date.parse(job.startedAt??job.createdAt))/1000).toFixed(1)+' 秒'}
    </p>
    {job.retryOf&&<Link to={'/tasks/'+job.retryOf}>查看原任务</Link>}
    {job.error&&<Alert message={job.error}/>}
    {job.rejectedMapping&&<p>{point?'最后一轮转换未生成可入库的知识，续跑时会重新执行该轮。':'正文缺少可用引证，重试会从头解析原快照。'}</p>}
    {!finished&&point&&<p className="subtle wrap">已保存 {point.turns} 次模型结果
      {point.name&&<> · 已完成 {point.batches} 批 · {point.stage}（{point.name}）{point.reading?'读码中':'已完成'}</>}</p>}
    {job.restored!=null&&<p>已从原快照复用 {job.restored} 次模型结果，本次新增 {job.calls} 次请求。</p>}
    {finished&&v&&<Alert tone="success">{job.reused?'已复用相同构建':'已通过结构与证据校验'} · {v.counts.capabilities} 项功能 · {v.counts.journeys} 条旅程。
      {v.label?'已发布为「'+v.label+'」。':'请预览草稿，核对后再发布。'}</Alert>}
    {busy(job)&&<Alert tone="info">任务在后台运行，可关闭页面，稍后从解析任务中继续查看。</Alert>}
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
        {job.reviews&&job.reviews.length>0&&<><h3>复查结果</h3>
            {job.reviews.map(r=><p key={r.round} className="subtle">第 {r.round} 轮 · {r.edits?'修订 '+r.edits+' 条记录':'未提出新修订'}<br/>
              复查线索减少 {r.cleared} 条，新增 {r.raised} 条，保留 {r.remaining} 条</p>)}
        </>}
      </section>
      <section>
        <h2>任务输入</h2>
        <dl className="facts">
          <dt>解析方式</dt><dd>{modes[settings.mode]}</dd>
          {model&&<>
            <dt>模型服务</dt><dd>{model.name} · {model.model}<small>{model.endpoint}</small></dd>
            <dt>模型配置</dt><dd>第 {model.revision} 版 · {job.input.promptVersion}</dd>
            <dt>执行参数</dt><dd>单次超时 {model.timeout} 秒 · 并行 {Math.min(settings.parallel,model.parallel)} · 复查上限 {settings.rounds} 轮</dd>
            <dt>请求用量</dt><dd>{settings.maxCalls==null?job.calls+' 次（不限）':job.calls+' / '+settings.maxCalls+' 次'} · {job.tokens==null?'Token 用量未知':job.tokens+' tokens'}</dd>
          </>}
        </dl>
        <Snapshot summary={summary}/>
        <details className="details"><summary>任务与快照编号</summary>
          <code className="block">{job.id}</code><code className="block">{summary.snapshot_id}</code>
        </details>
      </section>
    </div>
    {dialog&&<Dialog title={dialog==='retry'?retryTitle:'取消解析'} busy={pending} onClose={close}>
      {dialog==='retry'?<><p>使用原任务的代码提交和解析设置创建新任务。当前分支和已发布版本不受影响。</p>
        {point&&<label className="check"><input type="checkbox" checked={restart} onChange={e=>setRestart(e.target.checked)}/>放弃复用，从头解析原快照</label>}
        {resume&&<p>校验通过后复用已保存的 {point.turns} 次模型结果，从未完成的请求继续。复用部分不计入本次用量。</p>}
        {model&&<Alert tone="warn">新请求会向 {model.endpoint} 发送所选源码片段，单次超时 {connection?.timeout??model.timeout} 秒，{requestLimit(settings.maxCalls)}。</Alert>}</>:
        <p>将停止这次任务。保留已保存的断点，已发布版本不受影响。</p>}
      <Alert message={error}/>
      <Actions submit={dialog==='retry'?(resume?'确认续跑':'确认重试'):'停止解析'} cancel="返回" danger={dialog==='cancel'} onClose={close} busy={pending} onSubmit={act}/>
    </Dialog>}
  </>
}
