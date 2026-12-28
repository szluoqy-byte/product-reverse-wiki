import type {Adapter,Check,Library,Model,Settings} from '../../shared/domain'
import type {SourceRow} from './Sources'
import React, {useEffect, useMemo, useState} from 'react'
import {Pencil, Play, Plus} from 'lucide-react'
import {Actions, Alert, api, busy, Dialog, Field, type Tab, libUrl, Link, Mark, modes, ReaderLink, recent, requestLimit, Spinner, Tabs, useAction, useApp} from './core'
import {LibraryDialog, ArchiveDialog} from './Libraries'
import {Sources, SourceTools} from './Sources'
import {ModelDialog} from './Models'
import {Tasks} from './Tasks'
import {ReleaseHistory, Versions} from './Versions'
import {Snapshot} from './Snapshot'

type Numeric='rounds'|'parallel'|'maxCalls'
interface Form {
  revision:number; sources:SourceRow[]
  settings:Omit<Settings,Numeric> & Record<Numeric,number|''>
}
type Modal={type:'edit'|'archive'}|{type:'confirm';data:Check}|{type:'model';model?:Model|null;recheck:boolean}

function Confirmation({lib,check,changeSettings,onClose,addModel}:{
  lib:Library;check:Check;changeSettings:()=>void;onClose:()=>void;addModel:()=>void
}) {
  const {settings,summary,model,ticket,blocked}=check
  const {pending,error,run}=useAction()
  const {mutate,info,go}=useApp()
  const start=()=>run(async()=>{
    const task=await mutate('run',{id:lib.id,body:{ticket}})
    go('/tasks/'+task.id)
  })
  const needModel=blocked&&!info.models.length
  return <Dialog wide title="确认解析范围" onClose={onClose} busy={pending}>
    <Snapshot summary={summary}/>
    {blocked?<Alert tone="warn" message={needModel?'解析前需要一个通过测试的模型连接。':blocked}/>:model?<><h3>{modes[settings.mode]} · {model.name}</h3>
      <p className="wrap">{model.model} · {model.endpoint}</p>
      <p className="subtle">单次超时 {model.timeout} 秒 · {requestLimit(settings.maxCalls)} · 并行 {Math.min(model.parallel,settings.parallel)} · 复查 {settings.rounds} 轮</p>
      <Alert tone="warn">将向上述模型发送入选文件的路径、源码片段和提取结果。请确认已排除敏感内容。短暂故障会自动重试，超时的请求可能仍会计费。</Alert>
    </>:<p>静态提取在本机运行，不调用模型。</p>}
    <p className="subtle">本次只读取以上提交，不含未提交的改动。解析结果保存为草稿。</p>
    <Alert message={error}/>
    <Actions onClose={onClose} cancel={blocked?'返回':'取消'} busy={pending}
      submit={ticket?'启动解析':needModel?'添加模型连接':'前往解析设置'}
      onSubmit={ticket?start:needModel?addModel:changeSettings}/>
  </Dialog>
}

