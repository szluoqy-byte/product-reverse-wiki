import type {Project} from '../shared/knowledge.ts'
import {packet} from '../src/host.ts'
import type {SuppliedEvidence} from '../src/production/document.ts'
import type {Exploration,Work} from '../src/production/adaptive.ts'
import {nonemptyLines,refsOf} from '../src/production/document.ts'
import {planPositions,scanTargets,otherPositions,type Target} from './source-inventory.ts'
import {literalSecret,secondary,type File,type Page,type Seen} from './review-evidence.ts'

const area=(f:File)=>f.repo+'/'+f.path.slice(0,f.path.lastIndexOf('/')+1)
const location=(f:File)=>f.repo+'/'+f.path
const unique=<T>(values:T[])=>[...new Set(values)]
export const sampleWidth=12
const packetBudget=42000
type Bucket={targets:Target[];goals:string[]}
type Hint={text:string;keys:Set<string>}
export interface Schedule {
  signals:Target[]
  first:Map<string,number>
  supplied:Set<string>
}

// Share a page budget between strong but separated signals in the same file.
// Send physical lines verbatim, never bridge a withheld line or a clipped row.
export function sourceWindow(project:Project,target:Target,limit:number,accept:(p:Page)=>void,alternatives?:Target[]){
  const {file,line}=target
  const {key,path,repo}=file
  const body=project.sources[repo].files.get(path)!
  const starts=[line]
  for(const alt of alternatives??otherPositions(file,body)){
    if(starts.length===3)break
    if(starts.every(n=>Math.abs(n-alt.line)>30))starts.push(alt.line)
  }
  const title='\n'+key+' '+JSON.stringify(location(file))+'\n'
  let left=limit-title.length
  const windows=starts.map(n=>{
    const {lines}=packet(project,repo,path,{start:Math.max(1,n-42),limit:96})
    return lines.sort((a,b)=>Math.abs(a.line-n)-Math.abs(b.line-n))
  })
  const selected=new Map<number,string>()
  for(let i=0;i<96&&left>5;i++)for(const window of windows){
    const row=window[i]
    if(!row||selected.has(row.line)||row.text.length>800||literalSecret.test(row.text))continue
    const size=String(row.line).length+row.text.length+2
    if(size>left)continue
    left-=size
    selected.set(row.line,row.text)
  }
  if(!selected.size)return
  const lines=[...selected].sort((a,b)=>a[0]-b[0])
  return {text:title+lines.map(([n,text])=>n+' '+text+'\n').join(''),
    delivered:()=>accept({key,total:file.lines,lines})}
}

export function packetFor(project:Project,bucket:Bucket,accept:(page:Page)=>void,alternatives?:(t:Target)=>Target[]){
  let room=packetBudget
  const pages:SuppliedEvidence[]=[]
  for(const [i,t]of bucket.targets.entries()){
    const limit=Math.min(10500,Math.floor(room/(bucket.targets.length-i)))
    const window=sourceWindow(project,t,limit,accept,alternatives?.(t))
    if(!window)continue
    room-=window.text.length
    pages.push(window)
  }
  if(!pages.length)return
  return {text:pages.map(p=>p.text).join(''),delivered:()=>pages.forEach(p=>p.delivered())}
}

// Order is deterministic for replay. The plan suggests grouping but cannot
// veto an independent cue. Keep related files together when capacities permit.
export function distribute(targets:Target[],hints:Hint[],size:number){
  const groups:Bucket[]=Array.from({length:size},()=>({targets:[],goals:[]}))
  const affinity=new Map<string,number>()
  for(const [i,hint]of hints.entries())for(const key of hint.keys)if(!affinity.has(key))affinity.set(key,i)
  const byArea=Map.groupBy(targets,t=>area(t.file))
  const areas=[...byArea.values()].sort((a,b)=>b.length-a.length)
  for(const group of areas)for(const t of group){
    const rank=(g:Bucket)=>{
      const a=affinity.get(t.file.key)
      const samePlan=a!==undefined&&g.targets.some(z=>affinity.get(z.file.key)===a)
      const sameArea=g.targets.some(z=>area(z.file)===area(t.file))
      return (sameArea?8:0)+(samePlan?5:0)-g.targets.length
    }
    const best=groups.filter(g=>g.targets.length<sampleWidth).sort((a,b)=>rank(b)-rank(a))[0]
    if(best)best.targets.push(t)
  }
  for(const hint of hints){
    const rank=(g:Bucket)=>g.targets.filter(t=>hint.keys.has(t.file.key)).length*2-g.goals.length
    const best=[...groups].sort((a,b)=>rank(b)-rank(a))[0]
    best.goals.push(hint.text)
  }
  return groups.filter(g=>g.targets.length||g.goals.length)
}

