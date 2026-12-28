import {useQuery} from '@tanstack/react-query'
import type {Directory,FileItem,Source,Tree} from '../../shared/domain'
import type {RequestData} from '../../shared/http'
import React, {useEffect, useState, useRef}  from 'react'
import {ArrowUp, ChevronRight, File, Folder, GitBranch, HardDrive, Search} from 'lucide-react'
import {Actions,Alert,api,Dialog,Spinner,useAction,useApp} from './core'
import {childPath, folderName} from './repo-paths'

function useBrowse<K extends 'directory'|'tree'>(entry:K,input:RequestData<K>) {
  const {data,error,isPending}=useQuery({
    queryKey:['repo',entry,input],queryFn:({signal})=>api(entry,input,signal),gcTime:0
  })
  return {data,error:error?.message,loading:isPending}
}
function PathList({data,error,loading,render,query}:{
  data?:Directory|Tree;error?:string;loading:boolean;render:(row:FileItem)=>React.ReactNode;query:string
}) {
  const ref=useRef<HTMLDivElement>(null)
  useEffect(()=>{if(ref.current)ref.current.scrollTop=0},[data,query])
  if(error)return <Alert message={error}/>
  if(loading||!data)return <div className="loading"><Spinner/>读取目录中</div>
  const rows=data.items.filter(i=>i.name.toLowerCase().includes(query.trim().toLowerCase()))
  return <div ref={ref} className="file-browser">{rows.length?rows.map(render):<p className="subtle">没有匹配的文件或目录</p>}</div>
}
function Location({path,onUp,setQuery,query,searchable=true}:{
  path:string;onUp:(()=>void)|null;setQuery:(value:string)=>void;query:string;searchable?:boolean
}) {
  return <>
    <div className="location">
      <button onClick={onUp??undefined} disabled={!onUp} className="small" title="上一级"><ArrowUp/>上一级</button>
      <code className="wrap">{path}</code>
    </div>
    {searchable&&<label className="search"><Search/><input type="search" placeholder="筛选本层文件和目录" aria-label="筛选本层文件和目录"
      value={query} onChange={e=>setQuery(e.target.value)}/></label>}
  </>
}
export function DirectoryPicker({manifest=false,onClose,onPick,initial}:{
  manifest?:boolean;initial?:string;onClose:()=>void;onPick:(path:string)=>void
}) {
  const {info:{roots,canPick,grants=[]},mutate}=useApp()
  const {pending,run,error}=useAction()
  const [path,setPath]=useState(initial&&!grants.includes(initial)?initial:roots[0])
  const [query,setQuery]=useState('')
  const state=useBrowse('directory',{body:{path,manifests:manifest}})
  const {data}=state
  const atRoot=!manifest&&data?.git&&!data.items.length
  const move=(next:string)=>{setPath(next);setQuery('')}
  const choose=()=>run(async()=>{
    const result=await mutate('choose',{body:{}})
    if(result.path)onPick(result.path)
  })
  return <Dialog title={manifest?'选择项目清单':'选择本机 Git 仓库'} wide onClose={onClose} busy={pending}>
    {!manifest&&canPick&&<div className="native-pick">
      <button type="button" onClick={choose} disabled={pending}>{pending?<Spinner/>:<Folder/>}{pending?'等待系统选择…':'从系统选择仓库'}</button>
      <small>选择窗口在服务所在机器上打开。仅授权选中的仓库，可随时撤销。</small>
    </div>}
    <Alert message={error}/>
    <fieldset disabled={pending}>
    <div className="tool-row locations">{roots.map((dir,i)=>
      <button key={dir} className="small" aria-pressed={path===dir} title={dir}
        onClick={()=>move(dir)}><HardDrive/>{i===0?'项目目录':/[\\/]\.local[\\/]inputs$/.test(dir)?'示例仓库':folderName(dir)}</button>)}
      {!manifest&&grants.map(dir=><button key={dir} className="small" title={dir} onClick={()=>onPick(dir)}>
        <GitBranch/>{folderName(dir)}</button>)}
    </div>
    <Location path={data?.path||path} onUp={data?.parent?()=>move(data.parent!):null} setQuery={setQuery} query={query} searchable={!atRoot}/>
    {!atRoot&&<PathList {...state} query={query} render={item=>{
      const next=childPath(data!.path,item.name)
      return <button className="path-line" key={item.name} onClick={()=>item.file?onPick(next):move(next)}>
        {item.file?<File/>:<Folder/>}<span>{item.name}</span>{!item.file&&<ChevronRight/>}</button>
    }}/>}
    <small>{manifest?'点击 JSON 文件读取清单，核对后再导入。':data?.git?'当前目录是 Git 仓库，可选择此仓库。':'请进入包含 Git 仓库的目录，选中仓库根目录。'}</small>
    </fieldset>
    <Actions busy={pending} onClose={onClose} disabled={!data?.git} submit={manifest?null:'选择此仓库'} onSubmit={()=>data&&onPick(data.path)}/>
  </Dialog>
}
export function TreePicker({repo,kind,onPick,onClose}:{
  repo:Source;kind:'include'|'exclude';onPick:(paths:string[])=>void;onClose:()=>void
}) {
  const including=kind==='include'
  const [selected,setSelected]=useState(()=>new Set(repo[kind]))
  const [sub,setSub]=useState('')
  const [query,setQuery]=useState('')
  const [expectedCommit,setExpectedCommit]=useState<string>()
  const state=useBrowse('tree',{body:{path:repo.path,expectedCommit,sub}})
  const move=(path:string)=>{setSub(path);setQuery('');if(!expectedCommit)setExpectedCommit(state.data?.commit)}
  const toggle=(path:string,checked:boolean)=>{
    const next=new Set([...selected].filter(p=>p!==path&&!p.startsWith(path+'/')))
    if(checked)next.add(path)
    setSelected(next)
  }
  const shown=state.data?.items.filter(i=>i.name.toLowerCase().includes(query.trim().toLowerCase()))??[]
  const full=(name:string)=>sub?sub+'/'+name:name
  const inherited=(path:string)=>[...selected].some(p=>path.startsWith(p+'/'))
  return <Dialog title={including?'选择包含路径':'选择排除路径'} onClose={onClose} wide>
    <Location path={repo.key+' / '+sub} onUp={sub?()=>move(sub.split('/').slice(0,-1).join('/')):null} setQuery={setQuery} query={query}/>
    <div className="split compact">
      <small>{state.data&&'当前提交 '+state.data.commit.slice(0,12)}</small>
      <div className="tool-row">
        <button className="text" type="button" disabled={!shown.length} onClick={()=>{
          const paths=shown.map(i=>full(i.name)).filter(p=>!inherited(p))
          setSelected(new Set([...[...selected].filter(p=>!paths.some(path=>p.startsWith(path+'/'))),...paths]))
        }}>全选当前列表</button>
        <button className="text" disabled={!selected.size} onClick={()=>setSelected(new Set())}>清空全部</button>
      </div>
    </div>
    <PathList {...state} query={query} render={item=>{
      const path=full(item.name),covered=inherited(path)
      return <div key={item.name} className="path-line">
        <input type="checkbox" aria-label={'选择 '+path} checked={covered||selected.has(path)} disabled={covered}
          onChange={e=>toggle(path,e.target.checked)}/>
        <button className="text link-path" disabled={covered&&item.file} onClick={()=>item.file?toggle(path,!selected.has(path)):move(path)}>
          {item.file?<File/>:<Folder/>}<span>{item.name}</span>{!item.file&&<ChevronRight/>}
        </button>
      </div>
    }}/>
    {selected.size>0&&<details className="details selected-paths">
      <summary>已选 {selected.size} 项（含其他目录）</summary>
      <div className="picked">{[...selected].map(path=><span key={path} className="split">
        <code>{path}</code><button className="text" type="button" aria-label={'移除 '+path} onClick={()=>toggle(path,false)}>移除</button>
      </span>)}</div>
    </details>}
    <small>勾选目录会{including?'包含':'排除'}下级文件，点击目录名可进入子目录。</small>
    {including&&!selected.size&&<small className="caution">未勾选包含路径将读取整个仓库，仍保留排除项。</small>}
    <Actions onClose={onClose} submit={selected.size?'确认选择（'+selected.size+'）':including?'使用整个仓库':'不额外排除'}
      disabled={!!state.loading||!!state.error} onSubmit={()=>onPick([...selected])}/>
  </Dialog>
}
