import type {Project} from '../shared/knowledge.ts'
import {digest} from '../src/source.ts'
import {nonemptyLines,refsOf} from '../src/production/document.ts'
import {parseLocation} from '../src/production/reading.ts'
import type {Exploration,Work} from '../src/production/adaptive.ts'
import {fair,generated,otherPositions,planPositions,scanTargets,type Target} from './source-inventory.ts'
import {literalSecret,secondary,type File,type Page,type Seen} from './review-evidence.ts'
import {distribute,packetFor,sampleWidth,type Schedule} from './exploration.ts'

const usable=(file:File)=>file.lines>0&&!secondary.test(file.path)&&!generated.test(file.path)
const area=(file:File)=>file.repo+'/'+file.path.slice(0,file.path.lastIndexOf('/')+1)
const bodyOf=(project:Project,file:File)=>project.sources[file.repo].files.get(file.path)!
type Bucket=Parameters<typeof packetFor>[1]
type Trail={text:string;origin:Target;term:string}

// The planner is a source of hints, never an allowlist. Keep a shared core,
// rotate the periphery within independent areas and let specific nominations
// reach files with no recognised syntax. No run id, clock or external state.
function sweep(files:File[],signals:Target[],plan:string,seed:string){
  const rows=nonemptyLines(plan),parsed=planPositions(files,plan)
  const hints=parsed.map(({row,positions})=>({
    text:rows[row-1].replace(/^\s*[123]\s*[|｜]/,'').slice(0,550),
    keys:new Set(positions.map(p=>p.key))
  }))
  const count=Math.max(1,Math.ceil(Math.sqrt(signals.length*.75)),Math.ceil(hints.length/2))
  const capacity=count*sampleWidth
  const picks=new Map<string,Target>()
  const byKey=new Map(signals.map(t=>[t.file.key,t]))
  function add(t:Target){
    if(picks.size<capacity&&!picks.has(t.file.key))picks.set(t.file.key,t)
  }
  for(const t of signals.slice(0,Math.floor(capacity/2)))add(t)
  // Interleave goals so a wide file range cannot reserve all the nominations.
  const nominated=parsed.map(({positions})=>positions.map(({key,first}):Target|undefined=>{
    const file=files[Number(key.slice(1))-1]
    if(!usable(file))return
    const match=byKey.get(key)
    return first&&first<=file.lines?{file,line:first,kind:match?.kind??'入口',score:match?.score??0}:
      match??{file,line:1,kind:'入口',score:0}
  }))
  const width=nominated.reduce((n,g)=>Math.max(n,g.length),0)
  for(let i=0;i<width&&picks.size<capacity*2/3;i++)for(const group of nominated){
    const t=group[i]
    if(t)add(t)
  }
  const others=signals.filter(t=>!picks.has(t.file.key))
  const rank=rankFor(seed)
  const ranked=others.map(t=>({t,value:t.score+rank(t)*18})).sort((a,b)=>b.value-a.value).map(r=>r.t)
  const diverse=fair(ranked,t=>area(t.file)+'/'+t.kind)
  const remaining=fair(diverse,t=>t.file.repo)
  for(const t of remaining)add(t)
  if(!hints.length)hints.push({text:'自主发现真实业务入口、状态和可观察结果。',keys:new Set()})
  return {buckets:distribute([...picks.values()],hints,count),remaining:remaining.filter(t=>!picks.has(t.file.key))}
}

function rankFor(seed:string){
  return (t:Target)=>parseInt(digest([seed,t.file.key,t.line]).slice(0,8),16)/2**32
}

