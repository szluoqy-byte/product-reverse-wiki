import type {Library,JobSummary,Template} from '../../shared/domain'
import React, {useEffect, useRef, useState} from 'react'
import {Archive, ArrowDown, ArrowUp, Ellipsis, FileUp, FolderOpen, GitBranch, PenLine, Plus, Search, Settings2} from 'lucide-react'
import {Actions, Alert, api, busy, Dialog, Empty, Field, type Tab, JobStatus, libUrl, Link, Mark, ReaderLink, recent, Status, Tabs, time, useAction, useApp} from './core'
import {DirectoryPicker} from './Pickers'

type Scope='all'|'published'|'draft'|'archived'
type Modal={type:'archive'|'edit';lib:Library}|{type:'new'|'import';lib?:never}

export function LibraryDialog({lib,importing=false,onClose,onSaved}:{lib?:Library;importing?:boolean;onClose:()=>void;onSaved?:(lib:Library)=>void}) {
  const {mutate,info,go}=useApp()
  const {pending,error,run}=useAction()
  const [name,setName]=useState(lib?.name??'')
  const [description,setDescription]=useState(lib?.description??'')
  const [path,setPath]=useState('')
  const [browse,setBrowse]=useState(false)
  const [data,setData]=useState<Template|null>(null)
  const duplicate=info.libraries.find(l=>l.id!==lib?.id&&l.name===name.trim())
  const read=(p:string)=>run(async()=>{
    const template=await api('manifest',{body:{path:p}})
    setData(template);setName(template.name)
  })
  const title=lib?'编辑知识库':importing?'导入清单':'新建知识库'
  const submit=(event:React.FormEvent<HTMLFormElement>)=>{
    event.preventDefault()
    if(importing&&!data)return read(path)
    run(async()=>{
      const body={...data,name,description}
      const value=lib
        ?await mutate('edit',{id:lib.id,body:{...body,revision:lib.revision}},'已保存知识库信息')
        :await mutate('create',{body},importing?'已导入代码来源，请检查范围':'已创建知识库，请添加代码仓库')
      onSaved?.(value)
      onClose()
      if(!lib)go(libUrl(value))
    })
  }
  return <Dialog title={title} onClose={onClose} busy={pending}>
    <form onSubmit={submit}>
      {importing&&<><div className="field">
        <label htmlFor="manifest">项目清单路径</label>
        <div className="input-group">
          <input id="manifest" data-focus required value={path} onChange={e=>{setPath(e.target.value);setData(null)}}
            placeholder="例如 examples/conduit/project.json"/>
          <button type="button" title="选择项目清单" aria-label="选择项目清单" onClick={()=>setBrowse(true)}><FolderOpen/></button>
        </div>
        <small>导入仓库和读取范围。每次检查使用本机当前提交。</small>
      </div>
      {!data&&<div className="examples"><span>试用现有清单</span>
        {[['Conduit · 静态提取','conduit/project'],['Linkding · 双仓','linkding/project']].map(([label,id])=>
          <button key={id} className="text" type="button" disabled={pending} onClick={()=>{
            const p='examples/'+id+'.json'
            setPath(p);read(p)
          }}>{label}</button>)}</div>}
      {data&&<div className="summary"><strong>已识别 {data.sources.length} 个仓库</strong>
        {data.sources.map(r=><div key={r.key} className="wrap"><GitBranch/>{r.key} · {r.repository}</div>)}</div>}</>}
      {(!importing||data)&&<>
        <Field label="知识库名称"><input data-focus={!importing?'':undefined} autoComplete="off" required maxLength={100} value={name}
          onChange={e=>setName(e.target.value)} placeholder="例如 交易与支付"/></Field>
        {duplicate&&<Alert tone="warn">已有同名知识库。建议改名区分，或
          <Link to={libUrl(duplicate,duplicate.archived?'versions':'sources')}>管理已有库</Link>。</Alert>}
        <Field label="简介（选填）"><textarea rows={2} value={description} maxLength={400} onChange={e=>setDescription(e.target.value)} placeholder="记录产品范围或使用场景"/></Field>
      </>}
      <Alert message={error}/>
      <Actions onClose={onClose} busy={pending} submit={lib?'保存':importing&&!data?'读取清单':importing?'确认导入':'创建知识库'}/>
    </form>
    {browse&&<DirectoryPicker manifest onClose={()=>setBrowse(false)} onPick={p=>{setBrowse(false);setData(null);setPath(p);read(p)}}/>}
  </Dialog>
}

