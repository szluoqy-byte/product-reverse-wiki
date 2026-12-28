import type * as Wiki from '../shared/knowledge.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, writeFileSync, symlinkSync, readFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { workspace } from './workspace-fixture.ts';
import { startServer } from '../service/server.ts';

test('本次解析方式与静态解析器随检查单固定，检查和下发都不写回库配置',async t=>{
  const w=await workspace(t);
  const lib=await w.create({sources:[{...w.spec,adapter:'source'}],settings:{mode:'agent',maxCalls:80}});
  const url='libraries/'+lib.id+'/check';
  const draft={revision:lib.revision,settings:{mode:'static'},adapters:{app:'openapi'}};
  const checked=await w.api(url,draft);
  assert.equal(checked.summary.reports[0].adapter,'openapi');
  assert.equal(checked.settings.mode,'static');
  assert.equal(checked.settings.maxCalls,80);
  assert.deepEqual(await w.current(lib),lib);
  await w.api(url,{...draft,settings:{maxCalls:1001}},400);
  await w.api(url,{...draft,adapters:{missing:'openapi'}},409);
  const original=await w.check(lib);
  assert.match(original.blocked,/模型/);
  assert.equal(original.settings.mode,'agent');
  const job=await w.wait((await w.run(lib,checked)).id);
  assert.equal(job.input.settings.mode,'static');
  assert.equal(job.input.config.repos.app.adapter,'openapi');
  const after=await w.current(lib);
  assert.deepEqual(after.settings,lib.settings);
  assert.deepEqual(after.sources,lib.sources);
  assert.equal(after.revision,lib.revision);
});

test('工作区仅本机同源可操作，同一工作区有且只有一个服务',async t=>{
  const w=await workspace(t);
  assert.equal((await fetch(w.url+'/api/workspace')).status,403);
  assert.equal((await fetch(w.url+'/api/workspace',{headers:{
    'X-Wiki-Client':'workspace',origin:'https://other.example'}})).status,403);
  assert.equal((await fetch(w.url+'/api/libraries',{method:'POST',body:'{}',
    headers:{'X-Wiki-Client':'workspace'}})).status,415);
  await assert.rejects(startServer(w.opts),/已有管理服务/);
  assert.deepEqual((await w.api('workspace')).libraries,[]);
  assert.equal((await fetch(w.url+'/workspace.json')).status,404);
  assert.equal((await fetch(w.url+'/assets/workspace.json')).status,404);
});

test('空库、清单导入、分支与目录浏览遵守授权边界，部分路径不匹配可定位',async t=>{
  const w=await workspace(t);
  const {api,root,storage,first}=w;
  const empty=await w.create({sources:[],settings:{mode:'agent'}});
  assert.match((await w.check(empty,400)).error,/添加/);
  assert.match((await api('repo/directory',{path:storage},400)).error,/授权/);
  symlinkSync(storage,join(root,'link'));
  assert.match((await api('repo/directory',{path:'link'},400)).error,/授权/);
  const list=await api('repo/directory',{path:root});
  assert.deepEqual(list.items.map((r:Wiki.Payload)=>r.name),['code']);
  const refs=await api('repo/refs',{path:'code'});
  assert.ok(refs.refs.includes('refs/tags/v0'));
  assert.equal(refs.pins[0].commit,first);
  const tree=await api('repo/tree',{path:'code',ref:'v0',sub:'src'});
  assert.equal(tree.commit,first);
  assert.ok(tree.items.some((i:Wiki.Payload)=>i.name==='index.js'&&i.file));
  await api('repo/tree',{path:'code',ref:'--help'},400);
  await api('repo/tree',{path:'code',ref:'v0',sub:'../src'},400);
  await api('repo/refs',{path:'code/src'},400);
  const manifest={product:'示例项目',repos:{store:{repository:'example/store',path:'code',github:true,
    include:['src','missing'],commit:first}}};
  writeFileSync(join(root,'project.json'),JSON.stringify(manifest));
  const data=await api('repo/manifest',{path:'project.json'});
  assert.equal(data.sources[0].path,w.repo);
  const lib=await api('libraries',data);
  const {blocked,ticket,summary}=await w.check(lib);
  assert.match(blocked,/模型/);
  assert.equal(ticket,undefined);
  assert.equal(summary.files,2);
  const [report]=summary.reports;
  assert.equal(report.skipped.sensitive,1);
  assert.equal(report.skipped.excluded,1);
  assert.deepEqual(report.unmatched,['missing']);
  await w.run(lib,{},409);
  assert.match((await api('libraries',{name:'重复',sources:[w.spec,w.spec]},400)).error,/标识/);
  const none=await w.create({sources:[{...w.spec,include:['nothing']}]});
  assert.match((await w.check(none,400)).error,/app 没有/);
});

