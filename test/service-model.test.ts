import {useHAuthor,useV9Author} from './author-fixture.ts'
import type * as Wiki from '../shared/knowledge.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFileSync, statSync, existsSync } from 'node:fs';
import { workspace } from './workspace-fixture.ts';
import { provider } from './model-fixture.ts';

const key='sample-http-key-not-for-export';
async function setup(t:import('node:test').TestContext){
  const w=await workspace(t),peer=await provider(t);
  const connection={name:'受控本机接口',endpoint:peer.endpoint,model:'fixture',apiKey:key,parallel:1};
  const model=await w.api('models',connection);
  const test=(m:Wiki.Payload=model,status:number=200)=>w.api('models/'+m.id+'/test',{revision:m.revision},status);
  const agent=(settings:Wiki.Payload={})=>w.create({sources:[w.source],settings:{mode:'agent',localOnly:true,...settings}});
  return {w,peer,connection,model,test,agent};
}

test('一次性模型参数保留在任务中，检查不能解除本库的本机模型限制',async t=>{
  const {w,model,test,agent}=await setup(t);
  const lib=await agent({maxCalls:80});
  const url='libraries/'+lib.id+'/check';
  const remote=await w.api('models',{name:'远程占位',endpoint:'https://example.invalid/v1',model:'sample'});
  const forbidden=await w.api(url,{revision:lib.revision,settings:{modelId:remote.id,localOnly:false}});
  assert.match(forbidden.blocked,/本机/);
  assert.equal(forbidden.ticket,undefined);
  await test();
  const settings={modelId:model.id,rounds:0,parallel:1,maxCalls:20};
  const request={revision:lib.revision,settings};
  const checked=await w.api(url,request);
  const other=await w.api(url,{...request,settings:{...settings,maxCalls:null}});
  assert.equal(other.settings.maxCalls,null);
  assert.deepEqual(await w.current(lib),lib);
  const job=await w.wait((await w.run(lib,checked)).id);
  assert.deepEqual(job.input.settings,{...lib.settings,...settings});
  assert.equal(job.input.model.id,model.id);
  assert.deepEqual((await w.check(lib)).settings,lib.settings);
});

test('模型协议、限域读取、自主归纳、复查、转换、引证、预览、发布与离线查阅',async t=>{
  const {w,peer,model,test,agent}=await setup(t);
  const lib=await agent();
  assert.match((await w.check(lib)).blocked,/测试/);
  assert.equal(peer.requests.length,0);
  assert.equal((await test()).tokens,26);
  assert.equal(peer.requests.length,2);
  assert.ok(!JSON.stringify(peer.requests).includes('src/index.js'));
  const job=await w.parse(lib);
  assert.equal(job.calls,6);
  assert.equal(job.tokens,6*13);
  assert.equal(job.input.model.id,model.id);
  assert.deepEqual(peer.requests.map(r=>r.phase),['probe','probe','plan','plan','write','review','map','map']);
  assert.ok(peer.requests.every(r=>r.auth==='Bearer '+key&&r.path==='/v1/chat/completions'));
  const sent=JSON.stringify(peer.requests.map(r=>r.body));
  assert.match(sent,/showItems/);
  assert.match(sent,/超出已选源码范围/);
  assert.ok(!sent.includes('never-send')&&!sent.includes(w.repo)&&!sent.includes(key));
  const [id]=job.buildIds;
  const dir=join(w.storage,'libraries',lib.id);
  assert.equal(existsSync(join(dir,'current.json')),false);
  const evidence=JSON.parse(readFileSync(join(dir,'builds',id,'evidence.json')).toString());
  assert.equal(evidence.evidence[0].path,'src/index.js');
  assert.equal(evidence.snapshot.repos[evidence.evidence[0].repo].commit,w.first);
  assert.equal(evidence.evidence[0].blob,w.git('rev-parse',w.first+':src/index.js'));
  assert.match(evidence.evidence[0].anchor,/showItems/);
  const v0=await w.publish(lib,id,'V0');
  assert.equal(v0.versions[0].counts.capabilities,1);
  await w.api('models',{...model,enabled:false});
  assert.equal((await fetch(w.url+'/read/'+lib.id)).status,200);
  assert.ok(JSON.stringify(await w.api('libraries/'+lib.id+'/query?term='+encodeURIComponent('查看商品名称'))).includes('host.notes.k.'));
  assert.equal(peer.requests.length,8);
});

