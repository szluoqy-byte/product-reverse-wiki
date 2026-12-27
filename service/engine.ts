import type {Id} from '../shared/domain.ts'
import type {Knowledge,Evidence,Journey,Step,Behavior,Context,Sections} from '../shared/knowledge.ts'
import {query} from '../src/views.ts'
export {loadBuild as readBuild} from '../src/build.ts'
export type {Knowledge,Evidence,Journey,Behavior,Sections,Metadata,Index,IndexedFact,Bundle} from '../shared/knowledge.ts'

export interface Story extends Omit<Journey,'steps'> {
  verification_path?:string; check?:string
  steps:(Step & {behavior:Behavior; context:Context; needs:unknown; carry:unknown})[]
}
type Views={
  describe:{sections:Partial<Sections>}
  related:Id & {paths:{via:string; evidence_ids?:string[]}[]; evidence_ids?:string[]}
  explain:Record<string,unknown>
  journey:Story
  impact:{object:{id:string;title:string}; operations:{access:string;evidence_ids?:string[]}[]}
}
export type Lookup=<K extends keyof Views>(command:K,focus?:string)=>{total:number;interpretation?:string;results:Views[K][]}
export function queries(k:Knowledge,e:Evidence,id:string):Lookup {
  const cache=new Map<string,ReturnType<Lookup>>()
  return function lookup<K extends keyof Views>(command:K,focus?:string){
    const key=command+':'+(focus??'')
    const options={limit:Number.MAX_SAFE_INTEGER,focus}
    if(!cache.has(key))cache.set(key,query(k,e,command,id,options))
    return cache.get(key) as {total:number;interpretation?:string;results:Views[K][]}
  }
}
