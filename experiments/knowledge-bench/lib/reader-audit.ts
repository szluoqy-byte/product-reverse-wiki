// Inspect the material that was actually returned. Never use a reference,
// question or verdict as a discovery input.
import {dimensions,type Knowledge,type ProductStatement,type Index,type Citation} from '../../../shared/knowledge.ts'
import {connections,owner} from '../../../service/wiki-links.ts'
import {sourceHints} from '../../../service/wiki-provenance.ts'
import {normalize} from '../../../service/wiki-catalog.ts'
import {check} from './core.ts'
import {readerPaper} from './delivery-panel.ts'
import type {measureMcp} from './delivery.ts'
import type {Scores} from './anchor.ts'
import {located,searchCandidates} from './access.ts'
import type {Vote} from './types.ts'

type Result=Awaited<ReturnType<typeof measureMcp>>
type Verdict=Vote & {votes:Vote[]}
export function retentionGoal(stored:number,kept:number,percent=85){
  check(Number.isSafeInteger(stored)&&Number.isSafeInteger(kept)&&kept>=0&&stored>=kept,'Invalid retention counts')
  check(Number.isInteger(percent)&&percent>=0&&percent<=100,'Invalid threshold')
  const required=Math.ceil(stored*percent/100)
  return {stored,kept,required,shortfall:Math.max(0,required-kept),percent,
    met:stored?kept>=required:null}
}
export function threshold(stored:Scores,answers:Scores,percent=85) {
  const ids=Object.keys(stored)
  check(ids.length===Object.keys(answers).length&&ids.every(id=>Object.hasOwn(answers,id)),'Mismatched questions')
  const hits=ids.filter(id=>stored[id]==='H')
  const kept=hits.filter(id=>answers[id]==='H').length
  return retentionGoal(hits.length,kept,percent)
}

// A pointer to a record is weaker than returned text. Count them separately.
// Binding only to a shared parent does not locate any of its child actions.
// A lexical hint must share at least two different query fragments and
// match the target action's title. It must not claim a directional via.
function sharedTerms(terms:string[],a:string[],b:string[],action:string){
  const parts=new Set<string>()
  for(const term of terms.map(normalize)){
    const chars=Array.from(term)
    if(/^\p{Script=Han}{4,}$/u.test(term)){
      for(let i=1;i<chars.length;i++)parts.add(chars[i-1]+chars[i])
    }else for(const part of term.split(/\s+/))if(part)parts.add(part)
  }
  return a.some(left=>b.some(right=>{
    const common=[...parts].filter(w=>normalize(left).includes(w)&&normalize(right).includes(w))
    return common.some(w=>normalize(action).includes(w)&&common.some(v=>!v.includes(w)&&!w.includes(v)))
  }))
}

