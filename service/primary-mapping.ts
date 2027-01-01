import type {PrimaryBatch} from '../src/production/document.ts'
import type {Checkpoints} from './checkpoints.ts'
import {ensure} from './util.ts'

// Stop admitting work on failure. Let requests already on the wire finish
// and persist their replies before returning the first error to the worker.
export async function runLanes<T>(items:T[],limit:number,run:(item:T,stopped:()=>boolean)=>Promise<void>){
  const queue=items.values()
  let failed=false
  async function lane(){
    while(!failed){
      const item=queue.next()
      if(item.done)return
      try{await run(item.value,()=>failed)}
      catch(error){failed=true;throw error}
    }
  }
  const result=await Promise.allSettled(Array.from({length:Math.min(limit,items.length)},lane))
  const failure=result.find(r=>r.status==='rejected')
  if(failure)throw failure.reason
}

export async function mapPrimary(groups:PrimaryBatch[],limit:number,completed:()=>void,checkpoints?:Checkpoints){
  const pending=new Map(groups.map(group=>[group.name,[group]]))
  ensure(pending.size===groups.length,'主映射批次编号重复')
  checkpoints?.beginPrimary()
  async function step(name:string){
    const stack=pending.get(name)!
    const part=stack.pop()!
    const children=await part.run()
    if(children)stack.push(children[1],children[0])
    if(!stack.length){
      pending.delete(name)
      completed()
    }
  }
  // A child can finish before or after another root. Walk the saved split
  // tree one edge at a time in receipt order, validating the whole prefix
  // before scheduling any new calls. Only the projector can split a group.
  while(pending.size&&checkpoints?.replaying){
    const next=checkpoints.nextName!,root=next.replace(/[ab]+$/,'')
    const part=pending.get(root)?.at(-1)
    ensure(part&&next.startsWith(part.name),'续跑断点与主映射批次不匹配，请从头解析原快照')
    await step(root)
  }
  await runLanes([...pending.keys()],limit,async (name,stopped)=>{
    while(!stopped()&&pending.has(name))await step(name)
  })
}
