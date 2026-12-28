import type {Source} from '../../shared/domain'
import React, {useRef, useState} from 'react'
import {ChevronDown, FolderOpen, FolderTree, GitBranch, Info, Plus, Trash2, X} from 'lucide-react'
import {Actions, Alert, Dialog, Empty, Field, scopeLabel, useAction, useApp} from './core'
import {DirectoryPicker, TreePicker} from './Pickers'
import {folderName, pastedPath, scopePath} from './repo-paths'

export type SourceRow=Source & {uid:string;ref?:string}
type Kind='include'|'exclude'
type SourceProps={rows:SourceRow[];onChange:(rows:SourceRow[])=>void}
type Editor={repo:SourceRow;update:(patch:Partial<SourceRow>)=>void}

// Keep the full path selectable. If space is tight, elide parents before the repo name.
function GitInput({value,...props}:React.InputHTMLAttributes<HTMLInputElement> & {value:string}) {
  const split=Math.max(value.lastIndexOf('/'),value.lastIndexOf('\\'))
  return <div className="git-input">
    <input value={value} title={value} spellCheck={false} {...props}/>
    {split>0&&split<value.length-1&&<span aria-hidden="true">
      <span>{value.slice(0,split)}</span><bdi>{value.slice(split)}</bdi>
    </span>}
  </div>
}

function Paths({repo,kind,update,open,confirmWhole}:Editor & {kind:Kind;open:(kind:Kind)=>void;confirmWhole?:()=>void}) {
  const items=repo[kind]??[]
  const label=kind==='include'?'包含路径':'排除路径'
  const id=kind+'-'+repo.uid
  const [value,setValue]=useState('')
  const add=(text=value)=>{
    const paths=text.split(/[\n,，]/).map(p=>p.trim()).filter(Boolean).map(scopePath)
    if(paths.length)update({[kind]:[...new Set([...items,...paths])]})
    setValue('')
  }
  return <div className="line-field">
    <label htmlFor={id}>{label}</label>
    <div className="paths">
      <div className="tokens" onClick={e=>{if(e.target===e.currentTarget)e.currentTarget.querySelector('input')?.focus()}}>
        {items.map(path=><span key={path}>{path}<button type="button" className="icon-btn"
          aria-label={'移除'+label+' '+path} onClick={()=>{
            if(confirmWhole&&items.length===1)confirmWhole()
            else update({[kind]:items.filter(p=>p!==path)})
          }}><X/></button></span>)}
        <input id={id} value={value} placeholder={items.length?'':kind==='include'?'留空时读取整个仓库':'例如 src/legacy'}
          spellCheck={false} onChange={e=>setValue(e.target.value)} onBlur={()=>add()} onKeyDown={e=>{
            if(e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();add()}
          }} onPaste={e=>{
            const text=e.clipboardData.getData('text')
            if(/[\n,，]/.test(text)){e.preventDefault();add(text)}
          }}/>
      </div>
      <button type="button" className="pick-files" aria-label={'选择'+label} title={'选择'+label}
        disabled={!repo.path.trim()} onClick={()=>open(kind)}><FolderTree/>选择</button>
    </div>
  </div>
}