test('凭据隔离、地址变更与测试失败保护，既有检查不能静默改用另一连接',async t=>{
  const {w,peer,model,connection,test,agent}=await setup(t);
  const secret=join(w.storage,'credentials',model.id+'.json');
  assert.ok(!JSON.stringify(model).includes(key));
  assert.equal(JSON.parse(readFileSync(secret).toString()).key,key);
  assert.equal(statSync(secret).mode&0o777,0o600);
  await w.api('models',{...model,endpoint:'https://example.invalid/v1'},400);
  const http=await w.api('models',{...connection,endpoint:'http://example.invalid:8080/v1/chat/completions/',name:'非本机 HTTP'});
  assert.equal(http.endpoint,'http://example.invalid:8080/v1');
  assert.equal(http.local,false);
  await w.api('models',{...connection,endpoint:'ftp://example.invalid/v1',name:'错误协议'},400);
  await w.api('models',{...connection,endpoint:'http://example.invalid/v1?token=secret',name:'URL 参数'},400);
  await w.api('models',{...connection,endpoint:'https://x@example.invalid/',name:'URL 用户'},400);
  const lib=await agent();
  const localOnly=await agent({modelId:http.id});
  assert.match((await w.check(localOnly)).blocked,/本机/);
  await test();
  const checked=await w.check(lib);
  const second=await w.api('models',{...connection,name:'另一模型',makeDefault:true});
  await test(second);
  await w.run(lib,checked,409);
  peer.fail='probe';
  const err=await test(second,400);
  assert.match(err.error,/401/);
  assert.ok(!JSON.stringify(err).includes(key));
  assert.match((await w.check(lib)).blocked,/测试/);
  assert.ok(!JSON.stringify(await w.api('workspace')).includes(key));
  assert.ok(!readFileSync(join(w.storage,'workspace.json'),'utf8').includes(key));
  const remote=await w.api('models',{name:'远程占位',endpoint:'https://example.invalid/v1',model:'sample',makeDefault:true});
  assert.match((await w.check(lib)).blocked,/本机/);
  assert.equal(remote.local,false);
  await w.api('models/'+model.id+'/remove',{revision:1});
  assert.equal(existsSync(secret),false);
});

test('任务取消后使用固定快照重试。重启中断未完成任务，不泄漏凭据或留下运行中状态',async t=>{
  const {w,peer,model,test,agent}=await setup(t);
  const lib=await agent({rounds:0}),second=await w.create();
  await test();
  peer.pause='plan';
  const run=await w.run(lib,await w.check(lib));
  await peer.until('plan');
  await w.api('models',{...model,enabled:false},400);
  await w.api('libraries/'+lib.id,{revision:lib.revision,archived:true},400);
  const queued=await w.run(second,await w.check(second));
  assert.equal((await w.api('jobs/'+queued.id)).status,'queued');
  await w.api('jobs/'+queued.id+'/cancel',{});
  await w.api('jobs/'+run.id+'/cancel',{});
  await w.wait(run.id,'cancelled');
  peer.pause=null;
  w.write('src/index.js','export const unrelated = 2;\n');
  w.commit();
  peer.noUsage='write';
  const retry=await w.api('jobs/'+run.id+'/retry',{});
  const job=await w.wait(retry.id);
  assert.equal(job.retryOf,run.id);
  assert.equal(job.input.config.repos.app.commit,w.first);
  assert.equal(job.tokens,null);
  assert.ok(!JSON.stringify(job).includes(key));
  peer.requests.length=0;
  peer.pause='plan';
  const pending=await w.run(lib,await w.check(lib));
  await peer.until('plan');
  await w.restart();
  await w.wait(pending.id,'interrupted');
  assert.ok((await w.api('workspace')).jobs.every((j:Wiki.Payload)=>!['queued','running'].includes(j.status)));
  assert.equal((await w.current(lib)).current,null);
});

test('新库默认不限模型请求次数，超过 80 次仍可完成解析并记录用量',async t=>{
  const {w,peer,test,agent}=await setup(t);
  await test();
  // Each turn makes real progress. A loop reading the same row forever is
  // covered separately by the no-progress guard.
  w.write('src/index.js',Array.from({length:81},(_,i)=>'showItems 行 '+(i+1)).join('\n'));
  w.commit();
  const lib=await agent();
  assert.equal(lib.settings.maxCalls,null);
  let reads=0;
  peer.plan=()=>reads===81?{content:'按商品目录自主梳理'}:{content:null,tool_calls:[
    {id:'call-'+(++reads),type:'function',function:{name:'read_source',
      arguments:JSON.stringify({repo:'app',path:'src/index.js',start:reads,limit:1})}}
  ]};
  const job=await w.parse(lib);
  assert.equal(job.input.settings.maxCalls,null);
  assert.equal(job.calls,86);
  assert.equal(job.tokens,job.calls*13);
  assert.equal(job.buildIds.length,1);
});