export function ArchiveDialog({lib,onClose}:{lib:Library;onClose:()=>void}) {
  const {mutate}=useApp()
  const {pending,error,run}=useAction()
  const title=lib.archived?'恢复知识库':'归档知识库'
  return <Dialog title={title} onClose={onClose} busy={pending}>
    <p className="wrap">确认{lib.archived?'恢复':'归档'}「{lib.name}」？</p>
    <p className="subtle">{lib.archived?'恢复后可以继续配置来源、解析和发布。':'归档保留所有版本和阅读链接，暂停修改和解析。可以从「已归档」随时恢复。'}</p>
    <Alert message={error}/>
    <Actions onClose={onClose} busy={pending} submit={title} onSubmit={()=>run(async()=>{
      await mutate('edit',{id:lib.id,body:{archived:!lib.archived,revision:lib.revision}},lib.archived?'已恢复知识库':'已归档，可在「已归档」中恢复')
      onClose()
    })}/>
  </Dialog>
}

function pendingVersion(lib:Library) {
  const released=lib.history[0]?.at??lib.versions.find(v=>v.id===lib.current)?.releasedAt
  return lib.versions.find(v=>!v.label&&(!released||v.createdAt>released))
}

function Row({lib,latest,open}:{lib:Library;latest?:JobSummary;open:(type:"archive"|"edit",lib:Library)=>void}) {
  const [menu,setMenu]=useState(false)
  const ref=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    if(!menu)return
    const close=(e:PointerEvent|KeyboardEvent)=>{if(!(e.target instanceof Node)||!ref.current?.contains(e.target)||('key' in e&&e.key==='Escape'))setMenu(false)}
    document.addEventListener('pointerdown',close)
    document.addEventListener('keydown',close)
    return ()=>{document.removeEventListener('pointerdown',close);document.removeEventListener('keydown',close)}
  },[menu])
  const v=recent(lib)
  const draft=lib.current&&!lib.archived&&pendingVersion(lib)
  const active=busy(latest)
  const stopped=!lib.archived&&['failed','interrupted'].includes(latest?.status??'')
  const repoCount=lib.sources.length
  const status=lib.archived?<Status>已归档</Status>:lib.current?<Status tone="green">已发布</Status>:
    v?<Status tone="amber">待发布</Status>:<Status>{repoCount?'未解析':'待配置'}</Status>
  return <tr>
    <td className="identity">
      <Link className="library" to={libUrl(lib,lib.archived?'versions':'sources')} title={lib.description||lib.name}>
        <Mark lib={lib}/><span className="meta"><strong>{lib.name}</strong>
          {v?<small>{v.counts.capabilities} 项功能 · {v.counts.journeys} 条旅程</small>:lib.description&&<small>{lib.description}</small>}
        </span>
      </Link>
    </td>
    <td className="num-repos"><span className="inline"><GitBranch/>{repoCount} 个仓库</span></td>
    <td className="state">{status}
      {latest&&(active||stopped)&&<Link to={'/tasks/'+latest.id} className="task-hint">
        {stopped?'上次解析':''}<JobStatus job={latest}/></Link>}
      {draft&&<Link className="task-hint" to={libUrl(lib,'versions')+'?build='+draft.id}>有新草稿</Link>}
    </td>
    <td className="updated"><time dateTime={lib.updatedAt}>{time(lib.updatedAt)}</time></td>
    <td className="ops"><div className="row-actions">
      {v&&<ReaderLink lib={lib} version={v}/>}
      {lib.archived?<>{v&&<Link to={libUrl(lib,'versions')}>版本</Link>}
        <button className="small" onClick={()=>open('archive',lib)}>恢复</button></>:<>
      <Link to={libUrl(lib)} className="btn small">{repoCount?'管理':'去配置'}</Link>
      <div className="menu-wrap" ref={ref}>
        <button className="icon-btn" aria-label={'更多操作 '+lib.name} aria-expanded={menu} onClick={()=>setMenu(m=>!m)}><Ellipsis/></button>
        {menu&&<div className="menu" onClick={()=>setMenu(false)}>
          <button onClick={()=>open('edit',lib)}><PenLine/>编辑信息</button>
          <Link to={libUrl(lib,'versions')}><Settings2/>版本管理</Link>
          <button disabled={!!active} title={active?'任务进行中，请先停止或等待完成':undefined} onClick={()=>open('archive',lib)}>
            <Archive/>归档
          </button>
        </div>}
      </div></>}
    </div></td>
  </tr>
}