export function auditReader(k:Knowledge,statements:ProductStatement[],votes:Verdict[],result:Result,sources?:Citation[]){
  check(k.build_id===result.build&&k.snapshot_id===result.snapshot,'Wrong publication')
  const index:Index=new Map(dimensions.flatMap(type=>k[type].map(row=>[row.id,{type,row}] as const)))
  const links=connections(index,statements,()=>true)
  const hints=sourceHints(statements,sources)
  const statementsById=new Map<string,string[]>()
  const texts=new Map<string,Set<string>>()
  for(const note of statements){
    const id=owner(note)
    if(!id)continue
    if(!texts.has(id))texts.set(id,new Set())
    const pool=texts.get(id)!
    pool.add(note.body)
    if(!statementsById.has(id))statementsById.set(id,[])
    statementsById.get(id)!.push(note.body)
    const {row,type}=index.get(id)!
    if(type==='behaviors'&&row.after&&note.body.includes(row.after))pool.add(row.after)
    if(type==='rules')pool.add([...new Set([row.layer,row.when,row.effect])].filter(Boolean).join(' · '))
  }
  const supported=(id:string,body:string)=>{
    if(texts.get(id)?.has(body))return true
    if(!sources||!body||body.length>340)return false
    const row=index.get(id)?.row
    if(!row)return false
    if(row.effect){
      // Dropping repeated labels is valid only if they are in the effect.
      const labels=[row.layer,row.when].filter((x):x is string=>!!x&&!row.effect!.includes(x))
      return [...new Set([...labels,row.effect])].join(' · ')===body
    }
    if(!row.after||!texts.get(id)?.has(row.after))return false
    const pairs=(row.observations??[]).filter(o=>o.when&&o.what).map(o=>o.when+' → '+o.what)
    if(body===pairs.join('\n'))return true
    if(!body.startsWith(row.after+'\n'))return false
    const extra=body.slice(row.after.length+1).split('\n')
    return new Set(extra).size===extra.length&&extra.every(part=>pairs.includes(part))
  }
  const direct=searchCandidates(statements,result.answers)
  const withLinks=new Map<string,Set<number>>(),withText=new Map<string,Set<number>>()
  const by:Record<string,number>=Object.create(null)
  const typed=new Map<string,Set<string>>()
  let calls=0,duplicates=0,nearby=0,summaries=0
  for(const {id,calls:trace} of result.answers){
    check(trace.length<=13,'Read limit exceeded')
    calls+=trace.length
    const actions=new Set(trace.filter(c=>c.args.section==='actions').flatMap(c=>c.results.map(r=>r.id)))
    duplicates+=trace.filter(c=>c.args.section==='record'&&actions.has(c.args.id)).length
    const pointers=new Set<string>(),printed=new Set<string>()
    for(const c of trace.slice(0,2))for(const r of c.results){
      const target=index.get(r.id)
      if(!target)continue // stand-alone statement, validated in the build
      check(r.type===target.type,'Misdirected result')
      if(!typed.has(r.type))typed.set(r.type,new Set())
      typed.get(r.type)!.add(r.id)
      for(const [key,value] of Object.entries(r.refs??{})){
        check(typeof value==='string'&&index.has(value),'Dangling pointer')
        if(key==='behavior_id'&&r.type==='capabilities')
          check(index.get(value)?.row.capability_id===r.id,'Wrong action')
        else check((key==='from_id'||key==='to_id'||key==='behavior_id')&&target.row[key]===value,'Wrong endpoint')
        pointers.add(value)
      }
      const base=r.type==='capabilities'&&r.refs?.behavior_id||r.id
      if(r.summary&&r.refs?.behavior_id&&base!==r.id){
        check(supported(base,r.summary),'Summary not bound to its action')
        summaries++
        printed.add(base)
      }
      for(const clue of r.nearby??[]){
        check(supported(clue.id,clue.body),'Unbound excerpt')
        const lexical=sources&&clue.by==='shared_terms'&&clue.via===undefined&&
          sharedTerms(c.args.terms??[],statementsById.get(base)??[],statementsById.get(clue.id)??[],index.get(clue.id)?.row.action??'')
        const match=lexical||[...links(base),...hints(base)].some(x=>x.id===clue.id&&x.by===clue.by&&x.via===clue.via)
        check(match,'Unverified neighbor')
        by[clue.by]=(by[clue.by]??0)+1
        nearby++
        pointers.add(clue.id)
        printed.add(clue.id)
      }
    }
    const positions=direct.get(id)!
    // The old quote is a full verbatim statement even when its action ID
    // did not appear. Give both readers credit for any such displayed body.
    const quoted=new Set(trace.slice(0,2).flatMap(c=>c.results.map(r=>r.quote?.id).filter(Boolean)))
    const add=(ids:Set<string>,quotes:boolean)=>new Set([...positions,...statements.flatMap((s,i)=>
      ids.has(owner(s))||quotes&&quoted.has(s.id)?[i+1]:[])])
    withLinks.set(id,add(pointers,false))
    withText.set(id,add(printed,true))
  }
  const entries=located(votes,direct),linked=located(votes,withLinks),excerpts=located(votes,withText)
  const count=(g:Scores)=>Object.values(g).filter(x=>x==='H').length
  const {volume}=result
  check(volume.length===result.answers.length&&volume.every(x=>x.bytes>=x.characters&&x.characters>0),'Missing payload sizes')
  const sizes=volume.map(x=>x.characters).sort((a,b)=>a-b)
  const size=(percent:number)=>sizes[Math.ceil(sizes.length*percent/100)-1]
  const stats={calls,duplicates,nearby,summaries,by,top:count(entries),linked:count(linked),excerpts:count(excerpts),
    distinct:Object.fromEntries(['relations','interactions','journeys'].map(t=>[t,typed.get(t)?.size??0])),
    cards:JSON.stringify(readerPaper(result.answers)).length,
    characters:volume.reduce((s,x)=>s+x.characters,0),bytes:volume.reduce((s,x)=>s+x.bytes,0),
    median:size(50),p95:size(95),max:size(100)}
  return {stats,entries,linked,excerpts}
}
