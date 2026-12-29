import type {Library,Source} from '../../shared/domain'
import {useEffect,useMemo,useState} from 'react'
import {useLocation,useNavigate} from 'react-router'
import {ArrowLeft,Pencil,Plus} from 'lucide-react'
import {Alert,busy,type Tab,libUrl,Link,Mark,ReaderLink,recent,setupUrl,Spinner,Tabs,useAction,useApp} from './core'
import {LibraryDialog,ArchiveDialog} from './Libraries'
import {Sources,SourceTools,type SourceRow} from './Sources'
import {Tasks} from './Tasks'
import {ReleaseHistory,Versions} from './Versions'

type SourceDraft={revision:number;sources:SourceRow[];baseline:string}
const sourceConfig=(lib:Library)=>JSON.stringify(lib.sources.map(({adapter,...repo})=>repo))
function restore(lib:Library,key:string):SourceDraft|null {
  try {
    const draft=JSON.parse(sessionStorage.getItem(key)??'null')
    if(!Array.isArray(draft?.sources))return null
    // Saving task defaults advances the revision, but leaves path edits applicable.
    const baseline=sourceConfig(lib)
    if(draft.revision!==lib.revision&&draft.baseline!==baseline)return null
    const sources=draft.sources.map((r:SourceRow)=>({...r,uid:r.uid.replace(/^saved-\d+-/,'saved-')}))
    return {revision:lib.revision,sources,baseline}
  } catch {}
  return null
}
function sourceInput(rows:SourceRow[],base:SourceRow[]):Source[] {
  // Preserve the parser default on renames, including drafts saved by the previous editor.
  return rows.map(({uid,ref,exclude=[],...row})=>({
    ...row,exclude,adapter:base.find(s=>s.uid===uid)?.adapter??'source'
  }))
}

export function Manage({lib,tab}:{lib:Library;tab:string}) {
  const {info,mutate}=useApp()
  const {state,pathname,search}=useLocation()
  const navigate=useNavigate()
  const cache='wiki-edit:'+lib.id
  const [edit,setEdit]=useState(()=>restore(lib,cache))
  const base=useMemo(()=>lib.sources.map(r=>({...r,uid:'saved-'+r.key})),[lib.sources])
  const rows=edit?.sources??base
  const [modal,set]=useState<'edit'|'archive'|null>(null)
  const {run,pending,error,setError}=useAction()
  const stale=!!edit&&edit.revision!==lib.revision
  const locked=pending||stale
  const jobs=info.jobs.filter(j=>j.library===lib.id)
  const task=jobs.findLast(busy)
  const close=()=>set(null)
  const config=!lib.archived&&tab==='sources'
  const tabs:Tab[]=lib.archived?[['versions','版本管理']]:[
    ['sources','代码来源',rows.length],
    ['jobs','解析记录',jobs.length],['versions','版本管理',lib.versions.length]]
  const sourceProps={rows,onChange:(sources:SourceRow[])=>{
    const changed=JSON.stringify(sourceInput(sources,base))!==JSON.stringify(sourceInput(base,base))
    setEdit(changed?{revision:lib.revision,sources,baseline:sourceConfig(lib)}:null)
    setError('')
  }}
  useEffect(()=>{
    try {
      if(edit)sessionStorage.setItem(cache,JSON.stringify(edit))
      else sessionStorage.removeItem(cache)
    } catch {}
  },[cache,edit])
  const reset=()=>{
    setEdit(null);setError('')
    try{sessionStorage.removeItem(cache)}catch{}
  }
  const saveSources=(start=false)=>run(async()=>{
    if(!edit)return
    const updated=await mutate('edit',{id:lib.id,body:{revision:edit.revision,sources:sourceInput(rows,base)}},'代码来源已保存')
    reset()
    if(start){
      navigate(setupUrl(updated),{state:{origin:pathname+search,libraryList:state?.libraryList}})
      window.scrollTo(0,0)
    }
  })
  const ready=rows.some(r=>r.path.trim())
  const primary=edit&&config&&ready?<button className="primary" disabled={locked} onClick={()=>saveSources(true)}><Plus/>保存并新建任务</button>:
    !edit&&ready?<Link className="btn primary" to={setupUrl(lib)}><Plus/>新建任务</Link>:
    !config?<Link className="btn primary" to={libUrl(lib)}>{edit?'查看来源修改':'配置代码来源'}</Link>:null
  return <>
    <Link className="back" to={state?.libraryList??(lib.archived?'/?filter=archived':'/')}><ArrowLeft/>返回知识库</Link>
    <div className="title-line internal">
      <div className="inline"><Mark lib={lib}/><h1>{lib.name}</h1>
        {!lib.archived&&<button className="icon-btn" aria-label="编辑知识库信息" title="编辑知识库信息"
          disabled={locked} onClick={()=>set('edit')}><Pencil/></button>}</div>
      <div className="tools">
        {lib.archived?<button className="primary" onClick={()=>set('archive')}>恢复知识库</button>:<>
          {recent(lib)&&tab!=='versions'&&<ReaderLink lib={lib} version={recent(lib)} className="btn"/>}
          {task&&<Link to={'/tasks/'+task.id}>{task.status==='paused'?'查看暂停任务':'查看当前任务'}</Link>}
          {primary}
        </>}
      </div>
    </div>
    {tab==='sources'&&lib.description&&<p className="subtle wrap">{lib.description}</p>}
    <Tabs items={tabs.map(([id,title,count])=>[id,title,count,libUrl(lib,id)])} value={lib.archived?'versions':tab} label="知识库管理">
      {(lib.archived||tab==='versions')&&lib.history.length>0&&<ReleaseHistory lib={lib}/>}
    </Tabs>
    {stale&&<Alert tone="warn">其他窗口更新了配置，请先核对本地修改。<button className="text" onClick={reset}>舍弃修改并刷新</button></Alert>}
    <Alert message={error}/>
    {config?<div className="config-layout">
      <fieldset disabled={locked} className="config">
        <section className="panel source-panel">
          <div className="split"><h2>代码来源</h2><SourceTools {...sourceProps} disabled={locked}/></div>
          {rows.length>0&&<small>默认允许读取整个仓库，可在高级配置中限定范围。新建任务时可以只选部分仓库和路径。</small>}
          <Sources {...sourceProps}/>
        </section>
      </fieldset>
      {edit&&!stale&&<div className="save-bar"><span>代码来源有未保存的更改</span>
        <button className="text" disabled={pending} onClick={reset}>撤销更改</button>
        <button className="primary" disabled={locked} onClick={()=>saveSources()}>{pending&&<Spinner/>}保存来源</button>
      </div>}
    </div>:<>
      {edit&&<Alert tone="info">代码来源有未保存的更改。<Link to={libUrl(lib)}>查看来源</Link></Alert>}
      {lib.archived||tab==='versions'?<Versions lib={lib}/>:<Tasks lib={lib}/>}
    </>}
    {modal==='edit'&&<LibraryDialog lib={lib} onClose={close} onSaved={updated=>{
      if(edit)setEdit({...edit,revision:updated.revision})
      else reset()
    }}/>}
    {modal==='archive'&&<ArchiveDialog lib={lib} onClose={close}/>}
  </>
}