test('确认后分支前移不改变输入，静态解析只生成草稿，重复构建可复用',async t=>{
  const w=await workspace(t);
  const lib=await w.create(),other=await w.create({name:'另一库'});
  const dir=join(w.storage,'libraries',lib.id);
  const {api}=w;
  const first=await w.check(lib);
  w.contract('列出商品');
  w.commit();
  w.write('src/openapi.json','未提交改动');
  await w.run(other,first,409);
  const started=await w.run(lib,first);
  await w.run(lib,first,409);
  const job=await w.wait(started.id);
  const id=job.buildIds[0];
  assert.equal(job.input.config.repos.app.commit,w.first);
  assert.equal((await w.current(lib)).current,null);
  assert.equal(existsSync(join(dir,'current.json')),false);
  assert.equal((await fetch(w.url+'/read/'+lib.id)).status,404);
  assert.equal((await fetch(w.url+'/read/'+other.id+'/'+id)).status,404);
  const draft=await fetch(w.url+'/read/'+lib.id+'/'+id);
  assert.equal(draft.status,200);
  assert.match(await draft.text(),/查看商品/);
  await api('libraries/'+lib.id+'/query?build='+id+'&term=items',undefined,404);
  w.git('restore','src/openapi.json');
  w.git('checkout','-q','--detach','v0');
  const reused=await w.parse(lib);
  assert.equal(reused.reused,true);
  assert.equal(reused.buildIds[0],id);
  assert.notEqual(job.id,reused.id);
  assert.equal((await w.current(lib)).versions.length,1);
});

test('本机来源跟随当前分支和游离 HEAD，清单和旧配置中的版本不会锁住后续解析',async t=>{
  const w=await workspace(t);
  const manifest={product:'商品',repos:{app:{...w.spec,commit:w.first}}};
  writeFileSync(join(w.root,'project.json'),JSON.stringify(manifest));
  const data=await w.api('repo/manifest',{path:'project.json'});
  assert.ok(!('ref' in data.sources[0]));
  const lib=await w.create({...data,sources:[{...data.sources[0],ref:'v0'}]});
  assert.ok(!('ref' in lib.sources[0]));
  const tree=(opts?:Wiki.Payload)=>w.api('repo/tree',{path:w.repo,sub:'src',...opts});
  assert.equal((await tree()).commit,w.first);
  w.git('checkout','-q','-b','next');
  w.contract('展示当前分支的商品');
  w.write('src/new.js','export const added = true');
  const second=w.commit();
  w.write('src/openapi.json','工作区未提交');
  w.write('src/untracked.js','未跟踪');
  const files=await tree();
  assert.equal(files.commit,second);
  assert.ok(files.items.some((i:Wiki.Payload)=>i.name==='new.js'));
  assert.ok(!files.items.some((i:Wiki.Payload)=>i.name==='untracked.js'));
  await w.api('repo/tree',{path:w.repo,sub:'src',expectedCommit:w.first},409);
  assert.equal((await tree({expectedCommit:second})).commit,second);
  const job=await w.parse(lib);
  assert.equal(job.input.config.repos.app.commit,second);
  const page=await fetch(w.url+'/read/'+lib.id+'/'+job.buildIds[0]);
  assert.match(await page.text(),/展示当前分支的商品/);
  w.git('restore','src/openapi.json');
  w.git('checkout','-q','--detach','v0');
  assert.equal((await w.check(lib)).summary.reports[0].commit,w.first);
  assert.equal((await w.api('jobs/'+job.id)).input.config.repos.app.commit,second);
});

test('旧工作区升级后新检查读取当前提交，已发布版本和历史任务保持原样',async t=>{
  const w=await workspace(t),lib=await w.create();
  const original=await w.parse(lib);
  const published=await w.publish(lib,original.buildIds[0],'第一个版本');
  w.contract('更新商品列表');
  const next=w.commit();
  await w.restart(()=>{
    const path=join(w.storage,'workspace.json');
    const state=JSON.parse(readFileSync(path).toString());
    state.libraries[0].sources[0].ref=w.first;
    writeFileSync(path,JSON.stringify(state));
  });
  assert.deepEqual(await w.current(lib),published);
  assert.deepEqual(await w.api('jobs/'+original.id),original);
  assert.equal((await w.check(published)).summary.reports[0].commit,next);
  assert.match(await (await fetch(w.url+'/read/'+lib.id)).text(),/查看商品/);
});

test('浅裸仓库在缺少 HEAD 时可使用 FETCH_HEAD，普通工作区空分支不读取 FETCH_HEAD',async t=>{
  const w=await workspace(t);
  const path=join(w.root,'bare');
  w.git('init','-q','--bare',path);
  w.git('-C',path,'fetch','-q','--depth=1',w.repo,'main');
  const lib=await w.create({sources:[{...w.spec,path}]});
  assert.equal((await w.api('repo/tree',{path})).commit,w.first);
  assert.equal((await w.check(lib)).summary.reports[0].commit,w.first);
  w.contract('当前提交');
  const latest=w.commit();
  w.git('-C',path,'fetch','-q',w.repo,'main:refs/heads/next');
  w.git('-C',path,'symbolic-ref','HEAD','refs/heads/next');
  w.git('-C',path,'fetch','-q',w.repo,'v0');
  assert.equal((await w.check(lib)).summary.reports[0].commit,latest);
  w.git('fetch','-q','.', 'main');
  w.git('checkout','-q','--orphan','empty');
  const empty=await w.create();
  assert.match((await w.check(empty,400)).error,/当前分支没有/);
  assert.match((await w.api('repo/tree',{path:w.repo},400)).error,/当前分支没有/);
});

