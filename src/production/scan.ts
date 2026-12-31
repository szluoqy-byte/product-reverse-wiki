import {assertFacts} from '../boundary.ts'
import {mergeFacts,type ExplorationReport} from './adaptive.ts'
import {nonemptyLines,refsOf,targetNote,type Document,type Generate,type Generation,type Reading} from './document.ts'
import {parseFindings,type Chapter,type Inquiry,type InvestigationStats} from './inquiry.ts'
import {parseLocation} from './reading.ts'
import {expandCitations} from './source-packet.ts'
import {bridgePackets} from './bridge.ts'

export interface BridgeReport {
  packets:number
  added:number
  repeated:number
  rejected:number
}

const scan=[
  '独立阅读本组所有文件。先在心中分三次盘点操作与反馈、对象与规则、协作与旅程，再直接交付一份可查阅的产品知识。规划只作导航，不决定取舍。不要写调查过程。',
  '从读者的实际业务目标组织内容。每个独立动作都有入口、主体、适用条件与可观察的结果。逐个核对容易遗漏的只读入口、选择、筛选、小菜单、批量和切换。区分可见、可操作、已提交、真正完成。保留产品用词、提示原意、错误后仍显示什么、重选或返回后哪些值变化。',
  '按对象核实身份、数据从哪里取得、字段选项及默认值、精确阈值、组合限制、状态变化、回退及例外。区分本地约束、服务端判定与既有记录。写清相似功能的作用范围差别。',
  '沿同一个对象核对发起、传递、接收、结果被谁使用及何处回查。明确接口方向与关键字段、最终状态、失败和恢复。能闭合的多步历程单独成行，各环节附直接证据。缺少接收端就只陈述本端行为。后台能力也要交代实际业务含义。',
  '用 # 业务主题 分段。每行一项能独立读懂的产品事实，直接写对象、具体条件和结果，附完整 F号:行-行，多个位置逐个写全。保留例外，避免重复同一操作，不罗列内部函数。内容丰富时约 25–35 条，按信息密度分配，多文件均衡覆盖，无可证事实写 OK。',
  '文末另列尚缺的关键交接、条件冲突或未确认的结果。每行 ? F号:行-行 `原文标识` 具体缺口。用可在其他位置精确检索的路由、字段、回调、消息或业务词，优先给出两端能共用的标识。至多五条，不把问题写入正文。'
].join('\n')

const follow=[
  '集中核对下面几处业务缺口。线索、已有说明仅用于找方向，必须回到所附原文。只补足此前未写清的事实，不重写全稿。',
  '按对象身份、调用参数或事件的真实传递核对两端。查明具体条件、失败和重入、后续可观察的反馈及最终回查。补齐前后端差异、隐藏约束、默认值、异常结果。支持完整历程时写出谁从哪里操作、数据如何传到下一步、何时能看到什么。仅有同名或顺序不能建立关系。',
  '按 # 业务主题 分段，每行一条独立的新说明。每条引用本批展示的直接证据，跨位置结论必须逐端引用。只有单端时限定范围；未核实不交付。不同操作分别写，至多提供几项确有新增的事实。没有新增写 OK。若仍有新的交接缺口，另行用 ? F号:行-行 `标识` 问题。'
].join('\n')

async function runPackets(generate:Generate,tasks:Generation[],receive:(i:number,text:string)=>void){
  if(!tasks.length)return
  if(generate.packets)return generate.packets(tasks,receive)
  const targets=tasks.map(()=>1)
  for(const [i,t] of tasks.entries()){
    const text=await generate(t,{evidenceOnly:true,...t.phase==='write'&&{work:{targets,packetOnly:true}},moreInRound:i+1<tasks.length})
    receive(i,text)
  }
}

