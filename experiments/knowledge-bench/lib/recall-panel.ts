// The first full pass did not produce a score. Preserve every valid ballot
// and every rejected provider reply. Supplemental estimates are distinct from
// a successful run of the registered 20-question batches.
import {check} from './core.ts'
import {jobs,job,parse,panel,resolve,type Material,type Item,type Job,type Vote,type Scores} from './atomic-panel.ts'

export const supplement={
  panel:1,size:5,
  method:'Preserve all valid votes. Only if a whole first-panel packet is invalid after all three allowed retries, divide that packet into consecutive blocks of 5 in its original order. Use the frozen panel on each block and the normal third panel across all disputes. Never accept unnumbered output. Report unaffected questions separately.'
}

// The original panel rejects the whole result on any exhausted packet. Replay
// its exact prompts and parser here to identify which seats actually lack a vote.
export async function initial(doc:Material,items:Item[],call:(t:Job)=>Promise<string>){
  const votes:Record<string,Vote[]>={}
  const failed:Item[][]=[]
  for(const task of jobs(doc,items,1)){
    let part=task
    for(let retry=0;retry<=3;retry++){
      Object.assign(votes,parse(doc,part.items,await call(part)))
      const missing=part.items.filter(q=>!votes[q.id])
      if(!missing.length)break
      if(retry===3){
        check(missing.length===task.items.length,'do not discard valid ballots from a partial packet')
        failed.push(missing)
      }else part=job(doc,missing,task.key+'-r'+(retry+1))
    }
  }
  return {votes,failed}
}
export async function supplemental(doc:Material,items:Item[],call:(t:Job)=>Promise<string>){
  const {votes:a,failed}=await initial(doc,items,call)
  check(failed.length,'supplement must not run on a valid evaluation')
  const b=await panel(doc,items,2,call)
  const groups:Item[][]=[]
  for(const packet of failed)for(let i=0;i<packet.length;i+=supplement.size)
    groups.push(packet.slice(i,i+supplement.size))
  const blocks=await Promise.all(groups.map((subset,i)=>panel(doc,subset,1,
    task=>call({...task,key:'supplement'+(i+1)+'-'+task.key}))))
  for(const block of blocks)for(const [id,v] of Object.entries(block)){
    check(!a[id],'overwriting a valid ballot')
    a[id]=v
  }
  const disputes=items.filter(({id})=>a[id].some((v,i)=>v.status!==b[id][i].status))
  const c=await panel(doc,disputes,3,call)
  const scores:Scores=Object.fromEntries(items.map(({id})=>[id,a[id].map((v,i)=>{
    const w=b[id][i]
    return resolve(v.status===w.status?[v,w]:[v,w,c[id][i]])
  })]))
  return {scores,affected:failed.flatMap(packet=>packet.map(x=>x.id))}
}
