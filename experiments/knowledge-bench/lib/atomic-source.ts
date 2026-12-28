import {readProject} from '../../../src/source.ts'
import {inlineReading,parseLocation} from '../../../src/production/reading.ts'
import {noteIndex} from '../../../src/notes.ts'
import type {Item} from './atomic-panel.ts'
import type {Source} from './atomic-audit.ts'
import {sha,check} from './core.ts'

// The source spans are used to audit the reference, never to complete a reply.
// Preserve immutable ranges, but only publish hashes of visible subranges.
export function sourceChecks(file:string,packet:string,items:Item[],sources:Record<string,Source>){
  const project=readProject(file),reading=inlineReading(project),files=noteIndex(project).files
  check(sha(reading.context)===packet,'source packet changed')
  const ranges=[...new Set(items.flatMap(q=>q.refs))]
  const checked=ranges.map(ref=>{
    const loc=parseLocation(ref)
    check(loc,'invalid span '+ref)
    const {key,first,last}=loc,file=files[Number(key.slice(1))-1],source=sources[key]
    check(source&&file.key===key&&file.path===source.path&&source.lines===file.lines&&last<=file.lines,'source drift '+ref)
    const raw=project.sources[file.repo].files.get(file.path)!
    const body=raw.replace(/\r\n?/g,'\n').split('\n')
    const parts:{range:string;digest:string}[]=[]
    let start=first
    for(let n=first;n<=last+1;n++){
      if(n<=last&&reading.visible(key+':'+n))continue
      if(n>start){
        const range=key+':'+start+'-'+(n-1)
        check(reading.visible(range),'masked line')
        parts.push({range,digest:sha(body.slice(start-1,n-1))})
      }
      start=n+1
    }
    check(parts.length,'reference fully hidden '+ref)
    return {ref,parts}
  })
  return {snapshot:reading.snapshot,packet,files:files.length,ranges:items.reduce((n,q)=>n+q.refs.length,0),checked}
}
