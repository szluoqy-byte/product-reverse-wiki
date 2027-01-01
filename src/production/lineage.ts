import type {Project} from '../../shared/knowledge.ts'
import {digest} from '../source.ts'
import type {DocumentRevision,Generate,Generation} from './document.ts'
import type {Proposal} from './mapping.ts'
import {businessText,linkAnnotations} from './linker.ts'
import {rebind} from './rebind.ts'
import type {Addresses} from './addresses.ts'

type Output=ReturnType<typeof linkAnnotations>

// A source address is not a declaration identity. Recompile only the last
// live generation before making any address available to a new declaration.
// In particular, neither @n nor a free name may wake up an old dependent.
export function closeGeneration(project:Project,revision:DocumentRevision,rows:Proposal[],prior:Output){
  const attached=new Map(prior.accepted.filter(r=>r.ids.length).map(r=>[r.n,r]))
  const detached=new Set(prior.adjustments.filter(v=>v.kind==='rule_without_link').map(v=>v.n))
  const retired:{n:number;origins:number[];reason:string}[]=[]
  const issues=new Map(prior.issues.map(v=>[v.n,v.reason]))
  let active=rows.flatMap((row,i)=>{
    const n=i+1,receipt=attached.get(n)
    if(!receipt){
      retired.push({n,origins:row.origins,reason:issues.get(n)??'未挂接声明'})
      return []
    }
    if(detached.has(n)){
      const cells=row.cells.slice()
      cells[1]='-'
      if(prior.verbatim.includes(n))cells.splice(5,cells.length-5,'^')
      row={...row,cells}
    }
    return [{row,receipt}]
  })
  // Removing a failed declaration can also resolve an ambiguity, change a
  // shared quote or remove a variant. Do not silently transfer its approval.
  for(;;){
    const current=active.map(x=>x.row)
    const output=linkAnnotations(project,revision.lines,current)
    const byIndex=new Map(output.accepted.map(r=>[r.n,r]))
    const stable=active.filter(({row,receipt},i)=>{
      const next=byIndex.get(i+1)
      if(next&&digest({...next,n:receipt.n})===digest(receipt))return true
      retired.push({n:receipt.n,origins:row.origins,reason:'撤销声明后解析结果变化'})
      return false
    })
    if(stable.length===active.length){
      const frozen=active.flatMap(({receipt,row})=>detached.has(receipt.n)?[{origin:row.origins[0],prior:receipt.n}]:[])
      return {current,output,retired,frozen}
    }
    active=stable
  }
}

// A unique name can become ambiguous when the new generation adds a
// homonym. Convert it to a typed address only if the complete rendered
// receipts (including IDs, references and payloads) stay byte-identical.
function pinNames(project:Project,revision:DocumentRevision,live:ReturnType<typeof closeGeneration>){
  const names=new Map<string,Set<string>>()
  const declare=(kind:string,label:string,address:string)=>{
    for(const key of [kind+label,kind+address]){
      if(!names.has(key))names.set(key,new Set())
      names.get(key)!.add(key===kind+label?address:label)
    }
  }
  for(const {cells:[kind,a,b],origins} of live.current){
    const addr='@'+origins[0]
    if(kind==='O')declare('O',a,addr)
    if(kind==='A'||kind==='K')declare('K',b,addr)
    if(kind==='A'||kind==='B')declare('A',b,addr)
  }
  const pinned:number[]=[]
  const current=live.current.map((row,i)=>{
    const cells=row.cells.slice(),kind=cells[0]
    const pin=(idx:number,type:string)=>{
      const name=cells[idx],refs=names.get(type+name)
      if(name==='-'||name.startsWith('@')||refs?.size!==1)return
      const [address]=refs
      if(names.get(type+address)?.size===1)cells[idx]=address
    }
    if(kind==='B')pin(1,'K')
    if(kind==='A'||kind==='B')pin(4,'O')
    if(kind==='E')pin(3,'O')
    if(['E','L','R','D','F','I'].includes(kind))pin(1,'A')
    if(kind==='L')pin(2,'A')
    if(kind==='J')for(let j=3;j<cells.length-1;j+=2)pin(j,'A')
    if(cells.every((v,j)=>v===row.cells[j]))return row
    pinned.push(i+1)
    return {...row,cells}
  })
  if(pinned.length){
    const output=linkAnnotations(project,revision.lines,current)
    if(digest(output.accepted)===digest(live.output.accepted))return {current,output,pinned}
  }
  return {current:live.current,output:live.output,pinned:[]}
}

// Exact text under an unrelated action can still pass a broad validation.
// No shared word fragment is only a reason to review a binding. It must
// never turn a translation or a synonym into an automatic rejection.
function isolatedActions(revision:DocumentRevision,rows:Proposal[],output:Output){
  const result=new Map<number,string>()
  const counts=Map.groupBy(rows.flatMap(v=>v.origins),x=>x)
  const tokens=(s:string)=>s.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu)??[]
  for(const {n,type} of output.accepted){
    if(!['A','B'].includes(type)||!output.verbatim.includes(n))continue
    const {cells,origins}=rows[n-1],origin=origins[0]
    if(origins.length!==1||counts.get(origin)?.length!==1)continue
    const body=businessText(revision.lines[origin-1])
    const source=tokens(body).join(' ')
    const owner=[cells[2],output.converted[n-1].line.split('|')[4],cells[5]]
    const words=owner.flatMap(tokens)
    if(!words.length||words.some(w=>w.length===1||/^[a-z0-9]+$/.test(w)?source.split(' ').includes(w):
      Array.from(w).some((_,i)=>i>0&&source.includes(w.slice(i-1,i+1)))))continue
    result.set(origin,owner.join(' · '))
  }
  return result
}

