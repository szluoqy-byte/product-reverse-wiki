import type {ConversionStep} from '../../shared/domain.ts'

/** The unconstrained author produces a document. Schema mapping happens later.
 * No build, store, benchmark references or reviewer feedback enter this module. */
export interface Generation {
  phase:'plan'|'write'|'review'|'map'
  name:string
  prompt:string
  target:number
}
// Hints for hosts with window limits. Normal generation and offline engines
// still receive the original prompt and can ignore these optional controls.
export interface GenerationSupport {
  evidenceOnly?:boolean
  compact?:string
  work?:{targets:number[];packetOnly:boolean}
  moreInRound?:boolean
  validate?:(text:string)=>void
  mapping?:{group:string; eligible:number; depth:number}
}
// A host may request a smaller *primary* mapping batch. Only the projector
// knows which original line numbers, declarations and citations are legal.
export class SplitMapping extends Error {}
// Only independent mapping groups can be scheduled out of order. A split
// replaces a request with its two children, never with an accepted reply.
export interface PrimaryBatch {
  name:string
  run:()=>Promise<void|[PrimaryBatch,PrimaryBatch]>
}
// Progress is independent of the request and checkpoint formats. Offline hosts
// and historical replays can ignore it without changing the generated input.
export type ProjectionEvent=
  | {type:'document';document:number;documents:number}
  | {type:'step';step:ConversionStep}
  | {type:'batches';count:number;step?:ConversionStep}
  | {type:'completed';step?:ConversionStep}
export interface Generate {
  (request:Generation,support?:GenerationSupport):Promise<string>
  // Closed, immutable source packets. Commit replies in input order even
  // if the host finishes the stored requests in another order.
  packets?:(requests:Generation[],accept:(index:number,text:string)=>void)=>Promise<void>
  batch?:(requests:Generation[])=>Promise<string[]>
  primary?:(groups:PrimaryBatch[])=>Promise<void>
  // Both branches use the same bounded queue, including nested forks.
  fork?<A,B>(first:ConversionStep,a:(host:Generate)=>Promise<A>,
    second:ConversionStep,b:(host:Generate)=>Promise<B>):Promise<[A,B]>
  // Internal conversion protocol, pinned by the job. Never sent to the author.
  projection?:{deduplicateSources?:boolean;compactMenu?:boolean;repairLinks?:boolean}
  written?:(added:number)=>void
  observe?:(event:ProjectionEvent)=>void
}
export interface SuppliedEvidence {text:string;delivered:()=>void}
export interface SourceReceipt {
  key:string
  rows:number[]
  status:'unread'|'uncited'|'unindexed'|'indexed'
}
interface Inventory {
  prepare:(plan:string)=>void
  pick:(part:number|'review',lines:string[])=>SuppliedEvidence|undefined
  audit:(lines:string[],indexed:number[])=>{
    matched:number
    entries:(SourceReceipt&{line:number;kind:string;part:number;planned:boolean;supplied:boolean})[]
    goals:{row:number;part:number;positions:(SourceReceipt&{first?:number;last?:number})[]}[]
  }
}
export interface Reading {
  mode:'inline'|'tools'
  snapshot:string
  context:string
  // Interactive hosts can provide a smaller view after discovery. It must
  // not grant evidence rights to paths or to text from the plan.
  guide?:(plan:string,part?:number)=>string
  scoped?:boolean
  // Use revision-local source identifiers and verify links after binding.
  binding?:boolean
  focusJourneys?:boolean
  passages?:boolean
  repairJourneys?:boolean
  followups?:(lines:string[])=>string
  reviewEvidence?:(plan:string,lines:string[])=>SuppliedEvidence|undefined
  inventory?:Inventory
  exploration?:import('./adaptive.ts').Exploration|import('./inquiry.ts').Inquiry
  // Only locations actually supplied by this runtime may reach the compiler.
  visible:(ref:string)=>boolean
}
export interface DocumentRevision {round:number; lines:string[]; edits:number}
export interface Document {plan:string; revisions:DocumentRevision[]; exploration?:import('./adaptive.ts').ExplorationReport}

