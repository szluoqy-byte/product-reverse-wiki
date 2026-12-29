import {useQuery} from '@tanstack/react-query'
import {Link as RouterLink,useLocation,useNavigate,useSearchParams} from 'react-router'
import type {LucideIcon} from 'lucide-react'
import type {Id,Job,Scope,Library,Version,WorkspaceInfo} from '../../shared/domain'
import type {RequestData,Responses,WriteRoute} from '../../shared/http'
import {api} from './api'
import {busy,current} from './workflow'
export {busy,current,recent} from './workflow'
import React, {createContext, useCallback, useContext, useEffect, useRef, useState} from 'react'
import {ArrowUpRight, BookOpen, Bookmark, CalendarCheck, CheckCircle2, CircleAlert, Info, LoaderCircle, MessageSquareMore, PawPrint, PenTool, X} from 'lucide-react'

type AppState=ReturnType<typeof useWorkspace> & {info:WorkspaceInfo}
export const AppContext=createContext<AppState|null>(null)
export function useApp(){
  const app=useContext(AppContext)
  if(!app)throw Error('工作区尚未加载')
  return app
}
export const short=(id?:string|null)=>id?.replace(/^B-/,'').slice(0,8)
export const taskStatuses={running:'解析中',paused:'已暂停',queued:'排队中',cancelled:'已取消',interrupted:'已中断',done:'已完成',failed:'失败'}
export const modes={static:'静态提取',agent:'全产品解析'}
export const requestLimit=(limit:number|null)=>limit==null?'请求次数不限':'最多 '+limit+' 次请求'
export function scopeLabel({include=[],exclude=[]}:Partial<Scope>) {
  const base=include.length?'仅包含 '+include.length+' 项':'整个仓库'
  return exclude.length?base+' · 排除 '+exclude.length+' 项':base
}
export const readUrl=(lib:Id,version?:Id)=>'/read/'+lib.id+(version?'/'+version.id:'')
export const setupUrl=(lib?:Id)=>'/tasks/new'+(lib?'?library='+lib.id:'')
export const libUrl=(lib:Id,tab='sources')=>'/libraries/'+lib.id+'/'+tab
const number=(v:number)=>String(v).padStart(2,'0')
export function time(value:string,seconds=false) {
  const d=new Date(value)
  return (d.getFullYear()===new Date().getFullYear()?'':d.getFullYear()+'/')+number(d.getMonth()+1)+'/'+number(d.getDate())+' '+number(d.getHours())+':'+number(d.getMinutes())+(seconds?':'+number(d.getSeconds()):'')
}
export {api}
export function useAction() {
  const [pending,setPending]=useState(false)
  const [error,setError]=useState('')
  const lock=useRef(false)
  const run=useCallback(async <T,>(action:()=>Promise<T>)=>{
    if(lock.current)return
    lock.current=true
    setPending(true)
    setError('')
    try {return await action()}
    catch(error){setError(error instanceof Error?error.message:String(error))}
    finally{lock.current=false;setPending(false)}
  },[])
  return {pending,run,error,setError}
}

export function Link({to,children,...props}:React.ComponentProps<typeof RouterLink>) {
  const {pathname,search,state}=useLocation()
  const libraryList=pathname==='/'?pathname+search:state?.libraryList
  const destination=typeof to==='string'?to.split('?')[0]:to.pathname
  const setup=destination===setupUrl()
  const origin=setup&&pathname!==setupUrl()?pathname+search:state?.origin
  const context=setup?{origin,libraryList}:destination?.startsWith('/libraries/')?{libraryList}:undefined
  return <RouterLink to={to} state={context} {...props} onClick={event=>{
    if(!event.ctrlKey&&!event.metaKey&&!event.altKey&&!event.shiftKey&&event.button===0)window.scrollTo(0,0)
  }}>{children}</RouterLink>
}
export function ReaderLink({lib,version,label,className='read-link',hash=''}:{lib:Library;version?:Version;label?:string;className?:string;hash?:string}) {
  if(!version&&!current(lib))return null
  return <a href={readUrl(lib,version)+hash} target="_blank" rel="noopener" className={className}>
    {label??(version&&!version.label?'预览':'阅读')}<ArrowUpRight/></a>
}