function RepoEditor({repo,update,remove,expanded}:Editor & {remove:()=>void;expanded:boolean}) {
  const [picker,setPicker]=useState<Kind|'directory'|''>('')
  const [opened,setOpened]=useState(expanded)
  const [advanced,setAdvanced]=useState(false)
  const [whole,setWhole]=useState(false)
  const original=useRef<SourceRow|null>(null)
  const close=()=>setPicker('')
  const changePath=(value:string)=>{
    const path=pastedPath(value)
    if(path===repo.path)return
    // A moved checkout keeps its scope. Never widen it by dropping exclusions.
    const start=original.current??repo
    const same=path.trim().replace(/[\\/]+$/,'')===start.path.trim().replace(/[\\/]+$/,'')
    update(same?{...start,path}:{path,repository:repo.key,github:false})
  }
  const extra=repo.repository!==repo.key?repo.repository:!opened&&folderName(repo.path)
  return <section className="repo-box">
    <div className="repo-header">
      <button type="button" className="repo-toggle" onClick={()=>setOpened(!opened)} aria-expanded={opened}>
        <ChevronDown className={opened?'':'closed'}/><GitBranch/><strong>{repo.key||'新仓库'}</strong>
        {extra&&extra!==repo.key&&<span title={repo.path}>{extra}</span>}
        {!opened&&<span className="edit-source">编辑</span>}
      </button>
      {!opened&&<small>{scopeLabel(repo)}</small>}
      <button className="text remove" aria-label={'移除仓库 '+repo.key} title="移除仓库" onClick={remove}><Trash2/>移除</button>
    </div>
    {opened&&<div className="repo-body">
      <div className="line-field">
        <label htmlFor={'path-'+repo.uid}>仓库路径</label>
        <div className="input-group">
          <GitInput id={'path-'+repo.uid} value={repo.path} autoFocus={!repo.path}
            onFocus={()=>{original.current=repo}} onBlur={()=>{original.current=null}}
            onChange={e=>changePath(e.target.value)} placeholder="粘贴本机 Git 仓库根目录，或点击浏览"/>
          <button aria-label={'浏览本机仓库 '+repo.key} title="浏览本机仓库" onClick={()=>setPicker('directory')}><FolderOpen/>浏览</button>
        </div>
      </div>
      <div className="split scope-row">
        <button type="button" className="text scope-toggle" aria-expanded={advanced} onClick={()=>setAdvanced(!advanced)}>
          <ChevronDown className={advanced?'':'closed'}/>高级配置<small>{scopeLabel(repo)}</small>
        </button>
        {advanced&&repo.include.length>0&&<button type="button" className="text" title="清空包含路径，保留排除路径"
          onClick={()=>setWhole(true)}>改为整仓</button>}
      </div>
      {advanced&&<div className="repo-advanced">
        <Paths repo={repo} kind="include" update={update} open={setPicker} confirmWhole={()=>setWhole(true)}/>
        <Paths repo={repo} kind="exclude" update={update} open={setPicker}/>
        <small className="scope-hint">留空包含路径会读取整仓。输入相对路径后按回车，或点击「选择」勾选文件和目录。排除优先。</small>
        <details className="details">
          <summary>仓库标识与来源链接</summary>
          <div className="fields">
            <Field label="仓库标识" hint="以小写字母开头，同一库内不可重复。">
              <input value={repo.key} maxLength={56} onChange={e=>update({key:e.target.value,
                ...(repo.key===repo.repository?{repository:e.target.value}:{})})}/>
            </Field>
            <Field label="来源名称" hint="GitHub 来源填写组织名/仓库名。">
              <input value={repo.repository} placeholder={repo.key} onChange={e=>update({repository:e.target.value})}/>
            </Field>
          </div>
          <label className="check"><input type="checkbox" checked={repo.github} onChange={e=>update({github:e.target.checked})}/>为依据生成 GitHub 固定版本链接</label>
        </details>
      </div>}
    </div>}
    {whole&&<Dialog title="改为整仓" onClose={()=>setWhole(false)}>
      <p>将清空 {repo.key} 的 {repo.include.length} 项包含路径，扩大到整个仓库。已设置的排除路径仍然生效。</p>
      <Actions submit="确认改为整仓" onClose={()=>setWhole(false)} onSubmit={()=>{update({include:[]});setWhole(false)}}/>
    </Dialog>}
    {picker==='directory'&&<DirectoryPicker initial={repo.path} onClose={close} onPick={path=>{changePath(path);close()}}/>}
    {(picker==='include'||picker==='exclude')&&<TreePicker repo={repo} kind={picker}
      onClose={close} onPick={paths=>{update({[picker]:paths});close()}}/>}
  </section>
}

