import type {Summary} from '../../shared/domain'
import {ChevronDown, GitBranch} from 'lucide-react'
import {Alert, scopeLabel} from './core'

const skips:Record<string,string>={outsideScope:'范围外',notRegular:'非常规文件',unsafePath:'不支持的路径',excluded:'测试或辅助文件',
  sensitive:'敏感文件',tooLarge:'文件过大',binary:'二进制文件',nonUtf8:'非 UTF-8',unsupported:'其他文件类型',userExcluded:'按路径排除'}

export function Snapshot({summary}:{summary:Summary}) {
  return <section className="snapshot">
    <p>共 {summary.reports.length} 个仓库 · 入选 <strong>{summary.files.toLocaleString()}</strong> 个文件 · {summary.lines.toLocaleString()} 行</p>
    <div className="summary">{summary.reports.map(r=><div key={r.key}>
      <details>
        <summary className="split" title="查看提交、目录与过滤结果">
          <span className="inline"><GitBranch/><strong>{r.key}</strong><code title={r.commit}>{r.commit.slice(0,12)}</code>
            <small>{r.adapter==='source'?'':r.adapter==='angular'?'Angular · ':'OpenAPI · '}{scopeLabel(r)}</small></span>
          <span className="inline">入选 {r.selected} / {r.tracked}<ChevronDown/></span>
        </summary>
        <code className="wrap block">{r.commit}</code>
        {r.include.length>0&&<p className="wrap">包含 {r.include.join('、')}</p>}
        {!!r.exclude?.length&&<p className="wrap">排除 {r.exclude.join('、')}</p>}
        {r.skipped?<small>{Object.entries(r.skipped).filter(([,n])=>n).map(([k,n])=>skips[k]+' '+n).join(' · ')||'没有被过滤的文件'}</small>
          :<small>按 {r.adapter==='angular'?'Angular':'OpenAPI'} 的文件类型与生产范围筛选，未入选 {r.tracked-r.selected} 个文件。
            {(r.excludedByUser??0)>0&&'其中按路径排除 '+r.excludedByUser+' 个。'}</small>}
      </details>
      {r.unmatched.length>0&&<Alert tone="warn" message={'包含路径未选入文件 · '+r.unmatched.join('、')}/>}
      {!!r.unmatchedExclude?.length&&<Alert tone="warn" message={'排除路径未命中，请核对 · '+r.unmatchedExclude.join('、')}/>}
    </div>)}</div>
  </section>
}
