import type {Check,Library,Model} from '../../shared/domain'
import {useEffect,useState} from 'react'
import {useQuery} from '@tanstack/react-query'
import {useLocation,useSearchParams} from 'react-router'
import {ArrowLeft,ChevronRight,FileUp,GitBranch,Plus,ScanSearch,Search} from 'lucide-react'
import {Actions,Alert,api,Dialog,Empty,libUrl,Link,Mark,modes,requestLimit,setupUrl,short,Spinner,Status,useAction,useApp} from './core'
import {LibraryDialog} from './Libraries'
import {ModelDialog} from './ModelForm'
import {Snapshot} from './Snapshot'
import {Strategy,type TaskSettings} from './Strategy'
import {TaskScope} from './TaskScope'
import {copyOptions,initialChoices,libraryQueue,matchesSelection,readiness,selectedSources,type TaskChoice,validBudget} from './workflow'

type Modal={type:'confirm';data:Check}|{type:'model';model?:Model}

function Confirmation({lib,check,partial,onClose,addModel,recheck,onStarted}:{
  lib:Library;check:Check;partial:boolean;onClose:()=>void;addModel:()=>void;recheck:()=>void;onStarted:()=>void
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
  const ahead=libraryQueue(info.jobs,lib.id)
  const needModel=blocked&&!info.models.length
  return <Dialog wide title={blocked?'代码范围检查结果':'确认下发解析任务'} onClose={onClose} busy={pending}>
    <div className="split"><strong className="wrap">{lib.name}</strong><Status tone="blue">{modes[settings.mode]}</Status></div>
    <Snapshot summary={summary}/>
    {partial&&<Alert tone="info">本次只解析部分范围。生成的草稿仅包含所选内容，不会自动合并旧版本。</Alert>}
    {blocked?<Alert tone="warn" message={blocked}/>:model?<><h3>模型连接 · {model.name}</h3>
      <p className="wrap">{model.name!==model.model?model.model+' · ':''}{model.endpoint}</p>
      <p className="subtle">{model.stream?'流式':'非流式'} · 单次超时 {model.timeout} 秒 · {requestLimit(settings.maxCalls)} · 并行 {Math.min(model.parallel,settings.parallel)} · 复查 {settings.rounds} 轮</p>
      <Alert tone="warn">将向上述模型发送入选文件的路径、源码片段和提取结果。请核对敏感内容。短暂故障会自动重试，超时的请求可能仍会计费。</Alert>
    </>:<p>在本机静态提取，不调用模型。</p>}
    <p className="subtle">只读以上提交，忽略未提交的改动。新结果存为草稿，相同构建将复用，已发布版本不变。</p>
    {!!ahead.length&&ticket&&<Alert tone="info">本库已有 {ahead.length} 个任务，完成或取消后将按顺序开始。排队期间代码提交和解析参数保持不变。</Alert>}
    <Alert message={error}/>
    <Actions onClose={onClose} cancel="返回修改" busy={pending}
      submit={error?'重新检查':ticket?ahead.length?'加入队列':'确认下发':needModel?'添加模型配置':null}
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
    {lib?<SetupForm key={lib.id+params.get('copy')} lib={lib} copy={params.get('copy')}/>:<>
      {id&&<Alert tone="warn">该知识库不存在或已归档，请重新选择。</Alert>}
      {libs.length?<section className="panel choose-library">
        <div className="split"><h2>选择要解析的知识库</h2>
          <label className="search"><Search/><input type="search" aria-label="搜索知识库" placeholder="搜索库名、简介或仓库"
            value={query} onChange={e=>search(e.target.value)}/></label>
        </div>
        {matches.map(l=>{
          const ahead=libraryQueue(info.jobs,l.id)
          const ready=l.sources.some(s=>s.path.trim())
          return <Link key={l.id} className="library-option" to={ready?setupUrl(l):libUrl(l)}>
            <Mark lib={l}/><span><strong>{l.name}</strong><small>{l.sources.length} 个仓库</small></span>
            <small>{!ready?'去知识库添加仓库':ahead.length?'选择范围 · 下发后排队':'选择解析范围'}</small><ChevronRight/>
          </Link>
        })}
        {!matches.length&&<Empty title="没有匹配的知识库" icon={Search} actions={<button onClick={()=>search('')}>清除搜索</button>}/>}
      </section>:<Empty title="先创建知识库或导入清单">知识库保存代码来源和知识版本。先在库中添加仓库，再选择本次解析范围。</Empty>}
      {dialog&&<LibraryDialog importing={dialog==='import'} onClose={()=>setDialog(null)} onSaved={l=>go(l.sources.length?setupUrl(l):libUrl(l))}/>}
    </>}
  </>
}

type Draft={revision:number;settings:TaskSettings;choices:TaskChoice[]}
const newTask=(lib:Library):Draft=>({revision:lib.revision,settings:lib.settings,choices:initialChoices(lib.sources)})

// Restore only this navigation entry. Source edits and drafts from another task
// must never change which repositories a fresh task will read.
function restore(lib:Library,cache:string,entry:string):Draft|null {
  try {
    const saved=JSON.parse(sessionStorage.getItem(cache)??'null')
    if(saved?.revision!==lib.revision||saved.entry!==entry||!saved.settings||!Array.isArray(saved.choices))return null
    if(saved.choices.length!==lib.sources.length||lib.sources.some((r,i)=>r.key!==saved.choices[i]?.key))return null
    return {revision:lib.revision,settings:saved.settings,choices:saved.choices}
  } catch {return null}
}

function SetupForm({lib,copy}:{lib:Library;copy:string|null}) {
  const source=useQuery({
    queryKey:['copy-task',copy],enabled:!!copy,
    queryFn:({signal})=>api('job',{id:copy!},signal)
  })
  if(!copy)return <TaskForm lib={lib}/>
  if(source.isPending)return <div className="loading"><Spinner/>读取原任务配置</div>
  const initial=source.data&&copyOptions(lib,source.data)
  if(!initial)return <Alert tone="warn">{source.error?.message??'原任务与当前代码来源不匹配，无法直接复制。'} <Link to={setupUrl(lib)}>重新选择解析范围</Link></Alert>
  return <TaskForm lib={lib} initial={initial} copy={copy}/>
}

function TaskForm({lib,initial,copy}:{lib:Library;initial?:Draft;copy?:string}) {
  const {info,mutate}=useApp()
  const {key:entry}=useLocation()
  const cache='wiki-task:'+lib.id
  const [edit,setEdit]=useState(()=>restore(lib,cache,entry)??initial??null)
  const [modal,set]=useState<Modal|null>(null)
  const {run,pending,error,setError}=useAction()
  const base=newTask(lib)
  const draft=edit??base
  const {settings:s,choices}=draft
  const stale=draft.revision!==lib.revision
  const ahead=libraryQueue(info.jobs,lib.id)
  const task=ahead[0]
  const locked=pending||stale
  const close=()=>set(null)
  const editModel=(model?:Model)=>set({type:'model',model})
  const update=(patch:Partial<Draft>,defaults=base)=>{
    const next={...draft,...patch}
    if(next.settings.mode==='static'&&!validBudget(next.settings.maxCalls)){
      next.settings={...next.settings,maxCalls:defaults.settings.maxCalls}
    }
    setEdit(JSON.stringify(next)===JSON.stringify(defaults)?null:next)
    setError('')
  }
  useEffect(()=>{
    try {
      if(edit)sessionStorage.setItem(cache,JSON.stringify({...edit,entry}))
      else sessionStorage.removeItem(cache)
    } catch {}
  },[cache,edit,entry])
  const reset=()=>{
    setEdit(null);setError('')
    try{sessionStorage.removeItem(cache)}catch{}
  }
  const sources=selectedSources(lib.sources,choices)
  const {model,parserIssue,connectionIssue}=readiness(sources,s,info)
  const staticMode=s.mode==='static'
  const optionsChanged=staticMode?lib.settings.mode!==s.mode||sources.some(r=>lib.sources.find(row=>row.key===r.key)?.adapter!==r.adapter):
    JSON.stringify(s)!==JSON.stringify(lib.settings)
  const relaxingPolicy=!staticMode&&lib.settings.localOnly&&!s.localOnly
  const invalid=validBudget(s.maxCalls)?'':'请求次数上限须为 1 至 1000 的整数，或选择不限次数。'
  function taskOptions() {
    if(!validBudget(s.maxCalls))throw Error(invalid)
    const settings=staticMode?{...lib.settings,mode:s.mode}:{...s,maxCalls:s.maxCalls}
    const adapters=staticMode?Object.fromEntries(sources.map(row=>[row.key,row.adapter])):undefined
    return {settings,adapters}
  }
  async function saveDefaults() {
    const body={revision:draft.revision,...taskOptions()}
    const saved=await mutate('edit',{id:lib.id,body},'已保存默认解析参数，本次范围仅用于当前任务')
    // Preserve any per-run narrowing even after saving parser defaults.
    update({revision:saved.revision,settings:saved.settings},newTask(saved))
  }
  const check=()=>run(async()=>{
    const scope=choices.filter(c=>c.selected).map(({key,include,exclude})=>({key,include,exclude}))
    const body={revision:draft.revision,scope,...taskOptions()}
    const data=await api('check',{id:lib.id,body})
    // Older servers ignored additional request fields. Never confirm a broader ticket.
    if(data.settings.mode!==s.mode||!matchesSelection(sources,data))throw Error('服务返回的范围或解析方式与本次选择不一致，请更新服务并重新检查。')
    set({type:'confirm',data})
  })
  const policy=relaxingPolicy?'本库仅允许本机模型。取消限制会影响后续任务，请先将参数设为本库默认。':''
  const warning=!sources.length?'请至少选择一个仓库。':parserIssue||invalid||policy||connectionIssue
  const partial=sources.length<lib.sources.length||choices.some(c=>c.selected&&(c.include||c.exclude))
  if(!lib.sources.some(r=>r.path.trim()))return <Empty icon={GitBranch} title="还没有可解析的仓库"
    actions={<Link className="btn primary" to={libUrl(lib)}>去知识库配置仓库</Link>}>
    在「代码来源」中添加仓库并保存后，即可选择本次解析范围。
  </Empty>
  return <>
    {copy&&edit&&!stale&&<Alert tone="info">已复制任务 {short(copy)} 的配置。检查时会读取当前 Git 提交，请核对本次范围。</Alert>}
    {stale&&<Alert tone="warn">知识库已更新，请重新选择本次范围。<button className="text" onClick={reset}>载入最新配置</button></Alert>}
    <div className="setup-layout">
      <fieldset disabled={locked} className="config">
        <TaskScope lib={lib} choices={choices} onChange={choices=>update({choices})}/>
        <Strategy form={{settings:s,sources}} onSettings={settings=>update({settings})} editModel={editModel}
          onAdapter={(key,adapter)=>update({choices:choices.map(c=>c.key===key?{...c,adapter}:c)})}/>
      </fieldset>
      <section className="panel run-summary">
        <h2>任务确认</h2>
        <dl className="facts">
          <dt>知识库</dt><dd>{lib.name}</dd>
          <dt>解析范围</dt><dd>{sources.length} / {lib.sources.length} 个仓库{sources.length>0&&partial?' · 部分范围':''}</dd>
          <dt>解析方式</dt><dd>{modes[s.mode]}</dd>
          {s.mode==='agent'?<>
            <dt>模型</dt><dd>{model?.name??'待选择'}</dd>
            <dt>请求上限</dt><dd>{invalid?'待填写':requestLimit(s.maxCalls||null)}</dd>
          </>:<><dt>运行位置</dt><dd>本机，无模型请求</dd></>}
          <dt>任务产出</dt><dd>生成草稿，手动发布</dd>
        </dl>
        {task&&<Alert tone="info">本库还有 {ahead.length} 个任务，确认后按顺序排队。 <Link to={'/tasks/'+task.id}>{task.status==='paused'?'查看暂停任务':'查看当前任务'}</Link></Alert>}
        {warning&&<Alert tone="warn">{warning}{warning===connectionIssue?'，仍可先检查范围。':''}</Alert>}
        <Alert message={error}/>
        <small>{partial&&sources.length?'草稿仅包含本次所选范围。':''}检查在本机完成，确认后才下发。</small>
        <button className="primary" disabled={locked||!sources.length||!!parserIssue||!!invalid||relaxingPolicy} onClick={check}>
          {pending?<Spinner/>:<ScanSearch/>}检查范围</button>
        {edit&&!stale&&<div className="tool-row">
          <button className="text" disabled={pending} onClick={reset}>撤销更改</button>
          {optionsChanged&&<button disabled={locked||!sources.length||!!invalid||!!parserIssue} onClick={()=>run(saveDefaults)}>设为本库默认</button>}
          {optionsChanged&&<small>只保存解析参数，不保存本次范围。</small>}
        </div>}
      </section>
    </div>
    {modal?.type==='confirm'&&<Confirmation lib={lib} check={modal.data} partial={partial} onStarted={reset} onClose={close} addModel={()=>editModel()} recheck={()=>{close();check()}}/>}
    {modal?.type==='model'&&<ModelDialog model={modal.model} onClose={close} onSaved={m=>{
      if(m.enabled&&!modal.model)update({settings:{...s,modelId:m.id}})
    }}/>}
  </>
}