function AddRepo({rows,onChange}:SourceProps) {
  const add=()=>{
    let n=rows.length+1
    const name=(i:number)=>i===1?'app':'repo'+i
    // Row IDs stay stable across renames and restored drafts, without browser crypto APIs.
    while(rows.some(row=>row.key===name(n)||row.uid==='draft-'+n))n++
    onChange([...rows,{uid:'draft-'+n,key:name(n),path:'',repository:name(n),github:false,adapter:'source',include:[],exclude:[]}])
  }
  return <button type="button" className={rows.length?'small':'primary'} onClick={add}><Plus/>添加仓库</button>
}

export function SourceTools({rows,onChange,disabled}:SourceProps & {disabled:boolean}) {
  const [revoke,setRevoke]=useState('')
  const [guide,showGuide]=useState(false)
  const {info,mutate}=useApp()
  const {pending,run,error,setError}=useAction()
  return <>
    <fieldset className="inline" disabled={disabled}>
      <button className="text" onClick={()=>showGuide(true)}><Info/>目录与授权</button>
      {rows.length>0&&<AddRepo rows={rows} onChange={onChange}/>}
    </fieldset>
    {guide&&<Dialog title="可用目录与读取规则" onClose={()=>showGuide(false)}>
      <p>默认读取当前 Git 提交中的可解析文件，忽略未提交的改动。可在高级配置里限制范围，排除路径优先。更换路径会保留范围和解析器，重置来源链接。</p>
      <p>系统会跳过部分测试、依赖和敏感文件。启用模型前，请核对范围，排除不应发送的内容。</p>
      <h3>可用目录</h3>
      {info.roots.map(dir=><code className="wrap block" key={dir}>{dir}</code>)}
      {info.grants?.length>0&&<h3>单独授权的仓库</h3>}
      {info.grants?.map(path=><div key={path} className="split compact">
        <code className="wrap">{path}</code>
        <button className="text" onClick={()=>{setError('');setRevoke(path)}}>撤销授权</button>
      </div>)}
      <p className="subtle">{info.canPick?'点击路径旁的「浏览」，可通过系统选择器授权其他仓库。':''}启动时可用 WIKI_REPO_ROOTS 增加目录。</p>
      <Actions cancel="关闭" onClose={()=>showGuide(false)}/>
    </Dialog>}
    {revoke&&<Dialog title="撤销仓库授权" busy={pending} onClose={()=>setRevoke('')}>
      <p>撤销后，本机工作区所有库都无法再解析这个仓库。已有内容和配置会保留。</p>
      <code className="wrap">{revoke}</code>
      <Alert message={error}/>
      <Actions danger busy={pending} submit="确认撤销" onClose={()=>setRevoke('')} onSubmit={()=>run(async()=>{
        await mutate('revoke',{body:{path:revoke}},'已撤销仓库授权')
        setRevoke('')
      })}/>
    </Dialog>}
  </>
}

export function Sources({rows,onChange,compact=false}:SourceProps & {compact?:boolean}) {
  const [removing,setRemoving]=useState<SourceRow|null>(null)
  if(!rows.length)return <Empty icon={GitBranch} title="添加代码来源" actions={<AddRepo rows={rows} onChange={onChange}/>}>
    选择本机 Git 仓库，默认解析当前提交中的所有可用文件。
  </Empty>
  return <>
    <div className="repo-stack">{rows.map((r,index)=><RepoEditor key={r.uid} repo={r}
      update={patch=>onChange(rows.map(row=>row.uid===r.uid?{...row,...patch}:row))}
      expanded={(!compact&&index===0)||!r.path} remove={()=>setRemoving(r)}/>)}</div>
    {removing&&<Dialog title="移除仓库" onClose={()=>setRemoving(null)}>
      <p>将 {removing.key} 从下次解析中移除？代码文件和既有版本都会保留。</p>
      <Actions danger submit="移除" onClose={()=>setRemoving(null)} onSubmit={()=>{
        onChange(rows.filter(row=>row.uid!==removing.uid));setRemoving(null)
      }}/>
    </Dialog>}
  </>
}
