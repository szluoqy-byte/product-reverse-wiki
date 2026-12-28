// Offline scoreboard. A candidate must explicitly name the last registered
// edition by digest. Nothing is appended to the series by displaying a score.
import {resolve,join} from 'node:path'
import {root,check,json,sha} from '../lib/core.ts'
import {scoreRound,verifyAnchor,verifyEdition,type Edition,type Anchor} from '../lib/anchor.ts'
import {pinnedItems} from '../lib/round.ts'
import {retentionGoal} from '../lib/reader-audit.ts'

interface Pin {file:string;sha:string}
interface Series {anchor:Pin;items:string;editions:Pin[]}
const base=join(root,'runs')
const load=<T>(pin:Pin)=>{
  const data=json<T>(join(base,pin.file))
  check(sha(data)===pin.sha,'Changed pinned file '+pin.file)
  return data
}
export function scoreboard(registry:string,candidate?:string) {
  const series=json<Series>(registry)
  const anchor=load<Anchor>(series.anchor)
  verifyAnchor(anchor)
  pinnedItems(anchor,join(base,series.items))
  const history=series.editions.map(pin=>load<Edition>(pin))
  check(history.length&&history[0].parent===null,'Missing initial version')
  if(candidate)history.push(json<Edition>(resolve(candidate)))
  check(new Set(history.map(x=>x.id)).size===history.length&&history.length>=2,'Missing or duplicate version')
  for(const [i,v] of history.entries()) {
    verifyEdition(anchor,v)
    if(i)check(v.parent===sha(history[i-1]),'Skipped predecessor '+v.id)
  }
  return scoreRound(anchor,history.at(-2)!,history.at(-1)!)
}
export function showScores(args:string[]){
  const [input,...more]=args.filter(x=>x!=='--json')
  check(!more.length,'Usage: pnpm bench mall [candidate.json] [--json]')
  const report=scoreboard(join(base,'mall-series.json'),input)
  if(args.includes('--json'))console.log(JSON.stringify(report,null,2))
  else {
    console.log(report.previous+' → '+report.current+'   同题完整命中')
    const row=(name:string,d:typeof report.delta.raw.total)=>({对照:name,基准:d.before,本版:d.now,
      新增:d.gain,退化:d.loss,净增:d.net,百分点:d.pp})
    console.table([...Object.values(report.external).map(r=>row(r.name+' 全文 → 本版入库全文',r.stored.total)),
      row('上版原稿',report.delta.raw.total),row('上版入库',report.delta.stored.total),
      row('上版 MCP',report.delta.mcp.total),row('两版入库都完整的题目上 MCP',report.common.total)])
    const axes=['能力与入口','适用条件与数据来源','业务对象与状态','字段与规则','行为与反馈','跨功能关系','接口与系统协作','端到端旅程']
    const kept=(s:typeof report.now.total)=>s.stored-s.lostRetrieval
    const fraction=(s:typeof report.now.total)=>s.stored?kept(s)+'/'+s.stored+' ('+(100*kept(s)/s.stored).toFixed(1)+'%)':'—'
    const combined=(name:string,i:number)=>{
      const b=i<0?report.before.total:report.before.axes[i],n=i<0?report.now.total:report.now.axes[i]
      const common=i<0?report.common.total:report.common.axes[i].total
      const {breadth,depth}=i<0?report.common:report.common.axes[i]
      const change=(d:typeof common)=>d.n?d.before+' → '+d.now+' / '+d.n:'—'
      return {维度:name,上版同题保留:fraction(b),本版同题保留:fraction(n),仅检索完整:n.onlyRetrieved,
        本版MCP完整:n.retrieved,同题新增:common.gain,同题退化:common.loss,
        共同入库广度:change(breadth),共同入库深度:change(depth)}
    }
    console.table([...axes.map(combined),combined('合计',-1)])
    const {now:{total:s}}=report
    const goal=retentionGoal(s.stored,kept(s))
    if(s.stored)console.log('入库完整题的 MCP 保留目标为 '+goal.percent+'%，至少需要 '+goal.required+' 题，'+
      (goal.met?'已达标':'还差 '+goal.shortfall+' 题'))
  }
}