function Strategy({form,update,editModel,lib}:{
  form:Form;update:(patch:Partial<Form>)=>void;editModel:(model?:Model)=>void;lib:Library
}) {
  const {info}=useApp()
  const {settings:s,sources}=form
  const change=(patch:Partial<Form["settings"]>)=>update({settings:{...s,...patch}})
  const defaultModel=info.models.find(m=>m.id===info.defaultModel)
  const model=s.modelId?info.models.find(m=>m.id===s.modelId):defaultModel
  const num=(key:Numeric)=>({value:s[key],onChange:(e:React.ChangeEvent<HTMLInputElement>)=>change({[key]:e.target.value===''?'':Number(e.target.value)})})
  const describe=(m:Model)=>m.name+' · '+m.model+(!m.enabled?'（已停用）':'')
  return <section className="strategy">
    <h2>解析方式</h2>
    <div className="radios">
      {([['agent','用模型提取产品功能、条件、影响与旅程。'],
        ['static','本机解析 Angular 页面或 OpenAPI 接口。']] as const).map(([id,description])=>
        <label key={id} className="choice"><input type="radio" name="mode" checked={s.mode===id} onChange={()=>change({mode:id})}/>
          <span><strong>{modes[id]}</strong><small>{description}</small></span></label>)}
    </div>
    {s.mode==='static'?<>
      <h2>静态解析器</h2>
      {!sources.length&&<Link to={libUrl(lib)}>请先添加仓库</Link>}
      <div className="fields">{sources.map(row=><Field key={row.uid} label={row.key||'新仓库'}>
        <select value={row.adapter} onChange={e=>update({sources:sources.map(r=>r.uid===row.uid?{...r,adapter:e.target.value as Adapter}:r)})}>
          <option value="source" disabled>请选择解析器</option><option value="angular">Angular 页面与路由</option><option value="openapi">OpenAPI 接口契约</option>
        </select></Field>)}</div></>:<>
      <h2>模型连接</h2>
      <div className="tool-row">
        {info.models.length?<select aria-label="选择模型连接" value={s.modelId} onChange={e=>change({modelId:e.target.value})}>
          <option value="">系统默认{defaultModel?' · '+describe(defaultModel):'（未配置）'}</option>
          {info.models.map(m=><option key={m.id} value={m.id} disabled={!m.enabled||s.localOnly&&!m.local}>{describe(m)}</option>)}
        </select>:<span className="subtle">尚未配置模型</span>}
        {model&&<button onClick={()=>editModel(model)}>编辑与测试</button>}
        <button onClick={()=>editModel()}><Plus/>添加连接</button>
      </div>
      {model&&<>
        <small className="wrap">{model.endpoint}</small>
        {(!model.enabled||!model.testedAt||s.localOnly&&!model.local)&&<Alert tone="warn"
          message={!model.enabled?'此连接已停用':s.localOnly&&!model.local?'请选择本机模型':'请先测试连接，再启动解析'}/>}
      </>}
      <label className="check"><input type="checkbox" checked={s.localOnly} onChange={e=>change({localOnly:e.target.checked})}/>仅允许连接本机模型</label>
      <details className="details parameters">
        <summary>复查与请求限制</summary>
        <div className="fields three">
          <Field label="复查轮数" hint="0 至 3 轮"><input type="number" min={0} max={3} {...num('rounds')}/></Field>
          <Field label="并行任务数" hint="受连接并发上限约束"><input type="number" min={1} max={8} {...num('parallel')}/></Field>
          <Field label="请求次数上限" hint="留空不限，可填 1 至 1000 的整数"><input type="number" min={1} max={1000} placeholder="不限" {...num('maxCalls')}/></Field>
        </div>
      </details>
    </>}
  </section>
}

const newForm=(lib:Library):Form=>({revision:lib.revision,settings:{...lib.settings,maxCalls:lib.settings.maxCalls??''},
  sources:lib.sources.map(r=>({...r,uid:'saved-'+lib.revision+'-'+r.key}))})
function formInput({revision,settings,sources}:Form) {
  // Older browser drafts may still contain a manually selected ref.
  return {revision,settings,sources:sources.map(({uid,ref,exclude=[],...r})=>({...r,exclude}))}
}
function restore(lib:Library,key:string):Form|null {
  try {const saved=JSON.parse(sessionStorage.getItem(key)??'null');if(saved?.revision===lib.revision)return saved} catch {}
  return null
}

