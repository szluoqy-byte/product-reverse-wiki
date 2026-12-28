import type {Library,Version,Dimension,Comparison} from '../../shared/domain'
import {useEffect, useState} from 'react'
import {ChevronDown, Clock3, GitBranch, GitCompare, History, Layers, Plug} from 'lucide-react'
import {pendingVersion} from './workflow'
import {Actions, Alert, api, current, Dialog, Empty, Link, modes, ReaderLink, short, Spinner, Status, Tabs, time, useAction, useApp} from './core'

type ChangeBase=(id:string)=>void
type ReviewProps={lib:Library;v:Version;publish?:boolean}

const dimensions={capabilities:'功能',objects:'对象',contexts:'条件',behaviors:'行为',rules:'规则',relations:'关系',interactions:'交互',journeys:'旅程'}
const changes={added:'新增',removed:'移除',changed:'变化',relocated:'依据移动',affected:'关联影响'}
const fields:Record<string,string>={name:'名称',action:'动作',subject:'规则对象',actor:'角色',goal:'目标',operation:'接口操作',reason:'原因',
  feature_path:'特性路径',aliases:'别名',entries:'入口',domain:'领域',depth:'深度',observations:'产品反馈',conditions:'条件',data_dependencies:'数据来源',readback:'读取与展示',
  steps:'旅程步骤',changes:'状态变化',effects:'对象读写',rule_ids:'规则引用',attributes:'属性',associations:'关联',gaps:'缺口',
  impact:'影响',field:'字段约束',kind:'类型',result:'结果',description:'说明',effect:'规则效果'}
const label=(v:Version)=>v.label??'草稿 '+short(v.id)
const versionTitle=(v:Version)=>label(v)+' · '+time(v.createdAt,true)

function Diff({lib,older,newer,changeBase,onReady}:{
  lib:Library;older:Version;newer:Version;changeBase:ChangeBase|null;onReady:((ready:boolean)=>void)|null
}) {
  const [diff,set]=useState<Comparison|null>(null)
  const [error,setError]=useState('')
  const [kind,choose]=useState<keyof Comparison>('added')
  const [q,filter]=useState('')
  const [limit,show]=useState(30)
  const from=older.id,to=newer.id
  useEffect(()=>{
    const controller=new AbortController()
    set(null);setError('');filter('');show(30)
    api('compare',{id:lib.id,body:{from,to}},controller.signal).then(data=>{
      set(data);choose((Object.keys(changes) as (keyof Comparison)[]).find(k=>data[k].length)??'added')
      onReady?.(true)
    }).catch(e=>{if(!controller.signal.aborted)setError(e.message)})
    return ()=>controller.abort()
  },[lib.id,from,to,onReady])
  const same=diff&&!Object.values(diff).some(rows=>rows.length)
  const removedRepos=older.repos.filter(r=>!newer.repos.some(n=>n.key===r.key))
  const addedRepos=newer.repos.filter(r=>!older.repos.some(n=>n.key===r.key))
  const scopeChange=[removedRepos.length?'移除 '+removedRepos.map(r=>r.key).join('、'):'',
    addedRepos.length?'新增 '+addedRepos.map(r=>r.key).join('、'):''].filter(Boolean).join('，')
  const rows=diff?.[kind]?.filter(r=>!q||[r.name,r.id,dimensions[r.type]].join(' ').toLowerCase().includes(q.trim().toLowerCase()))??[]
  return <section className="diff">
    {changeBase?<FieldBase {...{lib,changeBase,from,to}}/>:<h3>与当前版本「{older.label}」对比</h3>}
    {scopeChange&&<Alert tone="warn">仓库范围变化 · {scopeChange}。记录增减可能来自来源或标识变化，请核对后再判断产品变化。</Alert>}
    <Alert message={error}/>
    {!diff&&!error&&<div className="loading"><Spinner/>正在对比两个构建</div>}
    {same&&<p className="subtle">知识记录与依据位置均无变化。</p>}
    {diff&&!same&&<>
      <Tabs items={(Object.keys(changes) as (keyof Comparison)[]).map(k=>[k,changes[k],diff[k].length])} value={kind} label="差异类型" onChange={k=>{choose(k);show(30);filter('')}}/>
      {!scopeChange&&<p className="subtle">按记录标识比较。标识变化或提取范围不同也会产生增删，不能据此断定功能已下线。</p>}
      <input type="search" placeholder="按名称、类型或标识筛选" aria-label="筛选差异" value={q} onChange={e=>filter(e.target.value)}/>
      <div className="diff-rows">{rows.slice(0,limit).map(row=>{
        const direct=['capabilities','objects','journeys','behaviors'].includes(row.type)
        const hash='#'+encodeURIComponent(row.id)
        return <div key={row.id} className="diff-row">
          <div><strong>{dimensions[row.type]}</strong>　{row.before?row.before+' → ':''}{row.name}
            {row.fields&&<small>变更项　{row.fields.map(f=>fields[f]??f).join('、')||'交接或回查条件'}</small>}
            {row.reasons?.map(reason=><small key={reason}>{reason}</small>)}
            <details className="details">
              <summary>{row.id} · 依据位置</summary>
              {row.original?.map(p=><small key={'before-'+p}>原版　{p}</small>)}
              {row.target?.map(p=><small key={'after-'+p}>目标版　{p}</small>)}
              <small>每版最多展示两处依据</small>
            </details></div>
          {direct&&<div className="inline">{kind!=='added'&&<ReaderLink lib={lib} version={older} hash={hash} label="原版"/>}
            {kind!=='removed'&&<ReaderLink lib={lib} version={newer} hash={hash} label="目标版"/>}</div>}
        </div>
      })}
      {!rows.length&&<p className="subtle">此类没有匹配记录</p>}
      {rows.length>limit&&<button type="button" className="text" onClick={()=>show(limit+50)}>展开更多（剩余 {rows.length-limit} 条）</button>}</div>
    </>}
  </section>
}
function FieldBase({lib,from,to,changeBase}:{lib:Library;from:string;to:string;changeBase:ChangeBase}) {
  return <label className="field">对比基准
    <select value={from} onChange={e=>changeBase(e.target.value)}>
      {lib.versions.filter(v=>v.id!==to).map(v=><option key={v.id} value={v.id}>{versionTitle(v)}</option>)}
    </select>
  </label>
}

