import {refsOf} from './document.ts'
import {parseLocation} from './reading.ts'
import type {Chapter,Findings,Request} from './inquiry.ts'

// This ledger is private to the producing job. Replaying the same checkpoints
// reconstructs every edit and routing decision without a second mutable store.
export interface LedgerReport {
  waves:{tasks:number;added:number;revised:number;pending:number;omissions:number}[]
  sources:number
  investigated:number
  unresolved:string[]
  repeated:number
  rejected:number
}
type Ticket={origin:number;question:string}
type Run=(request:Request)=>Promise<Findings>
type Position=NonNullable<ReturnType<typeof parseLocation>>
type Wave=Map<number,Ticket[]>
const normalize=(s:string)=>s.replace(/^[-+*•]\s*/,'').trim().replace(/\s+/g,' ')
const headings=(c:Chapter)=>c.facts.filter(s=>s.startsWith('#')).map(s=>s.replace(/^#+\s*/,'')).join(' / ').slice(0,150)
const locators=(line:string)=>refsOf(line).map(x=>parseLocation(x)!).filter(Boolean)
const overlaps=(a:Position,b:Position)=>a.key===b.key&&a.first<=b.last&&b.first<=a.last
const block=(a:Position)=>a.key+':'+Math.floor((a.first-1)/12)

function bounded(lines:string[],size:number){
  const out:string[]=[]
  for(const text of lines)if(text.length+1<=size){
    out.push(text)
    size-=text.length+1
  }
  return out
}

// Page a large inbox without dropping the tail. Keep every question for a
// source group together whenever the whole set fits in one request.
function batches(wave:Wave){
  const pages:{i:number;tickets:Ticket[]}[]=[]
  for(const [i,items] of wave){
    let page={i,tickets:[] as Ticket[]},size=0
    for(const item of items){
      if(page.tickets.length&&size+item.question.length>9000){
        pages.push(page)
        page={i,tickets:[]}
        size=0
      }
      page.tickets.push(item)
      size+=item.question.length
    }
    pages.push(page)
  }
  return pages
}

// A different citation alone is not proof of a missing fact. Give the reader
// the candidate, the existing wording and the source so it can decide.
function omissions(c:Chapter){
  const known=c.facts.flatMap(locators)
  const keys=new Set(c.facts.map(normalize))
  return c.notes.flatMap(t=>t.facts).filter(s=>!s.startsWith('#')&&!keys.has(normalize(s))).map(text=>{
    const refs=locators(text)
    const missing=refs.filter(a=>!known.some(b=>overlaps(a,b)))
    return {text,missing,files:new Set(refs.map(a=>a.key)).size}
  }).sort((a,b)=>b.missing.length-a.missing.length||b.files-a.files)
}

function context(chapters:Chapter[],i:number,tickets:Ticket[],catalog:string[]){
  const chapter=chapters[i]
  const files=new Set(chapter.dossier.keys)
  const local=chapter.facts.map((s,k)=>s.startsWith('#')?s:(k+1)+'|'+s)
  const known=chapter.facts.flatMap(locators)
  const unseen=chapter.dossier.cues.filter(x=>{
    const a=parseLocation(x.split(' ')[0])!
    return !known.some(b=>overlaps(a,b))
  })
  const possible=new Set([...tickets.map(t=>t.origin),...chapter.dossier.related])
  const focus=tickets.flatMap(t=>locators(t.question))
  const peers:string[][]=[[],[],[]]
  for(const [j,other]of chapters.entries()){
    if(i===j)continue
    for(const s of other.facts){
      if(s.startsWith('#'))continue
      const positions=locators(s)
      if(positions.some(a=>focus.some(b=>overlaps(a,b))))peers[0].push(s)
      else if(positions.some(a=>files.has(a.key)))peers[1].push(s)
      else if(possible.has(j))peers[2].push(s)
    }
  }
  return [
    '# 全局主题，仅供导航',...bounded(catalog,5200),
    '# 其他组现有事实，只用于确认影响和上下游',...bounded(peers.flat(),13500),
    '# 初次发现中的可能遗漏，未经确认不得照抄',...bounded(omissions(chapter).map(x=>x.text),9600),
    '# 未命中定位的线索，需对照原文确认',...bounded(unseen.map(s=>'? '+s),1800),
    '# 待查问题，不是事实',...tickets.map(t=>'? '+t.question),
    '# 本组已写内容（行号仅用于本次修订）',...local
  ]
}

const rules=[
  '查漏现有产品能力。对照各入口、直接调用和实际反馈，先找证据反驳可能的错误归纳，再补全遗漏。区分相似入口、适用主体、作用范围及不同结果。不得把推测、调查过程、测试设计写进正文。',
  '逐一检查原文中被合并掉的选项、具体值、默认、限制、未生效、已有数据与后续变更的差异。核实一项操作给另一项操作留下了什么、由谁在什么条件下使用。若有异常、中断或等待，确认用户能看到什么、能否再进入及结果去向。',
  '对缺少对端的动作，按真实业务标识、调用、路径、字段或文案使用只读工具追查上下游，必要时跨仓。闭合的路径从入口到最终回查写成一行，引用各步。同名、顺序、导航和引用相邻都不能证明业务关联。',
  '只交付可回源的改动。扩充或纠正本组第 n 行用 =n 空格 完整新句，保留仍成立的细节和引文，修改必须能对应原句证据。全新的操作、规则或路径另起一行。每行写明适用范围和直接短引文 F号:行-行。其他组或本组已写过的细节不要换句话再写。已有事实充足则写 OK，不删除、不整稿复述。',
  '若仍有具体的未解决交接且有新位置可查，另起一行写 ? 对端的F号:行号 具体问题。给实际见过的源码位置，可列多个位置。不要反复提交同一疑点，查不到就保留未知。'
].join('\n')

// Line numbers are local to the version the reader saw. Never let an edit
// target a line it just appended, or replace an unrelated supported claim.
function apply(chapter:Chapter,answer:Findings,registered:Set<string>,ledger:LedgerReport){
  const extent=chapter.facts.length
  const changed=new Set<number>(),positions:Position[]=[]
  let added=0
  for(const s of answer.facts){
    if(s.startsWith('#'))continue
    const match=/^=(\d+)\s+(.+)$/.exec(s)
    const text=(match?.[2]??s).replace(/^\+\s*/,'')
    const refs=locators(text)
    if(!refs.length||/^[=?？#]|^-\d/.test(text)){ledger.rejected++;continue}
    const identity=normalize(text)
    if(registered.has(identity)){ledger.repeated++;continue}
    if(match){
      const n=Number(match[1])-1
      const old=n<extent&&chapter.facts[n]
      if(!old||old.startsWith('#')||changed.has(n)||!locators(old).some(a=>refs.some(b=>overlaps(a,b)))){
        ledger.rejected++
        continue
      }
      chapter.facts[n]=text
      changed.add(n)
    }else{
      chapter.facts.push(text)
      added++
    }
    registered.add(identity)
    positions.push(...refs)
  }
  return {added,revised:changed.size,positions}
}

export async function reconcile(chapters:Chapter[],run:Run,targets:number[],visible:(ref:string)=>boolean){
  const examined=new Set<string>(),deferred=new Set<string>()
  const owner=new Map<string,number[]>()
  for(const [i,c]of chapters.entries())for(const key of c.dossier.keys){
    const ids=owner.get(key)??[]
    ids.push(i)
    owner.set(key,ids)
  }
  const ledger:LedgerReport={waves:[],sources:owner.size,investigated:0,unresolved:[],repeated:0,rejected:0}
  let wave:Wave=new Map()
  chapters.forEach((c,i)=>wave.set(i,c.questions.map(question=>({question,origin:i}))))
  const catalog=chapters.map(c=>'# '+c.dossier.keys.join(' ')+' '+headings(c))
  const registered=new Set(chapters.flatMap(c=>c.facts.map(normalize)))
  while(wave.size){
    const first=!ledger.waves.length
    const next:Wave=new Map()
    const pages=batches(wave)
    const receipt={tasks:pages.length,added:0,revised:0,pending:0,omissions:0}
    const schedule=(origin:number,question:string,positions:Position[])=>{
      // Multiple chunks can belong to one file. Dispatch to a chunk that
      // actually contains the requested line, preferring the other endpoint.
      const choices=positions.filter(a=>!examined.has(block(a))&&visible(a.key+':'+a.first))
        .flatMap(a=>(owner.get(a.key)??[]).filter(j=>chapters[j].dossier.contains(a.key,a.first)).map(j=>({a,j})))
      const route=choices.find(x=>x.j!==origin)??choices[0]
      if(!route)return false
      const {a,j}=route
      examined.add(block(a))
      const batch=next.get(j)??[]
      batch.push({origin,question})
      next.set(j,batch)
      return true
    }
    targets.push(...pages.map(p=>Math.max(1,p.tickets.length)))
    for(const {i,tickets} of pages){
      const chapter=chapters[i]
      const previous=context(chapters,i,tickets,catalog)
      const direction=first?'独立核对源码与汇总稿之间的差距，逐项核实各次发现中的遗漏和冲突。':
        '只跟进本次分配的具体问题。问题中的说法可能错误或已经覆盖，尤其要核实单个端点的事实能否跨组串成有据的操作路径。'
      const answer=await run({chapter,previous,instructions:direction+'\n'+rules,
        name:first?'audit':'trace'+ledger.waves.length,target:first?1300:850})
      const update=apply(chapter,answer,registered,ledger)
      receipt.added+=update.added
      receipt.revised+=update.revised
      // No answer, unrelated additions or a duplicate reply do not establish
      // resolution. Keep these leads private for the final review.
      for(const t of tickets)if(!locators(t.question).some(a=>update.positions.some(b=>overlaps(a,b))))deferred.add(t.question)
      for(const question of answer.questions){
        if((!first&&!update.positions.length)||!schedule(i,question,locators(question)))deferred.add(question)
      }
    }
    // Seed a second check independently of the readers' self-reported
    // questions. A finite set of source regions bounds all later waves.
    if(first){
      const written=Map.groupBy(chapters.flatMap(c=>c.facts.flatMap(locators)),a=>a.key)
      for(const [i,c]of chapters.entries())for(const {text,missing} of omissions(c)){
        const fresh=missing.filter(a=>!(written.get(a.key)??[]).some(b=>overlaps(a,b)))
        if(fresh.length&&schedule(i,'复核未被引用的候选细节是否成立或已有等价描述：'+text,fresh))receipt.omissions++
      }
    }
    receipt.pending=[...next.values()].reduce((n,b)=>n+b.length,0)
    ledger.waves.push(receipt)
    wave=next
  }
  ledger.investigated=examined.size
  ledger.unresolved=[...deferred]
  return ledger
}