test('保留历史请求上限，支持清空和持久化，原快照重试保留原预算',async t=>{
  const {w,test,agent}=await setup(t);
  await test();
  let lib=await agent({maxCalls:80});
  const edit=(settings:Wiki.Payload,status=200)=>w.api('libraries/'+lib.id,{revision:lib.revision,settings},status);
  lib=await edit({rounds:1});
  assert.equal(lib.settings.maxCalls,80);
  for(const value of [0,-1,1.5,1001,'']){
    await edit({maxCalls:value},400);
  }
  lib=await edit({maxCalls:1});
  const first=await w.parse(lib,'failed');
  assert.equal(first.calls,1);
  lib=await edit({maxCalls:null});
  await w.restart();
  lib=await w.current(lib);
  assert.equal(lib.settings.maxCalls,null);
  const retry=await w.api('jobs/'+first.id+'/retry',{});
  const stopped=await w.wait(retry.id,'failed');
  assert.equal(stopped.input.settings.maxCalls,1);
  assert.match(stopped.error,/请求上限/);
  const fresh=await w.parse(lib);
  assert.equal(fresh.input.settings.maxCalls,null);
  assert.ok(fresh.calls>1);
});

test('v9 兼容性 · 到达请求上限、没有实际读取引证行以及上游报错都不会发布',async t=>{
  useV9Author(t)
  const {w,peer,test,agent}=await setup(t);
  await test();
  const lib=await agent({maxCalls:1});
  const over=await w.parse(lib,'failed');
  assert.match(over.error,/上限/);
  assert.equal(over.calls,1);
  assert.equal((await w.current(lib)).versions.length,0);
  const normal=await agent();
  peer.skipRead=true;
  const invalid=await w.parse(normal,'failed');
  assert.match(invalid.error,/read_source/);
  assert.equal(invalid.calls,5);
  peer.fail='plan';
  const denied=await w.parse(normal,'failed');
  assert.ok(!JSON.stringify(denied).includes(key));
  assert.match(denied.error,/401/);
  assert.equal((await w.current(normal)).current,null);
});

test('v9 兼容性 · 长文件截断后，未返回的行和未读到的锚点均不能作为引证',async t=>{
  useV9Author(t)
  const {w,peer,test,agent}=await setup(t);
  w.write('src/index.js',('x'.repeat(1400)+'hiddenTail\n').repeat(50));
  w.commit();
  await test();
  const lib=await agent();
  peer.limit=50;
  peer.write='引用未返回的行 F1:50';
  assert.match((await w.parse(lib,'failed')).error,/read_source/);
  const last=peer.requests.find(r=>r.phase==='plan'&&r.body.messages.some((m:Wiki.Payload)=>m.role==='tool'))!;
  const result=JSON.parse(last.body.messages.find((m:Wiki.Payload)=>m.role==='tool').content);
  assert.ok(result.nextStart>1&&result.nextStart<50);
  assert.equal(result.nextStart,result.lines.length+1);
  assert.ok(!JSON.stringify(result).includes('hiddenTail'));
  w.write('src/index.js',' '.repeat(1400)+'hiddenTail\n');
  w.commit();
  peer.write='引用不可见的锚点 F1:1';
  assert.match((await w.parse(lib,'failed')).error,/read_source/);
});

