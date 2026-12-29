import {randomUUID} from 'node:crypto'
import {isDeepStrictEqual} from 'node:util'
import {modelRuntime,type Model} from '../shared/domain.ts'
import type {Body} from '../shared/http.ts'
import {ensure,field,number,UserError} from './util.ts'

// Kept out of Model: that object is also included in task snapshots and the public catalog.
export interface ModelAccess {
  key:string
  headers:Record<string,string>
  requestParameters:Record<string,unknown>
}
export const emptyAccess=():ModelAccess=>({key:'',headers:{},requestParameters:{}})
export type AccessInput=ModelAccess|string

// Same split as the diagnostics workbench: connection options cannot change
// the messages, tool protocol, transport or output budget of a workflow.
const reserved=new Set([
  'model','messages','input','prompt','stream','stream_options','n','max_tokens','max_completion_tokens',
  'response_format','tools','tool_choice','parallel_tool_calls','functions','function_call','api_key',
  'api_base','base_url','url','headers','extra_headers','authorization','extra_body','extra_query','timeout'
])
const transportHeaders=new Set(['host','connection','content-length','transfer-encoding','upgrade','keep-alive',
  'trailer','te','expect','proxy-connection','proxy-authorization','x-wiki-client','__proto__','constructor','prototype'])
const secretName=/auth|key|token|secret|password|passwd|passphrase|pwd|credential|cookie|session|signature|jwt|csrf|bearer|(?:^|[-_])(?:sign|ticket)(?:$|[-_])/i
const secretPrefix=/^(?:bearer |basic |digest |apikey |sk-|eyj)/i

export function editableHeaders({key,headers}:ModelAccess) {
  return Object.fromEntries(Object.entries(headers).map(([name,value])=>
    [name,secretName.test(name)||secretPrefix.test(value)||key&&value.includes(key)?null:value]))
}

function resolveHeaders(submitted:Body<'saveModel'>['headers'],stored:ModelAccess,moved:boolean) {
  const old=new Map(Object.entries(stored.headers).map(([k,v])=>[k.toLowerCase(),v]))
  if(!submitted){
    ensure(!moved||!old.size,'接口地址已变更，请重新填写自定义 Header 或使用 {} 清空')
    return stored.headers
  }
  const entries=Object.entries(submitted)
  ensure(entries.length<=40,'自定义 Header 最多 40 项')
  const seen=new Set<string>()
  return Object.fromEntries(entries.map(([raw,item])=>{
    const name=raw.trim(),lower=name.toLowerCase()
    ensure(/^[!#$%&'*+.^_`|~0-9A-Za-z-]{1,200}$/.test(name)&&!seen.has(lower),'自定义 Header 名称无效或重复')
    ensure(!transportHeaders.has(lower),'不能覆盖传输协议或工作区管理使用的 Header')
    seen.add(lower)
    if(item===null){
      ensure(!moved,'接口地址已变更，请重新填写自定义 Header 或使用 {} 清空')
      ensure(old.has(lower),'找不到要保留的 Header，请重新打开配置或填写新值')
      return [name,old.get(lower)!]
    }
    ensure(item.length<=4096&&/^[\x20-\x7e]*$/.test(item),'自定义 Header 值应为可打印 ASCII 字符且不超过 4096 字符')
    return [name,item.trim()]
  }))
}

function validateParameters(params:ModelAccess['requestParameters'],key:string){
  for(const name of Object.keys(params)){
    ensure(name&&name===name.trim(),'自定义请求参数名称不能为空或包含首尾空格')
    const lower=name.toLowerCase()
    ensure(!reserved.has(lower),'该请求参数由系统管理，不能覆盖 '+lower)
  }
  // Accept provider-specific arrays and nested JSON (e.g. thinking or chat_template_kwargs).
  function check(value:unknown,depth:number){
    ensure(depth<=32,'自定义请求参数嵌套过深')
    if(value&&typeof value==='object'){
      for(const [name,child] of Object.entries(value)){
        ensure(!/^(?:__proto__|prototype|constructor|api[-_]?key|authorization|access[-_]?token|password|secret|cookie)$/i.test(name),
          '自定义请求参数包含保留字段，凭据请填写在 API 密钥或鉴权 Header 中')
        check(child,depth+1)
      }
    }else{
      ensure(typeof value!=='number'||Number.isFinite(value),'自定义请求参数包含无效数值')
      ensure(!key||value!==key,'请勿在自定义请求参数中填写 API 密钥')
    }
  }
  check(params,0)
}

function parseURL(raw:string) {
  let url
  try { url=new URL(raw) } catch { throw new UserError('请输入完整的模型服务地址，包含协议和接口前缀') }
  const local=['127.0.0.1','localhost','[::1]'].includes(url.hostname)
  ensure(/^https?:\/\//i.test(raw)&&!/[\s\\]/.test(raw),'模型服务地址仅支持有效的 HTTP 或 HTTPS 地址')
  ensure(!url.username&&!url.password&&!/[?#]/.test(raw),'请勿在模型服务地址中携带密码、参数或片段')
  return {local,endpoint:url.href.replace(/\/+$/,'').replace(/\/chat\/completions$/,'').replace(/\/+$/,'')}
}

export function modelConfig(data:Body<'saveModel'>,old:Model|null,stored=emptyAccess()) {
  const {endpoint,local}=parseURL(field(data.endpoint,'模型服务地址',2048))
  const model=field(data.model,'模型名称',200)
  const name=field(data.name,'配置名称',100,true)||Array.from(model).slice(0,100).join('')
  const apiKey=field(data.apiKey,'API Key',4096,true)
  ensure(!apiKey||/^[\x21-\x7e]+$/.test(apiKey),'请检查 API Key，不能含空格或换行')
  const moved=!!old&&old.endpoint!==endpoint
  ensure(!moved||!old.hasKey||apiKey||data.clearKey,'服务地址已变更，请重新输入 API Key 或选择清除凭据')
  const key=apiKey||(data.clearKey?'':stored.key)
  const headers=resolveHeaders(data.headers,stored,moved)
  const requestParameters=data.requestParameters??stored.requestParameters
  validateParameters(requestParameters,key)
  const access={key,headers,requestParameters}
  const runtime=(id:keyof typeof modelRuntime)=>{
    const {min,max,default:fallback}=modelRuntime[id]
    const raw=data[id]===undefined?old?.[id]??fallback:data[id]
    const label={timeout:'请求超时',parallel:'模型请求并发上限',maxTokens:'单次输出上限',maxRetries:'请求重试次数'}[id]
    return raw===null?undefined:number(raw,min,max,label)
  }
  const config:Model={id:old?.id??randomUUID(),name,endpoint,local,model,hasKey:!!key,
    revision:(old?.revision??0)+1,enabled:data.enabled??old?.enabled??true,
    stream:data.stream??old?.stream??false,hasHeaders:!!Object.keys(headers).length,
    parameterCount:Object.keys(requestParameters).length,timeout:runtime('timeout')!,parallel:runtime('parallel')!,
    maxRetries:runtime('maxRetries'),maxTokens:runtime('maxTokens')}
  if(old&&!moved&&old.model===model&&!!old.stream===config.stream&&old.maxTokens===config.maxTokens&&
    isDeepStrictEqual(stored,access)){
    config.testedAt=old.testedAt
    if(old.name===name&&old.enabled===config.enabled&&old.parallel===config.parallel&&
      (old.maxRetries??modelRuntime.maxRetries.default)===config.maxRetries)
      config.resumeRevision=old.resumeRevision??old.revision
  }
  return {config,access}
}
