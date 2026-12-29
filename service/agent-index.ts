import type {noteIndex} from '../src/notes.ts'
import type {Page} from './agent-context.ts'

type File=ReturnType<typeof noteIndex>['files'][number]
type Seen=Map<string,Map<number,string>>
const safe=(s:string)=>s.replace(/[\r\n\t]/g,' ')

// A catalogue is a locator only. Keep every file number stable, including
// across repositories. For large trees sample the whole range, never just
// the first repository. list_files always has the complete original index.
export function directory(files:File[],budget=24000){
  const groups=new Map<string,string[]>()
  let size=0
  for(const file of files){
    const i=file.path.lastIndexOf('/')+1
    const dir=safe(file.repo+'/'+file.path.slice(0,i))
    if(!groups.has(dir)){groups.set(dir,[]);size+=dir.length+2}
    const name=file.key+'='+safe(file.path.slice(i))
    groups.get(dir)!.push(name)
    size+=name.length+1
    if(size>budget)break
  }
  const title='快照共 '+files.length+' 个文件。'
  if(size<=budget)return title+'完整目录按仓库和目录列出文件号与文件名。\n'+
    Array.from(groups,([dir,names])=>dir+' '+names.join(' ')).join('\n')
  // The snapshot lists each repository contiguously. Include short
  // repositories between two large ones even if a sample would miss them.
  const limit=Math.max(1,Math.floor(budget/120))
  const starts=[0]
  for(let i=1;i<files.length&&starts.length<=limit;i++)
    if(files[i].repo!==files[i-1].repo)starts.push(i)
  if(starts.length>limit)starts.length=1
  const width=Math.ceil(files.length/(limit-starts.length+1))
  const rows:string[]=[]
  for(const [pos,start] of starts.entries()){
    const end=starts[pos+1]??files.length
    for(let i=start;i<end;i+=width){
      const f=files[i]
      rows.push(f.key+'–F'+Math.min(end,i+width)+' 从 '+safe(f.repo+'/'+f.path).slice(0,78)+' 开始')
    }
  }
  return title+'以下是目录分段。用 list_files 的 start 从文件号对应数字开始，或用 term 查路径片段。\n'+rows.join('\n')
}

function ranges(lines:Map<number,string>){
  const spans:string[]=[]
  let start=0,last=0
  const flush=()=>spans.push(start===last?String(start):start+'-'+last)
  for(const n of [...lines.keys()].sort((a,b)=>a-b)){
    if(n!==last+1||!start){
      if(start)flush()
      if(spans.length===8)return spans.join(',')+',…'
      start=n
    }
    last=n
  }
  if(last)flush()
  return spans.join(',')
}

// A new conversation needs pointers into the plan, not all previous tool
// transcripts. Only reshow exact lines that were accepted in an earlier turn.
export function readingGuide(files:File[],seen:Seen,plan:string,part?:number){
  const priority=new Map<string,number[]>()
  for(const row of plan.split(/\r?\n/)){
    const assigned=/^\s*([123])\s*[|｜]/.exec(row)
    if(part&&assigned&&Number(assigned[1])!==part)continue
    for(const [,key,first,last] of row.matchAll(/\b(F[1-9]\d*)(?::([1-9]\d*)(?:-([1-9]\d*))?)?\b/g)){
      if(!files[Number(key.slice(1))-1])continue
      if(!priority.has(key))priority.set(key,[])
      const wanted=priority.get(key)!
      if(first&&Number.isSafeInteger(Number(last??first)))
        for(let n=Number(first);n<=Number(last??first)&&wanted.length<12;n++)wanted.push(n)
    }
  }
  const rows:string[]=[],excerpts:string[]=[]
  let indexLeft=5600,sourceLeft=3600
  for(const key of new Set([...priority.keys(),...seen.keys()])){
    const file=files[Number(key.slice(1))-1],known=seen.get(key)
    const row=key+' '+safe(file.repo+'/'+file.path)+' ('+file.lines+'行)'+(known?' 已读 '+ranges(known):'')
    if(row.length+1>indexLeft)break
    rows.push(row)
    indexLeft-=row.length+1
    if(!part||!known||sourceLeft<=0)continue
    let left=900
    for(const n of new Set(priority.get(key))){
      const text=known.get(n)
      if(!text?.trim())continue
      const line=key+':'+n+' '+text
      if(line.length+1>Math.min(sourceLeft,left))continue
      excerpts.push(line)
      left-=line.length+1
      sourceLeft-=line.length+1
    }
  }
  return '快照共 '+files.length+' 个文件。本批相关文件和已读位置（可能省略）。文件名、已读范围与计划本身均不能作为依据。\n'+
    rows.join('\n')+(excerpts.length?'\n此前已读的原文摘录，其他内容按需用文件号核实。\n'+excerpts.join('\n'):'')
}

// A different offset, page length or search term can return the same facts.
// Count newly delivered material, not requests, including an unabridged row
// after a truncated search hit. This set is local to one conversation.
export function noteProgress(page:Page,seen:Set<string>){
  if('error' in page)return
  if('files' in page)for(const f of page.files)seen.add(f.key)
  if('lines' in page)for(const [n] of page.lines)seen.add(page.key+':'+n)
  if('matches' in page)for(const m of page.matches){
    const key=m.key+':'+m.line
    if(!seen.has(key))seen.add(m.text.startsWith('…')||m.text.endsWith('…')?key+'…':key)
  }
}