const colors={calendar:CalendarCheck,bookmark:Bookmark,message:MessageSquareMore,paw:PawPrint,pen:PenTool,book:BookOpen}
export function Mark({lib}:{lib:Library}) {
  const Glyph=colors[lib.icon]??BookOpen
  return <span className={'mark '+lib.icon}><Glyph aria-hidden/></span>
}
export function Status({tone='',children}:React.PropsWithChildren<{tone?:string}>) {
  return <span className={'status '+tone}>{children}</span>
}
export function JobStatus({job}:{job:Pick<Job,'status'>}) {
  const tone={done:'green',failed:'red',interrupted:'red',running:'blue',paused:'amber',queued:'amber',cancelled:''}[job.status]
  return <Status tone={tone}>{taskStatuses[job.status]}</Status>
}
export function Spinner() {return <LoaderCircle className="spin" aria-label="处理中"/>}
export function Alert({message,children,tone='error'}:React.PropsWithChildren<{message?:React.ReactNode;tone?:string}>) {
  if(!message&&!children)return null
  const Icon=tone==='success'?CheckCircle2:tone==='info'?Info:CircleAlert
  return <div className={'alert '+tone} role={tone==='error'?'alert':'status'}>
    <Icon aria-hidden/><div>{message}{children}</div>
  </div>
}
export function Empty({icon:Icon=BookOpen,title,children,actions}:React.PropsWithChildren<{icon?:LucideIcon|null;title:string;actions?:React.ReactNode}>) {
  return <div className="empty">{Icon&&<Icon aria-hidden/>}<h2>{title}</h2>{children&&<p>{children}</p>}{actions}</div>
}
export function Dialog({title,children,onClose,wide=false,busy=false}:React.PropsWithChildren<{title:string;onClose:()=>void;wide?:boolean;busy?:boolean}>) {
  const ref=useRef<HTMLDialogElement>(null)
  useEffect(()=>{
    const el=ref.current!
    el.showModal()
    const focus=el.querySelector<HTMLElement>('[data-focus]')
    if(focus)focus.focus()
    return ()=>el.close()
  },[])
  return <dialog ref={ref} className={wide?'wide':''} aria-label={title}
    onCancel={e=>{ e.preventDefault();if(!busy)onClose() }}>
    <div className="dialog-head"><h2>{title}</h2>
      <button className="icon-btn" aria-label={'关闭「'+title+'」对话框'} disabled={busy} onClick={onClose}><X/></button>
    </div>{children}
  </dialog>
}
export function Actions({onClose,submit,disabled,busy,cancel='取消',onSubmit,danger=false,children}:React.PropsWithChildren<{
  onClose:()=>void;submit?:string|null;disabled?:boolean;busy?:boolean;cancel?:string;onSubmit?:()=>void;danger?:boolean
}>) {
  return <div className="actions">{children}<button type="button" disabled={busy} onClick={onClose}>{cancel}</button>
    {submit&&<button type={onSubmit?'button':'submit'} onClick={onSubmit} className={danger?'danger':'primary'} disabled={busy||disabled}>
      {busy&&<Spinner/>}{submit}</button>}
    </div>
}
export type Tab<T extends string=string>=[T,string,number?,string?]
export function Tabs<T extends string>({items,value,onChange,label,children}:React.PropsWithChildren<{
  items:Tab<T>[];value:T;onChange?:(id:T)=>void;label:string
}>) {
  return <div className={onChange?'tabstrip filters':'tabstrip'}><nav className="tabs" aria-label={label}>
    {items.map(([id,title,count,to])=> {
      const props={key:id,'aria-current':value===id?'page' as const:undefined}
      const text=<>{title}{count!==undefined&&<span>{count}</span>}</>
      return to?<Link key={id} to={to} aria-current={props['aria-current']}>{text}</Link>:
        <button type="button" key={id} aria-pressed={value===id} onClick={()=>onChange?.(id)}>{text}</button>
    })}
  </nav>{children}</div>
}
export function Field({label,hint,children}:{
  label:React.ReactNode;hint?:React.ReactNode;children:React.ReactElement<React.HTMLAttributes<HTMLElement>>
}) {
  const id=React.useId()
  return <div className="field">
    <label htmlFor={id}>{label}</label>
    {React.cloneElement(children,{id,'aria-describedby':hint?id+'-hint':undefined})}
    {hint&&<small id={id+'-hint'}>{hint}</small>}
  </div>
}
// Keep searches, sorting and pagination in history when opening a record and returning.
export function useListParams() {
  const [params,set]=useSearchParams()
  const {state}=useLocation()
  const update=(patch:Record<string,string>)=>{
    const next=new URLSearchParams(params)
    next.delete('page')
    for(const [key,value] of Object.entries(patch))value?next.set(key,value):next.delete(key)
    set(next,{replace:true,preventScrollReset:true,state})
  }
  return {params,update}
}

export function usePage<T>(rows:T[]) {
  const {params,update}=useListParams()
  const size=[10,20,50].find(n=>n===Number(params.get('size')))??10
  const pages=Math.max(1,Math.ceil(rows.length/size))
  const page=Math.max(1,Math.min(pages,Math.floor(Number(params.get('page')))||1))
  const offset=(page-1)*size
  const move=(next:number)=>{update({page:String(next)});window.scrollTo(0,0)}
  return {visible:rows.slice(offset,offset+size),pager:<div className="pager">
    <span role="status">显示 {offset+1}–{Math.min(offset+size,rows.length)} 条，共 {rows.length} 条</span>
    {rows.length>10&&<div className="inline">
      <label>每页 <select value={size} onChange={e=>update({size:e.target.value})}>{[10,20,50].map(n=><option key={n}>{n}</option>)}</select> 条</label>
      <button className="small" disabled={page<=1} onClick={()=>move(page-1)}>上一页</button>
      <span>{page} / {pages}</span>
      <button className="small" disabled={page>=pages} onClick={()=>move(page+1)}>下一页</button>
    </div>}
  </div>}
}

export function useWorkspace() {
  const [toast,notify]=useState('')
  const navigate=useNavigate()
  const go=useCallback((url:string)=>{navigate(url);window.scrollTo(0,0)},[navigate])
  const {data:info,error,refetch}=useQuery({
    queryKey:['workspace'],
    queryFn:({signal})=>api('workspace',{},signal),
    refetchInterval:query=>query.state.data?.jobs.some(busy)?1200:15000
  })
  const refresh=useCallback(async()=>{await refetch()},[refetch])
  useEffect(()=>{
    window.addEventListener('focus',refresh)
    return ()=>window.removeEventListener('focus',refresh)
  },[refresh])
  const mutate=useCallback(async <K extends WriteRoute,>(key:K,input:RequestData<K>,notice?:string):Promise<Responses[K]>=>{
    let value
    try { value=await api(key,input) }
    finally { await refresh() }
    if(notice)notify(notice)
    return value
  },[refresh])
  useEffect(()=>{
    if(toast){const timer=setTimeout(()=>notify(''),3300);return ()=>clearTimeout(timer)}
  },[toast])
  return {info,refresh,error:error?.message,mutate,notify,toast,go}
}
