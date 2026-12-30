import {nonemptyLines,patch,refsOf,type SuppliedEvidence} from './document.ts'
import type {Chapter,Dossier} from './inquiry.ts'
import {parseLocation} from './reading.ts'

// Hosts supply only eligible physical lines from the current snapshot.
// A hit in this index is a lead. Only a delivered excerpt can be cited.
export interface SourceRow {key:string;n:number;text:string}
export interface Sources {
  lookup:(key:string,n:number)=>SourceRow|undefined
  search:(terms:Set<string>)=>Map<string,SourceRow[]>
  deliver:(rows:SourceRow[])=>SuppliedEvidence
}
export type Span=NonNullable<ReturnType<typeof parseLocation>>
export const position=(row:SourceRow)=>row.key+':'+row.n
export const contains=(p:Span,row:SourceRow)=>p.key===row.key&&p.first<=row.n&&row.n<=p.last
export const intersects=(a:Span,b:Span)=>a.key===b.key&&a.first<=b.last&&b.first<=a.last
export function spans(s:string){
  return refsOf(s).map(parseLocation).filter((v):v is Span=>!!v)
}

export const grounding=[
  '首次写出每个产品结论时，把句子逐项和原文核实。只用明确成立的主语和条件，不要把旁边另一入口、另一状态、另一版本的条件带进来。对设置、选项和上限，区分界面显示、请求值、实际生效和例外。保留真实的选项原名、边界、拒绝提示和用户下一步去向。',
  '沿一项操作先确认入口和触发条件，再确认处理端实际改变了什么，接着确认反馈与回查位置。逐个核对连接两端的标识、回调或数据。界面提示、发起请求、实际完成、刷新后可见分别需要直接依据。没有接收证据时保留能证实的单端行为，不推断完成。能闭合时另写一条完整连贯路径。',
  '写完后只看本行引文，能否还原本行的每个事实？每行自含引用，补齐影响语义的外层分支、入口文案、数据出处、实际处理及可见结果。因果链或分支有几个依据就并列标几个，证据不同的独立规则分行。不要为简短删掉有证据的细节。',
  '可以在句末写一个或多个【证编号】复用对应笔记的全部直接引文，也可直接写精确的 F号:首行-末行。编号只是定位简写，务必先读源码，不能拿笔记本身作证。未标编号的笔记仅作线索。引用只选直接证明本句的原文。'
].join('\n')

export const groundedReview=[
  '核对每条修改的证据是否足以单独支持主体、适用条件、动作和观察到的结果。入口文案、请求发送、实际效果与重新打开时看到的内容分别举证。同一操作有多个结局时写清各自成立条件、用户反馈和数据去向。不要靠相邻句子补全引文。',
  '保留已证实的内容，原文不足时收窄到能证实的部分。新增和替换均使用完整 F 号引文，不写笔记编号。不要整体删除旧行。'
].join('\n')

// Include the actual remote source used by the independent readers. Prefer
// complete spans over fragments. A pointer is never granted for half a span.
function supplements(sources:Sources,dossier:Dossier,refs:string[]){
  const rows=new Map<string,SourceRow>()
  let room=96000
  const valid=new Set<string>()
  for(const ref of refs){
    const loc=parseLocation(ref)
    if(!loc)continue
    const needed:SourceRow[]=[]
    let cost=0,ok=true
    for(let i=loc.first;i<=loc.last;i++){
      if(dossier.contains(loc.key,i)||rows.has(loc.key+':'+i))continue
      const row=sources.lookup(loc.key,i)
      if(!row||(cost+=row.text.length+16)>room){ok=false;break}
      needed.push(row)
    }
    if(!ok)continue
    for(const row of needed)rows.set(position(row),row)
    room-=cost
    valid.add(ref)
  }
  return {valid,source:sources.deliver([...rows.values()])}
}

export function authorEvidence(sources:Sources,chapter:Chapter){
  const notes=chapter.notes.flatMap(x=>x.facts)
  const refs=[...new Set(notes.flatMap(refsOf))]
  const {valid,source}=supplements(sources,chapter.dossier,refs)
  const aliases=new Map<string,string[]>()
  const previous=chapter.notes.flatMap(note=>[...note.facts.map(line=>{
    const group=refsOf(line)
    if(!group.length||!group.every(r=>valid.has(r))||line.trimStart().startsWith('#'))return line
    const id=String(aliases.size+1)
    aliases.set(id,group)
    return '【证'+id+'】 '+line
  }),...note.questions.map(q=>'? '+q)])
  let resolved=0,invalid=0
  function expand(text:string){
    return nonemptyLines(text).map(line=>{
      if(!line.includes('【证'))return line
      const extras=new Set<string>()
      let ok=true
      const body=line.replace(/【证(\d+(?:\s*[,、，]\s*(?:证)?\d+)*)】/g,(_,ids:string)=>{
        for(const id of ids.match(/\d+/g)!){
          const group=aliases.get(id)
          if(!group)ok=false
          else for(const r of group)extras.add(r)
        }
        return ''
      }).trimEnd()
      if(!ok||body.includes('【证')||!body||body.trimStart().startsWith('#')){
        invalid++
        return ''
      }
      for(const r of refsOf(body))extras.delete(r)
      resolved++
      return [body,...extras].join(' ')
    }).join('\n')
  }
  return {source,previous,expand,stats:()=>({offered:aliases.size,resolved,invalid,missing:refs.length-valid.size})}
}

// During final review keep existing lines untouched if a patch cannot be
// grounded. Quoted context from an unrelated section grants no evidence.
export function checkedReview(section:string[],changes:string,visible:(ref:string)=>boolean){
  const prior=new Set(section.flatMap(refsOf))
  let rejected=0
  const filtered=nonemptyLines(changes).filter(s=>{
    const m=/^([+=-])(\d*)[ \t]*(.*)$/.exec(s)
    if(!m)return true // patch() has already validated the transport
    const [,op,n,body]=m
    const refs=refsOf(body)
    const good=op!=='-'&&!/^(?:[-•*]\s*)?[?？]|【证/.test(body)&&(
      body.startsWith('#')?(op==='+'||section[Number(n)-1]?.startsWith('#')):
        refs.length&&refs.every(r=>prior.has(r)||visible(r))&&
        (op==='+'||spans(section[Number(n)-1]).some(a=>spans(body).some(b=>intersects(a,b)))))
    if(!good)rejected++
    return good
  })
  return {revision:patch(section,filtered.join('\n')),rejected}
}
