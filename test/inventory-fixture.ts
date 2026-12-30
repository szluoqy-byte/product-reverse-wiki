import {createHash} from 'node:crypto'
import type {Project} from '../shared/knowledge.ts'
import {noteIndex} from '../src/notes.ts'
import {parseLocation} from '../src/production/reading.ts'
import {coverageReading} from '../service/coverage-reading.ts'
import type {Page,Seen} from '../service/review-evidence.ts'

export function snapshot(repos:Record<string,Record<string,string>>){
  const sources:Project['sources']={}
  for(const [repo,contents] of Object.entries(repos)){
    const files=new Map(Object.entries(contents))
    sources[repo]={
      meta:{commit:'1'.repeat(40),repository:repo,adapter:'source',include:[...files.keys()],github:false},
      files,blobs:new Map([...files].map(([path,text])=>[path,createHash('sha1').update(text).digest('hex')])),
      coverage:{tracked:files.size,selected:files.size,unmatched:[]}}
  }
  const project:Project={sources,snapshot:{product:'Example',profile:'general',kind:'git',snapshot_id:'S-files',
    release_verified:false,configuration:'unknown',runtime_observed:false,
    repos:Object.fromEntries(Object.entries(sources).map(([key,v])=>[key,v.meta]))}}
  const files=noteIndex(project).files,seen:Seen=new Map(),pages:Page[]=[]
  const visible=(ref:string)=>{
    const loc=parseLocation(ref)
    if(!loc)return false
    const content=seen.get(loc.key)
    if(!content||loc.last-loc.first>=content.size)return false
    for(let n=loc.first;n<=loc.last;n++)if(!content.has(n))return false
    return true
  }
  const accept=(p:Page)=>{
    pages.push(p)
    seen.set(p.key,new Map([...seen.get(p.key)??[],...p.lines]))
  }
  const inventory=coverageReading(project,files,seen,visible,accept)
  return {project,files,seen,pages,visible,inventory,accept}
}
