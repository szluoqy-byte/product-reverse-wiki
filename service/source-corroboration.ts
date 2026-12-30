import type {Project} from '../shared/knowledge.ts'
import {noteIndex} from '../src/notes.ts'
import {refsOf,type Generate,type Reading} from '../src/production/document.ts'
import {parseLocation} from '../src/production/reading.ts'
import {corroborate,type EvidencePacket,type Passage} from '../src/production/corroboration.ts'
import type {Inquiry} from '../src/production/inquiry.ts'
import {inScope,printable} from './survey.ts'
import {citation} from '../src/draft.ts'

type CodeLine={key:string;n:number;text:string}
const budget=56000
const ident=(a:CodeLine)=>a.key+':'+a.n

// Search the whole production snapshot for rare literals from the assertion,
// particularly those missing from its current citations. Hits are clues only.
function terms(text:string){
  const terms=new Set<string>()
  for(const m of text.matchAll(/[a-zA-Z_$][a-zA-Z_0-9$.-]{3,70}|[\p{Script=Han}]{3,}/gu)){
    const word=m[0].toLowerCase()
    if(!/^\p{Script=Han}/u.test(word))terms.add(word)
    else for(let i=0;i<=word.length-3;i++)terms.add(word.slice(i,i+3))
  }
  return terms
}

export function* supportPackets(project:Project,lines:readonly string[],tools?:Inquiry):Iterable<EvidencePacket>{
  const files=noteIndex(project).files.filter(inScope),index=new Map(files.map(f=>[f.key,f]))
  const sources=new Map<string,(CodeLine|undefined)[]>()
  const search=new Map<string,CodeLine[]>()
  const statements:{n:number;title:string;refs:Passage[];terms:Set<string>}[]=[]
  let title=''
  for(const [i,s]of lines.entries()){
    if(s.startsWith('#')){title=s.slice(0,110);continue}
    const refs=refsOf(s).map(parseLocation).filter((r):r is Passage=>!!r&&index.has(r.key))
    if(!refs.length)continue
    const keys=terms(s.replace(/\bF\d+:\d+(?:-\d+)?\b/g,''))
    for(const k of keys)if(!search.has(k))search.set(k,[])
    statements.push({n:i+1,title,refs,terms:keys})
  }
  for(const {key,repo,path}of files){
    const rows=project.sources[repo].files.get(path)!.split(/\r\n?|\n/).map((text,i)=>{
      if(!printable(text))return
      const loc={key,n:i+1,text}
      for(const t of terms(text)){
        const bucket=search.get(t)
        if(bucket&&bucket.length<=32)bucket.push(loc)
      }
      return loc
    })
    sources.set(key,rows)
  }
  function packet(items:typeof statements,proof:Map<string,CodeLine>){
    const delivered=new Map(proof)
    let free=budget-[...proof.values()].reduce((n,x)=>n+x.text.length+12,0)
    function add(row?:CodeLine){
      if(!row||delivered.has(ident(row))||row.text.length+12>free)return
      delivered.set(ident(row),row)
      free-=row.text.length+12
    }
    const ranked=items.map(item=>{
      const rank=new Map<CodeLine,number>()
      const own=new Set(item.refs.map(r=>r.key))
      for(const t of item.terms){
        const bucket=search.get(t)!
        if(bucket.length>32||bucket.some(row=>proof.has(ident(row))))continue
        for(const row of bucket)rank.set(row,(rank.get(row)??0)+(own.has(row.key)?2:1)/Math.sqrt(bucket.length))
      }
      return [...rank].sort((a,b)=>b[1]-a[1]).slice(0,3).map(r=>r[0])
    })
    // Surround the original citations first. Interleave positions so that a
    // long first statement cannot consume all neighbouring lines.
    for(let delta=1;delta<=18&&free>12;delta++){
      for(const item of items)for(const ref of item.refs){
        const rows=sources.get(ref.key)!
        add(rows[ref.first-1-delta])
        add(rows[ref.last-1+delta])
      }
      if(delta<=5)for(const rows of ranked)for(const r of rows){
        const data=sources.get(r.key)!
        add(r);add(data[r.n-1-delta]);add(data[r.n-1+delta])
      }
    }
    const source:string[]=[]
    for(const [key,group]of Map.groupBy(delivered.values(),r=>r.key)){
      const file=index.get(key)!
      source.push(key+' '+JSON.stringify(file.repo+'/'+file.path))
      for(const r of group.sort((a,b)=>a.n-b.n))source.push(r.n+' '+r.text)
    }
    return {rows:items.map(i=>i.n),prompt:['说明原稿，标题只供消歧',...items.map(i=>i.n+'|'+i.title+'|'+lines[i.n-1]),
      '可核对原文，省略位置不能连引',...source].join('\n'),
      begin:()=>tools?.begin(),
      witnessed(p:Passage){
        const f=index.get(p.key)
        if(!f||p.last>f.lines)return false
        for(let n=p.first;n<=p.last;n++){
          const ref=p.key+':'+n
          if(!delivered.has(ref)&&!tools?.presented(ref))return false
        }
        try{citation(project,f.repo,f.path,p.first,p.last);return true}catch{return false}
      }}
  }
  let batch:typeof statements=[],direct=new Map<string,CodeLine>(),size=0
  for(const item of statements){
    const required=new Map<string,CodeLine>()
    for(const ref of item.refs){
      const rows=sources.get(ref.key)!
      for(let n=ref.first;n<=Math.min(rows.length,ref.last);n++){
        const row=rows[n-1]
        if(row)required.set(ident(row),row)
      }
    }
    const cost=[...required.values()].reduce((n,r)=>n+r.text.length+12,0)
    if(batch.length&&(batch.length>=18||size+cost>budget*0.55)){
      yield packet(batch,direct)
      batch=[];direct=new Map();size=0
    }
    if(cost>budget)continue
    batch.push(item)
    for(const [id,row]of required)if(!direct.has(id)){
      direct.set(id,row);size+=row.text.length+12
    }
  }
  if(batch.length)yield packet(batch,direct)
}

export async function corroborateDraft(project:Project,lines:readonly string[],reading:Reading,generate:Generate){
  if(reading.snapshot!==project.snapshot.snapshot_id)throw Error('核对依据的源码快照不一致')
  const work=reading.exploration
  const tools=work&&'mode'in work?work:undefined
  if(tools&&!tools.active)tools.start('')
  return corroborate(lines,supportPackets(project,lines,tools),generate,!!tools)
}
