import { modelTimeoutSeconds, type Model, type Settings, type State } from '../shared/domain.ts';
import type {Body} from '../shared/http.ts';
import { randomUUID } from 'node:crypto';
import * as tls from 'node:tls';
import { Agent, fetch } from 'undici';
import { ensure, field, number, UserError } from './util.ts';
import { httpFailure, modelFailure, OutputLimitError, TemporaryModelError, transportFailure } from './model-errors.ts';
export { ContextLimitError } from './model-errors.ts';

export interface Message {
  role:string; content?:string|null; tool_call_id?:string; refusal?:string|null
  tool_calls?: {id:string;function:{name:string;arguments:string}}[]
}

function parseURL(raw:string) {
  let url;
  try { url=new URL(raw); } catch { throw new UserError('请输入完整的模型服务地址，包含协议和接口前缀'); }
  const local=['127.0.0.1','localhost','[::1]'].includes(url.hostname);
  ensure(url.protocol==='https:' || url.protocol==='http:','模型服务地址仅支持 HTTP 或 HTTPS');
  ensure(!url.username && !url.password && !url.search && !url.hash, '请勿在模型服务地址中携带密码、参数或片段');
  return {local,endpoint:url.href.replace(/\/+$/,'').replace(/\/chat\/completions$/,'')};
}

export function modelConfig(data:Body<"saveModel">, old:Model|null) {
  const {endpoint,local}=parseURL(field(data.endpoint,'模型服务地址',1024));
  const name=field(data.name,'连接名称');
  const model=field(data.model,'模型名称',200);
  const apiKey=field(data.apiKey,'API Key',4096,true);
  ensure(!apiKey || /^[\x21-\x7e]+$/.test(apiKey),'请检查 API Key，不能含空格或换行');
  const hasKey=!!apiKey || (!!old?.hasKey && !data.clearKey);
  if(old && old.endpoint!==endpoint && hasKey) {
    ensure(apiKey,'服务地址已变更，请重新输入 API Key 或选择清除凭据');
  }
  const config:Model={id:old?.id??randomUUID(),name,endpoint,local,model,hasKey,
    revision:(old?.revision??0)+1,enabled:data.enabled!==false,
    timeout:number(data.timeout??old?.timeout??modelTimeoutSeconds.default,modelTimeoutSeconds.min,modelTimeoutSeconds.max,'请求超时'),
    parallel:number(data.parallel??2,1,8,'连接并发上限')};
  if(old && !apiKey && old.hasKey===hasKey && old.model===model && old.endpoint===endpoint) {
    config.testedAt=old.testedAt;
    if(old.name===config.name && old.enabled===config.enabled && old.parallel===config.parallel)
      config.resumeRevision=old.resumeRevision??old.revision;
  }
  return {config,apiKey};
}

export function selectModel(state:State, settings:Settings) {
  if(settings.mode!=='agent') return null;
  const id=settings.modelId||state.defaultModel;
  const model=state.models.find(m=>m.id===id);
  ensure(model,'请在新建任务中选择或添加模型连接');
  ensure(model.enabled,'模型连接已停用，请切换连接');
  ensure(!settings.localOnly||model.local,'仅允许本机模型，请重新选择连接');
  ensure(model.testedAt,'请先测试模型连接，确认工具调用可用');
  return model;
}

export function tool(name:string,description:string,properties:Record<string,unknown>,required=Object.keys(properties)) {
  return {type:'function',function:{name,description,parameters:{
    type:'object',properties,required,additionalProperties:false
  }}};
}

// Share the pool across probes and completions in this thread. Keep enterprise
// trust roots scoped to model calls and preserve Node's default and extra CAs.
// The per-attempt AbortSignal covers headers and the entire body. Do not
// preempt longer user deadlines with an independent 300 s idle timeout.
const timing={headersTimeout:0,bodyTimeout:0};
const defaultAgent=new Agent(timing);
let secureAgent:Agent|undefined;
function modelAgent(url:string) {
  if(!url.startsWith('https:')||typeof tls.getCACertificates!=='function')return defaultAgent;
  return secureAgent??=new Agent({...timing,connect:{
    ca:[...new Set([...tls.getCACertificates('default'),...tls.getCACertificates('system')])]
  }});
}

