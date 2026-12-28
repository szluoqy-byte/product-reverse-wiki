import type {Project} from '../../shared/knowledge.ts'
import {noteIndex} from '../notes.ts'
import type {Reading} from './author.ts'

export function parseLocation(ref:string) {
  const m=/^(F[1-9]\d*):([1-9]\d*)(?:-([1-9]\d*))?$/.exec(ref)
  if(!m)return
  const first=Number(m[2]),last=Number(m[3]??m[2])
  if(first<=last&&Number.isSafeInteger(last))return {key:m[1],first,last}
}

// For an explicitly provisioned long-context host. This is the same transport
// as the free-text comparison arm. Preserve file numbering and physical lines.
export function inlineReading(project:Project):Reading {
  const {files,snapshot_id}=noteIndex(project)
  const blocked=new Set<string>()
  const context='文件号跨仓唯一，保留原始物理行号。SQL 省略批量样例插入，配置密钥值不提供。仅据可见源码判断。\n'+files.map(f=>{
    const file=project.sources[f.repo].files.get(f.path)!
    const data=file.replace(/\r\n?/g,'\n').replace(/\n$/,'').split('\n').map((line,i)=>{
      if(/\.sql$/i.test(f.path)&&/^\s*INSERT\s+INTO\b.*;\s*$/i.test(line)){
        blocked.add(f.key+':'+(i+1))
        return ''
      }
      if(/\.ya?ml$/i.test(f.path)&&/^\s*(password|accessKey(?:Id|Secret)?|secret(?:Key)?|clientSecret|privateKey|tokenSecret)\s*:/i.test(line)){
        blocked.add(f.key+':'+(i+1))
        line=line.split(':')[0]+': [value removed]'
      }
      return (i+1)+'|'+line
    }).filter(Boolean).join('\n')
    return '\n--- '+f.key+' '+f.repo+'/'+f.path+' ---\n'+data
  }).join('\n')
  return {mode:'inline',context,snapshot:snapshot_id,visible(ref){
    const loc=parseLocation(ref)
    if(!loc||!(files[Number(loc.key.slice(1))-1]?.lines>=loc.last))return false
    for(let n=loc.first;n<=loc.last;n++)if(blocked.has(loc.key+':'+n))return false
    return true
  }}
}
