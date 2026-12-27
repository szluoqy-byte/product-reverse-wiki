import type * as Wiki from '../shared/knowledge.ts';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { startServer } from '../service/server.ts';

export async function workspace(t:import('node:test').TestContext,options:Wiki.Payload={}) {
  const home=realpathSync(mkdtempSync(join(tmpdir(),'wiki-service-')));
  const storage=join(home,'data'), root=join(home,'projects'), repo=join(root,'code');
  mkdirSync(join(repo,'src'),{recursive:true});
  const git=(...args:string[])=>execFileSync('git',['-c','user.name=Fixture','-c','user.email=qa@example.invalid',
    '-c','commit.gpgsign=false','-c','core.hooksPath=/dev/null','-C',repo,...args],{encoding:'utf8'}).trim();
  git('init','-q','-b','main');
  const write=(path:string,contents:string|Uint8Array)=>writeFileSync(join(repo,path),contents);
  const commit=()=>{
    git('add','.');
    git('commit','-qm','sample');
    return git('rev-parse','HEAD');
  };
  const contract=(title='查看商品')=>write('src/openapi.json',JSON.stringify({
    openapi:'3.0.1',info:{title:'sample',version:'1.0'},
    paths:{'/items':{get:{operationId:'listItems',summary:title,responses:{'200':{description:'ok'}}}}}
  },null,2));
  contract();
  write('src/index.js','export function showItems(items) { return items.map(item => item.name) }\n');
  write('src/app.test.js','never-send-test');
  write('src/credentials.json','never-send-credential');
  write('private.txt','never-send-outside');
  const first=commit();
  git('tag','v0');
  const source={key:'app',path:repo,repository:'app',include:['src/index.js']};
  const spec={...source,adapter:'openapi',include:['src/openapi.json']};
  const opts:{termsFile?:string;port:number;storage:string;roots:string[];samples:boolean}={port:0,storage,roots:[root],samples:false,...options};
  let app=await startServer(opts);
  t.after(async()=>{
    await app.close();
    rmSync(home,{recursive:true,force:true});
  });
  async function api(path:string,data?:Wiki.Payload,status:number=200) {
    const response=await fetch(app.url+'/api/'+path,{
      method:data===undefined?'GET':'POST',headers:{'content-type':'application/json','X-Wiki-Client':'workspace'},
      body:JSON.stringify(data)
    });
    const json=await response.json();
    assert.equal(response.status,status,path+' '+JSON.stringify(json).slice(0,300));
    return json;
  }
  async function wait(id:string,expected='done'){
    for(let n=0;n<250;n++){
      const job=await api('jobs/'+id);
      if(job.status===expected)return job;
      assert.ok(['running','queued'].includes(job.status),job.status+' '+job.error);
      await delay(50);
    }
    assert.fail('任务超时 '+id);
  }
  const create=(data:Wiki.Payload={})=>api('libraries',{name:'商城',sources:[spec],settings:{mode:'static'},...data});
  const check=(lib:Wiki.Payload,status?:number)=>api('libraries/'+lib.id+'/check',{revision:lib.revision},status);
  const run=(lib:Wiki.Payload,{ticket}:Wiki.Payload,status?:number)=>api('libraries/'+lib.id+'/run',{ticket},status);
  const parse=async(lib:Wiki.Payload,expected?:string)=>wait((await run(lib,await check(lib))).id,expected);
  const publish=(lib:Wiki.Payload,id:string,label?:string,status?:number)=>api('libraries/'+lib.id+'/publish',
    {id,label,expected:lib.current,release:lib.release},status);
  const current=async (lib:Wiki.Payload)=>(await api('workspace')).libraries.find((l:Wiki.Payload)=>l.id===lib.id);
  return {get url(){return app.url;},opts,root,repo,storage,commit,git,first,contract,write,spec,source,
    check,create,run,parse,publish,wait,api,current,
    async restart(beforeStart?:()=>void){await app.close();beforeStart?.();app=await startServer(opts);}};
}