// Resolve only literal terms present at an already delivered source anchor.
// An answer can open another window, never certify the proposed relationship.
function trails(leads:string[],files:File[],seen:Seen){
  const requests:Trail[]=[],used=new Set<string>()
  for(const text of leads){
    const loc=parseLocation(refsOf(text)[0]??'')
    const term=/`([^`\n]{3,90})`/.exec(text)?.[1].trim()
    if(!loc||!term||used.has(term)||literalSecret.test(term))continue
    const file=files[Number(loc.key.slice(1))-1]
    const line=seen.get(loc.key)?.get(loc.first)
    if(!file||!usable(file)||!line?.includes(term)||literalSecret.test(line))continue
    used.add(term)
    requests.push({text,term,origin:{file,line:loc.first,score:0,kind:'交接'}})
  }
  return requests
}

function links(project:Project,files:File[],seen:Seen,requests:Trail[]){
  const hits=new Map<Trail,Target[]>()
  if(!requests.length)return hits
  for(const file of files){
    if(!usable(file))continue
    const body=bodyOf(project,file)
    const relevant=requests.filter(r=>r.origin.file.key!==file.key&&(hits.get(r)?.length??0)<24&&body.includes(r.term))
    if(!relevant.length)continue
    const rows=body.split(/\r\n?|\n/)
    for(const request of relevant){
      const found=hits.get(request)??[]
      let best:Target|undefined
      for(const [i,row] of rows.entries()){
        if(row.length>800||!row.includes(request.term)||literalSecret.test(row)||seen.get(file.key)?.has(i+1))continue
        const score=Number(!/^\s*(?:import|from|use|include)\b/.test(row))*4+
          Number(file.repo!==request.origin.file.repo)*2+Number(row.includes('('))
        if(!best||score>best.score)best={file,line:i+1,score,kind:'交接'}
      }
      if(best)hits.set(request,[...found,best])
    }
  }
  return hits
}

export function breadthExploration(project:Project,files:File[],seen:Seen,accept:(page:Page)=>void):Exploration&{schedule:Schedule}{
  const signals=scanTargets(project,files),first=new Map<string,number>(),supplied=new Set<string>()
  const anchors=new Map(signals.map(t=>[t.file.key,t.line]))
  let batch=0,primary=0,remaining:Target[]=[],seed=''
  function deliver(page:Page){
    const anchor=anchors.get(page.key)
    if(anchor&&page.lines.some(([n])=>n===anchor))supplied.add(page.key+':'+anchor)
    accept(page)
  }
  function alternatives(t:Target){
    const rank=rankFor(seed)
    // Keep the main anchor. Prefer different types of decisions further away
    // in the file, excluding locations already supplied in previous batches.
    return otherPositions(t.file,bodyOf(project,t.file))
      .filter(z=>!seen.get(z.file.key)?.has(z.line)&&Math.abs(z.line-t.line)>30)
      .map(z=>({z,value:z.score+Number(t.kind!==z.kind)*5+rank(z)*12}))
      .sort((a,b)=>b.value-a.value).map(r=>r.z)
  }
  function make(bucket:Bucket,followup=false):Work{
    const keys=bucket.targets.map(t=>t.file.key)
    batch++
    for(const key of keys)if(!first.has(key))first.set(key,batch)
    const goals=bucket.goals.length?bucket.goals:['核实各文件尚未覆盖的业务能力、入口、行为、上下游及异常结果。']
    return {keys,goals,followup,source:()=>packetFor(project,bucket,deliver,alternatives)}
  }
  return {
    packetFollowups:true,schedule:{signals,first,supplied},
    start(plan){
      first.clear()
      supplied.clear()
      batch=0
      seed=digest(plan)
      const result=sweep(files,signals,plan,seed)
      remaining=result.remaining
      primary=result.buckets.length
      return result.buckets.map(b=>make(b))
    },
    expand(leads){
      const count=Math.ceil(primary/5)
      const buckets:Bucket[]=Array.from({length:count},()=>({goals:[],targets:[]}))
      const hits=links(project,files,seen,trails(leads,files,seen))
      const used=new Set<string>()
      let index=0
      // Put both ends in the same request. Reserve at least half the places
      // for new capabilities even when every task asked for more context.
      for(const [request,candidates] of [...hits].sort((a,b)=>a[1].length-b[1].length)){
        if(index>=count*Math.floor(sampleWidth/4))break
        const key=request.origin.file.key
        if(used.has(key))continue
        const best=candidates.sort((a,b)=>b.score-a.score).find(t=>!used.has(t.file.key))
        if(!best)continue
        const bucket=buckets[index++%count]
        bucket.targets.push(request.origin,best)
        bucket.goals.push(request.text)
        used.add(key)
        used.add(best.file.key)
      }
      for(const t of remaining){
        if(used.has(t.file.key)||seen.get(t.file.key)?.has(t.line))continue
        const next=buckets.reduce((a,b)=>a.targets.length<=b.targets.length?a:b)
        if(next.targets.length===sampleWidth)break
        next.targets.push(t)
      }
      return buckets.filter(b=>b.targets.length).map(b=>make(b,true))
    },
    remaining:()=>signals.filter(t=>!seen.get(t.file.key)?.has(t.line)).length
  }
}