function Evidence({v,lib,compact=false}:{v:Version;lib:Library;compact?:boolean}) {
  return <div className="evidence-summary">
    <p className="inline"><GitBranch/>{v.repos.map(r=><code className="wrap" key={r.key} title={r.commit}>{r.key} @ {short(r.commit)}</code>)}</p>
    {v.purpose==='existing_product_behavior'
      ?<p className="subtle">存量产品知识 · 固定源码归纳 · 未运行系统</p>
      :<Alert tone="info">{v.warning??'此版本缺少新版知识标识。请留意内容中可能存在的测试建议。'}</Alert>}
    <p className="subtle">{modes[v.mode]} · {v.files} 个文件入选 · {Number.isFinite(v.cited)?v.cited+' 个文件有引证':'旧索引未记录引证文件数'} · {v.followUp} 条待复查线索</p>
    <div className="counts">{Object.entries(dimensions).filter(([key])=>!compact||!['capabilities','journeys'].includes(key)).map(([key,desc])=>
      <span key={key}>{desc} <strong>{v.counts[key as Dimension]}</strong></span>)}</div>
    {v.gaps.length>0&&<details className="details">
      <summary>依据与限制（{v.gapCount}）</summary>
      <ul>{v.gaps.map((gap,i)=><li key={i}>{gap}</li>)}</ul>
      {v.gapCount>v.gaps.length&&<ReaderLink lib={lib} version={v} label="查看完整内容"/>}
    </details>}
  </div>
}

function Review({lib:initial,v,publish,onClose}:ReviewProps & {onClose:()=>void}) {
  const {mutate,info}=useApp()
  const {pending,error,run}=useAction()
  const [name,setName]=useState('')
  const [base,changeBase]=useState(initial.versions.find(row=>row.id===initial.current&&row.id!==v.id)?.id??
    initial.versions.find(row=>row.id!==v.id)?.id)
  const [ready,setReady]=useState(!initial.current)
  const stale=initial.release!==info.libraries.find(l=>l.id===initial.id)?.release
  const older=initial.versions.find(row=>row.id===base)
  const duplicate=initial.versions.some(row=>row.label===name.trim())
  const title=!publish?'对比版本':v.label?'切换到历史版本':'发布知识版本'
  const confirm=()=>run(async()=>{
    await mutate('publish',{id:initial.id,body:{id:v.id,label:name,expected:initial.current,release:initial.release}},
      v.label?'已切换到 '+v.label:'已发布 '+name)
    onClose()
  })
  return <Dialog title={title} wide busy={pending} onClose={onClose}>
    <div className="split"><strong className="wrap">{initial.name} · {versionTitle(v)}</strong><ReaderLink lib={initial} version={v}/></div>
    {publish&&<>
      {!v.label&&<label className="field version-name">版本名称<input data-focus maxLength={80} required value={name} disabled={pending} aria-invalid={duplicate}
        placeholder="例如 V1.0 或 12 月测试基线" onChange={e=>setName(e.target.value)}/></label>}
      {duplicate&&<Alert message="此版本名称已被使用，请换一个名称。"/>}
      <p className="subtle">确认后默认阅读和查询将使用{v.label?'「'+v.label+'」':'此版本'}，旧版固定链接保留。结构校验无法保证业务语义完整，请先核对依据。</p>
      {stale&&<Alert message="当前版本已变化，请关闭后重新对比。"/>}
    </>}
    {publish&&(!initial.current||v.purpose!=='existing_product_behavior')?<Evidence lib={initial} v={v}/>:<details className="details">
      <summary>目标版本的来源与统计 · {v.counts.capabilities} 项功能 · {v.counts.journeys} 条旅程 · {v.followUp} 条待复查</summary>
      <Evidence lib={initial} v={v}/>
    </details>}
    {older&&(!publish||initial.current)&&<Diff lib={initial} older={older} newer={v}
      changeBase={publish?null:changeBase} onReady={publish?setReady:null}/>}
    <Alert message={error}/>
    <Actions onClose={onClose} busy={pending} disabled={stale||!ready||(!v.label&&(!name.trim()||duplicate))}
      submit={publish?(v.label?'确认切换':'确认发布'):null} cancel={publish?'取消':'关闭'} onSubmit={confirm}/>
  </Dialog>
}

