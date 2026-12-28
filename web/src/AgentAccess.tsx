import type {Library,Guide,Probe} from '../../shared/domain'
import {useEffect, useState} from 'react'
import {useSearchParams} from 'react-router'
import {ArrowUpRight, Clipboard, FileDown, Play, Unplug} from 'lucide-react'
import {Alert, Empty, libUrl, Link, ReaderLink, Spinner, Status, api, current, short, useAction, useApp} from './core'

type Props={lib:Library;guide:Guide}

const types:Record<string,string>={capabilities:'功能',behaviors:'行为',rules:'规则',objects:'对象',contexts:'条件',interactions:'接口',relations:'关联',journeys:'旅程'}
const kinds={feature:'功能',object:'对象',journey:'旅程',detail:'明细'}

function Config({guide,lib}:Props) {
  const {notify}=useApp()
  const [manual,showManual]=useState(false)
  const [codex,setCodex]=useState(true)
  const {command,args}=guide.launch
  const launch={command,args:[...args,'--library',lib.id]}
  const config=codex?'[mcp_servers.product_wiki]\ncommand = '+JSON.stringify(command)+'\nargs = '+JSON.stringify(launch.args,null,2)
    :JSON.stringify({mcpServers:{product_wiki:launch}},null,2)
  const copy=async()=>{
    try {await navigator.clipboard.writeText(config);showManual(false);notify('已复制 MCP 配置')}
    catch{showManual(true)}
  }
  return <section className="agent-config panel">
    <div className="split"><h2>MCP 配置</h2>
      <select aria-label="配置格式" value={codex?'toml':'json'} onChange={e=>setCodex(e.target.value==='toml')}>
        <option value="toml">Codex · TOML</option><option value="json">通用 JSON</option>
      </select>
    </div>
    <p className="subtle">{codex?'将下面的配置加入 Codex 的 config.toml。':'将 product_wiki 合并到客户端的 mcpServers 配置。'}请在服务所在机器上运行并重新加载客户端。</p>
    <div className="agent-code">
      <div className="split"><code>stdio</code><button className="text" onClick={copy}><Clipboard/>复制配置</button></div>
      {manual&&<Alert tone="warn">无法访问剪贴板，请选中下方配置手动复制。</Alert>}
      <pre>{config}</pre>
    </div>
    <details className="details">
      <summary>产品知识查询 Skill（可选）</summary>
      <p>帮助 Agent 选择版本、按需查阅功能、对象和旅程，并标注依据与缺口。</p>
      <p>本项目已内置。其他项目可将文件保存到 <code>.agents/skills/{guide.skillName}/SKILL.md</code>，用 <code>${guide.skillName}</code> 调用。</p>
      <a href={'data:text/markdown;charset=utf-8,'+encodeURIComponent(guide.skillText)} download="SKILL.md"><FileDown/> 下载 SKILL.md</a>
    </details>
  </section>
}

