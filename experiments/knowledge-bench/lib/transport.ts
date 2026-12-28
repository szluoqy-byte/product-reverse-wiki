// A completed CLI turn may contain an advisory about an internal switch
// from WebSockets to HTTPS. The original classifier treats every completed
// non-message item as a tool. Correct ONLY that metadata, before sealing.
// Raw events, the initial meter, usage, prompts and answers stay available.
import {join} from 'node:path';
import {renameSync} from 'node:fs';
import type {Payload,Run} from './types.ts';
import {check,exists,home,id,json,list,save,sha,text} from './core.ts';

const reset='Falling back from WebSockets to HTTPS transport. stream disconnected before completion: Connection reset by peer (os error 54)';
const review=['classify','coverage','accuracy','focus','evidence'];
const supplement=['accuracy','comparison'];
const body=(o:unknown)=>JSON.stringify(o,null,2)+'\n';

export function transportNotice(raw:Payload,log:string,prompt:string,answer:string){
  const entries=log.trim().split(/\r?\n/).map(v=>JSON.parse(v));
  const one=(type:string)=>{
    const found=entries.filter(x=>x.type===type);
    check(found.length===1,'Missing or ambiguous '+type);
    return found[0];
  };
  const items=entries.filter(x=>x.type==='item.completed').map(x=>x.item);
  const warning=items.filter(x=>x.type==='error');
  const messages=items.filter(x=>x.type==='agent_message');
  check(entries.every(x=>['thread.started','turn.started','turn.completed','error','item.completed'].includes(x.type))&&
    one('thread.started').thread_id===raw.request&&one('turn.started')&&entries.at(-1).type==='turn.completed'&&
    sha(one('turn.completed').usage)===sha(raw.usage)&&raw.usage.input_tokens>0&&raw.usage.output_tokens>0,
    'Unverified transport turn or usage');
  check(!raw.transport&&raw.tools.length===1&&raw.tools[0]==='error'&&warning.length===1&&warning[0].message===reset&&
    items.every(x=>['error','agent_message','reasoning'].includes(x.type))&&
    messages.length===raw.messages&&messages.length===1&&messages[0].text===answer&&
    sha(answer)===raw.response&&sha(prompt)===raw.prompt,'Unverified transport advisory or tool interaction');
  const transport={kind:'websocket_to_https_reset',events:sha(log),raw:sha(body(raw))};
  return {...raw,tools:[],transport};
}

// The runner reads Date.now() for the filename and new Date() for the
// receipt separately. A tick between them changes the last digit. Only
// accept a distinct earlier millisecond if the duration gives that exact
// time. Never search by similar prompts or reuse a failed request.
export function requestPrefix(run:string,m:Payload,folder=join(home,'.local/compare1/requests')){
  const prefix=join(folder,id(run),id(m.phase),id(m.job)+'-');
  const start=Date.parse(m.at),derived=Date.parse(m.done)-m.ms;
  const stamps=derived===start-1?[start,derived]:[start];
  const matches=stamps.map(t=>prefix+t).filter(p=>exists(p+'.prompt')&&exists(p+'.events')&&!exists(p+'.failure.json'));
  check(matches.length<=1,'Ambiguous request logs');
  return matches[0];
}
function base(ctx:Run,m:Payload,extra:boolean){
  check((extra?supplement:review).includes(m.phase),'Outside review phase');
  const found=requestPrefix(ctx.run+(extra?'-changes':''),m);
  check(found,'Missing request files');
  return found;
}
export function verifyTransport(ctx:Run,m:Payload,extra:boolean,answer:string){
  const file=base(ctx,m,extra),raw=text(file+'.original-meter.json');
  const next=transportNotice(JSON.parse(raw),text(file+'.events'),text(file+'.prompt'),answer);
  check(sha(next)===sha(m)&&m.transport.raw===sha(raw),'Derived receipt differs from original meter');
  return {phase:m.phase,job:m.job,derived:sha(body(m)),...m.transport};
}

export function classifyTransport(ctx:Run,extra:boolean){
  const dir=extra?join(ctx.dir,'changes'):ctx.dir;
  const calls=join(dir,'calls');
  if(!exists(calls))return 0;
  let corrected=0;
  for(const file of list(calls).filter(f=>f.endsWith('.meter.json'))){
    const path=join(calls,file),m=json(path);
    if(!m.tools.length)continue;
    check(!ctx.offline&&!exists(join(dir,extra?'seal.json':'assessment-seal.json'))&&
      file===m.phase+'/'+m.job+'.meter.json','Reject correction after seal or mismatched path');
    const log=base(ctx,m,extra),raw=text(path),initial=log+'.original-meter.json';
    const next=transportNotice(m,text(log+'.events'),text(log+'.prompt'),text(path.replace(/\.meter\.json$/,'.txt')));
    check(raw===body(m),'Unrecognized meter serialization');
    if(!exists(initial))save(initial,raw);
    check(raw===text(initial),'Original receipt already exists with different content');
    const temp=path+'.derived';
    save(temp,next,{replace:true});renameSync(temp,path);
    console.log('TRANSPORT NOTICE (usage unchanged)',file,next.transport.raw,sha(body(next)));
    corrected++;
  }
  return corrected;
}

// All requests have drained before a panel error is raised. Cached, metered
// turns replay verbatim. Unmetered failures and every other error still stop.
export async function withTransport<T>(ctx:Run,extra:boolean,execute:()=>Promise<T>):Promise<T>{
  classifyTransport(ctx,extra);
  for(;;){
    try{return await execute()}
    catch(e){
      if(!(e instanceof Error)||!e.message.includes('Unexpected tool use')||
        e.message.includes('Provider did not return')||!classifyTransport(ctx,extra))throw e;
    }
  }
}

