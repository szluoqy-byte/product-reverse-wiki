import {dimensions,type Knowledge} from '../../../shared/knowledge.ts'
import {projectRows} from './blind.ts'
import {retention} from './delivery.ts'
import {check} from './core.ts'

type Grade={id:string;status:string}

// A second paper, from the unmodified native records only. Reuse the neutral
// renderer from the four-arm experiment. No evidence.product, notes, drafts,
// report, code spans or gaps, and no invented joins between unrelated records.
export function nativePaper(knowledge:Knowledge){
  const rows=dimensions.flatMap(d=>knowledge[d].map(row=>{
    const {id,basis:_,gaps:__,evidence_ids:___,...fields}=row
    check(id.startsWith('host.'),'Expected a host record')
    return {value:JSON.stringify([d,id,[],fields])}
  }))
  const result=projectRows({adapter:'semantic'},rows)
  check(result.length===rows.length&&result.every(x=>!x.body.includes('host.notes.')),'Incomplete native projection')
  return result
}

// The denominator is fixed before a mapper runs. A new H for a raw miss
// cannot compensate for the loss of a raw hit. Never round for the threshold.
export function compareStorage(raw:Grade[],before:Grade[],after:Grade[]){
  const ids=new Set(raw.map(v=>v.id))
  check(raw.length&&raw.every(r=>/^Q[1-8][BD]\d+$/.test(r.id)),'Need eight-axis reference IDs')
  retention(raw,before,after)
  const slice=(filter:(key:string)=>boolean)=>{
    const a=raw.filter(x=>filter(x.id))
    const match=(rows:Grade[])=>new Set(rows.filter(x=>x.status==='H'&&filter(x.id)).map(x=>x.id))
    const hits=match(a),old=match(before),next=match(after)
    const count=(s:Set<string>,p:(id:string)=>boolean)=>[...s].filter(p).length
    const kept=(s:Set<string>)=>count(hits,k=>s.has(k))
    return {questions:a.length,raw:hits.size,previousHits:old.size,currentHits:next.size,
      previousKept:kept(old),kept:kept(next),lost:hits.size-kept(next),additional:next.size-kept(next),
      recovered:count(hits,k=>!old.has(k)&&next.has(k)),regressed:count(hits,k=>old.has(k)&&!next.has(k)),
      required:Math.ceil(hits.size*85/100),met:hits.size>0?kept(next)*100>=hits.size*85:null}
  }
  const partition=(f:(key:string)=>boolean)=>({
    total:slice(f),breadth:slice(id=>f(id)&&id[2]==='B'),depth:slice(id=>f(id)&&id[2]==='D')
  })
  const axes=Array.from({length:8},(_,i)=>({axis:i+1,...partition(id=>Number(id[1])===i+1)}))
  check(axes.every(x=>x.breadth.questions>0&&x.depth.questions>0),'Missing reference stratum')
  return {...partition(id=>ids.has(id)),axes}
}