export const dimensions=[
  ['能力与入口','独立目标和可用渠道','入口可见性、不同选项或同一目标多个途径的差异'],
  ['适用条件与数据来源','主体、前置对象、环境开关、输入出处','前态、组合条件、身份和跨步骤数据的真实来源'],
  ['业务对象与状态','对象身份、用途、归属、状态','表示差异、身份约束、状态迁移或保留条件'],
  ['字段与规则','字段、业务约束、默认和计算','边界、组合、例外、回退、在哪一侧生效'],
  ['行为与反馈','用户动作或系统事件及可见结果','具体分支、何时何处可见、失败与异步结果'],
  ['跨功能关系','某个功能对另一个功能或对象有方向的影响','触发条件、跨对象传播、消费者及不生效分支'],
  ['接口与系统协作','系统边界上的调用、接收、传递','两端参数映射、结果如何使用、受理与完成'],
  ['端到端旅程','有起点、真实交接和自然结果的操作链','多步身份与数据交接、条件出口、异常分支与最终范围']
] as const
const format='每个 F 号是同一个固定文件，区间为1起算闭区间。用 F1:10-15 这种定位（同一陈述多处直接并列，文件号以实际为准），在每个事实单元附尽量贴近的引文，能分开条目的分行写。请写简体中文。'
export const transport={
  inline:'仅作离线文本交付。所有提供的源码均来自同一快照，'+format+'所有操作在此通过文本交付，禁用外部检索、联网、工具调用、运行代码、确认问答和修改本地文件。如方法提到这些步骤，在给定源码全文和下述批次内完成可静态核实的部分，禁止声称已经运行。',
  tools:'仅通过 list_files、read_source、search_source 读取固定快照。先用只读工具读取实际依据。不要输出任何凭据。'+format+'不得执行代码、访问外部资料或声称已运行。'
}
export const lineGuide='逐行修改传输格式（不输出解释或围栏）：替换第 n 行写 =n 空格 然后该行完整新文本；删除写 -n；新增写 + 空格 然后一行新文本。每行一个指令，编号全部针对这份原稿且不重复。无需修改只写 OK。'
export const targetNote=(n:number)=>'\n本次正文目标约 '+n+' 个输出 Token。请有效利用篇幅覆盖实质细节，不为填充重复，不机械截断。上下文调用隔离，返回完整成品。'
export const refsOf=(s:string)=>[...new Set(s.match(/\bF[1-9]\d*:[1-9]\d*(?:-[1-9]\d*)?\b/g)??[])]
export const nonemptyLines=(s:string)=>s.split(/\r\n?|\n/).map(x=>x.trimEnd()).filter(x=>x.trim())
export const numbered=(lines:string[])=>lines.map((v,i)=>(i+1)+'|'+v).join('\n')

export function patch(lines:string[],changes:string) {
  const next:(string|null)[]=lines.slice(),used=new Set<number>()
  let edits=0
  for(const line of nonemptyLines(changes)){
    if(line==='OK'||line.startsWith('```'))continue
    const m=/^([+=-])(\d*)[ \t]*(.*)$/.exec(line)
    if(!m)throw Error('复查未按行号交付修改')
    const [,op,n,value]=m,i=Number(n)-1
    if(op!=='-'&&!value.trim())throw Error('复查修改内容为空')
    if(op==='+'&&!n)next.push(value)
    else {
      if(op==='+'||i<0||i>=lines.length||used.has(i)||op==='-'&&value)throw Error('复查行号重复或指令无效')
      used.add(i)
      if(op==='='&&value===lines[i])continue
      next[i]=op==='-'?null:value
    }
    edits++
  }
  const output=next.filter(v=>v!==null)
  if(!output.length)throw Error('复查后正文为空')
  return {lines:output,edits}
}