test('H 兼容性 · 有修订时只转换终稿，按需补齐先前草稿和逐轮对比，不重复调用终稿或读码',async t=>{
  useHAuthor(t)
  const {w,peer,test,agent}=await setup(t);
  peer.revise=true;
  await test();
  const lib=await agent({rounds:3});
  const done=await w.parse(lib);
  assert.equal(done.buildIds.length,1);
  assert.deepEqual(done.reviewEdits,[1,0]);
  assert.deepEqual([done.conversion.document,done.conversion.documents],[1,1]);
  const names=()=>peer.requests.filter(r=>r.phase==='map').map(r=>JSON.parse(r.body.messages[1].content).name);
  assert.deepEqual(names(),['map-1-1','ownership-1-initial-1']);
  peer.requests.length=0;
  const path='jobs/'+done.id+'/history';
  const history=await w.api(path,{});
  const job=await w.wait(history.id);
  assert.equal(job.restored,done.authorEnd.turns);
  assert.deepEqual([job.conversion.document,job.conversion.documents],[1,1]);
  assert.deepEqual(job.conversion.batches.extract,{completed:1,total:1});
  assert.equal(job.calls,2);
  assert.deepEqual(names(),['map-0-1','ownership-0-initial-1']);
  assert.equal(job.buildIds.at(-1),done.buildIds[0]);
  assert.deepEqual(await w.api(path,{}),history);
  assert.equal((await w.api('jobs/'+done.id)).comparisonId,job.id);
  await w.api('jobs/'+job.id+'/history',{},409);
  assert.equal(job.buildIds.length,2);
  assert.deepEqual(job.reviews.map((r:Wiki.Payload)=>r.edits),[1,0]);
  const [from,to]=job.buildIds;
  assert.equal((await w.current(lib)).current,null);
  const diff=await w.api('libraries/'+lib.id+'/compare',{from,to});
  assert.match(diff.changed[0].id,/^host\.notes\.k\./);
  assert.deepEqual(diff.changed[0].fields,['entries']);
  assert.match(diff.changed[0].target[0],/src\/index.js#L1/);
  const v=await w.publish(lib,to,'复查版');
  assert.equal(v.current,to);
  assert.equal(v.versions.find((r:Wiki.Payload)=>r.id===from).label,undefined);
  await w.api('jobs/'+done.id+'/delete',{},409);
  await w.api('jobs/'+job.id+'/delete',{});
  assert.equal((await w.api('jobs/'+done.id)).comparisonId,undefined);
  assert.deepEqual(await w.api('libraries/'+lib.id+'/compare',{from,to}),diff);
});

test('转换只接收正文，测试设计隔离，有效产品知识按原格式入库，持续越界不建版本',async t=>{
  const {w,peer,test,agent}=await setup(t);
  await test();
  const lib=await agent({rounds:0});
  const invalid='1|K|目录/商品展示|测试人员应准备测试账号。|showItems';
  peer.map=invalid+'\n1|K|目录/商品展示|查看商品名称|showItems';
  const job=await w.parse(lib);
  const root=join(w.storage,'libraries',lib.id);
  const report=JSON.parse(readFileSync(join(root,'jobs',job.id,'mapping-0.json'),'utf8'));
  assert.equal(report.accepted.length,1);
  assert.match(report.issues[0].reason,/系统知识边界/);
  const body=peer.requests.find(r=>r.phase==='map')!.body;
  assert.equal(body.tools,undefined);
  assert.match(body.messages[0].content,/只归纳选定生产版本/);
  assert.doesNotMatch(body.messages[1].content,/export function|按商品目录自主梳理/);
  const text=readFileSync(join(root,'builds',job.buildIds[0],'knowledge.json'),'utf8');
  const data=JSON.parse(text);
  assert.equal(data.format,'product-wiki.v0.3');
  assert.equal(data.purpose,'existing_product_behavior');
  assert.doesNotMatch(text,/测试人员|测试账号/);
  const second=await agent({rounds:0});
  peer.map=invalid;
  assert.match((await w.parse(second,'failed')).error,/系统知识边界/);
  assert.equal((await w.current(second)).versions.length,0);
});

test('H 兼容性 · 复查仅获得原稿与快照工具，无查漏线索或结构要求。转换拒绝访问源码',async t=>{
  useHAuthor(t)
  const {w,peer,test,agent}=await setup(t);
  await test();
  const lib=await agent({rounds:1});
  await w.parse(lib);
  const review=peer.requests.find(r=>r.phase==='review')!.body;
  assert.deepEqual(review.tools.map((x:Wiki.Payload)=>x.function.name),['list_files','read_source','search_source']);
  const {input}=JSON.parse(review.messages[1].content);
  assert.match(input,/1\|showItems 查看商品名称 F1:1/);
  assert.doesNotMatch(input,/review_questions|product\.v1|notes\.v1|evidence_review/);
  peer.illegalTool=true;
  assert.match((await w.parse(lib,'failed')).error,/禁止调用工具/);
  assert.equal((await w.current(lib)).current,null);
});
