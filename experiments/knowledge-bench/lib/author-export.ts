import {join} from 'node:path'
import {save,root,text,check} from './core.ts'
import {compared,titles,type Materials} from './author-comparison.ts'
import {complete,fraction,type Group} from './atomic-metrics.ts'
import type {Detail,Source} from './atomic-audit.ts'
import type {verifyCost} from './author-cost.ts'

export function csv(path:string,labels:string[],rows:(string|number)[][]){
  const encode=(v:string|number)=>'"'+String(v).replace(/^[=+@-]/,"'$&").replaceAll('"','""')+'"'
  save(path,'\uFEFF'+[labels,...rows].map(r=>{
    check(r.length===labels.length,'wrong number of columns')
    return r.map(encode).join(',')
  }).join('\r\n')+'\r\n')
}
const evidence=(row:Group,k:string,i:number)=>row.stages[k].atoms[i].votes.map(v=>
  v.status+(v.cited.length?'@'+v.cited.join(','):'')).join(' / ')

export function exportGrades(out:string,xs:Group[],sources:Record<string,Source>,keys:readonly string[],labels:string[]){
  csv(join(out,'questions.csv'),['题号','维度','层次','范围','题面',...labels.flatMap(s=>[s+' 事实覆盖',s+' 全部命中',s+' 逐项'])],
    xs.map(({item:q,stages:s})=>[q.id,q.axis,q.kind,q.scope,q.q,...keys.flatMap(k=>[
      (100*fraction(s[k])).toFixed(2)+'%',complete(s[k])?'是':'否',s[k].atoms.map(a=>a.status).join('')])]))
  const links=(row:Group)=>row.item.refs.map(r=>{
    const [file,span]=r.split(':')
    const url=sources[file].url
    check(/^https:\/\/github\.com\//.test(url),'unexpected external link')
    return {title:r,url:url+'#L'+span.replace('-','-L')}
  })
  csv(join(out,'facts.csv'),['题号','序号','维度','层次','范围','题面','事实',...labels.flatMap(t=>[t,t+' 逐票引文行']),'源码'],
    xs.flatMap(row=>row.item.atoms.map((a,i)=>[row.item.id,i+1,row.item.axis,row.item.kind,row.item.scope,row.item.q,a,
      ...keys.flatMap(k=>[row.stages[k].atoms[i].status,evidence(row,k,i)]),links(row).map(l=>l.url).join(' ')])))
  const questions=xs.map(x=>({item:x.item,links:links(x),stages:Object.fromEntries(keys.map(k=>[k,x.stages[k].atoms]))}))
  return questions
}

export function exportAuthors(out:string,xs:Group[],cost:ReturnType<typeof verifyCost>,sources:Record<string,Source>,
  detail?:Detail,papers?:Materials){
  const questions=exportGrades(out,xs,sources,compared,titles)
  const parts=['plain','codewiki','reverse','prior','raw','priorMapping','mapping','assessment'] as const
  csv(join(out,'tokens.csv'),['阶段','调用数','输入','其中缓存','输出','其中推理','总用量'],
    parts.map((k,i)=>{
      const v=cost[k],label=[...titles.slice(0,5),'上版转换','新版转换','新版评审'][i]
      return [label,v.calls,v.input,v.cached,v.output,v.reasoning,v.gross]
    }))
  if(!detail||!papers)return
  const old=detail.cards
  const docs={plain:old.plain,codewiki:old.codewiki,reverse:old.reverse,prior:old.raw,
    priorStored:old.stored,priorMcp:old.current,...papers}
  const data={questions,labels:Object.fromEntries(compared.map((k,i)=>[k,titles[i]])),docs,cost}
  const template=text(join(root,'scripts/author-view.html'))
  check(template.includes('AUTHOR_DATA'),'missing report placeholder')
  save(join(out,'report.html'),template.replace('AUTHOR_DATA',()=>JSON.stringify(data).replaceAll('<','\\u003c')))
}
