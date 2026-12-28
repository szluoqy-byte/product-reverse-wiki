import type {Check,Library,Model,Source} from '../../shared/domain'
import type {SourceRow} from './Sources'
import {useEffect, useMemo, useState} from 'react'
import {useLocation, useSearchParams} from 'react-router'
import {ArrowLeft, ChevronRight, FileUp, Pencil, Plus, ScanSearch, Search} from 'lucide-react'
import {Actions, Alert, api, busy, Dialog, Empty, type Tab, libUrl, Link, Mark, modes, ReaderLink, recent, requestLimit, setupUrl, Spinner, Status, Tabs, useAction, useApp} from './core'
import {LibraryDialog, ArchiveDialog} from './Libraries'
import {Sources, SourceTools} from './Sources'
import {ModelDialog} from './Models'
import {Tasks} from './Tasks'
import {ReleaseHistory, Versions} from './Versions'
import {Snapshot} from './Snapshot'
import {Strategy, type Form} from './Strategy'
import {readiness, validBudget} from './workflow'

type Modal={type:'edit'|'archive'}|{type:'confirm';data:Check}|{type:'model';model?:Model}

function Confirmation({lib,check,onClose,addModel,recheck,onStarted}:{
  lib:Library;check:Check;onClose:()=>void;addModel:()=>void;recheck:()=>void;onStarted:()=>void
}) {
  const {settings,summary,model,ticket,blocked}=check
  const {pending,error,run}=useAction()
  const {mutate,info,go}=useApp()
  const start=()=>run(async()=>{
    if(!ticket)return
    const task=await mutate('run',{id:lib.id,body:{ticket}},'任务已下发')
    onStarted()
    go('/tasks/'+task.id)
  })
  const needModel=blocked&&!info.models.length
  return <Dialog wide title={blocked?'代码范围检查结果':'确认下发解析任务'} onClose={onClose} busy={pending}>
    <div className="split"><strong className="wrap">{lib.name}</strong><Status tone="blue">{modes[settings.mode]}</Status></div>
    <Snapshot summary={summary}/>
    {blocked?<Alert tone="warn" message={blocked}/>:model?<><h3>模型连接 · {model.name}</h3>
      <p className="wrap">{model.model} · {model.endpoint}</p>
      <p className="subtle">单次超时 {model.timeout} 秒 · {requestLimit(settings.maxCalls)} · 并行 {Math.min(model.parallel,settings.parallel)} · 复查 {settings.rounds} 轮</p>
      <Alert tone="warn">将向上述模型发送入选文件的路径、源码片段和提取结果。请核对敏感内容。短暂故障会自动重试，超时的请求可能仍会计费。</Alert>
    </>:<p>在本机静态提取，不调用模型。</p>}
    <p className="subtle">只读以上提交，忽略未提交的改动。新结果存为草稿，相同构建将复用，已发布版本不变。</p>
    <Alert message={error}/>
    <Actions onClose={onClose} cancel="返回修改" busy={pending}
      submit={error?'重新检查':ticket?'确认下发':needModel?'添加模型连接':null}
      onSubmit={error?recheck:ticket?start:addModel}/>
  </Dialog>
}