export function Libraries() {
  const {info}=useApp()
  const [scope,setScope]=useState<Scope>('all')
  const [desc,setDesc]=useState(true)
  const [term,setTerm]=useState('')
  const [modal,setModal]=useState<Modal|null>(null)
  const search=useRef<HTMLInputElement>(null)
  useEffect(()=>{
    const focus=(e:KeyboardEvent)=>{
      if(e.key==='/'&&!e.ctrlKey&&!e.metaKey&&!modal&&e.target instanceof Element&&!['INPUT','TEXTAREA'].includes(e.target.tagName)){
        e.preventDefault();search.current?.focus()
      }
    }
    document.addEventListener('keydown',focus)
    return ()=>document.removeEventListener('keydown',focus)
  },[modal])
  const base=info.libraries.filter(l=>!l.archived)
  const published=base.filter(l=>l.current)
  const drafts=base.filter(pendingVersion)
  const tabs:Tab<Scope>[]=[['all','全部',base.length],['published','已发布',published.length],['draft','待发布',drafts.length],['archived','已归档']]
  const group={all:base,published,draft:drafts,archived:info.libraries.filter(l=>l.archived)}[scope]
  const q=term.trim().toLowerCase()
  const rows=group.filter(l=>[l.name,l.description,...l.sources.map(r=>r.repository)].join(' ').toLowerCase().includes(q))
    .sort((a,b)=>(desc?-1:1)*a.updatedAt.localeCompare(b.updatedAt))
  const open=(type:Modal['type'],lib?:Library)=>{
    if(type==='new'||type==='import')setModal({type})
    else if(lib)setModal({type,lib})
  }
  const close=()=>setModal(null)
  const create=<button className="primary" onClick={()=>open('new')}><Plus/>新建知识库</button>
  return <>
    <div className="title-line"><h1>知识库</h1>
      <div className="tools"><button onClick={()=>open('import')}><FileUp/>导入清单</button>{create}</div>
    </div>
    <Tabs items={tabs} label="发布状态" value={scope} onChange={setScope}>
      <label className="search"><Search/><input type="search" ref={search} value={term} aria-label="搜索知识库"
        placeholder="搜索知识库" onChange={e=>setTerm(e.target.value)}/>{!term&&<kbd>/</kbd>}</label>
    </Tabs>
    {rows.length?<div className="table-wrap library-table"><table>
      <thead><tr><th>知识库名称</th><th>代码仓库</th><th>发布状态</th>
        <th aria-sort={desc?'descending':'ascending'}><button className="sort" onClick={()=>setDesc(!desc)}>最近更新{desc?<ArrowDown/>:<ArrowUp/>}</button></th>
        <th>操作</th></tr></thead>
      <tbody>{rows.map(lib=><Row key={lib.id} lib={lib} latest={info.jobs.find(j=>j.library===lib.id)} open={open}/>)}</tbody>
    </table></div>:q?<Empty title="没有匹配的知识库" icon={Search} actions={<button onClick={()=>setTerm('')}>清除搜索</button>}/>
    :<Empty title={{all:'创建第一个知识库',archived:'没有已归档的知识库',published:'还没有已发布的知识库',draft:'没有待发布的知识库'}[scope]}
      actions={scope!=='all'&&<button onClick={()=>setScope('all')}>查看全部</button>}>
      {scope==='all'?'为产品新建知识库，或导入已有项目清单。':null}</Empty>}
    {modal&& (modal.type==='archive'?<ArchiveDialog lib={modal.lib} onClose={close}/>:
      <LibraryDialog lib={modal.lib} importing={modal.type==='import'} onClose={close}/>)}
  </>
}
