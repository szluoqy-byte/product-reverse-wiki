import {acceptOwners} from './owner-fixture.ts'
import type * as Wiki from '../shared/knowledge.ts';
// Deliberately deterministic HTTP peer for protocol and failure-path tests.
// The production service has no dependency on this fixture.
import { createServer } from 'node:http';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';

function call(name:string,args:Wiki.Payload,n:number=1) {
  return {id:'call-'+n,type:'function',function:{name,arguments:JSON.stringify(args)}};
}
const calls=(...tool_calls:Wiki.Payload[])=>({content:null,tool_calls});
const answer=(value:unknown)=>({content:JSON.stringify(value)});
const source={repo:'app',path:'src/index.js'};
const text=(content:string)=>({content});

export function firstNumber(prompt:string) {
  const text=prompt.split('本批原稿，行号带 * 的标题或空缺不得引用').at(-1)!;
  return /^(\d+)\|/m.exec(text)?.[1]??'1';
}

export async function provider(t:import('node:test').TestContext,port:number=0) {
  const requests:Wiki.Payload[]=[];
  const control:Wiki.Payload & {requests:Wiki.Payload[]}={requests};
  const server=createServer(async (req,res)=>{
    let raw='';
    req.setEncoding('utf8');
    for await (const part of req)raw+=part;
    const body=JSON.parse(raw);
    const {tools,messages}=body;
    const phase=tools?.[0]?.function.name==='check_connection'?'probe':JSON.parse(messages[1].content).phase;
    requests.push({phase,body,auth:req.headers.authorization,path:req.url,headers:req.headers});
    if(control.intercept?.(phase,res))return;
    if(control.pause===phase)return;
    if(control.fail===phase){
      res.writeHead(401);res.end('UNSAFE '+req.headers.authorization);return;
    }
    let message;
    const received=messages.some((m:Wiki.Payload)=>m.role==='tool');
    if(phase==='probe')message=received?answer({ok:true}):calls(call('check_connection',{status:'ok'}));
    else if(phase==='plan'&&control.plan){
      message=control.plan(messages);
      if(message.status){
        res.writeHead(message.status);res.end(JSON.stringify({error:message.error}));return;
      }
    }else if(phase==='plan'){
      message=received||control.skipRead?text('按商品目录自主梳理'):calls(
        call('read_source',{...source,start:1,limit:control.limit??1}),
        call('read_source',{repo:'app',path:'private.txt'},2),
        call('list_files',{},3));
    }else{
      const {name,input}=JSON.parse(messages[1].content);
      if(phase==='write'&&control.writer)message=control.writer({name,input,messages})
      else if(phase==='write'&&name==='part-1-scan')message=text(
        control.write??'showItems 查看商品名称 F1:1\n? F1:1 `showItems` 名称来源')
      else if(phase==='write')message=text(['part-1','part-1-actions','part-4-edit'].includes(name)?
        control.write??'showItems 查看商品名称 F1:1':'# '+name);
      else if(phase==='review'&&name==='review-1-support-1')message=text('1|查|showItems')
      else if(phase==='review'&&name==='review-1-trace-1')message=text('1|原')
      else if(phase==='review')message=text(control.revise&&name==='review'?
        '=1 商品目录 showItems 查看商品名称 F1:1':'OK');
      else if(phase==='map')message=control.illegalTool?calls(call('read_source',source)):
        text(acceptOwners({name,prompt:input})??(typeof control.map==='function'?control.map(input):control.map)??firstNumber(input)+'|K|目录/商品展示|查看商品名称|'+(input.includes('商品目录 showItems')?'商品目录 showItems':'showItems'));
      else throw Error('Unexpected model phase '+phase);
    }
    const result:Wiki.Payload={choices:[{message:{role:'assistant',...message}}],usage:{total_tokens:13}};
    if(control.noUsage===phase)delete result.usage;
    if(body.stream){
      res.writeHead(200,{'content-type':'text/event-stream'});
      const send=(data:unknown)=>res.write('data: '+JSON.stringify(data)+'\r\n\r\n');
      const delta=(part:unknown,finish_reason:string|null=null)=>send({choices:[{index:0,delta:part,finish_reason}]});
      const {tool_calls,content}=result.choices[0].message;
      delta({role:'assistant',content:null});
      if(tool_calls){
        delta({tool_calls:tool_calls.map((c:Wiki.Payload,index:number)=>({index,id:c.id,type:'function',
          function:{name:c.function.name.slice(0,3),arguments:c.function.arguments.slice(0,4)}}))});
        delta({tool_calls:tool_calls.map((c:Wiki.Payload,index:number)=>({index,
          function:{name:c.function.name.slice(3),arguments:c.function.arguments.slice(4)}})).reverse()});
      }else{
        delta({content:content.slice(0,3)});
        delta({content:content.slice(3)});
      }
      delta({},tool_calls?'tool_calls':'stop');
      if(result.usage)send({choices:[],usage:result.usage});
      res.end('data: [DONE]\n\n');
      return;
    }
    res.writeHead(200,{'content-type':'application/json'});
    res.end(JSON.stringify(result));
  });
  server.listen(port,'127.0.0.1');
  await once(server,'listening');
  t?.after(()=>{server.closeAllConnections();server.close();});
  control.endpoint='http://127.0.0.1:'+(server.address() as import("node:net").AddressInfo).port+'/v1';
  control.until=async (phase:Wiki.Payload)=>{
    for(let i=0;i<200;i++) {
      if(requests.some(r=>r.phase===phase))return;
      await delay(30);
    }
    throw Error('未收到阶段 '+phase);
  };
  return control;
}
