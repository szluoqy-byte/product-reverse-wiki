import type {ConversionStep} from '../shared/domain.ts'
import type {Generate,Generation,ProjectionEvent} from '../src/production/document.ts'
import type {Checkpoints} from './checkpoints.ts'
import {ensure} from './util.ts'

interface Pending {
  task:Generation
  step:ConversionStep
  resolve:(reply:string)=>void
  reject:(error:unknown)=>void
}

// Independent post-verification work shares the job's model slots. A group
// contributes one request per turn, including groups made ready by a reply.
export function projectionPool(limit:number,single:Generate,observe:(event:ProjectionEvent)=>void,
  projection:Generate['projection'],checkpoints?:Pick<Checkpoints,'replaying'|'nextName'>):NonNullable<Generate['fork']>{
  const groups:Pending[][]=[]
  let active=0,scheduled=false,failure:{reason:unknown}|undefined
  function stop(reason:unknown){
    failure??={reason}
    for(const group of groups.splice(0))for(const item of group)item.reject(failure.reason)
  }
  function schedule(){
    if(!scheduled&&!failure&&groups.length){
      scheduled=true
      // Let all branches submit the work unlocked by the previous reply.
      setImmediate(dispatch)
    }
  }
  async function run(item:Pending){
    active++
    try{
      const result=await single(item.task)
      observe({type:'completed',step:item.step})
      item.resolve(result)
    }catch(error){
      stop(error)
      item.reject(error)
    }finally{
      active--
      schedule()
    }
  }
  function dispatch(){
    scheduled=false
    try{
      while(!failure&&active<limit&&groups.length){
        const replay=checkpoints?.replaying
        const name=replay?checkpoints.nextName:undefined
        const i=replay?groups.findIndex(g=>g.some(x=>x.task.name===name)):0
        ensure(i>=0,'续跑断点与关联或字段批次不匹配，请从头解析原快照')
        const [group]=groups.splice(i,1)
        const j=replay?group.findIndex(x=>x.task.name===name):0
        const [item]=group.splice(j,1)
        if(group.length)groups.push(group)
        void run(item)
        // Each restored item can unlock a new batch. Validate it before
        // looking up the next name or spending any fresh model calls.
        if(replay)return
      }
    }catch(error){stop(error)}
  }
  function host(step:ConversionStep):Generate{
    async function batch(tasks:Generation[]){
      if(failure)throw failure.reason
      if(!tasks.length)return []
      ensure(tasks.every(t=>t.phase==='map')&&new Set(tasks.map(t=>t.name)).size===tasks.length,'独立转换批次编号无效')
      const group:Pending[]=[]
      observe({type:'batches',step,count:tasks.length})
      const replies=tasks.map(task=>new Promise<string>((resolve,reject)=>group.push({task,step,resolve,reject})))
      groups.push(group)
      schedule()
      const results=await Promise.allSettled(replies)
      return results.map(result=>{
        if(result.status==='rejected')throw result.reason
        return result.value
      })
    }
    const generate:Generate=async task=>(await batch([task]))[0]
    return Object.assign(generate,{batch,projection,fork})
  }
  async function branch<T>(step:ConversionStep,work:(g:Generate)=>Promise<T>){
    try{return await work(host(step))}
    catch(error){stop(error);throw error}
  }
  async function fork<A,B>(a:ConversionStep,left:(g:Generate)=>Promise<A>,b:ConversionStep,right:(g:Generate)=>Promise<B>):Promise<[A,B]>{
    const [x,y]=await Promise.allSettled([branch(a,left),branch(b,right)])
    if(x.status==='rejected')throw x.reason
    if(y.status==='rejected')throw y.reason
    return [x.value,y.value]
  }
  ensure(Number.isInteger(limit)&&limit>0,'无效的模型并发上限')
  return fork
}