export async function rebindLive(project:Project,revision:DocumentRevision,eligible:number[],proposals:Proposal[],
  initial:Output,generate:Generate,keys?:Addresses,expected?:Set<number>){
  const aligned=await rebind(project,revision,[],proposals,initial,generate)
  const live=closeGeneration(project,revision,aligned.current,aligned.output)
  const pinned=pinNames(project,revision,live)
  const excluded=new Set(initial.issues.filter(r=>r.reason.includes('系统知识边界')).flatMap(r=>proposals[r.n-1].origins))
  const allowed=eligible.filter(n=>!excluded.has(n))
  const bound=await rebind(project,revision,allowed,pinned.current,pinned.output,generate,{keys,expected})
  const uncertain=isolatedActions(revision,pinned.current,pinned.output)
  // One limited recovery for compound sentences that could not be encoded
  // and for isolated actions. Never offer new evidence or let a retry change
  // an already approved dependent. A failed replacement rolls back.
  const missing=keys?[]:bound.attempts.filter(a=>a.status==='unchanged'&&
    /[，,；;。!?！？]\s*\S/u.test(revision.lines[a.origin-1])).map(a=>a.origin)
  const retry=[...new Set([...missing,...uncertain.keys()])].filter(n=>allowed.includes(n))
  const recovery:typeof bound.attempts=[]
  if(retry.length){
    const candidates=bound.current.filter(r=>!uncertain.has(r.origins[0]))
    const prior=linkAnnotations(project,revision.lines,candidates)
    const stable=(out:Output,skip:Set<number>)=>out.accepted.filter(r=>!skip.has(out.converted[r.n-1].origins[0]))
      .map(({n,...v})=>[out.converted[n-1].origins,v])
    const replacing=new Set(uncertain.keys())
    const safe=digest(stable(bound.output,replacing))===digest(stable(prior,replacing))
    const targets=safe?retry:missing
    const decorate=(job:Generation)=>{
      const labels=[...uncertain].filter(([n])=>targets.includes(n)).map(([n,label])=>[keys?keys.key(n):n,label])
        .filter(([key])=>job.prompt.includes('\n'+key+'|'))
      const note='原句中的限制、无实际作用的入口、数据组成与依赖也可以是产品事实。明确约束用 R，对象属性用 O。不要为凑齐动作虚构角色或条件。'
        +'附有旧位置的行，仅在原句和旧位置确属不同业务时给出新位置。同义或无法判断必须 SKIP。旧位置仅作识别，不能作为证据。'
      return {...job,name:'recover-'+job.name,prompt:note+'\n旧位置 '+JSON.stringify(labels)+'\n'+job.prompt}
    }
    const recover:Generate=job=>generate(decorate(job))
    const batch=generate.batch
    if(generate.fork&&batch)recover.batch=jobs=>batch(jobs.map(decorate))
    const revised=await rebind(project,revision,targets,safe?candidates:bound.current,safe?prior:bound.output,recover,{keys,expected})
    recovery.push(...revised.attempts)
    const changed=new Set(recovery.filter(a=>a.status==='indexed').map(a=>a.origin))
    const restore=safe?bound.current.filter(r=>uncertain.has(r.origins[0])&&!changed.has(r.origins[0])):[]
    const current=[...revised.current,...restore]
    const output=linkAnnotations(project,revision.lines,current)
    const signatures=(out:Output)=>new Set(stable(out,changed).map(v=>digest(v)))
    const kept=signatures(output)
    if(output.accepted.length===current.length&&[...signatures(bound.output)].every(v=>kept.has(v))){
      bound.current=current
      bound.output=output
    }else for(const a of recovery)if(a.status==='indexed'){a.status='rejected';a.reason='无法保留原有绑定'}
  }
  // A short paraphrase can silently drop a limit or a branch. For a
  // single-owner compound statement use its cited text once, in the native
  // result field. All changes must go through the repaired ownership pass.
  const counts=Map.groupBy(bound.current.flatMap(v=>v.origins),n=>n)
  const expanded:number[]=[]
  const full=bound.current.map((row,i)=>{
    const {origins,cells}=row
    if(origins.length!==1||counts.get(origins[0])?.length!==1||
      !['A','B','R'].includes(cells[0])||bound.output.verbatim.includes(i+1))return row
    const body=businessText(revision.lines[origins[0]-1])
    if(body.length<=cells.at(-1)!.length||!/[，,；;。!?！？]\s*\S/u.test(body))return row
    expanded.push(i+1)
    return {...row,cells:[...cells.slice(0,-1),'^']}
  })
  if(expanded.length){
    const next=linkAnnotations(project,revision.lines,full)
    const shape=(out:Output)=>out.accepted.map(r=>[r.n,r.type,r.refs,r.ids.length,expanded.includes(r.n)?null:r])
    if(digest(shape(next))===digest(shape(bound.output))){
      bound.current=full
      bound.output=next
    }else expanded.length=0
  }
  const lineage={expanded,retired:live.retired,frozen:live.frozen,pinned:pinned.pinned,recovery}
  return {...bound,alignment:aligned.alignment,lineage,diagnostics:aligned.output}
}
