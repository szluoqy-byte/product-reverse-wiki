import type {Response} from 'undici'
import {errorCode,UserError} from './util.ts'

export class ContextLimitError extends UserError {
  constructor(){super('模型服务的上下文窗口不足，无法容纳当前任务。请检查服务端上下文设置或改用更长窗口的模型')}
}

export class TemporaryModelError extends UserError {
  readonly retryAfterMs:number
  constructor(message:string,retryAfterMs=0){
    super(message)
    this.retryAfterMs=retryAfterMs
  }
}

export class RateLimitError extends TemporaryModelError {}
export class ResponseTimeoutError extends TemporaryModelError {}
export class GatewayTimeoutError extends TemporaryModelError {}
export class OutputLimitError extends UserError {
  constructor(){super('模型输出达到长度限制，请增加服务端输出上限或减小任务范围')}
}

// A server may send delay seconds or an HTTP date. Never retry earlier than
// requested. Release the single local queue if the requested wait is too long.
function retryAfter(header:string|null){
  if(!header)return 0
  if(/^\d+(?:\.\d+)?$/.test(header))return Math.ceil(Number(header)*1000)
  const at=Date.parse(header)
  return Number.isFinite(at)?Math.max(0,at-Date.now()):0
}

export function retryDelay(error:TemporaryModelError,attempt:number){
  const backoff=(error instanceof RateLimitError?2000:1000)*2**(attempt-1)
  return Math.max(error.retryAfterMs,backoff+Math.floor(Math.random()*backoff/4))
}