function unpack(raw:string,allowed:Reading['visible']){
  const safe=nonemptyLines(raw).filter(line=>{
    if(/^[?？]/.test(line.trim()))return true
    try{assertFacts(line);return true}catch{return false}
  })
  const parsed=parseFindings(safe.map(s=>expandCitations(s,allowed)).join('\n'),allowed)
  parsed.counts.unsupported+=nonemptyLines(raw).length-safe.length
  parsed.questions=parsed.questions.filter(s=>refsOf(s).length&&refsOf(s).every(allowed))
  return parsed
}

// J and K deliberately share a byte-identical read. Neither the plan nor a
// neighbouring packet grants permission to cite a line in this packet.
export async function scanProduct(reading:Reading,work:Inquiry,generate:Generate,plan:string,rounds:number,prefix:string):Promise<Document>{
  const dossiers=work.start(plan)
  const investigation:InvestigationStats={mode:work.mode,passes:[]}
  const exploration:ExplorationReport={investigation,batches:[],leads:[],pending:0}
  const chapters:Chapter[]=[]
  const first:string[]=[]
  const initial=dossiers.map((d,i):Generation=>({
    phase:'write',name:'part-'+(i+1)+'-scan',target:2450,
    prompt:[prefix,scan,d.context,'以下为本组完整生产源码片段，文件号后首列为物理行号。',d.source.text,targetNote(2450)].join('\n')
  }))
  await runPackets(generate,initial,(i,raw)=>{
    const dossier=dossiers[i]
    work.begin()
    dossier.source.delivered()
    const allowed=(ref:string)=>{
      const p=parseLocation(ref)
      if(!p||p.last-p.first>2000)return false
      for(let n=p.first;n<=p.last;n++)if(!dossier.contains(p.key,n))return false
      return reading.visible(ref)
    }
    const {facts,questions,counts}=unpack(raw,allowed)
    const {added,repeated}=mergeFacts(first,facts.join('\n'),allowed)
    chapters.push({dossier,facts,questions,notes:[]})
    investigation.passes.push({dossier:i+1,role:'scan',facts:added,questions:questions.length,unsupported:counts.unsupported})
    exploration.batches.push({files:dossier.keys,goals:1,added,repeated:repeated+counts.repeated,unsupported:counts.unsupported,followup:false})
    generate.written?.(added)
  })
  const revisions=[{round:0,lines:first,edits:0}]
  exploration.leads=chapters.flatMap(c=>c.questions)
  if(work.mode==='bridge'&&rounds){
    if(!work.sources)throw Error('集中补查需要原快照证据')
    const attempted=new Set<string>()
    for(let round=1;round<=rounds;round++){
      const lines=revisions.at(-1)!.lines.slice()
      const packets=bridgePackets(chapters,work.sources,attempted)
      const report:BridgeReport={packets:packets.length,added:0,repeated:0,rejected:0}
      const tasks=packets.map((p,i):Generation=>({phase:'review',name:'review-'+round+'-bridge-'+(i+1),target:750,
        prompt:[prefix,follow,p.context,'本批证据',p.source.text,targetNote(750)].join('\n')}))
      for(const c of chapters)c.questions=[]
      await runPackets(generate,tasks,(i,raw)=>{
        const packet=packets[i]
        packet.source.delivered()
        const allowed=(r:string)=>packet.evidence.includes(r)&&reading.visible(r)
        const {facts,questions,counts}=unpack(raw,allowed)
        const result=mergeFacts(lines,facts.join('\n'),allowed)
        report.added+=result.added
        report.rejected+=counts.unsupported
        report.repeated+=counts.repeated+result.repeated
        packet.chapter.questions.push(...questions)
        packet.chapter.facts.push(...facts)
      })
      ;(investigation.bridges??=[]).push(report)
      revisions.push({round,lines,edits:report.added})
      if(!report.added||chapters.every(c=>!c.questions.length))break
    }
  }
  if(!revisions.at(-1)!.lines.length)throw Error('没有可回源的产品事实，请检查快照范围和模型引用')
  exploration.pending=chapters.reduce((n,c)=>n+c.questions.length,0)
  return {plan,revisions,exploration}
}
