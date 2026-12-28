import {join} from 'node:path'
import {check,save,root,text} from './core.ts'
import {csv,exportGrades} from './author-export.ts'
import {transitions,reviewUsage,traceQuotes,type RecallTape} from './recall-comparison.ts'
import type {Materials} from './author-comparison.ts'
import type {Group} from './atomic-metrics.ts'
import type {Material} from './atomic-panel.ts'
import type {Detail,Source} from './atomic-audit.ts'
import type {Recording} from './ownership-comparison.ts'
import type {Costs as Usage} from './types.ts'

const labels={plain:'通用 Agent',codewiki:'CodeWiki 适配',reverse:'codebase-reverse 适配',raw:'共用原稿',
  stored:'共用入库',priorMcp:'上版 MCP',current:'新版 MCP'}
const accounting={plain:labels.plain,codewiki:labels.codewiki,reverse:labels.reverse,raw:labels.raw,
  mapping:'共用入库转换',priorReview:'上版 MCP 评审',review:'本轮 MCP 评审'}
export type Costs=Record<'plain'|'codewiki'|'reverse'|'raw'|'mapping',Usage>&
  Record<'priorReview'|'review',ReturnType<typeof reviewUsage>>

export function exportRecall(out:string,xs:Group[],sources:Record<string,Source>,cost:Costs,next:RecallTape,
  last:Recording,affected:string[],detail?:Detail,prev?:Materials,doc?:Material){
  const questions=exportGrades(out,xs,sources,Object.keys(labels),Object.values(labels))
  csv(join(out,'tokens.csv'),['阶段','调用数','输入','其中缓存','输出','其中推理','总用量'],
    (Object.keys(accounting) as (keyof Costs)[]).map(k=>{
      const v=cost[k]
      return [accounting[k],v.calls,v.input,v.cached,v.output,v.reasoning,v.gross]
    }))
  const {rows}=transitions(xs)
  csv(join(out,'changes.csv'),['题号','维度','层次','题面','整题变化','上版缺项','新版缺项','恢复项','新增缺项',
    '上版调用','新版调用','上版字符','新版字符','上版字节','新版字节','小批补评'],
    rows.map(({id,axis,change,old,now,recovered,lost},i)=>{
      const a=next.prior[i],b=next.current[i],q=xs[i].item
      return [id,axis,q.kind,q.q,change,...[old,now,recovered,lost].map(ns=>ns.join(' ')),
        a.calls,b.calls,a.characters,b.characters,a.bytes,b.bytes,affected.includes(id)?'是':'否']
    }))
  if(!detail||!prev||!doc)return
  const citations=traceQuotes(xs,last,prev,doc)
  csv(join(out,'quotes.csv'),['题号','维度','序号','业务事实','入库完整题','入库支持票引文行','上版原句行','新版原句行',
    '上版整句情况','新版整句情况','上版判读','新版判读'],citations.map(x=>[x.id,x.axis,x.atom,x.fact,x.eligible?'是':'否',
    x.cited.join(' '),...x.found.map(a=>a.join(' ')),x.old,x.now,x.prior,x.current]))
  const {plain,codewiki,reverse}=detail.cards
  const docs={plain,codewiki,reverse,raw:prev.raw,stored:prev.stored,priorMcp:prev.current,current:doc}
  const data={questions,labels,docs,cost,accounting,affected,edition:12}
  const template=text(join(root,'scripts/author-view.html'))
  check(template.includes('AUTHOR_DATA'),'missing report placeholder')
  save(join(out,'report.html'),template.replace('AUTHOR_DATA',()=>JSON.stringify(data).replaceAll('<','\\u003c')))
}