export function exploration(project:Project,files:File[],seen:Seen,accept:(page:Page)=>void,signals=scanTargets(project,files)):Exploration&{schedule:Schedule}{
  const first=new Map<string,number>(),supplied=new Set<string>()
  const signalsByKey=new Map(signals.map(t=>[t.file.key,t]))
  let primary=0,batch=0
  function deliver(page:Page){
    const line=signalsByKey.get(page.key)?.line
    if(line&&page.lines.some(([n])=>n===line))supplied.add(page.key+':'+line)
    accept(page)
  }
  function make(bucket:Bucket,followup=false):Work{
    const keys=bucket.targets.map(t=>t.file.key)
    batch++
    for(const key of keys)if(!first.has(key))first.set(key,batch)
    const areas=unique(bucket.targets.map(t=>area(t.file)))
    const goals=bucket.goals.length?bucket.goals:['从所附源码独立发现能力，查明入口、限制、状态与反馈。'+areas.join('、')]
    return {keys,goals,followup,source:()=>packetFor(project,bucket,deliver)}
  }
  function hint(key:string,first?:number):Target|undefined{
    const file=files[Number(key.slice(1))-1]
    if(!file||file.key!==key||!file.lines||secondary.test(file.path))return
    return signalsByKey.get(key)??{file,line:first&&first<=file.lines?first:1,score:0,kind:'入口'}
  }
  return {
    schedule:{signals,first,supplied},
    start(plan){
      first.clear()
      supplied.clear()
      batch=0
      const rows=nonemptyLines(plan)
      const parsed=planPositions(files,plan)
      const hints=parsed.map(({row,positions})=>({text:rows[row-1].replace(/^\s*[123]\s*[|｜]/,'').slice(0,550),keys:new Set(positions.map(p=>p.key))}))
      // Sublinear first sweep, with a separate investigation for leads that
      // surface while reading. A sparse plan still gets independent tasks.
      const count=Math.max(1,Math.ceil(Math.sqrt(signals.length/3)),Math.ceil(hints.length/2))
      const budget=count*sampleWidth
      const candidates=new Map<string,Target>()
      function add(t?:Target){if(t&&candidates.size<budget&&!candidates.has(t.file.key))candidates.set(t.file.key,t)}
      for(const t of signals.slice(0,Math.floor(budget*.8)))add(t)
      const positions=parsed.map(h=>h.positions)
      // Round-robin nominations prevent a single broad file range from
      // consuming all remaining places.
      const width=positions.reduce((max,p)=>Math.max(max,p.length),0)
      for(let j=0;j<width&&candidates.size<budget;j++){
        for(const list of positions)if(list[j])add(hint(list[j].key,list[j].first))
      }
      for(const t of signals)add(t)
      if(!hints.length)hints.push({text:'自主核实快照里的业务入口及结果，覆盖计划未提及的独立目标。',keys:new Set()})
      const tasks=distribute([...candidates.values()],hints,count).map(g=>make(g))
      primary=tasks.length
      return tasks
    },
    expand(leads,lines){
      const cited=new Set(lines.flatMap(refsOf).map(r=>r.split(':')[0]))
      const missed=signals.filter(t=>!first.has(t.file.key)&&!seen.get(t.file.key)?.has(t.line)&&!cited.has(t.file.key))
      if(!missed.length&&!leads.length&&lines.length)return []
      const count=Math.max(1,Math.min(Math.ceil(primary/5),Math.ceil((leads.length+missed.length)/sampleWidth)))
      const extra=new Map<string,Target>()
      const requests=leads.map(text=>{
        const keys=new Set(text.match(/\bF[1-9]\d*\b/g)??[])
        for(const key of keys){
          const t=hint(key)
          if(t&&!extra.has(key)&&extra.size<count*6)extra.set(key,t)
        }
        return {text,keys}
      })
      for(const t of missed)if(extra.size<count*sampleWidth)extra.set(t.file.key,t)
      if(!requests.length)requests.push({text:'核对未覆盖的业务入口、结果和异常，补全跨功能衔接。',keys:new Set()})
      return distribute([...extra.values()],requests,count).map(g=>make(g,true))
    },
    remaining:()=>signals.filter(t=>!seen.get(t.file.key)?.has(t.line)).length
  }
}
