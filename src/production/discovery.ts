import {parseLocation} from './reading.ts'
import type {Reading} from './document.ts'
import {nonemptyLines,refsOf} from './document.ts'

// Planning notes are only discovery hints. No part of a plan (including an
// apparently valid citation) is copied into the document or its evidence.
export const discovery = [
  '自主发现全产品功能。从各端能发起的目标和最终读到的结果双向查找，覆盖各仓、各角色、无菜单操作、只读能力、后台事件与公共协作。由源码决定有哪些业务域和路径。',
  '按业务目标将整个产品均衡分为三批。同一操作的使用端、处理端、数据约束与结果去向交给同一批，跨域交接给一批负责贯通。通用能力分摊到实际使用它的目标。避免按仓库或技术层切开一条路径，也避免把细节都留给最后一批。',
  '只交付内部索引，一行一组相近目标，格式为 批号|角色与目标|关键动作及需追到的结果、例外或交接|文件定位。批号用 1、2、3。用紧凑短语列齐独立操作，保留小功能。定位优先给入口、决策、消费处的 F号:行-行，可用空格分隔多处，确切范围待查时只记文件号。勿写通用方法论或重复文件目录。'
].join('\n')

export const writing = [
  '只交付本批现有产品知识。按目标分小节，同一操作可拆多行。每行用自然中文写明适用端、具体对象和动作，同行附支持这句的短区间。不要把相关能力压缩成“管理、支持增删改查、校验参数、处理异常”等概括。小功能和纯查询也交付。',
  '从操作当事人出发，写清从哪里进入、能做哪些具体操作。逐状态对应可见、可用、实际执行的动作，单项与多项分清。写出筛选、切换或翻页后看到什么。不同端、不同角色各自说明。',
  '逐个核对决定行为的字段。将页面选项、初值和联动，与提交内容、服务端缺省、判定顺序、计算及保存结果对齐。有限选项列出具体值。区分新建与修改，未传、空值、已有值及边界有差异才展开。对同类字段可用一句列齐，不抄无行为含义的类型定义。',
  '从入口沿实际调用追到反馈，再从读取方追溯数据。逐分支把前态与触发、结果变化、影响谁、提示和后续去向写在一起。说明协作双方交付与取用的内容、失败时停在哪。保留有影响的环境差异、权限条件与异步限制。',
  '对发现的多步目标另写连贯路径。按实际先后串起角色、入口、具体操作、带给下一步的对象或值、接收动作、结果在哪里回查。分岔写清选择及不同落点。看不到跳转、身份传递或完成证据就停在已知边界，禁止拼接同名功能。',
  '将篇幅留给具体取值、状态差异和用户能观察到的细节。用紧凑短句和并列枚举，减少标题、技术背景、重复概览与泛泛的未知声明。'
].join('\n')

export const inspection = [
  '复查全部业务域。先修无效定位，按可见证据拆句或收窄结论，无法核实就删除。再从源头反查正文：逐端对照选择控件与实际提交、默认与改写、状态与可用动作、错误与反馈、批量与单项、成功后刷新或再次读取。优先补遗漏的具体业务事实。',
  '沿每个跨域目标核实下一步真实接收了什么，哪个条件会改道、中断或等待，何处可见最终状态。补足从实际入口到可回查结果的操作链及分支。检查其他端、只读及隐蔽能力。保留已证实的限定条件和精确出处。每个替换、新增行均须自含且有合法引文。'
].join('\n')

type Span = NonNullable<ReturnType<typeof parseLocation>>
function sourceHints(row:string):Span[]{
  const found:Span[]=[]
  for(const m of row.matchAll(/\bF[1-9]\d*(?::[1-9]\d*(?:-[1-9]\d*)?)?\b/g)){
    const ref=m[0],span=ref.includes(':')?parseLocation(ref):{key:ref,first:1,last:Infinity}
    if(span)found.push(span)
  }
  return found
}

// An overlap can disprove "no source revisited". It cannot prove that a rule
// was captured. Keep unmatched ends of partially cited paths in the review.
export function coverageHints(reading:Reading,plan:string,lines:string[],part?:number){
  const cited=new Map<string,Span[]>(),issues:string[]=[]
  for(const [i,line] of lines.entries()){
    const refs=refsOf(line)
    if(!refs.length&&!/^\s*#/.test(line))issues.push((i+1)+' 无定位')
    for(const ref of refs){
      const span=parseLocation(ref)
      if(!span||!reading.visible(ref)){issues.push((i+1)+' '+ref);continue}
      const spans=cited.get(span.key)??[]
      spans.push(span)
      cited.set(span.key,spans)
    }
  }
  const rows=nonemptyLines(plan),missing:string[]=[],partial:string[]=[],assigned:number[]=[]
  for(const [i,row] of rows.entries()){
    const batch=/^\s*([123])\s*[|｜]/.exec(row)
    if(part&&batch&&Number(batch[1])===part)assigned.push(i+1)
    if(part&&batch&&Number(batch[1])>=part)continue
    const spans=sourceHints(row)
    if(!spans.length)continue
    const left=spans.filter(s=>!cited.get(s.key)?.some(c=>c.first<=s.last&&s.first<=c.last))
    if(!left.length)continue
    const keys=[...new Set(left.map(s=>s.key))]
    const dest=left.length===spans.length?missing:partial
    dest.push((i+1)+'('+keys.slice(0,6).join(' ')+')')
  }
  const out=[
    assigned.length?'本批索引行 '+assigned.join(' '):'',
    issues.length?'正文待核对行及无效引文 '+issues.join('，').slice(0,1900):'',
    missing.length?'索引中尚无引文相交的行 '+missing.join(' ').slice(0,1500):'',
    partial.length?'索引中仅部分位置有引文相交的行及剩余文件 '+partial.join(' ').slice(0,1500):''
  ].filter(Boolean)
  return out.length?'\n查阅提示（序号分别对应索引、正文）。相交仅指位置，不代表语义已覆盖。未命中可用其他证据，不要为覆盖文件而补写。\n'+out.join('\n'):''
}