// Choose explicitly when arriving from the global queue. Never substitute another
// library if the supplied one disappeared or was archived in another window.
export function TaskSetup() {
  const {info,go}=useApp()
  const [params,setParams]=useSearchParams()
  const {state}=useLocation()
  const [query,search]=useState('')
  const [dialog,setDialog]=useState<'new'|'import'|null>(null)
  const libs=info.libraries.filter(l=>!l.archived)
  const id=params.get('library')
  const lib=libs.find(l=>l.id===id)
  const origin:string=state?.origin??'/tasks'
  const backLabel=origin.startsWith('/libraries/')?'返回知识库管理':origin.startsWith('/tasks/')?'返回任务详情':origin.startsWith('/tasks')?'返回解析任务':'返回知识库'
  const matches=libs.filter(l=>[l.name,l.description,...l.sources.map(s=>s.repository)].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  return <>
    <Link className="back" to={origin}><ArrowLeft/>{backLabel}</Link>
    <div className="title-line">
      <h1>新建解析任务</h1>
      {lib?<label className="inline lib-select">知识库
        <select value={lib.id} onChange={e=>setParams({library:e.target.value},{replace:true,state})}>
          {libs.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
      </label>:<div className="tools">
        <button onClick={()=>setDialog('import')}><FileUp/>导入清单</button>
        <button className="primary" onClick={()=>setDialog('new')}><Plus/>新建知识库</button>
      </div>}
    </div>
    {lib?<Manage key={lib.id} lib={lib} tab="new"/>:<>
      {id&&<Alert tone="warn">该知识库不存在或已归档，请重新选择。</Alert>}
      {libs.length?<section className="panel choose-library">
        <div className="split"><h2>选择要解析的知识库</h2>
          <label className="search"><Search/><input type="search" aria-label="搜索知识库" placeholder="搜索库名、简介或仓库"
            value={query} onChange={e=>search(e.target.value)}/></label>
        </div>
        {matches.map(l=>{
          const job=info.jobs.find(j=>j.library===l.id&&busy(j))
          const {sourceIssue}=readiness(l.sources,l.settings,info)
          return <Link key={l.id} className="library-option" to={job?'/tasks/'+job.id:setupUrl(l)}>
            <Mark lib={l}/><span><strong>{l.name}</strong><small>{l.sources.length} 个仓库</small></span>
            {job?<Status tone="blue">查看进行中的任务</Status>:<small>{sourceIssue||'配置任务'}</small>}<ChevronRight/>
          </Link>
        })}
        {!matches.length&&<Empty title="没有匹配的知识库" icon={Search} actions={<button onClick={()=>search('')}>清除搜索</button>}/>}
      </section>:<Empty title="先创建知识库或导入清单">知识库保存代码来源和知识版本。创建后可为本次任务选择解析方式。</Empty>}
      {dialog&&<LibraryDialog importing={dialog==='import'} onClose={()=>setDialog(null)} onSaved={l=>go(setupUrl(l))}/>}
    </>}
  </>
}

const newForm=(lib:Library):Form=>({revision:lib.revision,settings:{...lib.settings},
  sources:lib.sources.map(r=>({...r,uid:'saved-'+lib.revision+'-'+r.key}))})
function normalize(form:Form,lib:Library):Form {
  const {settings}=form
  // A hidden model field must never block a static task or remove a saved cap.
  if(settings.mode==='static'&&!validBudget(settings.maxCalls)){
    return {...form,settings:{...settings,maxCalls:lib.settings.maxCalls}}
  }
  return form
}
function sourceInput(form:Form,base:Form):Source[] {
  // Static parsers are task options even though the legacy library stores
  // them on the repository. A source-only save must preserve those defaults.
  return form.sources.map(({uid,ref,exclude=[],...row})=>({
    ...row,exclude,adapter:base.sources.find(s=>s.uid===uid)?.adapter??'source'
  }))
}
function restore(lib:Library,key:string,entry?:string):Form|null {
  try {
    const saved=JSON.parse(sessionStorage.getItem(key)??'null')
    if(saved?.revision!==lib.revision||saved.entry!==entry||!saved.settings||!Array.isArray(saved.sources))return null
    // Older drafts used an empty input for an unlimited budget.
    if(!saved.format&&saved.settings.maxCalls==='')saved.settings.maxCalls=null
    for(const k of ['parallel','rounds'] as const)if(saved.settings[k]==='')saved.settings[k]=lib.settings[k]
    return normalize({revision:saved.revision,settings:saved.settings,sources:saved.sources},lib)
  } catch {return null}
}

export function Manage({lib,tab}:{lib:Library;tab:string}) {
  const {info,mutate}=useApp()
  const {state,key}=useLocation()
  const setup=tab==='new'
  // Refreshing this form can restore it. Opening a new task must start with
  // the saved options, never another task's unsubmitted model or budget.
  const entry=setup?key:undefined
  const sourceCache='wiki-edit:'+lib.id
  const cache=setup?'wiki-task:'+lib.id:sourceCache
  const [edit,setEdit]=useState(()=>restore(lib,cache,entry)??(setup?restore(lib,sourceCache):null))
  const base=useMemo(()=>newForm(lib),[lib.id,lib.revision])
  const form=edit??base
  const [modal,set]=useState<Modal|null>(null)
  const {run,pending,error,setError}=useAction()
  const stale=edit && edit.revision!==lib.revision
  const jobs=info.jobs.filter(j=>j.library===lib.id)
  const task=jobs.find(busy)
  const close=()=>set(null)
  const config=!lib.archived&&(setup||tab==='sources')
  const tabs:Tab[]=lib.archived?[['versions','版本管理']]:[
    ['sources','代码来源',form.sources.length],
    ['jobs','解析记录',jobs.length],['versions','版本管理',lib.versions.length]]
  const update=(patch:Partial<Form>)=>{
    const next=normalize({...form,...patch},lib)
    setEdit(JSON.stringify(next)===JSON.stringify(base)?null:next)
    setError('')
  }
  const sourceProps={rows:form.sources,onChange:(sources:SourceRow[])=>update({sources})}
  useEffect(()=>{
    try {
      if(edit)sessionStorage.setItem(cache,JSON.stringify({...edit,format:2,entry}))
      else sessionStorage.removeItem(cache)
    } catch {}
  },[cache,edit,entry])
  const reset=()=>{
    setEdit(null);setError('')
    try{ sessionStorage.removeItem(cache) } catch {}
  }
  const {settings:s,sources}=form
  const {model,sourceIssue,parserIssue,connectionIssue}=readiness(sources,s,info)
  const rows=sourceInput(form,base)
  const sourceChanged=!!edit&&JSON.stringify(rows)!==JSON.stringify(sourceInput(base,base))
  const staticMode=s.mode==='static'
  const optionsChanged=staticMode?base.settings.mode!==s.mode||sources.some((r,i)=>r.adapter!==rows[i].adapter):
    JSON.stringify(s)!==JSON.stringify(base.settings)
  const relaxingPolicy=!staticMode&&lib.settings.localOnly&&!s.localOnly
  const invalid=validBudget(s.maxCalls)?'':'请求次数上限须为 1 至 1000 的整数，或选择不限次数。'
  function taskOptions() {
    if(!validBudget(s.maxCalls))throw Error(invalid)
    const settings=staticMode?{...lib.settings,mode:s.mode}:{...s,maxCalls:s.maxCalls}
    const adapters=staticMode?Object.fromEntries(sources.map(row=>[row.key.trim(),row.adapter])):undefined
    return {settings,adapters}
  }
  async function saveSources() {
    const updated=await mutate('edit',{id:lib.id,body:{revision:form.revision,sources:rows}},'代码来源已保存')
    if(!setup)reset()
    else {
      const saved=newForm(updated)
      const next={...saved,settings:s,sources:saved.sources.map((row,i)=>({...row,adapter:sources[i].adapter}))}
      setEdit(JSON.stringify(next)===JSON.stringify(saved)?null:next)
    }
    return updated
  }
  async function saveDefaults() {
    const {settings,adapters}=taskOptions()
    const body={revision:form.revision,settings,...(adapters&&{
      sources:rows.map(row=>({...row,adapter:adapters[row.key.trim()]}))
    })}
    await mutate('edit',{id:lib.id,body},'已设为本库后续任务的默认参数')
    reset()
  }
  const check=()=>run(async()=>{
    const options=taskOptions()
    const latest=sourceChanged?await saveSources():lib
    const data=await api('check',{id:lib.id,body:{revision:latest.revision,...options}})
    set({type:'confirm',data})
  })
  const editModel=(model?:Model)=>set({type:'model',model})
  const locked=pending||!!stale
  const primary=task?<Link className="btn primary" to={'/tasks/'+task.id}>查看当前任务</Link>:
    <Link className={sourceChanged&&config?'btn':'btn primary'} to={setupUrl(lib)}><Plus/>新建任务</Link>
  const policy=relaxingPolicy?'本库仅允许本机模型。取消限制会影响后续任务，请先将参数设为本库默认。':''
  const warning=sourceIssue||parserIssue||invalid||policy||connectionIssue
  return <>
    {!setup&&<>
      <Link className="back" to={state?.libraryList??(lib.archived?'/?filter=archived':'/')}><ArrowLeft/>返回知识库</Link>
      <div className="title-line internal">
        <div className="inline"><Mark lib={lib}/><h1>{lib.name}</h1>
          {!lib.archived&&<button className="icon-btn" aria-label="编辑知识库信息" title="编辑知识库信息"
            disabled={locked} onClick={()=>set({type:'edit'})}><Pencil/></button>}</div>
        <div className="tools">
          {lib.archived?<button className="primary" onClick={()=>set({type:'archive'})}>恢复知识库</button>:<>
            {recent(lib)&&tab!=='versions'&&<ReaderLink lib={lib} version={recent(lib)} className="btn"/>}
            {primary}
          </>}
        </div>
      </div>
      {tab==='sources'&&lib.description&&<p className="subtle wrap">{lib.description}</p>}
      <Tabs items={tabs.map(([id,title,count])=>[id,title,count,libUrl(lib,id)])} value={lib.archived?'versions':tab} label="知识库管理">
        {(lib.archived||tab==='versions')&&lib.history.length>0&&<ReleaseHistory lib={lib}/>}
      </Tabs>
    </>}
    {stale&&<Alert tone="warn">其他窗口更新了配置，请先核对本地修改。<button className="text" onClick={reset}>舍弃修改并刷新</button></Alert>}
    {config?<div className={setup?'setup-layout':'config-layout'}>
      <fieldset disabled={locked} className="config">
        <section className="panel source-panel">
          <div className="split">
            <h2>代码来源</h2><SourceTools {...sourceProps} disabled={locked}/>
          </div>
          {sources.length>0&&<small>读取当前 Git 提交，忽略未提交的改动。默认读取整仓，可在高级配置中限定范围。</small>}
          <Sources {...sourceProps} compact={setup}/>
        </section>
        {setup&&<Strategy form={form} update={update} editModel={editModel}/>}
      </fieldset>
      {setup?<section className="panel run-summary">
        <h2>任务确认</h2>
        <dl className="facts">
          <dt>知识库</dt><dd>{lib.name}</dd>
          <dt>代码范围</dt><dd>{sources.length} 个仓库{sources.some(r=>r.include.length||r.exclude?.length)?' · 已限定范围':''}</dd>
          <dt>解析方式</dt><dd>{modes[s.mode]}</dd>
          {s.mode==='agent'?<>
            <dt>模型</dt><dd>{model?.name??'待选择'}</dd>
            <dt>请求上限</dt><dd>{invalid?'待填写':requestLimit(s.maxCalls||null)}</dd>
          </>:<><dt>运行位置</dt><dd>本机，无模型请求</dd></>}
          <dt>任务产出</dt><dd>生成草稿，手动发布</dd>
        </dl>
        {task?<Alert tone="info">这个库已有任务在执行。</Alert>:warning&&<Alert tone="warn">{warning}{warning===connectionIssue?'，仍可先检查范围。':''}</Alert>}
        <Alert message={error}/>
        <small>{sourceChanged?'代码来源会保存到知识库。':''}解析参数仅用于本次任务。检查在本机完成，确认后才下发。</small>
        {task?primary:<button className="primary" disabled={locked||!!sourceIssue||!!parserIssue||!!invalid||relaxingPolicy} onClick={check}>
          {pending?<Spinner/>:<ScanSearch/>}{sourceChanged?'保存来源并检查':'检查范围'}</button>}
        {edit&&!stale&&<div className="tool-row">
          <button className="text" disabled={pending} onClick={reset}>撤销更改</button>
          {sourceChanged?<button disabled={locked} onClick={()=>run(saveSources)}>仅保存来源</button>:
            optionsChanged&&<button disabled={locked||!!invalid||!!parserIssue} onClick={()=>run(saveDefaults)}>设为本库默认</button>}
        </div>}
      </section>:<>
        <Alert message={error}/>
        {sourceChanged&&!stale&&<div className="save-bar"><span>代码来源有未保存的更改</span>
          <button className="text" disabled={pending} onClick={reset}>撤销更改</button>
          <button className="primary" disabled={locked} onClick={()=>run(saveSources)}>{pending&&<Spinner/>}保存来源</button>
        </div>}
      </>}
    </div>:<>
      {sourceChanged&&<Alert tone="info">代码来源有未保存的更改。<Link to={libUrl(lib)}>查看来源</Link></Alert>}
      {lib.archived||tab==='versions'?<Versions lib={lib}/>:<Tasks lib={lib}/>}
    </>}
    {modal?.type==='edit'&&<LibraryDialog lib={lib} onClose={close} onSaved={updated=>{
      if(edit)setEdit({...edit,revision:updated.revision})
      else reset()
    }}/>}
    {modal?.type==='archive'&&<ArchiveDialog lib={lib} onClose={close}/>}
    {modal?.type==='confirm'&&<Confirmation lib={lib} check={modal.data} onStarted={reset} onClose={close} addModel={()=>editModel()} recheck={()=>{close();check()}}/>}
    {modal?.type==='model'&&<ModelDialog model={modal.model} onClose={close} onSaved={m=>{
      if(m.enabled&&!modal.model)update({settings:{...s,modelId:m.id}})
    }}/>}
  </>
}
