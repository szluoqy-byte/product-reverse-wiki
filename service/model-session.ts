import type {AccessInput} from './model-options.ts'
import {setTimeout as delay} from 'node:timers/promises'
import {digest} from '../src/source.ts'
import type {Model,Progress,Settings} from '../shared/domain.ts'
import {SplitMapping,type GenerationSupport} from '../src/production/document.ts'
import {complete,type Message,type tool} from './models.ts'
import {ContextLimitError,GatewayTimeoutError,OutputLimitError,RateLimitError,ResponseTimeoutError,retryDelay,TemporaryModelError} from './model-errors.ts'
import {assistantReply,type Adjustment,type Checkpoints} from './checkpoints.ts'
import type {AgentContext,Batch} from './agent-context.ts'
import {ensure,UserError} from './util.ts'

const budgetMessage='已达到模型请求上限，可按原快照续跑，或调整请求上限后新建任务'
const corrections={
  brief:'上次回答达到输出上限，内容已作废。请精简措辞，按原格式重新完整交付，勿续写残片。需要读码时只提出少量调用。',
  format:'上次回答不符合交付格式，已作废。请依据原文按规定格式重新完整交付，不调用工具，不输出解释或围栏。',
  coverage:'上次整批跳过。请逐条核对有编号且未标 * 的业务陈述，保留有据记录，不得补造缺失字段。确无可用记录才返回 SKIP。',
  finish:'连续读码没有获得新内容。请停止调用工具，只据已经看到的材料按原格式交付。没有证据的内容不得断言。'
}
class FormatError extends UserError {}

function isWholeBatchSkip(text:string){
  const lines=text.split(/\r?\n/).map(s=>s.trim()).filter(s=>s&&!s.startsWith('```'))
  return lines.length>0&&lines.every(s=>/^(?:\d+\s*\|\s*)?SKIP$/i.test(s))
}

