import type {Library,Scope,Source} from '../../shared/domain'
import {useState} from 'react'
import {FolderTree} from 'lucide-react'
import {libUrl,Link,scopeLabel} from './core'
import {TreePicker} from './Pickers'
import {samePaths,taskRange,type TaskChoice} from './workflow'

function Paths({range}:{range:Scope}) {
  const {include,exclude=[]}=range
  const paths=(include.length?include.join('、'):'整个仓库')+(exclude.length?' · 排除 '+exclude.join('、'):'')
  return paths.length<77?<small className="wrap">{paths}</small>:
    <details className="scope-paths"><summary>{scopeLabel(range)}</summary><small className="wrap">{paths}</small></details>
}

function TaskRepo({repo,choice,change}:{
  repo:Source;choice:TaskChoice;change:(patch:Partial<TaskChoice>)=>void
}) {
  const [open,setOpen]=useState(false)
  const custom=!!(choice.include||choice.exclude)
  const enabled=!!repo.path.trim()
  return <div className="task-repo">
    <label>
      <input type="checkbox" aria-label={'解析 '+repo.key} checked={choice.selected} disabled={!enabled}
        onChange={e=>change({selected:e.target.checked})}/>
      <span className="inline"><strong>{repo.key}</strong>
        {repo.repository!==repo.key&&<small className="wrap">{repo.repository}</small>}</span>
    </label>
    {enabled?<Paths range={taskRange(repo,choice)}/>:<small className="caution">请先在知识库中填写仓库路径</small>}
    {choice.selected&&<div className="tool-row">
      {custom&&<button className="text" aria-label={'恢复 '+repo.key+' 的知识库范围'}
        onClick={()=>change({include:undefined,exclude:undefined})}>恢复默认</button>}
      <button className="text" aria-label={'选择 '+repo.key+' 的本次范围'} onClick={()=>setOpen(true)}>
        <FolderTree/>{custom?'修改范围':'选择范围'}</button>
    </div>}
    {open&&<TreePicker repo={repo} kind="task" choice={choice} onClose={()=>setOpen(false)}
      onPick={paths=>{
        change({...paths,include:samePaths(paths.include,repo.include)?undefined:paths.include})
        setOpen(false)
      }}/>}
  </div>
}

export function TaskScope({lib,choices,onChange}:{
  lib:Library;choices:TaskChoice[];onChange:(choices:TaskChoice[])=>void
}) {
  const available=lib.sources.filter(repo=>repo.path.trim())
  const count=choices.filter(c=>c.selected).length
  return <section className="panel task-scope">
    <div className="split">
      <div className="inline"><h2>本次解析范围</h2>
        {available.length>1&&<label className="check">
          <input type="checkbox" checked={count===available.length}
            ref={el=>{if(el)el.indeterminate=count>0&&count<available.length}}
            onChange={e=>onChange(choices.map(c=>({...c,selected:e.target.checked&&available.some(r=>r.key===c.key)})))}/>全选
        </label>}
      </div>
      <Link to={libUrl(lib)}>管理代码来源</Link>
    </div>
    <small>默认沿用知识库范围。只读取当前 Git 提交，忽略未提交的改动。</small>
    <div className="task-repos">{lib.sources.map(repo=>{
      const choice=choices.find(c=>c.key===repo.key)
      return choice&&<TaskRepo key={repo.key} repo={repo} choice={choice}
        change={patch=>onChange(choices.map(c=>c===choice?{...c,...patch}:c))}/>
    })}</div>
  </section>
}
