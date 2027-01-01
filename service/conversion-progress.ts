import type {ConversionProgress,ConversionStep,Progress} from '../shared/domain.ts'
import type {ProjectionEvent} from '../src/production/document.ts'

// Counters belong to a single revision and step. Parallel lanes report a
// completion when their result is available, irrespective of dispatch order.
export function conversionProgress(binding:boolean,emit:(patch:Partial<Progress>)=>void,replaying:()=>boolean){
  const steps:ConversionStep[]=['extract','ownership','bind','properties','verify']
  if(binding)steps.push('journeys')
  steps.push('fields')
  let current:ConversionProgress
  // Publish the restored counters too when resume lands between split children.
  return (event?:ProjectionEvent)=>{
    if(event?.type==='document'){
      current={document:event.document,documents:event.documents,step:'extract',steps,batches:{}}
      return
    }
    if(!current)return
    if(event?.type==='step')current={...current,step:event.step}
    else if(event){
      const {batches}=current,step=event.step??current.step
      const count=batches[step]??{completed:0,total:0}
      const next=event.type==='batches'?{...count,total:count.total+event.count}:{...count,completed:count.completed+1}
      current={...current,batches:{...batches,[step]:next}}
    }
    if(replaying())return
    const batch=current.batches[current.step]
    emit({phase:'map',conversion:current,completed:batch?.completed??null,total:batch?.total??null,
      ...((!event||event.type==='step')&&{stage:'转换知识结构'})})
  }
}
