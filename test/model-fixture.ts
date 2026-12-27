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
const id='host.catalog.show',name='查看商品名称',refs=['s1'];
const source={repo:'app',path:'src/index.js'};
const task={id:'catalog',title:'商品目录',scope:'列表展示',roots:[source],journeys:[],
  features:[{domain:'目录',name:'商品展示',capabilities:[{id,name,refs}]}]};
const plan={sources:{s1:{...source,start:1,end:1}},tasks:[task]};
const capability={dimension:'capabilities',id,refs,gaps:[],
  fields:{name,domain:'目录',feature_path:['商品展示'],aliases:[],entries:['showItems'],depth:'inventory'}};

export async function provider(t:import('node:test').TestContext,port:number=0) {
  const requests:Wiki.Payload[]=[];
  const control:Wiki.Payload & {requests:Wiki.Payload[]}={requests};
  const server=createServer(async (req,res)=>{
    let raw='';
    for await (const part of req)raw+=part;
    const body=JSON.parse(raw);
    const {tools,messages}=body;
    const phase=tools?.[0]?.function.name==='check_connection'?'probe':JSON.parse(messages[1].content).phase;
    requests.push({phase,body,auth:req.headers.authorization,path:req.url});
    if(control.pause===phase)return;
    if(control.fail===phase){
      res.writeHead(401);res.end('UNSAFE '+req.headers.authorization);return;
    }
    let message;
    const received=messages.some((m:Wiki.Payload)=>m.role==='tool');
    if(phase==='probe')message=received?answer({ok:true}):calls(call('check_connection',{status:'ok'}));
    else if(phase==='discover') {
      message=received||control.skipRead?answer(control.plan??plan):calls(
        call('read_source',{...source,start:1,limit:control.limit??1}),
        call('read_source',{repo:'app',path:'private.txt'},2),
        call('list_files',{},3));
    } else if(phase==='extract')message=answer(control.extract?.(structuredClone(capability))??{records:[capability],flows:[]});
    else if(phase==='review'&&control.inspect&&!received&&JSON.parse(messages[1].content).input.task==='catalog')
      message=calls(call('review_questions',{axis:'behaviors'}),call('read_part',{task:'catalog',id},2),
        call('review_intent',{id},3),call('review_branches',{},4),call('review_propagation',{},5),call('review_support',{focus:'goals'},6));
    else if(phase==='review'&&control.revise&&JSON.parse(messages[1].content).input.task==='catalog'&&
      JSON.parse(messages[1].content).input.round===1)message=answer({
        records:[{...capability,fields:{...capability.fields,aliases:['商品目录']}}],
        notes:[{tickets:[],ids:[id],reason:'增加入口的业务别名'}]
      });
    else message=answer({noChange:true});
    const result:Wiki.Payload={choices:[{message:{role:'assistant',...message}}],usage:{total_tokens:13}};
    if(control.noUsage===phase)delete result.usage;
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
