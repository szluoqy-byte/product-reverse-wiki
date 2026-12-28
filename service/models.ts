import type {Model,Settings,State} from '../shared/domain.ts';
import type {Body} from '../shared/http.ts';
import { randomUUID } from 'node:crypto';
import * as tls from 'node:tls';
import { Agent, fetch } from 'undici';
import { ensure, field, number, UserError, errorCode } from './util.ts';

export interface Message {
  role:string; content?:string|null; tool_call_id?:string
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
    timeout:number(data.timeout??120,5,600,'请求超时'),
    parallel:number(data.parallel??2,1,8,'连接并发上限')};
  if(old && !apiKey && old.hasKey===hasKey && old.model===model && old.endpoint===endpoint) {
    config.testedAt=old.testedAt;
  }
  return {config,apiKey};
}

export function selectModel(state:State, settings:Settings) {
  if(settings.mode!=='agent') return null;
  const id=settings.modelId||state.defaultModel;
  const model=state.models.find(m=>m.id===id);
  ensure(model,'请先选择模型连接，或在解析设置中添加连接');
  ensure(model.enabled,'模型连接已停用，请切换连接');
  ensure(!settings.localOnly||model.local,'此库仅允许本机模型，请重新选择连接');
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
let modelAgent:Agent|undefined;
function httpsAgent() {
  if(typeof tls.getCACertificates!=='function')return undefined;
  return modelAgent??=new Agent({connect:{
    ca:[...new Set([...tls.getCACertificates('default'),...tls.getCACertificates('system')])]
  }});
}

export class ContextLimitError extends UserError {
  constructor(){super('模型服务的上下文窗口不足，无法容纳当前任务。请检查服务端上下文设置或改用更长窗口的模型');}
}

// Read only small structured errors to distinguish context rejections from
// e.g. unsupported tools. Never propagate the upstream text to the job log.
async function contextRejected(response:Awaited<ReturnType<typeof fetch>>) {
  if(![400,422].includes(response.status)||!response.body){
    await response.body?.cancel();
    return response.status===413;
  }
  try {
    const parts=[];
    let bytes=0;
    for await(const part of response.body){
      bytes+=part.length;
      if(bytes>16384)return false;
      parts.push(part);
    }
    const body=JSON.parse(Buffer.concat(parts).toString());
    const error=body?.error??body;
    const message=typeof error==='string'?error:error?.message;
    return [error?.code,error?.type].some(code=>['context_length_exceeded','context_window_exceeded','context_size_exceeded'].includes(code))||
      typeof message==='string'&&/maximum context length|exceeds? (?:the )?(?:available |maximum )?context (?:window|length|size)|context (?:window|length) (?:is )?(?:too (?:small|long)|exceeded)|超出(?:模型)?上下文(?:长度|窗口)/i.test(message);
  } catch {return false;}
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
      dispatcher:url.startsWith('https:')?httpsAgent():undefined,
      body:JSON.stringify({model:connection.model,messages,...tools.length&&{tools},stream:false})});
    if(!response.ok) {
      if(await contextRejected(response))throw new ContextLimitError();
      const explanation:Record<number,string>={400:'请检查模型是否支持工具调用',401:'请检查 API Key',403:'请检查模型权限',
        404:'请检查地址前缀与模型名称',429:'请求过多或额度不足，请降低并行度或检查额度'};
      throw new UserError('模型请求失败（HTTP '+response.status+'）'+(explanation[response.status]??'，请稍后重试'));
    }
    const chunks=[];
    let bytes=0;
    ensure(response.body,'接口未返回 Chat Completions 消息，请检查服务地址');
    for await (const chunk of response.body) {
      bytes+=chunk.length;
      ensure(bytes<=8*1024*1024,'模型单次响应过大，请缩小任务范围');
      chunks.push(chunk);
    }
    let result:{choices?:{message?:Message;finish_reason?:string}[];usage?:{total_tokens?:number}};
    try { result=JSON.parse(Buffer.concat(chunks).toString()); }
    catch { throw new UserError('模型响应不是有效的 JSON，请检查接口协议'); }
    const item=result?.choices?.[0];
    ensure(item?.message,'接口未返回 Chat Completions 消息，请检查服务地址');
    ensure(item.finish_reason!=='length','模型输出达到长度限制，请减小读取范围或增加服务端输出上限');
    const total=result?.usage?.total_tokens;
    return {message:item.message, tokens:typeof total==="number"&&Number.isSafeInteger(total)&&total>=0?total:null};
  } catch(error) {
    if(error instanceof UserError) throw error;
    if(signal.aborted) throw new UserError('模型响应超时，请检查服务或调大超时时间');
    const code=errorCode(error instanceof Error?error.cause:error);
    if(code==='ERR_TLS_CERT_ALTNAME_INVALID')throw new UserError('模型地址与证书中的主机名不匹配，请核对服务地址');
    if(code==='CERT_HAS_EXPIRED'||code==='CERT_NOT_YET_VALID')throw new UserError('模型服务证书不在有效期内，请检查证书和系统时间');
    if(typeof code==='string'&&['SELF_SIGNED_CERT_IN_CHAIN','DEPTH_ZERO_SELF_SIGNED_CERT','UNABLE_TO_VERIFY_LEAF_SIGNATURE',
      'UNABLE_TO_GET_ISSUER_CERT_LOCALLY','UNABLE_TO_GET_ISSUER_CERT'].includes(code))
      throw new UserError('模型证书链不受信任。请检查服务端证书链，或用 NODE_EXTRA_CA_CERTS 指定可信 CA 的 PEM 文件后重启服务');
    throw new UserError('无法连接模型服务，请检查地址、协议和网络。服务不跟随重定向');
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