// Some gateways use milliseconds, or return a reset duration for the
// exhausted bucket. Ignore reset headers for buckets with capacity remaining.
function waitHint(headers:Response['headers']){
  let wait=retryAfter(headers.get('retry-after'))
  for(const key of ['retry-after-ms','x-ms-retry-after-ms']){
    const ms=headers.get(key)
    if(ms&&/^\d+(?:\.\d+)?$/.test(ms))wait=Math.max(wait,Math.ceil(Number(ms)))
  }
  for(const bucket of ['requests','tokens']){
    if(headers.get('x-ratelimit-remaining-'+bucket)!=='0')continue
    const value=headers.get('x-ratelimit-reset-'+bucket)
    const m=value&&/^(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?(?:(\d+)ms)?$/.exec(value)
    if(m)wait=Math.max(wait,Math.ceil(Number(m[1]??0)*60000+Number(m[2]??0)*1000+Number(m[3]??0)))
  }
  return wait
}

// Classify only known signals. Never copy provider messages or request data
// into the task, including "error" envelopes returned under HTTP 200.
export function modelFailure(response:Response,value?:unknown):UserError{
  const info=value&&typeof value==='object'?value as Record<string,unknown>:{}
  const message=typeof value==='string'?value:typeof info.message==='string'?info.message:''
  const codes=[info.code,info.type,info.status].map(v=>typeof v==='number'||typeof v==='string'?String(v).toLowerCase():'')
  const has=(...known:string[])=>codes.some(c=>known.includes(c))
  const status=response.ok?Number(codes.find(c=>/^[45]\d\d$/.test(c))??200):response.status
  const label=status===200?'模型服务返回错误，':'模型请求失败（HTTP '+status+'），'
  const explanation:Record<number,string>={400:'请检查模型是否支持工具调用',401:'请检查 API Key',403:'请检查模型权限',
    404:'请检查地址前缀与模型名称',422:'请检查模型和请求参数是否兼容'}
  if([401,403,404].includes(status))return new UserError(label+explanation[status])
  if(has('insufficient_quota','billing_hard_limit_reached','insufficient_balance','quota_exceeded','402')||
    /insufficient (?:quota|balance)|exceeded your current quota|余额不足|额度已用尽/i.test(message))
    return new UserError(label+'可用额度不足，请检查模型服务余额和配额')
  if(status===413||has('context_length_exceeded','context_window_exceeded','context_size_exceeded','input_too_long','prompt_too_long')||
    /maximum context length|exceeds? (?:the )?(?:available |maximum )?context (?:window|length|size)|context (?:window|length) (?:is )?(?:too (?:small|long)|exceeded)|(?:input|prompt) (?:is )?too long|超出(?:模型)?上下文(?:长度|窗口)|上下文(?:长度)?超(?:长|限|出)|输入(?:长度)?过长/i.test(message))
    return new ContextLimitError()
  const rate=status===429||has('rate_limit_exceeded','rate_limit_error','too_many_requests','throttling')||
    /rate[_ ]limit(?:ed|[_ ]exceeded)|too many requests|请求过于频繁/i.test(message)
  if(rate||[408,425,500,502,503,504,520,521,522,523,524,529].includes(status)||
    has('server_error','overloaded_error','service_unavailable','timeout','request_timeout')){
    const wait=waitHint(response.headers)
    if(rate&&wait>3600000)return new UserError(label+'服务要求等待超过 1 小时，请稍后按原快照继续')
    if(!rate&&wait>300000)return new UserError(label+'服务要求等待超过 5 分钟，请稍后重试')
    const detail=status===200?'':'（HTTP '+status+'）'
    if(rate)return new RateLimitError('模型服务限流'+detail,wait)
    if(/TLS handshake[ :]+(?:EOF|timeout|failed)/i.test(message))
      return new TemporaryModelError('网关连接上游时 TLS 握手失败'+detail,wait)
    if([408,504,524].includes(status)||has('timeout','request_timeout'))
      return new GatewayTimeoutError('网关或上游请求超时'+detail,wait)
    return new TemporaryModelError('模型服务暂时不可用'+detail,wait)
  }
  return new UserError(label+(explanation[status]??'请检查模型服务配置'))
}

export async function httpFailure(response:Response):Promise<UserError>{
  // Only parse bounded error bodies for ambiguous statuses. In particular,
  // don't let a stalled error stream turn an authentication failure into a retry.
  if(!response.body||![400,422,429,500,502,504].includes(response.status)){
    await response.body?.cancel().catch(()=>{})
    return modelFailure(response)
  }
  let value:unknown
  const reader=response.body.getReader()
  // The status is already known. Don't wait a full generation timeout for
  // a gateway that has stopped sending its optional error detail.
  const cancel=()=>{void reader.cancel().catch(()=>{})}
  const timer=setTimeout(cancel,1000)
  try{
    const chunks=[]
    let bytes=0
    for(;;){
      const {value:chunk,done}=await reader.read()
      if(done)break
      bytes+=chunk.length
      if(bytes>16384){cancel();return modelFailure(response)}
      chunks.push(chunk)
    }
    const raw=Buffer.concat(chunks).toString()
    try {
      const body=JSON.parse(raw)
      value=body?.error??body
    }catch {value=raw}
  }catch{ /* Use status and headers even if the body was incomplete. */ }
  finally{clearTimeout(timer);reader.releaseLock()}
  return modelFailure(response,value)
}

export function transportFailure(error:unknown,signal:AbortSignal,seconds:number,headersReceived=false):UserError{
  if(error instanceof UserError)return error
  if(signal.aborted)return new ResponseTimeoutError('模型响应超时（单次 '+seconds+' 秒，'+
    (headersReceived?'接收正文未完成':'等待响应头')+'），请检查服务或调大超时时间')
  const code=errorCode(error instanceof Error?error.cause:null)??errorCode(error)
  if(typeof code==='string'){
    if(['ETIMEDOUT','UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT','UND_ERR_BODY_TIMEOUT'].includes(code))
      return new TemporaryModelError('模型服务连接或传输超时，请检查服务与网络')
    if(['ECONNRESET','ECONNREFUSED','ECONNABORTED','EPIPE','EAI_AGAIN','ENETUNREACH','EHOSTUNREACH',
      'UND_ERR_SOCKET','UND_ERR_RES_CONTENT_LENGTH_MISMATCH','ERR_STREAM_PREMATURE_CLOSE','Z_BUF_ERROR','Z_DATA_ERROR'].includes(code))
      return new TemporaryModelError('模型服务连接中断或暂时不可达，请检查服务与网络')
    if(code==='ERR_TLS_CERT_ALTNAME_INVALID')return new UserError('模型地址与证书中的主机名不匹配，请核对服务地址')
    if(code==='CERT_HAS_EXPIRED'||code==='CERT_NOT_YET_VALID')return new UserError('模型服务证书不在有效期内，请检查证书和系统时间')
    if(['SELF_SIGNED_CERT_IN_CHAIN','DEPTH_ZERO_SELF_SIGNED_CERT','UNABLE_TO_VERIFY_LEAF_SIGNATURE',
      'UNABLE_TO_GET_ISSUER_CERT_LOCALLY','UNABLE_TO_GET_ISSUER_CERT'].includes(code))
      return new UserError('模型证书链不受信任。请检查服务端证书链，或用 NODE_EXTRA_CA_CERTS 指定可信 CA 的 PEM 文件后重启服务')
  }
  return new UserError('无法连接模型服务，请检查地址、协议和网络。服务不跟随重定向')
}