export function ReleaseHistory({lib}:{lib:Library}) {
  const [open,setOpen]=useState(false)
  return <>
    <button className="small" onClick={()=>setOpen(true)}><History/>发布记录</button>
    {open&&<Dialog title="发布记录" onClose={()=>setOpen(false)}>
      {lib.history.map((event,i)=><div key={i} className="split compact"><span className="inline">
        <Clock3/>{event.restore?'切换':'发布'} · {lib.versions.find(v=>v.id===event.id)?.label}</span><time>{time(event.at,true)}</time></div>)}
      <Actions onClose={()=>setOpen(false)} cancel="关闭"/>
    </Dialog>}
  </>
}

export function Versions({lib}:{lib:Library}) {
  const [modal,set]=useState<ReviewProps|null>(null)
  const selected=new URLSearchParams(location.search).get('build')
  const versions=lib.versions
  const live=current(lib)
  const newest=pendingVersion(lib)
  const [expanded,open]=useState(selected)
  useEffect(()=>open(selected),[selected])
  const initial=selected?versions.find(v=>v.id===selected):null
  if(!versions.length)return <Empty title="尚未生成版本" icon={Layers}>完成一次解析后，可以在这里预览、对比并发布知识。</Empty>
  return <>
    {lib.archived&&<Alert tone="info">该库已归档，恢复后可继续管理版本。</Alert>}
    {!lib.archived&&<div className="split version-summary">
      {live?<><div className="inline"><Status tone="green">当前发布</Status><strong>{live.label}</strong><ReaderLink lib={lib} version={live}/></div>
        <Link className="btn small" to={'/agent?library='+lib.id}><Plug/>Agent 接入</Link></>:
        <span>尚未发布。请先预览草稿并核对依据，发布后即可供 Agent 查询。</span>}
    </div>}
    {selected&&!initial&&<Alert tone="warn">未找到指定构建，下面列出了该库的所有版本。</Alert>}
    <div className="version-list">
      {(initial?[initial,...versions.filter(v=>v!==initial)]:versions).map(v=>{
        const active=v.id===lib.current
        return <article className={expanded===v.id?'version expanded':'version'} key={v.id}>
          <div className="version-head">
            <button className="version-toggle" onClick={()=>open(expanded===v.id?null:v.id)} aria-expanded={expanded===v.id}>
              <ChevronDown className={expanded===v.id?'':'closed'}/>
              <div><span className="inline"><strong className="wrap">{v.label??(newest?.id===v.id?'最新草稿':'草稿')+' '+short(v.id)}</strong>
                {active?<Status tone="green">当前版本</Status>:v.label?<Status>历史版本</Status>:<Status tone="amber">待发布</Status>}
              </span>
              <small>{time(v.createdAt,true)} · {modes[v.mode]} · {v.counts.capabilities} 项功能 · {v.counts.journeys} 条旅程{v.followUp>0?' · '+v.followUp+' 条待复查':''}</small></div>
            </button>
            <div className="row-actions flex-wrap">
              <ReaderLink lib={lib} version={v}/>
              {versions.length>1&&<button className="small" onClick={()=>set({lib,v})}><GitCompare/>对比</button>}
              {!active&&!lib.archived&&<button className={v.id===(initial??newest)?.id&&!v.label?'primary small':'small'} onClick={()=>set({lib,v,publish:true})}>{v.label?'回退到此版本':'发布'}</button>}
            </div>
          </div>
          {expanded===v.id&&<div className="version-body">
            <Evidence v={v} lib={lib} compact/>
            <details className="details"><summary>构建与快照编号</summary>
              <code className="wrap block">{v.id}</code><code className="wrap block">{v.snapshot}</code>
            </details>
            {v.jobId&&<Link to={'/tasks/'+v.jobId}>查看原始解析任务</Link>}
            {v.example&&<small>从本机已有构建导入</small>}
          </div>}
        </article>
      })}
    </div>
    {modal&&<Review {...modal} onClose={()=>set(null)}/>}
  </>
}
