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

// A server may send delay seconds or an HTTP date. Never retry earlier than
// requested. Release the single local queue if the requested wait is too long.
function retryAfter(header:string|null){
  if(!header)return 0
  if(/^\d+(?:\.\d+)?$/.test(header))return Math.ceil(Number(header)*1000)
  const at=Date.parse(header)
  return Number.isFinite(at)?Math.max(0,at-Date.now()):0
}

export function retryDelay(error:TemporaryModelError,attempt:number){
  const backoff=1000*2**(attempt-1)
  return Math.max(error.retryAfterMs,backoff+Math.floor(Math.random()*backoff/4))
}

// Read only bounded error payloads. Proxy errors may contain credentials and
// excerpts of the prompt. Do not forward them to the job, model or UI.
async function rejection(response:Response){
  if(!response.body||![400,422,429].includes(response.status)){
    await response.body?.cancel()
    return
  }
  try{
    const chunks=[]
    let bytes=0
    for await(const chunk of response.body){
      bytes+=chunk.length
      if(bytes>16384)return
      chunks.push(chunk)
    }
    const body=JSON.parse(Buffer.concat(chunks).toString())
    const error=body?.error??body
    const message=typeof error==='string'?error:error?.message
    const codes=[error?.code,error?.type]
    if(response.status===429){
      if(codes.some(c=>['insufficient_quota','billing_hard_limit_reached','insufficient_balance'].includes(c))||
        typeof message==='string'&&/insufficient (?:quota|balance)|exceeded your current quota|余额不足|额度已用尽/i.test(message))return 'quota'
    }else if(codes.some(c=>['context_length_exceeded','context_window_exceeded','context_size_exceeded'].includes(c))||
      typeof message==='string'&&/maximum context length|exceeds? (?:the )?(?:available |maximum )?context (?:window|length|size)|context (?:window|length) (?:is )?(?:too (?:small|long)|exceeded)|超出(?:模型)?上下文(?:长度|窗口)/i.test(message))return 'context'
  }catch{ /* Fall back to status alone. */ }
}

export async function httpFailure(response:Response):Promise<UserError>{
  const {status}=response
  const kind=await rejection(response)
  if(status===413||kind==='context')return new ContextLimitError()
  const label='模型请求失败（HTTP '+status+'），'
  if(kind==='quota')return new UserError(label+'可用额度不足，请检查模型服务余额和配额')
  if([408,429,500,502,503,504,529].includes(status)){
    const wait=retryAfter(response.headers.get('retry-after'))
    if(wait>300000)return new UserError(label+'服务要求等待超过 5 分钟，请稍后重试')
    const reason=status===429?'模型服务限流':status===408||status===504?'网关或上游请求超时':'模型服务暂时不可用'
    return new TemporaryModelError(reason+'（HTTP '+status+'）',wait)
  }
  const explanation:Record<number,string>={400:'请检查模型是否支持工具调用',401:'请检查 API Key',403:'请检查模型权限',
    404:'请检查地址前缀与模型名称',422:'请检查模型和请求参数是否兼容'}
  return new UserError(label+(explanation[status]??'请检查模型服务配置'))
}

export function transportFailure(error:unknown,signal:AbortSignal,seconds:number):UserError{
  if(error instanceof UserError)return error
  if(signal.aborted)return new TemporaryModelError('模型响应超时（单次 '+seconds+' 秒），请检查服务或调大超时时间')
  const code=errorCode(error instanceof Error?error.cause:null)??errorCode(error)
  if(typeof code==='string'){
    if(['ETIMEDOUT','UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT','UND_ERR_BODY_TIMEOUT'].includes(code))
      return new TemporaryModelError('模型服务连接或传输超时，请检查服务与网络')
    if(['ECONNRESET','ECONNREFUSED','EPIPE','EAI_AGAIN','ENETUNREACH','EHOSTUNREACH','UND_ERR_SOCKET','UND_ERR_RES_CONTENT_LENGTH_MISMATCH'].includes(code))
      return new TemporaryModelError('模型服务连接中断或暂时不可达，请检查服务与网络')
    if(code==='ERR_TLS_CERT_ALTNAME_INVALID')return new UserError('模型地址与证书中的主机名不匹配，请核对服务地址')
    if(code==='CERT_HAS_EXPIRED'||code==='CERT_NOT_YET_VALID')return new UserError('模型服务证书不在有效期内，请检查证书和系统时间')
    if(['SELF_SIGNED_CERT_IN_CHAIN','DEPTH_ZERO_SELF_SIGNED_CERT','UNABLE_TO_VERIFY_LEAF_SIGNATURE',
      'UNABLE_TO_GET_ISSUER_CERT_LOCALLY','UNABLE_TO_GET_ISSUER_CERT'].includes(code))
      return new UserError('模型证书链不受信任。请检查服务端证书链，或用 NODE_EXTRA_CA_CERTS 指定可信 CA 的 PEM 文件后重启服务')
  }
  return new UserError('无法连接模型服务，请检查地址、协议和网络。服务不跟随重定向')
}
