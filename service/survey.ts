import type {Project} from '../shared/knowledge.ts'
import {nonemptyLines} from '../src/production/document.ts'
import {parseLocation} from '../src/production/reading.ts'
import type {Dossier,Inquiry,Mode} from '../src/production/inquiry.ts'
import {generated,otherPositions,planPositions,scanTargets} from './source-inventory.ts'
import {literalSecret,secondary,type File,type Page} from './review-evidence.ts'
import type {Schedule} from './exploration.ts'
import {sourceWitness} from './source-witness.ts'

// Capacity limits the size of a single context, never the number of files.
// Files without any recognised framework syntax are deliberately included.
const room=74000
const width=20
type Leaf={file:File;rows:Page['lines'];text:string;anchors:string[];tokens:Set<string>}
type Packet={leaves:Leaf[];used:number}
const folder=(file:File)=>file.repo+'/'+file.path.slice(0,file.path.lastIndexOf('/')+1)
const label=(file:File)=>file.key+' '+JSON.stringify(file.repo+'/'+file.path)
export const inScope=(file:File)=>file.lines>0&&!secondary.test(file.path)&&!generated.test(file.path)
export const printable=(line:string)=>line.length<=1200&&!literalSecret.test(line)

function parts(project:Project,file:File,blocked:Set<string>){
  const body=project.sources[file.repo].files.get(file.path)!
  const positions=otherPositions(file,body)
  const lines=body.split(/\r\n?|\n/)
  const leaves:Leaf[]=[]
  let i=0
  while(i<file.lines){
    const rows:Page['lines']=[]
    let text='\n'+label(file)+'\n'
    const begin=i
    while(i<file.lines){
      const line=lines[i]
      if(printable(line)){
        const value=(i+1)+' '+line+'\n'
        if(text.length+value.length>room&&rows.length)break
        rows.push([i+1,line])
        text+=value
      }else blocked.add(file.key+':'+(i+1))
      i++
    }
    if(rows.length){
      const anchors:string[]=[]
      const used=new Set<string>()
      for(const t of positions){
        if(t.line<=begin||t.line>i||used.has(t.kind))continue
        used.add(t.kind)
        anchors.push(t.kind+' '+t.line)
      }
      // Rare shared identifiers and route components help keep producers
      // and consumers together. They do not imply a business relationship.
      const tokens=new Set((file.path+'\n'+text).match(/[A-Za-z_][A-Za-z_0-9-]{5,79}/g)??[])
      leaves.push({file,rows,text,anchors,tokens})
    }
    if(i<file.lines&&i-begin>48)i-=16
  }
  return leaves
}

// Sparse inverted lists keep common words out of the neighbourhood graph.
// Use local file order only as a deterministic tiebreaker.
function cluster(leaves:Leaf[]){
  const postings=new Map<string,Leaf[]>()
  for(const part of leaves)for(const token of part.tokens){
    if(!postings.has(token))postings.set(token,[])
    const bucket=postings.get(token)!
    if(bucket.length<=10)bucket.push(part)
  }
  const fields=new Map<Leaf,Map<Leaf,number>>()
  for(const leaf of leaves){
    const row=new Map<Leaf,number>()
    for(const word of leaf.tokens){
      const items=postings.get(word)!
      if(items.length>10)continue
      for(const other of items)if(other!==leaf)row.set(other,(row.get(other)??0)+1/items.length)
    }
    fields.set(leaf,row)
  }
  const packets:Packet[]=[],assigned=new Map<Leaf,Packet>()
  const sorted=leaves.slice().sort((a,b)=>b.text.length-a.text.length)
  const free=new Set(sorted)
  const folders=Map.groupBy(sorted,l=>folder(l.file))
  for(const first of sorted){
    if(!free.has(first))continue
    const packet:Packet={leaves:[],used:0}
    packets.push(packet)
    const scores=new Map<Leaf,number>()
    function add(part:Leaf){
      packet.leaves.push(part)
      packet.used+=part.text.length
      assigned.set(part,packet)
      free.delete(part)
      scores.delete(part)
      for(const [other,n]of fields.get(part)!)if(free.has(other))scores.set(other,(scores.get(other)??0)+n)
    }
    add(first)
    for(const part of folders.get(folder(first.file))!)if(free.has(part))scores.set(part,(scores.get(part)??0)+2)
    while(packet.leaves.length<width&&packet.used<room){
      const fits=(part:Leaf)=>packet.used+part.text.length<=room
      let next:Leaf|undefined,high=-1
      for(const [part,score] of scores)if(fits(part)&&score>high){high=score;next=part}
      if(!next)for(const part of free)if(fits(part)){next=part;break}
      if(!next)break
      add(next)
    }
  }
  return packets.map((packet,i)=>{
    const neighbors=new Map<Packet,number>(),routes=new Map<string,number>()
    for(const leaf of packet.leaves)for(const [other,s] of fields.get(leaf)!){
      const target=assigned.get(other)!
      if(target===packet)continue
      neighbors.set(target,(neighbors.get(target)??0)+s)
      routes.set(label(other.file),(routes.get(label(other.file))??0)+s)
    }
    const related=[...neighbors].sort((a,b)=>b[1]-a[1]).slice(0,4).map(([p])=>packets.indexOf(p))
    const hints=[...routes].sort((a,b)=>b[1]-a[1]).slice(0,18).map(x=>x[0])
    return {i,packet,related,hints}
  })
}