export function Manage({lib,tab}:{lib:Library;tab:string}) {
  const {info,mutate,go}=useApp()
  const cache='wiki-edit:'+lib.id
  const [edit,setEdit]=useState(()=>restore(lib,cache))
  // Polling replaces library objects even when no settings have changed.
  const base=useMemo(()=>newForm(lib),[lib.id,lib.revision])
  const form=edit??base
  const [modal,set]=useState<Modal|null>(null)
  const {run,pending,error,setError}=useAction()
  const stale=edit && edit.revision!==lib.revision
  const jobs=info.jobs.filter(j=>j.library===lib.id)
  const task=jobs.find(busy)
  const close=()=>set(null)
  const isConfig=!lib.archived&&(tab==='settings'||tab==='sources')
  const tabs:Tab[]=lib.archived?[['versions','版本管理']]:[
    ['sources','代码来源',form.sources.length||undefined],['settings','解析设置'],
    ['jobs','解析记录',jobs.length||undefined],['versions','版本管理',lib.versions.length||undefined]]
  const update=(patch:Partial<Form>)=>{
    setEdit(old=>{
      const next={...old??base,...patch}
      return JSON.stringify(formInput(next))===JSON.stringify(formInput(base))?null:next
    })
    setError('')
  }
  const sourceProps={rows:form.sources,onChange:(sources:SourceRow[])=>update({sources})}
  useEffect(()=>{
    try { if(edit)sessionStorage.setItem(cache,JSON.stringify(edit));else sessionStorage.removeItem(cache) } catch {}
  },[cache,edit])
  const reset=()=>{
    setEdit(null);setError('')
    try{ sessionStorage.removeItem(cache) } catch {}
  }
  async function save(value:Form,notice:string) {
    const input=formInput(value)
    const {parallel,rounds,maxCalls}=input.settings
    if(parallel==='')throw Error('并行度应为 1 到 8 的整数')
    if(rounds==='')throw Error('复查轮数应为 0 到 3 的整数')
    const body={...input,settings:{...input.settings,parallel,rounds,maxCalls:maxCalls===''?null:maxCalls}}
    const updated=await mutate('edit',{id:lib.id,body},notice)
    reset()
    return updated
  }
  const check=(value=edit)=>run(async()=>{
    const latest=value?await save(value,'已保存解析配置'):lib
    if(latest.sources.some(r=>!r.path)) {
      if(tab!=='sources')go(libUrl(lib))
    } else if(latest.settings.mode==='static'&&latest.sources.some(r=>r.adapter==='source')&&tab!=='settings') {
      go(libUrl(lib,'settings'))
    }
    const data=await api('check',{id:lib.id,body:{revision:latest.revision}})
    set({type:'confirm',data})
  })
  const showSettings=()=>{close();go(libUrl(lib,'settings'))}
  const editModel=(model?:Model|null,recheck=false)=>set({type:'model',model,recheck})
  const locked=pending||!!stale
  return <>
    <div className="title-line internal">
      <div className="inline"><Mark lib={lib}/><h1>{lib.name}</h1>
        {!lib.archived&&<button className="icon-btn" aria-label="编辑知识库信息" title="编辑知识库信息"
          disabled={locked} onClick={()=>set({type:'edit'})}><Pencil/></button>}</div>
      <div className="tools">
        {lib.archived?<button className="primary" onClick={()=>set({type:'archive'})}>恢复知识库</button>:isConfig&&<>
          {edit&&!stale?<><button className="text" disabled={pending} onClick={reset}>撤销更改</button>
            <button className={task||!form.sources.length?'primary':''} disabled={locked}
              onClick={()=>run(()=>save(form,'已保存，下次解析生效'))}>保存更改</button></>
            :recent(lib)&&<ReaderLink lib={lib} version={recent(lib)} className="btn"/>}
          {task?<Link className="btn" to={'/tasks/'+task.id}>查看当前任务</Link>
            :form.sources.length>0&&<button className="primary" disabled={locked} onClick={()=>check()}>
              {pending?<Spinner/>:<Play/>}{edit?'保存并解析':'检查并解析'}</button>}
        </>}
      </div>
    </div>
    {tab==='sources'&&lib.description&&<p className="subtle wrap">{lib.description}</p>}
    <Tabs items={tabs.map(([id,title,count])=>[id,title,count,libUrl(lib,id)])} value={lib.archived?'versions':tab} label="知识库管理">
      {isConfig&&tab==='sources'&&<SourceTools {...sourceProps} disabled={locked}/>}
      {(lib.archived||tab==='versions')&&lib.history.length>0&&<ReleaseHistory lib={lib}/>}
    </Tabs>
    {stale&&<Alert tone="warn">其他窗口更新了配置，请先核对本地修改。<button className="text" onClick={reset}>舍弃修改并刷新</button></Alert>}
    <Alert message={error}/>
    {lib.archived||tab==='versions'?<Versions lib={lib}/>:tab==='jobs'?<Tasks lib={lib}/>:
      <fieldset disabled={locked} className="config">
        {tab==='sources'?<Sources {...sourceProps}/>:<Strategy form={form} update={update} editModel={editModel} lib={lib}/>}
      </fieldset>}
    {!isConfig&&edit&&<p className="subtle">代码来源或解析设置有未保存的更改。</p>}
    {modal?.type==='edit'&&<LibraryDialog lib={lib} onClose={close} onSaved={updated=>{
      if(edit)setEdit({...edit,revision:updated.revision})
      else reset()
    }}/>}
    {modal?.type==='archive'&&<ArchiveDialog lib={lib} onClose={close}/>}
    {modal?.type==='confirm'&&<Confirmation lib={lib} check={modal.data} onClose={close} changeSettings={showSettings} addModel={()=>editModel(null,true)}/>}
    {modal?.type==='model'&&<ModelDialog model={modal.model} onClose={close} onSaved={m=>{
      if(modal.model?.id===m.id)return
      const next={...form,settings:{...form.settings,modelId:m.id}}
      setEdit(next)
      if(modal.recheck)check(next)
    }}/>}
  </>
}
