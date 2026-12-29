import type {Response} from 'undici'
import type {Message} from './models.ts'
import {modelFailure,TemporaryModelError} from './model-errors.ts'
import {ensure,UserError} from './util.ts'

export interface ChatReply {
  error?:unknown
  choices?:{message?:Message;finish_reason?:string}[]
  usage?:{total_tokens?:number}
}

type Call={id:string;type:'function';function:{name:string;arguments:string}}
type Choice={message:Message;calls:Map<number,Call>;finish_reason?:string}

function valid(value:unknown):asserts value{
  if(!value)throw new TemporaryModelError('模型服务返回的流式分片格式异常，请检查 Chat Completions 接口')
}
function record(value:unknown):value is Record<string,unknown>{
  return !!value&&typeof value==='object'&&!Array.isArray(value)
}
function index(value:unknown){
  if(value===undefined)return 0
  valid(typeof value==='number'&&Number.isSafeInteger(value)&&value>=0)
  return value
}
function text(value:unknown){
  valid(value==null||typeof value==='string')
  return value??''
}

// Buffer only complete SSE events. Fragments of the same tool can be interleaved
// with other calls, and HTTP chunks can split UTF-8, CRLF or JSON anywhere.
class ChatStream {
  readonly choices=new Map<number,Choice>()
  usage?:ChatReply['usage']
  done=false
  private data:string[]=[]
  private errorEvent=false
  private readonly response:Response
  constructor(response:Response){this.response=response}

  line(raw:string){
    const line=raw.trim()
    if(!line)this.dispatch()
    else if(line.startsWith('data:')){
      const value=line.slice(5).trimStart()
      if(this.data.at(-1)?.endsWith('}')&&(value.startsWith('{')||value==='[DONE]'))this.dispatch()
      this.data.push(value)
      if(value==='[DONE]')this.dispatch()
    }else if(line.startsWith('event:')){
      this.errorEvent=line.slice(6).trim()==='error'
    }else if(line.startsWith('{')||line.startsWith('[')){
      throw new UserError('接口未返回流式响应，请选择「非流式」或检查网关配置')
    }else valid(/^(?::|id:|retry:)/.test(line))
  }

  private dispatch(){
    const data=this.data.join('\n')
    this.data=[]
    if(this.errorEvent){
      let error
      try { error=JSON.parse(data) } catch {}
      if(error?.error||error?.code)throw modelFailure(this.response,error.error??error)
      throw new TemporaryModelError('模型服务在流式响应中返回了错误')
    }
    if(!data.trim())return
    if(data==='[DONE]'){this.done=true;return}
    let chunk:unknown
    try { chunk=JSON.parse(data) } catch {valid(false)}
    valid(record(chunk))
    if(chunk.error!=null)throw modelFailure(this.response,chunk.error)
    if(chunk.usage!=null){
      valid(record(chunk.usage))
      this.usage=chunk.usage
    }
    valid(Array.isArray(chunk.choices)||chunk.choices===undefined&&!!chunk.usage)
    for(const part of chunk.choices??[]){
      valid(record(part))
      const i=index(part.index)
      const choice:Choice=this.choices.get(i)??{message:{role:'assistant',content:null},calls:new Map()}
      this.choices.set(i,choice)
      const delta=part.delta??(part.finish_reason?{}:null)
      valid(record(delta))
      for(const field of ['content','refusal'] as const){
        if(delta[field]!=null)choice.message[field]=(choice.message[field]??'')+text(delta[field])
      }
      if(delta.tool_calls!=null){
        valid(Array.isArray(delta.tool_calls))
        for(const piece of delta.tool_calls){
          valid(record(piece))
          const key=index(piece.index)
          const call:Call=choice.calls.get(key)??{id:'',type:'function',function:{name:'',arguments:''}}
          if(piece.id){
            valid(!call.id||call.id===piece.id)
            call.id=text(piece.id)
          }
          valid(!piece.type||piece.type==='function')
          if(piece.function!=null){
            valid(record(piece.function))
            call.function.name+=text(piece.function.name)
            call.function.arguments+=text(piece.function.arguments)
          }
          choice.calls.set(key,call)
        }
      }
      if(part.finish_reason!=null)choice.finish_reason=text(part.finish_reason)
    }
  }

  result():ChatReply{
    this.dispatch()
    if(!this.done&&[...this.choices.values()].some(c=>!c.finish_reason))
      throw new TemporaryModelError('模型服务的流式响应提前中断，未收到结束标记')
    valid(this.choices.size)
    const choices=[...this.choices].sort(([a],[b])=>a-b).map(([,choice])=>{
      const {message,calls,finish_reason}=choice
      if(calls.size)message.tool_calls=[...calls].sort(([a],[b])=>a-b).map(([,call])=>call)
      return {message,finish_reason}
    })
    return {choices,usage:this.usage}
  }
}

export async function readChatReply(response:Response,stream:boolean):Promise<ChatReply>{
  if(!response.body)throw new TemporaryModelError('模型服务返回了空响应')
  const sse=stream?new ChatStream(response):null
  const decoder=new TextDecoder('utf-8',{fatal:true})
  let bytes=0,pending='',afterCR=false,mode:'json'|'sse'|undefined
  const decode=(chunk?:Uint8Array)=>{
    try {return decoder.decode(chunk,{stream:!!chunk})}
    catch {throw new TemporaryModelError('模型响应包含不完整的 UTF-8 字符')}
  }
  for await(const chunk of response.body){
    bytes+=chunk.length
    ensure(bytes<=8*1024*1024,'模型单次响应过大，请缩小任务范围')
    let block=decode(chunk)
    // A gateway may return an ordinary JSON error with HTTP 200 even when
    // streaming was requested. Keep its retry classification and wait hints.
    if(!mode&&block.trimStart())mode=/^\s*[\[{]/.test(block)?'json':'sse'
    if(!sse||mode==='json'){pending+=block;continue}
    if(!block)continue
    if(afterCR&&block.startsWith('\n'))block=block.slice(1)
    afterCR=block.endsWith('\r')
    const lines=block.split(/\r\n|\r|\n/)
    lines[0]=pending+lines[0]
    pending=lines.pop()!
    for(const line of lines){
      sse.line(line)
      if(sse.done)return sse.result()
    }
  }
  pending+=decode()
  if(sse&&mode!=='json'){
    if(pending)sse.line(pending)
    return sse.result()
  }
  if(/^\s*(?:data:|event:)/.test(pending))throw new UserError('接口返回了流式响应，请选择「流式」或检查网关配置')
  let result:ChatReply
  try {result=JSON.parse(pending)}
  catch {throw new TemporaryModelError('模型响应为空或不是有效的 JSON，请检查接口协议')}
  if(stream&&!result?.error)throw new UserError('接口未返回流式响应，请选择「非流式」或检查网关配置')
  return result
}