test('发布、差异、回退和归档，旧链接随时可读，失效的配置与发布确认均被拒绝',async t=>{
  const w=await workspace(t),lib=await w.create();
  const path='libraries/'+lib.id;
  const old=await w.check(lib);
  const fresh=await w.api(path,{revision:1,name:'商品目录'});
  await w.api(path,{revision:1,name:'冲突'},409);
  await w.run(fresh,old,409);
  const [id]=(await w.parse(fresh)).buildIds;
  const v0=await w.publish(fresh,id,'V0');
  w.contract('查看全部商品');
  w.commit();
  const [next]=(await w.parse(v0)).buildIds;
  assert.notEqual(id,next);
  assert.equal((await w.current(fresh)).current,id);
  const diff=await w.api(path+'/compare',{from:id,to:next});
  assert.ok(diff.changed.length||diff.removed.length);
  await w.publish(v0,next,'V0',400);
  const v1=await w.publish(v0,next,'V1');
  const current=()=>fetch(w.url+'/read/'+lib.id);
  assert.ok((await current()).url.endsWith('/'+next));
  const reverted=await w.publish(v1,id);
  assert.ok((await current()).url.endsWith('/'+id));
  await w.publish(v0,next,'V1',409);
  assert.equal(reverted.history.length,3);
  assert.equal(reverted.history[0].restore,true);
  assert.equal(reverted.versions.length,2);
  const archived=await w.api(path,{archived:true,revision:reverted.revision});
  await w.check(archived,400);
  await w.publish(archived,next,'',400);
  await w.restart();
  assert.equal((await current()).status,200);
  assert.equal((await fetch(w.url+'/read/'+lib.id+'/'+next)).status,200);
  const query=await w.api(path+'/query?term=items');
  assert.ok(JSON.stringify(query).includes(id));
  const other=await w.api(path+'/query?term=items&build='+next);
  assert.ok(JSON.stringify(other).includes(next));
  const restored=await w.api(path,{archived:false,revision:archived.revision});
  assert.equal(restored.current,id);
  assert.equal(restored.archived,false);
});

test('校验失败的版本不能发布，也不影响原版指针',async t=>{
  const w=await workspace(t),lib=await w.create();
  const [id]=(await w.parse(lib)).buildIds;
  const v0=await w.publish(lib,id,'V0');
  w.contract('浏览目录');
  w.commit();
  const [next]=(await w.parse(v0)).buildIds;
  const dir=join(w.storage,'libraries',lib.id);
  writeFileSync(join(dir,'builds',next,'wiki/index.md'),'changed');
  await w.publish(v0,next,'V1',422);
  assert.equal((await w.current(lib)).current,id);
  assert.equal(JSON.parse(readFileSync(join(dir,'current.json')).toString()).build_id,id);
});

test('系统选择只授权指定 Git 根目录，可持久化和撤销，浏览器请求不能自行指定授权对象',async t=>{
  let selected='';
  const w=await workspace(t,{picker:async()=>selected});
  const path=join(w.root,'..','external');
  renameSync(w.repo,path);
  assert.deepEqual(await w.api('repo/choose',{path}),{path:null});
  await w.api('repo/refs',{path},400);
  selected=path;
  assert.deepEqual(await w.api('repo/choose',{}),{path});
  await w.restart();
  assert.deepEqual((await w.api('workspace')).grants,[path]);
  assert.equal((await w.api('repo/refs',{path})).pins[0].commit,w.first);
  await w.api('repo/directory',{path},400);
  await w.api('repo/manifest',{path:join(path,'src/openapi.json')},400);
  const lib=await w.create({sources:[{...w.spec,path}]});
  await w.parse(lib);
  await w.api('repo/revoke',{path});
  assert.match((await w.check(lib,400)).error,/授权/);
  assert.equal((await w.current(lib)).versions.length,1);
});

test('模拟切换后目录保存前的意外退出，重启按最后一次确认的发布恢复默认指针',async t=>{
  const w=await workspace(t),lib=await w.create();
  const [id]=(await w.parse(lib)).buildIds;
  const dir=join(w.storage,'libraries',lib.id);
  const marker=join(dir,'publishing.json'),pointer=join(dir,'current.json');
  function interrupt(previous:string|null,id:string) {
    writeFileSync(marker,JSON.stringify({previous,id}));
    writeFileSync(pointer,JSON.stringify({build_id:id}));
  }
  interrupt(null,id);
  await w.restart();
  assert.ok(!existsSync(pointer)&&!existsSync(marker));
  const v0=await w.publish(lib,id,'V0');
  w.contract('所有商品');
  w.commit();
  const [next]=(await w.parse(v0)).buildIds;
  interrupt(id,next);
  await w.restart();
  assert.equal(JSON.parse(readFileSync(pointer).toString()).build_id,id);
  assert.equal((await w.current(lib)).history.length,1);
  assert.ok(!existsSync(marker));
});