// Do not return the upstream response body on error. Proxies sometimes include
// authorization headers or a copy of the submitted source in their error pages.
export async function complete(connection:Model,key:string,messages:Message[],tools:ReturnType<typeof tool>[]) {
  const url=connection.endpoint+'/chat/completions';
  const headers:Record<string,string>={'content-type':'application/json'};
  if(key) headers.authorization='Bearer '+key;
  const signal=AbortSignal.timeout(connection.timeout*1000);
  try {
    const response=await fetch(url,{method:'POST',redirect:'error',signal,headers,
      dispatcher:modelAgent(url),
      body:JSON.stringify({model:connection.model,messages,...tools.length&&{tools},stream:false})});
    if(!response.ok) throw await httpFailure(response);
    const chunks=[];
    let bytes=0;
    if(!response.body)throw new TemporaryModelError('模型服务返回了空响应');
    for await (const chunk of response.body) {
      bytes+=chunk.length;
      ensure(bytes<=8*1024*1024,'模型单次响应过大，请缩小任务范围');
      chunks.push(chunk);
    }
    let result:{error?:unknown;choices?:{message?:Message;finish_reason?:string}[];usage?:{total_tokens?:number}};
    try { result=JSON.parse(new TextDecoder('utf8',{fatal:true}).decode(Buffer.concat(chunks))); }
    catch { throw new TemporaryModelError('模型响应为空或不是有效的 JSON，请检查接口协议'); }
    if(result?.error)throw modelFailure(response,result.error);
    ensure(Array.isArray(result?.choices),'接口未返回 Chat Completions 消息，请检查服务地址');
    const item=result.choices[0];
    if(item?.finish_reason==='length'||item?.finish_reason==='max_tokens')throw new OutputLimitError();
    ensure(item?.finish_reason!=='content_filter'&&!item?.message?.refusal,'模型服务拒绝交付内容，请核查输入范围和模型服务设置');
    if(!item?.message||item.finish_reason==='error')throw new TemporaryModelError('模型服务未交付完整消息');
    const {tool_calls}=item.message;
    const parts:unknown=item.message.content;
    if(Array.isArray(parts)){
      ensure(!parts.some(p=>p?.type==='refusal'),'模型服务拒绝交付内容，请核查输入范围和模型服务设置');
      if(parts.some(p=>p?.type!=='text'||typeof p.text!=='string'))throw new TemporaryModelError('模型返回了无法识别的正文片段');
      item.message.content=parts.map(p=>p.text).join('');
    }else if(parts!=null&&typeof parts!=='string')throw new TemporaryModelError('模型返回的正文格式无效');
    const {content}=item.message;
    if(item.finish_reason==='tool_calls'&&!tool_calls?.length)throw new TemporaryModelError('模型未交付工具调用');
    if(tool_calls!=null&&(!Array.isArray(tool_calls)||tool_calls.some(c=>typeof c?.id!=='string'||!c.id||
      typeof c.function?.name!=='string'||!c.function.name||typeof c.function.arguments!=='string')))
      throw new TemporaryModelError('模型返回的工具调用不完整');
    if(tool_calls?.length&&new Set(tool_calls.map(c=>c.id)).size!==tool_calls.length)
      throw new TemporaryModelError('模型返回了重复的工具调用编号');
    if(!tool_calls?.length&&(content==null||typeof content==='string'&&!content.trim()))
      throw new TemporaryModelError('模型未交付有效正文');
    const total=result?.usage?.total_tokens;
    return {message:item.message, tokens:typeof total==="number"&&Number.isSafeInteger(total)&&total>=0?total:null};
  } catch(error) {
    throw transportFailure(error,signal,connection.timeout);
  }
}

export async function probe(connection:Model,key:string) {
  const tools=[tool('check_connection','请将 status 填为 ok',{status:{type:'string',enum:['ok']}})];
  const messages:Message[]=[{role:'user',content:'Call check_connection once with status "ok". After receiving its reply, output only the JSON object {"ok":true}.'}];
  const first=await complete(connection,key,messages,tools);
  const calls=first.message.tool_calls??[];
  let valid=false;
  try { valid=calls.length===1 && !!calls[0].id && calls[0].function.name==='check_connection' &&
    JSON.parse(calls[0].function.arguments).status==='ok'; } catch {}
  ensure(valid,'模型可达，但工具调用未通过。请选用支持 Chat Completions 工具调用的模型');
  messages.push(first.message,{role:'tool',tool_call_id:calls[0].id,content:'{"status":"ok"}'});
  const second=await complete(connection,key,messages,tools);
  try { valid=parseJSON<{ok:boolean}>(second.message.content).ok===true; } catch { valid=false; }
  ensure(valid,'工具调用成功，但模型未按要求返回 JSON');
  return {tokens:first.tokens==null||second.tokens==null?null:first.tokens+second.tokens};
}

export function parseJSON<T=unknown>(text:string|null|undefined):T {
  ensure(typeof text==="string","请返回 JSON 对象");
  return JSON.parse(text.trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,''));
}
