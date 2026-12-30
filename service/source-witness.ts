import type {Project} from '../shared/knowledge.ts'
import type {File,Page} from './review-evidence.ts'
import type {Sources,SourceRow} from '../src/production/grounding.ts'
import {searchTokens} from '../src/production/focus.ts'

// Build postings only for the terms of this draft. Language and repository
// names are not part of the query. Very common hits cannot identify a peer.
export function sourceWitness(project:Project,files:File[],accept:(page:Page)=>void,printable:(s:string)=>boolean):Sources{
  const known=new Map(files.map(f=>[f.key,f]))
  const bodies=new Map<string,string[]>()
  function content(f:File){
    if(!bodies.has(f.key))bodies.set(f.key,project.sources[f.repo].files.get(f.path)!.split(/\r\n?|\n/))
    return bodies.get(f.key)!
  }
  function lookup(key:string,n:number){
    const f=known.get(key)
    if(!f||!Number.isSafeInteger(n)||n<1||n>f.lines)return
    const text=content(f)[n-1]
    if(printable(text))return {key,n,text}
  }
  return {
    lookup,
    search(terms){
      const buckets=new Map<string,SourceRow[]>()
      if(!terms.size)return buckets
      for(const f of files)for(let n=1;n<=f.lines;n++){
        const row=lookup(f.key,n)
        if(!row)continue
        for(const token of searchTokens(row.text))if(terms.has(token)){
          const bucket=buckets.get(token)??[]
          if(bucket.length<25)bucket.push(row)
          buckets.set(token,bucket)
        }
      }
      for(const [key,bucket]of buckets)if(bucket.length>24)buckets.delete(key)
      return buckets
    },
    deliver(rows){
      const pages:Page[]=[],text:string[]=[]
      for(const [key,group]of Map.groupBy(rows,r=>r.key)){
        const file=known.get(key)!
        const lines:Page['lines']=[]
        text.push(key+' '+JSON.stringify(file.repo+'/'+file.path))
        for(const row of group.sort((a,b)=>a.n-b.n)){
          if(lookup(key,row.n)?.text!==row.text)throw Error('交付的原文与快照不一致')
          lines.push([row.n,row.text])
          text.push(row.n+' '+row.text)
        }
        pages.push({key,total:file.lines,lines})
      }
      return {text:text.join('\n'),delivered:()=>pages.forEach(accept)}
    }
  }
}
