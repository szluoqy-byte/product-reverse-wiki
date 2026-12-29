import type {Model,Settings,State} from '../shared/domain.ts';
import {emptyAccess,type AccessInput} from './model-options.ts';
import {readChatReply} from './model-stream.ts';
export {modelConfig} from './model-options.ts';
import * as tls from 'node:tls';
import { Agent, fetch } from 'undici';
import { ensure } from './util.ts';
import { httpFailure, modelFailure, OutputLimitError, TemporaryModelError, transportFailure } from './model-errors.ts';
export { ContextLimitError } from './model-errors.ts';

export interface Message {
  role:string; content?:string|null; tool_call_id?:string; refusal?:string|null
  tool_calls?: {id:string;function:{name:string;arguments:string}}[]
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
export async function complete(connection:Model,access:AccessInput,messages:Message[],tools:ReturnType<typeof tool>[],
  usage?:(tokens:number)=>void) {
  const url=connection.endpoint+'/chat/completions';
  const headers:Record<string,string>={'content-type':'application/json'};
  const {key,headers:overrides,requestParameters}=typeof access==='string'?{...emptyAccess(),key:access}:access;
  const stream=!!connection.stream;
  if(key)headers.authorization='Bearer '+key;
  if(stream)headers.accept='text/event-stream';
  for(const [name,value] of Object.entries(overrides))headers[name.toLowerCase()]=value;
  const signal=AbortSignal.timeout(connection.timeout*1000);
  let headersReceived=false;
  try {
    const response=await fetch(url,{method:'POST',redirect:'error',signal,headers,
      dispatcher:modelAgent(url),
      body:JSON.stringify({...requestParameters,model:connection.model,messages,...tools.length&&{tools},
        ...connection.maxTokens&&{max_tokens:connection.maxTokens},stream,...stream&&{stream_options:{include_usage:true}}})});
    headersReceived=true;
    if(!response.ok) throw await httpFailure(response);
    const result=await readChatReply(response,stream);
    const total=result?.usage?.total_tokens;
    const tokens=typeof total==='number'&&Number.isSafeInteger(total)&&total>=0?total:null;
    if(tokens!=null)usage?.(tokens);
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
    return {message:item.message, tokens};
  } catch(error) {
    throw transportFailure(error,signal,connection.timeout,headersReceived);
  }
}

export async function probe(connection:Model,access:AccessInput) {
  // An interactive protocol check has a shorter deadline than a full extraction.
  const target={...connection,timeout:Math.min(25,connection.timeout)};
  const tools=[tool('check_connection','请将 status 填为 ok',{status:{type:'string',enum:['ok']}})];
  const messages:Message[]=[{role:'user',content:'Call check_connection once with status "ok". After receiving its reply, output only the JSON object {"ok":true}.'}];
  const first=await complete(target,access,messages,tools);
  const calls=first.message.tool_calls??[];
  let valid=false;
  try { valid=calls.length===1 && !!calls[0].id && calls[0].function.name==='check_connection' &&
    JSON.parse(calls[0].function.arguments).status==='ok'; } catch {}
  ensure(valid,'模型可达，但工具调用未通过。请选用支持 Chat Completions 工具调用的模型');
  messages.push(first.message,{role:'tool',tool_call_id:calls[0].id,content:'{"status":"ok"}'});
  const second=await complete(target,access,messages,tools);
  try { valid=parseJSON<{ok:boolean}>(second.message.content).ok===true; } catch { valid=false; }
  ensure(valid,'工具调用成功，但模型未按要求返回 JSON');
  return {tokens:first.tokens==null||second.tokens==null?null:first.tokens+second.tokens};
}

export function parseJSON<T=unknown>(text:string|null|undefined):T {
  ensure(typeof text==="string","请返回 JSON 对象");
  return JSON.parse(text.trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,''));
}