function Check({lib,guide}:Props) {
  const [value,change]=useState(guide.examples[lib.id]??'')
  const [kind,choose]=useState('')
  const [result,setResult]=useState<Probe|null>(null)
  const {run,pending,error,setError}=useAction()
  const terms=value.split(/[,，]/).map(s=>s.trim()).filter(Boolean)
  const query=(selected=kind,words=terms)=>{
    setResult(null)
    choose(selected)
    run(async()=>setResult(await api('probe',{body:{library_id:lib.id,terms:words,kind:selected||undefined}})))
  }
  const directory=result?.tool==='wiki_browse'&&!kind
  return <section className="agent-check panel">
    <div className="split"><h2>验证接入</h2>
      {(!!kind||terms.length>0)&&<button className="text" disabled={pending} onClick={()=>{change('');query('',[])}}>浏览全部目录</button>}
    </div>
    <p className="subtle">通过服务端 MCP 查询，不调用模型。多个词用逗号分隔。</p>
    <form onSubmit={e=>{e.preventDefault();query()}} className="agent-search">
      <select aria-label="知识类型" value={kind} disabled={pending} onChange={e=>{choose(e.target.value);setResult(null);setError('')}}>
        <option value="">全部</option>
        {Object.entries(kinds).map(([k,title])=><option key={k} value={k}>{title}</option>)}
      </select>
      <input type="search" aria-label="检索词" placeholder={kind==='detail'?'输入字段、操作或接口名':'业务词、界面名称或字段名'} value={value} disabled={pending}
        onChange={e=>{change(e.target.value);setResult(null);setError('')}}/>
      <button className="primary" disabled={pending||(!terms.length&&kind==='detail')}>{pending?<Spinner/>:<Play/>}{terms.length||kind==='detail'?'测试查询':'浏览目录'}</button>
    </form>
    {kind==='detail'&&!terms.length&&<small>查询明细需要输入关键词。</small>}
    <Alert message={error}/>
    {result&&<div className="probe-result">
      <div className="split" role="status"><Status tone="green">服务端可用 · {result.tool_count} 个工具</Status>
        <small title={result.build_id}>版本 {short(result.build_id)} · {result.total} {directory?'类知识':'条结果'}</small></div>
      {result.terms?.some(t=>t.expanded)&&<small>同时检索 {result.terms.filter(t=>t.expanded).map(t=>t.term).join('、')}</small>}
      {directory?result.results.map(item=><div className="probe-hit" key={item.kind}>
        <span>{item.title}</span>
        {item.count?<button className="text" onClick={()=>query(item.kind,[])}>浏览 {item.count} 条</button>:<small>本版未收录</small>}
      </div>):result.results.map(item=><div className="probe-hit" key={item.id}>
        <span>{types[item.type??'']}</span>
        <div>{item.reader?<a href={item.reader} target="_blank" rel="noopener">{item.title} <ArrowUpRight/></a>:<strong>{item.title}</strong>}
          <small>{item.summary||item.entry||item.id}{item.depth==='inventory'?' · 仅盘点入口':''}</small>
          {item.readers?.map((url,i)=><a key={url} className="probe-link" href={url} target="_blank" rel="noopener">关联入口 {i+1} <ArrowUpRight/></a>)}
        </div>
      </div>)}
      {result.detail_hint&&<button className="text" onClick={()=>query('detail')}>查看另外 {result.groups?.detail} 条明细</button>}
      {!result.total&&<p className="subtle">{result.status==='not_collected'?'本版尚未收录这类知识。':'本版未命中。可尝试界面原文、别名或接口字段名。'}</p>}
      {result.truncated&&<small>仅展示前 {result.results.length} 条，Agent 可继续翻页。</small>}
      {result.warning&&<small className="probe-note">{result.warning}</small>}
    </div>}
    <details className="details agent-tools">
      <summary>查看 {guide.tools.length} 个只读工具</summary>
      {guide.tools.map(t=><div key={t.name}><strong>{t.title}</strong> <code>{t.name}</code><small>{t.description}</small></div>)}
    </details>
  </section>
}

export function AgentAccess() {
  const {info}=useApp()
  const [params,setParams]=useSearchParams()
  const choice=params.get('library')
  const [guide,setGuide]=useState<Guide|null>(null)
  const [error,setError]=useState('')
  const [attempt,retry]=useState(0)
  useEffect(()=>{
    const controller=new AbortController()
    api('guide',{},controller.signal).then(setGuide).catch(e=>{if(!controller.signal.aborted)setError(e.message)})
    return ()=>controller.abort()
  },[attempt])
  const libs=info.libraries.filter(l=>!l.archived&&current(l))
  const lib=choice?libs.find(l=>l.id===choice):libs[0]
  return <>
    <div className="title-line"><h1>Agent 接入</h1></div>
    {lib&&<div className="panel split agent-target">
      <div className="inline">
        <label className="inline lib-select">接入知识库
          <select value={lib.id} onChange={e=>setParams({library:e.target.value},{replace:true})}>
            {libs.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </label>
        <Status tone="green">当前发布</Status><strong>{current(lib)?.label}</strong>
      </div>
      <div className="inline"><ReaderLink lib={lib}/><Link to={libUrl(lib,'versions')}>版本管理</Link></div>
    </div>}
    {!lib&&choice?<Empty icon={Unplug} title="指定的知识库暂不可用" actions={libs.length?<Link to="/agent">选择其他知识库</Link>:<Link to="/">查看知识库</Link>}>请检查该库是否已归档或尚未发布。</Empty>:
      !lib?<Empty icon={Unplug} title="还没有可接入的知识库" actions={<Link to="/">查看知识库</Link>}>请先在版本管理中发布一个版本。</Empty>:
      error?<Alert message={error}><button className="text" onClick={()=>{setError('');retry(x=>x+1)}}>重试</button></Alert>:
      !guide?<div className="loading"><Spinner/>正在加载配置</div>:<>
        <p className="subtle">此配置只允许查询所选库的已发布版本。查阅同一版本时，后续查询沿用相同的构建 ID。</p>
        <div className="agent-layout">
          <Config guide={guide} lib={lib}/>
          <Check key={lib.id+':'+lib.current} guide={guide} lib={lib}/>
        </div>
      </>}
  </>
}