export function survey(project:Project,files:File[],accept:(p:Page)=>void,mode:Mode):Inquiry&{schedule:Schedule}{
  const signals=scanTargets(project,files)
  const first=new Map<string,number>(),supplied=new Set<string>()
  const anchors=new Map(signals.map(t=>[t.file.key,t.line]))
  const eligible=files.filter(inScope)
  const observed=new Map<string,Set<number>>()
  const scope=new Set(eligible.map(f=>f.key))
  // Tool results can contain truncated lines. Decide eligibility using the
  // original physical line, before a truncation can hide a sensitive value.
  const blocked=new Set<string>()
  let active=false
  function observe(key:string,n:number){
    if(!observed.has(key))observed.set(key,new Set())
    observed.get(key)!.add(n)
  }
  return {
    mode,schedule:{signals,first,supplied},packetFollowups:false,
    ...((mode==='grounded'||mode==='focused'||mode==='verified'||mode==='completion'||mode==='outcomes'||mode==='bridge')&&{sources:sourceWitness(project,eligible,accept,printable)}),
    get active(){return active},
    permitted:(key,n)=>scope.has(key)&&(n===undefined||!blocked.has(key+':'+n)),
    observe,
    begin:()=>observed.clear(),
    presented(ref){
      const loc=parseLocation(ref)
      if(!loc)return false
      const rows=observed.get(loc.key)
      if(!rows||loc.last-loc.first>=rows.size)return false
      for(let n=loc.first;n<=loc.last;n++)if(!rows.has(n))return false
      return true
    },
    start(plan){
      active=true
      const rows=nonemptyLines(plan)
      const goals=planPositions(files,plan)
      const packets=cluster(eligible.flatMap(f=>parts(project,f,blocked)))
      if(!packets.length)throw Error('当前快照没有可供调查的生产源码，请检查分析范围')
      return packets.map(({i,packet,related,hints}):Dossier=>{
        const keys=[...new Set(packet.leaves.map(l=>l.file.key))]
        for(const key of keys)if(!first.has(key))first.set(key,i+1)
        const targets=goals.filter(g=>g.positions.some(p=>keys.includes(p.key))).map(g=>rows[g.row-1].slice(0,460)).slice(0,8)
        const context=[
          '调查范围由下列原文确定。清单、文件名及定位建议都不能作为证据。',
          ...packet.leaves.map(t=>label(t.file)+' '+t.anchors.join(' ')),
          ...targets.length?['初步目标，仅供定位',...targets]:[],
          ...hints.length?['可能相关的其他生产文件，可按需使用只读工具核实',...hints]:[]
        ].join('\n')
        const source={
          text:packet.leaves.map(t=>t.text).join(''),
          delivered(){
            for(const {file,rows}of packet.leaves){
              const key=file.key
              for(const [n] of rows){
                observe(key,n)
                if(anchors.get(key)===n)supplied.add(key+':'+n)
              }
              accept({key,total:file.lines,lines:rows})
            }
          }
        }
        const cues=packet.leaves.flatMap(leaf=>leaf.anchors.map(v=>leaf.file.key+':'+v.split(' ')[1]+' '+v.split(' ')[0]))
        const contains=(key:string,n:number)=>packet.leaves.some(l=>l.file.key===key&&
          l.rows[0][0]<=n&&l.rows.at(-1)![0]>=n&&l.rows.some(([line])=>line===n))
        return {keys,contains,context,related,cues,source,...(mode==='completion'||mode==='outcomes')&&{
          sections:()=>packet.leaves.map(({file,rows})=>rows.map(([n,text])=>({key:file.key,n,text})))
        }}
      })
    }
  }
}
