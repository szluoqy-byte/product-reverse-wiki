import {join} from 'node:path'
import {root,save,text,check} from './core.ts'
import {keys,type Source,type Detail} from './atomic-audit.ts'
import {fraction,complete,type Group,type summarize} from './atomic-metrics.ts'
import type {traceLosses} from './atomic-trace.ts'

type Results=ReturnType<typeof summarize>
type Losses=ReturnType<typeof traceLosses>
const labels=['通用 Agent','CodeWiki','codebase-reverse','本项目原稿','入库陈述','正式记录','MCP 07','MCP 08']
const conversion={copied:'引用原句在库',blocked:'各支持票均依赖未入库行',rewritten:'需要核对改写'}
const retrieval={present:'引用片段返回',located:'直接记录或片段命中，片段不全',missing:'对应片段或直接记录不全'}
const version={unchanged:'上一版支持行原样保留',changed:'上一版支持行有变化'}
function csv(path:string,data:(string|number)[][]){
  const encode=(x:string|number)=>'"'+String(x).replace(/^[=+@-]/,"'$&").replace(/"/g,'""')+'"'
  save(path,'\uFEFF'+data.map(row=>row.map(encode).join(',')).join('\r\n')+'\r\n')
}

export function exportReview(dir:string,xs:Group[],sources:Record<string,Source>,result:Results,losses:Losses,detail?:Detail){
  const qs=xs.map(({item,stages})=>[item.id,item.axis,item.kind,item.scope,item.original,item.before,item.q,item.reason,
    item.atoms.join(' · '),...keys.flatMap(k=>{
      const s=stages[k]
      return [s.old,complete(s)?'完整':'未答全',s.atoms.map(v=>v.status).join(''),(100*fraction(s)).toFixed(2)+'%']
    }),item.refs.join(' ')])
  csv(join(dir,'questions.csv'),[['题号','维度','层次','范围','原题','原参照','校准题面','核对说明','分项参照',
    ...labels.flatMap(s=>['旧判','新判','事实判定','覆盖'].map(t=>s+' '+t)),'来源'],...qs])
  const rows=losses.rows.map(v=>{
    const {item,stages}=xs.find(x=>x.item.id===v.id)!
    const refs=item.refs.map(r=>{
      const [f,range]=r.split(':')
      return sources[f].url+'#L'+range.replace('-','-L')
    })
    return [item.id,v.i,item.axis,item.kind,item.q,item.atoms[v.i-1],
      ...keys.flatMap(k=>{
        const a=stages[k].atoms[v.i-1]
        return [a.status,a.votes.map(t=>t.status+(t.cited.length?'@'+t.cited.join(','):'')).join(' / ')]
      }),v.path.split('').join('→'),v.stored?conversion[v.stored]:'',v.mcp?retrieval[v.mcp]:'',v.version?version[v.version]:'',refs.join(' ')]
  })
  csv(join(dir,'atoms.csv'),[['题号','序号','维度','层次','题面','业务事实',...labels.flatMap(s=>[s,s+' 逐票@原文行']),
    '原稿→入库→MCP08','入库核对','MCP核对','版本核对','本题源码'],...rows])
  if(detail){
    const info={keys,labels,xs,result,losses,sources,conversion,retrieval,version,cards:detail.cards,
      terms:Object.fromEntries(detail.questions.map(x=>[x.id,x.terms]))}
    const tmpl=text(join(root,'scripts/atomic-view.html'))
    check(tmpl.includes('ATOMIC_DATA'),'missing report placeholder')
    save(join(dir,'report.html'),tmpl.replace('ATOMIC_DATA',()=>JSON.stringify(info).replaceAll('<','\\u003c')))
  }
}
