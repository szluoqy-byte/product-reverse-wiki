import type {DocumentRevision} from './document.ts'
import {refsOf} from './document.ts'
import {parseLocation} from './reading.ts'
import type {Action} from './transfer-passages.ts'

function terms(text:string){
  const result=new Set<string>()
  for(const word of text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}_]+/gu)??[]){
    if(!/\p{Script=Han}/u.test(word))result.add(word)
    else for(let i=1;i<word.length;i++)result.add(word.slice(i-1,i+1))
  }
  return result
}

// Use overlapping evidence and uncommon label words for distant receivers.
// These signals only choose menu entries, never authorize a link.
export function actionMenu(revision:DocumentRevision,items:Action[]){
  const spans=(n:number)=>refsOf(revision.lines[n-1]).map(parseLocation).filter(s=>s!==undefined)
  const frequency=new Map<string,number>()
  const index=new Map(items.map(action=>{
    const words=terms(action.label)
    for(const word of words)frequency.set(word,(frequency.get(word)??0)+1)
    return [action,{words,refs:spans(action.origin)}]
  }))
  return (nearest:Action[],sources:Map<string,number>,text:string)=>{
    if(nearest.length<=80)return nearest
    const lines=new Set(sources.values())
    const evidence=Map.groupBy([...lines].flatMap(spans),s=>s.key)
    const words=terms(text)
    const local=nearest.filter((a,i)=>i<48||lines.has(a.origin))
    const kept=new Set(local)
    const remote=nearest.filter(a=>!kept.has(a)).map(action=>{
      const item=index.get(action)!
      const overlap=item.refs.some(r=>evidence.get(r.key)?.some(s=>s.first<=r.last&&s.last>=r.first))
      let score=overlap?2:0
      for(const word of item.words)if(words.has(word))score+=1/Math.sqrt(frequency.get(word)!)
      return {action,score}
    }).sort((a,b)=>b.score-a.score)
    for(const {action} of remote.slice(0,24))kept.add(action)
    return nearest.filter(a=>kept.has(a))
  }
}
