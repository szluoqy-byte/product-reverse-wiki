import {join} from 'node:path'
import {save,root,text,check} from './core.ts'
import {csv,exportGrades} from './author-export.ts'
import type {Materials} from './author-comparison.ts'
import {hit,type Group} from './atomic-metrics.ts'
import type {Verdict} from './atomic-panel.ts'
import type {Detail,Source} from './atomic-audit.ts'
import type {replayAssignments,ownershipCost,OwnerPapers,Delivery,Archive} from './ownership-comparison.ts'

const labels={plain:'通用 Agent',codewiki:'CodeWiki',reverse:'codebase-reverse',raw:'共用原稿',
  priorStored:'上版入库',stored:'新版入库',priorMcp:'上版 MCP',current:'新版 MCP'}
const originalAccounting={plain:labels.plain,codewiki:labels.codewiki,reverse:labels.reverse,raw:labels.raw,
  priorMapping:'上版入库',mapping:'新版入库',reused:'其中沿用的初始转换',checks:'其中归属核对',fresh:'其中本次新调用',
  pilot:'未纳入成品的试跑',assessment:'八维评审',audit:'两版归属盲评'}

// Cite only rows that a positive ballot actually used. Multiple citations
// can support one fact. These associations do not imply sole attribution.
function exportChanges(out:string,xs:Group[],archive:Archive,missing:Set<number>){
  const unique=(values:number[])=>Array.from(new Set(values)).sort((a,b)=>a-b)
  const cited=(v:Verdict)=>unique(v.votes.flatMap(r=>r.status==='H'?r.cited:[]))
  const origins=(v:Verdict,key:'before'|'after')=>unique(cited(v).flatMap(n=>archive.rows[key][n-1].origins))
  const change=(a:Verdict,b:Verdict)=>hit(a)===hit(b)?'不变':hit(b)?'新增':'失去'
  const rows=xs.flatMap(({item,stages})=>item.atoms.flatMap((atom,i)=>{
    const [raw,old,stored,prior,current]=['raw','priorStored','stored','priorMcp','current'].map(k=>stages[k].atoms[i])
    if(hit(old)===hit(stored)&&hit(prior)===hit(current)&&!(hit(raw)&&!hit(stored))&&!(hit(stored)&&!hit(current)))return []
    const before=origins(old,'before'),after=origins(stored,'after')
    return [[item.id,i+1,item.axis,item.kind,atom,change(old,stored),change(prior,current),
      ...[raw,old,stored,prior,current].map(x=>x.status),cited(old).join(' '),before.join(' '),cited(stored).join(' '),
      after.join(' '),after.filter(n=>missing.has(n)).join(' '),cited(prior).join(' '),cited(current).join(' ')]]
  }))
  csv(join(out,'differences.csv'),['题号','序号','维度','层次','题内事实','入库变化','MCP变化','原稿','上版入库','新版入库',
    '上版MCP','新版MCP','上版入库引文','上版原稿来源','新版入库引文','新版原稿来源','其中上版未挂载原句','上版MCP引文','新版MCP引文'],rows)
}

export function exportOwnership(out:string,xs:Group[],sources:Record<string,Source>,
  cost:ReturnType<typeof ownershipCost>,grades:Awaited<ReturnType<typeof replayAssignments>>,archive:Archive,
  detail?:Detail,original?:Materials,papers?:Delivery,cards?:OwnerPapers,lineage=false){
  const accounting=lineage?{...originalAccounting,reused:'其中沿用的转换与核对',audit:'新归属材料盲评'}:originalAccounting
  const questions=exportGrades(out,xs,sources,Object.keys(labels),Object.values(labels))
  csv(join(out,'tokens.csv'),['阶段','调用数','输入','其中缓存','输出','其中推理','总用量'],
    (Object.keys(accounting) as (keyof typeof accounting)[]).map(k=>{
      const v=cost[k]
      return [accounting[k],v.calls,v.input,v.cached,v.output,v.reasoning,v.gross]
    }))
  const {before,after}=grades
  if(lineage)exportChanges(out,xs,archive,new Set(before.lines.filter(v=>v.status==='M').map(v=>v.n)))
  csv(join(out,'lines.csv'),['原稿行','上版归属','新版归属','上版入库行','新版入库行'],
    before.lines.map((v,i)=>[v.n,v.status,after.lines[i].status,v.rows.join(' '),after.lines[i].rows.join(' ')]))
  csv(join(out,'owners.csv'),['版本','入库行','原稿行','类型','直接原文','归属','逐票','匿名材料摘要'],
    (['before','after'] as const).flatMap(k=>archive.rows[k].map(row=>{
      const grade=row.key&&grades.grades[row.key]
      return [k==='before'?'上版':'新版',row.row,row.origins.join(' '),row.kind,row.exact?'是':'否',
        grade?grade.status:'未挂载',grade?grade.votes.join(' '):'',row.key??'']
    })))
  if(!detail||!original||!papers||!cards)return
  const {plain,codewiki,reverse}=detail.cards
  const docs={plain,codewiki,reverse,raw:original.raw,priorStored:original.stored,priorMcp:original.current,...papers}
  const data={edition:lineage?11:10,questions,labels,docs,cost,accounting,ownership:{...grades,cards}}
  const template=text(join(root,'scripts/author-view.html'))
  check(template.includes('AUTHOR_DATA'),'missing report placeholder')
  save(join(out,'report.html'),template.replace('AUTHOR_DATA',()=>JSON.stringify(data).replaceAll('<','\\u003c')))
}