interface Turn {
  name:string
  progress:Pick<Progress,'stage'|'phase'|'completed'|'total'|'writing'>
  tools:ReturnType<typeof tool>[]
  context:AgentContext
  pending?:Batch
  finish:boolean
  validate?:GenerationSupport['validate']
  mapping?:GenerationSupport['mapping']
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

export class ModelPaused extends Error {}
export type SessionControl=Pick<Progress,'calls'|'knownTokens'|'missingUsage'> & {flag:Int32Array}

// The budget belongs to the entire job. Rate limiting has its own backoff;
// the smaller cap still applies to ambiguous network failures and timeouts.
export function modelSession(connection:Model,access:AccessInput,settings:Settings,emit:(p:Partial<Progress>)=>void,
  checkpoints?:Checkpoints,waitForRate?:(until:number)=>Promise<void>,control?:SessionControl,recoverMapping=false){
  let {calls=0,knownTokens=0,missingUsage=0}=control??{}
  let active=0
  let resumeAt=0,gate:Promise<void>|undefined,drained:(()=>void)|undefined
  const stalled=new Map<string,number>()
  const recovered=new Set<string>()

  // One worker can only yield its queue slot once. Drain existing requests
  // before parking; all lanes honor the latest rate-limit deadline.
  function block(until:number){
    resumeAt=Math.max(resumeAt,until)
    emit({rateUntil:resumeAt,retryAt:resumeAt})
    gate??=(async()=>{
      if(active)await new Promise<void>(resolve=>{drained=resolve})
      while(resumeAt){
        const at=resumeAt
        if(waitForRate)await waitForRate(at)
        else await delay(Math.max(0,at-Date.now()))
        if(resumeAt===at)resumeAt=0
      }
    })().finally(()=>{gate=undefined})
  }

  async function send(turn:Turn,target:Model,messages:Message[],tools:Turn['tools']){
    ensure(settings.maxCalls==null||calls<settings.maxCalls,budgetMessage)
    emit({...turn.progress,calls:++calls,inFlight:++active,tokens:null,retryAt:null})
    let used:number|undefined
    try{
      return await complete(target,access,messages,tools,n=>{used=n})
    }finally{
      if(used==null)missingUsage++
      else knownTokens+=used
      active--
      if(!active){drained?.();drained=undefined}
      emit({knownTokens,missingUsage,inFlight:active,tokens:active||missingUsage?null:knownTokens})
    }
  }
  return async function exchange(turn:Turn){
    const {context,pending,name,progress:{stage}}=turn
    const location=stage+'（'+name+'）'
    const adjustments:Adjustment[]=[]
    let request=context.request(pending),tools=turn.tools,instruction='',shrinks=0
    const signature=()=>digest([request.messages,tools])
    const mapping=turn.mapping
    const splitKey=mapping&&mapping.eligible>1&&mapping.depth<2?signature():undefined
    if(splitKey&&checkpoints?.wasSplit(splitKey))throw new SplitMapping()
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
    // Siblings share a group budget. Success on another lane cannot reset it.
    let remaining=(mapping&&stalled.get(mapping.group))??connection.timeout*2000
    const recoveryGroup=recoverMapping&&turn.progress.phase==='map'?mapping?.group??name:undefined
    let finalProbe=false
    for(let retries=0;;retries++){
      while(gate)await gate
      // Check at the last synchronous boundary before spending, including
      // retries. The batch waits for all other lanes to save their answers.
      if(control&&Atomics.load(control.flag,0))throw new ModelPaused()
      const timeout=Math.min(connection.timeout,Math.floor(remaining/1000))
      const started=performance.now()
      try{
        const result=await send(turn,{...connection,timeout},request.messages,tools)
        if(mapping)stalled.delete(mapping.group)
        const message=assistantReply(result.message)
        validateAnswer(message,turn,!!tools.length)
        if(mapping&&mapping.eligible>1&&isWholeBatchSkip(message.content!)){
          if(!repaired&&maxRetries>0&&retries<Math.max(3,maxRetries)&&(settings.maxCalls==null||calls<settings.maxCalls)){
            repaired=true
            adjust('coverage')
            emit({stage:location+' · 整批跳过，重新核对可引用原文'})
            continue
          }
          emit({stage:location+' · 整批未返回业务记录，交由缺失行补绑'})
        }
        checkpoints?.save(stage,name,signature(),adjustments,message,turn.review)
        const pages=request.accept()
        return {message,pages,restored:false}
      }catch(error){
        if(!(error instanceof UserError))throw error
        const cause=location+(retries?'已重试 '+retries+' 次，':'')+error.message
        const limited=error instanceof RateLimitError
        if(limited&&error.retryAfterMs)emit({rateUntil:Date.now()+error.retryAfterMs})
        if(error instanceof TemporaryModelError&&!limited){
          remaining-=performance.now()-started
          if(remaining<1000&&recoveryGroup&&!recovered.has(recoveryGroup)&&
            (error instanceof ResponseTimeoutError||error instanceof GatewayTimeoutError)&&
            transient+(mapping?.depth??0)<maxRetries&&(settings.maxCalls==null||calls<settings.maxCalls)){
            // One final probe of the unfinished child after a cooling-off
            // period. Never replay the parent or grant another split budget.
            recovered.add(recoveryGroup)
            remaining=connection.timeout*1000
            if(mapping)stalled.set(mapping.group,remaining)
            const ms=retryDelay(error,Math.max(2,transient+(mapping?.depth??0)+1))
            emit({stage:location+' · 连续超时，退避后自动恢复当前批次',retryAt:Date.now()+ms})
            await delay(ms)
            transient=maxRetries
            finalProbe=true
            continue
          }
          ensure(remaining>=1000,cause+(finalProbe?'。自动恢复仍超时':'。累计等待已达到两次请求时限')+'，可按原快照继续')
          if(mapping)stalled.set(mapping.group,remaining)
        }
        if(splitKey&&mapping&&mapping.depth<maxRetries&&!finalProbe&&
          (error instanceof ResponseTimeoutError||error instanceof GatewayTimeoutError&&transient>0&&!error.retryAfterMs||
           error instanceof OutputLimitError||error instanceof ContextLimitError&&!context.canCompact)){
          checkpoints?.recordSplit(splitKey)
          emit({stage:location+' · '+error.message.split('，请')[0]+'，按原行号拆分本批'})
          if(recoverMapping&&error instanceof TemporaryModelError)await delay(retryDelay(error,1))
          throw new SplitMapping()
        }
        const retry=limited?rate<5:error instanceof TemporaryModelError&&transient<maxRetries
        const resize=error instanceof ContextLimitError&&(context.canCompact||!!pending&&shrinks<3)
        const repair=!repaired&&(error instanceof OutputLimitError||error instanceof FormatError&&!turn.finish)
        if(retries>=(limited||rate?5:Math.max(3,maxRetries))||!(retry||resize||repair))throw new UserError(cause)
        if(settings.maxCalls!=null&&calls>=settings.maxCalls)throw new UserError(cause+'。'+budgetMessage)
        const next='第 '+(retries+1)+' 次重试'
        if(error instanceof TemporaryModelError){
          const ms=retryDelay(error,limited?++rate:++transient)
          const retryAt=Date.now()+ms
          emit({stage:location+' · '+error.message.split('，请')[0]+' · '+(ms/1000).toFixed(1)+' 秒后'+next,
            retryAt,...limited&&{rateUntil:retryAt}})
          if(limited)block(retryAt)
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
