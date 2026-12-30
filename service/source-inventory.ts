import type {Project} from '../shared/knowledge.ts'
import {nonemptyLines,refsOf,type SourceReceipt} from '../src/production/document.ts'
import {parseLocation} from '../src/production/reading.ts'
import {planGroup} from '../src/production/discovery.ts'
import {protocol,secondary,literalSecret,type File,type Seen} from './review-evidence.ts'

// Location hints only. Select the densest neighbourhood of co-occurring
// product signals in each file. A match never becomes a product assertion.
const signals=[
  ['接口',protocol],
  ['入口',/<(?:button|form|input|select|option|textarea|dialog|label|a|menuitem)\b|\b(?:onClick|onChange|onSubmit|onPress|onSelect|href|add_argument|addCommand|subcommand|click\.option|IBAction|ActionListener)\b|@(?:click|submit|command)\b/i],
  ['约束',/\b(?:required|disabled|readonly|choices|enum|defaultValue|nullable|pattern|validators?|min(?:imum|_?length)?|max(?:imum|_?length)?|maxItems|minItems|oneOf|ge|le)\b\s*(?:[\s=:(,>]|$)|(?:最多|至少|不超过|上限|不得|必填|最大|最小|默认|at most|at least|must be)\s*\d*/i],
  ['反馈',/\b(?:alert|toast|notify|showError|setError|messageBox|snackbar|notice|setNotice|aria-live|role=.status|validationError|HTTPException|BadRequest|raise_for_status|showMessage)\b|(?:错误|失败|成功|无效|为空|不存在|已删除|未找到|无法|不允许|不能为空|不能|请先|尚未|不支持|已完成)|\b(?:invalid|not found|failed|required field|successfully)\b/i],
  ['交接',/\b(?:redirect|navigate|navigateTo|location\.href|pushState|onSuccess|onComplete|onCreated|subscribe|publish|dispatch|emit|webhook|callback|enqueue|transition|polling|EventSource)\b|\b(?:status|state|phase|stage)\s*(?:[!=]=|=\s*['"])/i]
] as const
type Kind=typeof signals[number][0]
export interface Target {file:File;line:number;kind:Kind;score:number}
export const generated=/(?:^|\/)(?:__pycache__|\.venv|snapshots?|docs?|locales?|licenses?|generated|coverage|benchmarks?)(?:\/|$)|(?:^|\/)(?:test_[^/]*|[^/]*_test)\.[^/]+$|\.(?:lock|md|mdx|patch|map|svg|css|scss|rst)$|\.min\.[^/]+$/i
const count=(n:number)=>{let k=0;for(;n;n&=n-1)k++;return k}
const userText=/[\u3400-\u9fff]{2}|["'][A-Z][\w -]{4,}\s\w+/
const branch=/\b(?:if|case|else|when|except|throw|raise|unless|catch)\b|\?|&&|\|\|/
function strongest(file:File,body:string,alternates?:Target[]){
  const lines=body.split(/\r\n?|\n/)
  const rows:{i:number;mask:number;words:boolean;decision:boolean}[]=[]
  for(const [i,s] of lines.entries()){
    if(!s.trim()||s.length>800||literalSecret.test(s))continue
    let mask=0
    for(const [j,[,pattern]] of signals.entries())if(pattern.test(s))mask|=1<<j
    if(mask)rows.push({i,mask,words:userText.test(s),decision:branch.test(s)})
  }
  let best:Target|undefined
  for(const [n,row] of rows.entries()){
    let mask=row.mask,nearby=0
    for(let j=Math.max(0,n-5);j<=Math.min(rows.length-1,n+5);j++){
      if(Math.abs(rows[j].i-row.i)>5)continue
      mask|=rows[j].mask
      nearby++
    }
    // Prefer a concrete decision with a visible effect to a long string of
    // identical controls. Preserve isolated route and command declarations.
    const score=4*count(mask)+Math.min(nearby,5)+Number(row.decision)*3+Number(row.words)*3+
      (row.mask&1?6:row.mask&4?3:row.mask&8?2:1)
    if(!alternates&&best&&best.score>=score)continue
    const kind=signals.find((_,j)=>!!(row.mask&(1<<j)))![0]
    const target={file,kind,line:row.i+1,score}
    if(!best||score>best.score)best=target
    alternates?.push(target)
  }
  return best
}

// Interleave repositories first, then independent areas within each one.
// No extra weight for an early filename or a large vendor folder.
export function fair<T>(items:T[],key:(item:T)=>string){
  const groups=Array.from(Map.groupBy(items,key).values())
  const result:T[]=[]
  let active=groups
  for(let i=0;active.length;i++){
    for(const g of active)result.push(g[i])
    active=active.filter(g=>g.length>i+1)
  }
  return result
}
function area(f:File){return f.repo+'/'+f.path.slice(0,f.path.lastIndexOf('/')+1)}
export function scanTargets(project:Project,files:File[]){
  const matches:Target[]=[]
  for(const file of files){
    if(secondary.test(file.path)||generated.test(file.path))continue
    const best=strongest(file,project.sources[file.repo].files.get(file.path)!)
    if(best)matches.push(best)
  }
  matches.sort((a,b)=>b.score-a.score)
  const perRepo=Array.from(Map.groupBy(matches,t=>t.file.repo).values())
  // Reserve seats for smaller areas, then fill on strength of evidence.
  const queues=perRepo.flatMap(group=>{
    const heads=fair(group,t=>area(t.file)+t.kind).slice(0,16)
    const selected=new Set(heads)
    return [...heads,...group.filter(t=>!selected.has(t))]
  })
  return fair(queues,t=>t.file.repo)
}

export function discoverTargets(project:Project,files:File[],matches=scanTargets(project,files)){
  return {matched:matches.length,targets:matches.slice(0,108)}
}

export function otherPositions(file:File,body:string){
  const positions:Target[]=[]
  strongest(file,body,positions)
  return positions.sort((a,b)=>b.score-a.score)
}

// An F range is a plan hint, never a line reference or a visibility grant.
// Ignore reversed, out-of-snapshot and cross-repository ranges.
type Position={key:string;first?:number;last?:number}
export function planPositions(files:File[],plan:string){
  const goals=[]
  for(const [index,row] of nonemptyLines(plan).entries()){
    const match=planGroup(row)
    if(!match)continue
    const positions=new Map<string,Position>()
    for(const m of match[2].matchAll(/\bF([1-9]\d*)(?:\s*[-–—~至]\s*F([1-9]\d*)|:([1-9]\d*)(?:-([1-9]\d*))?)?\b/g)){
      const first=Number(m[1]),last=Number(m[2]??m[1])
      if(!files[first-1]||!files[last-1]||first>last||files[first-1].repo!==files[last-1].repo)continue
      if(m[3]){
        const loc=parseLocation(m[0])
        if(loc)positions.set(m[0],loc)
        continue
      }
      const numbers=last-first<96?Array.from({length:last-first+1},(_,i)=>first+i):[first,last]
      for(const n of numbers){
        const key=files[n-1].key
        positions.set(key,{key})
      }
    }
    goals.push({row:index+1,part:Number(match[1]),positions:[...positions.values()]})
  }
  return goals
}

export function plannedFiles(files:File[],plan:string){
  const parts=new Map<string,Set<number>>()
  for(const {part,positions} of planPositions(files,plan))for(const {key} of positions){
    const assigned=parts.get(key)??new Set()
    assigned.add(part)
    parts.set(key,assigned)
  }
  return parts
}

export function allocateTargets(files:File[],targets:Target[],plan:string){
  const direct=plannedFiles(files,plan),local=new Map<string,Set<number>>()
  for(const file of files)for(const part of direct.get(file.key)??[]){
    const id=area(file),set=local.get(id)??new Set()
    set.add(part);local.set(id,set)
  }
  const sizes=[0,0,0]
  return targets.map(t=>{
    const {file}=t
    const choices=direct.get(file.key)??local.get(area(file))??new Set([1,2,3])
    const part=[...choices].sort((a,b)=>sizes[a-1]-sizes[b-1])[0]
    sizes[part-1]++
    return {...t,part,planned:direct.has(file.key)}
  })
}

// Keep untrusted annotations out of both the evidence and the receipts. Match
// only validated ranges, against this exact revision's original line numbers.
export function coverageIndex(seen:Seen,visible:(ref:string)=>boolean,lines:string[],indexed:number[]){
  const citations=new Map<string,{first:number;last:number;row:number}[]>()
  for(const [i,text] of lines.entries()){
    for(const ref of refsOf(text)){
      const loc=parseLocation(ref)
      if(!loc||!visible(ref))continue
      const rows=citations.get(loc.key)??[]
      rows.push({...loc,row:i+1})
      citations.set(loc.key,rows)
    }
  }
  const live=new Set(indexed)
  function receipt({key,first=1,last=Infinity}:Position):SourceReceipt {
    const accepted=seen.get(key)
    const read=first===last?accepted?.has(first):
      last===Infinity?!!accepted?.size:accepted&&[...accepted.keys()].some(n=>n>=first&&n<=last)
    const rows=[...new Set((citations.get(key)??[]).filter(r=>r.first<=last&&first<=r.last).map(r=>r.row))]
    const status=!read?'unread':!rows.length?'uncited':rows.some(n=>live.has(n))?'indexed':'unindexed'
    return {key,status,rows}
  }
  return {
    entries:(targets:ReturnType<typeof allocateTargets>)=>targets.map(({file,line,kind,part,planned})=>{
      const {key,status,rows}=receipt({key:file.key,first:line,last:line})
      return {key,line,kind,part,planned,status,rows}
    }),
    goals:(files:File[],plan:string)=>planPositions(files,plan).map(({row,part,positions})=>({
      row,part,positions:positions.map(p=>({...p,...receipt(p)}))
    }))
  }
}
