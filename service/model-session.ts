import type {AccessInput} from './model-options.ts'
import {setTimeout as delay} from 'node:timers/promises'
import {digest} from '../src/source.ts'
import type {Model,Progress,Settings} from '../shared/domain.ts'
import type {GenerationSupport} from '../src/production/document.ts'
import {complete,type Message,type tool} from './models.ts'
import {ContextLimitError,OutputLimitError,RateLimitError,retryDelay,TemporaryModelError} from './model-errors.ts'
import {assistantReply,type Adjustment,type Checkpoints} from './checkpoints.ts'
import type {AgentContext,Batch} from './agent-context.ts'
import {ensure,UserError} from './util.ts'

const budgetMessage='已达到模型请求上限，可按原快照续跑，或调整请求上限后新建任务'
const corrections={
  brief:'上次回答达到输出上限，内容已作废。请精简措辞，按原格式重新完整交付，勿续写残片。需要读码时只提出少量调用。',
  format:'上次回答不符合交付格式，已作废。请依据原文按规定格式重新完整交付，不调用工具，不输出解释或围栏。',
  finish:'连续读码没有获得新内容。请停止调用工具，只据已经看到的材料按原格式交付。没有证据的内容不得断言。'
}
class FormatError extends UserError {}

interface Turn {
  name:string
  progress:Pick<Progress,'stage'|'completed'|'total'>
  tools:ReturnType<typeof tool>[]
  context:AgentContext
  pending?:Batch
  finish:boolean
  validate?:GenerationSupport['validate']
  review:boolean
}

function validateAnswer(message:Message,turn:Turn,toolsAvailable:boolean){
  if(message.tool_calls?.length){
    if(!toolsAvailable)throw new FormatError(turn.tools.length?'模型未停止重复读码':'转换阶段禁止调用工具')
    if(!turn.context.canRespondTo(message))throw new OutputLimitError()
    return
  }
  if(!message.content?.trim())throw new FormatError('模型未交付有效正文')
  try {turn.validate?.(message.content)}
  catch {throw new FormatError('复查补丁格式或行号无效')}
}

// The budget belongs to the entire job. Rate limiting has its own backoff;
// the smaller cap still applies to ambiguous network failures and timeouts.
export function modelSession(connection:Model,access:AccessInput,settings:Settings,emit:(p:Partial<Progress>)=>void,
  checkpoints?:Checkpoints,waitForRate?:(until:number)=>Promise<void>){
  let calls=0,tokens:number|null=0
  return async function exchange(turn:Turn){
    const {context,pending,name,progress:{stage}}=turn
    const location=stage+'（'+name+'）'
    const adjustments:Adjustment[]=[]
    let request=context.request(pending),tools=turn.tools,instruction='',shrinks=0
    const signature=()=>digest([request.messages,tools])
    function adjust(action:Adjustment){
      adjustments.push(action)
      if(action==='shrink')context.shrink(request.messages,++shrinks)
      else if(action==='compact')context.useCompact()
      else {
        instruction=corrections[action]
        if(action!=='brief')tools=[]
      }
      request=context.request(pending,instruction)
    }

    // Reapply only transformations that led to the accepted request. Retries
    // and rejected observations never give the model extra citation rights.
    const restored=checkpoints?.restore(stage,name,changes=>{
      for(const change of changes)adjust(change)
      return signature()
    })
    if(restored)return {message:restored,pages:request.accept(),restored:true}
    if(turn.finish){
      emit({stage:location+' · 多轮读取无新内容，结束读码并整理已有证据'})
      adjust('finish')
    }
    const maxRetries=connection.maxRetries??2
    let transient=0,rate=0,repaired=false
    for(let retries=0;;retries++){
      ensure(settings.maxCalls==null||calls<settings.maxCalls,budgetMessage)
      emit({...turn.progress,calls:++calls,tokens:null,retryAt:null})
      try{
        const result=await complete(connection,access,request.messages,tools)
        tokens=tokens===null||result.tokens===null?null:tokens+result.tokens
        const message=assistantReply(result.message)
        validateAnswer(message,turn,!!tools.length)
        checkpoints?.save(stage,name,signature(),adjustments,message,turn.review)
        const pages=request.accept()
        emit({calls,tokens})
        return {message,pages,restored:false}
      }catch(error){
        if(!(error instanceof UserError))throw error
        const cause=location+(retries?'已重试 '+retries+' 次，':'')+error.message
        const limited=error instanceof RateLimitError
        if(limited&&error.retryAfterMs)emit({rateUntil:Date.now()+error.retryAfterMs})
        const retry=limited?rate<5:error instanceof TemporaryModelError&&transient<maxRetries
        const resize=error instanceof ContextLimitError&&(context.canCompact||!!pending&&shrinks<3)
        const repair=!repaired&&(error instanceof OutputLimitError||error instanceof FormatError&&!turn.finish)
        if(retries>=(limited||rate?5:Math.max(3,maxRetries))||!(retry||resize||repair))throw new UserError(cause)
        if(settings.maxCalls!=null&&calls>=settings.maxCalls)throw new UserError(cause+'。'+budgetMessage)
        const next='第 '+(retries+1)+' 次重试'
        // A lost response can have been billed without returning usage.
        if(!(error instanceof FormatError))tokens=null
        if(error instanceof TemporaryModelError){
          const ms=retryDelay(error,limited?++rate:++transient)
          const retryAt=Date.now()+ms
          emit({stage:location+' · '+error.message.split('，')[0]+' · '+(ms/1000).toFixed(1)+' 秒后'+next,
            retryAt,...limited&&{rateUntil:retryAt}})
          if(limited&&waitForRate)await waitForRate(retryAt)
          else await delay(ms)
        }else if(resize){
          const previous=signature()
          const compact=context.canCompact&&(!pending||shrinks>=2)
          if(compact)adjust('compact')
          if(pending&&shrinks<3)adjust('shrink')
          if(previous===signature())throw new UserError(cause+'，已无可缩减的内容')
          emit({stage:location+(compact?' · 精简辅助索引后':' · 缩减上下文后')+next})
        }else{
          repaired=true
          adjust(error instanceof OutputLimitError?'brief':'format')
          emit({stage:location+' · '+error.message.split('，')[0]+'，重新完整交付 · '+next})
        }
      }
    }
  }
}
