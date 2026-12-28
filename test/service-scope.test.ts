import type * as Wiki from '../shared/knowledge.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {workspace} from './workspace-fixture.ts';
import {provider} from './model-fixture.ts';
import {readProject,readProjectConfig} from '../src/source.ts';
import {validateBundle} from '../src/validate.ts';
import {childPath,folderName,pastedPath,scopePath} from '../web/src/repo-paths.ts';

test('本次只解析选中的仓库和文件，未选仓库无需可用，任务和默认范围彼此独立',async t=>{
  const w=await workspace(t);
  const lib=await w.create({sources:[{key:'portal',path:''},{...w.spec,include:['src'],exclude:['src/index.js']}]});
  const url='libraries/'+lib.id;
  const draft={revision:lib.revision,scope:[{key:'app',include:['src/openapi.json']}]};
  const check=await w.api(url+'/check',draft);
  assert.deepEqual(check.summary.reports.map((r:Wiki.Payload)=>r.key),['app']);
  assert.deepEqual(check.summary.reports[0].include,['src/openapi.json']);
  assert.deepEqual(check.summary.reports[0].exclude,['src/index.js']);
  assert.equal(check.summary.files,1);
  assert.deepEqual(await w.current(lib),lib);
  const job=await w.wait((await w.run(lib,check)).id);
  assert.deepEqual(job.input.summary,check.summary);
  assert.deepEqual(Object.keys(job.input.config.repos),['app']);
  assert.deepEqual(job.input.config.repos.app.include,['src/openapi.json']);
  assert.equal(job.input.config.repos.app.path,w.repo);
  const after=await w.current(lib);
  assert.deepEqual(after.sources,lib.sources);
  assert.equal(after.revision,lib.revision);
  const saved=await w.api(url,{revision:after.revision,adapters:{app:'angular'}});
  assert.deepEqual(saved.sources,[lib.sources[0],{...lib.sources[1],adapter:'angular'}]);
  assert.match((await w.check(saved,400)).error,/portal/);
});

test('本次范围只能缩小，排除项叠加，空选择、重复仓库及越界路径不会退回全仓',async t=>{
  const w=await workspace(t);
  const lib=await w.create({settings:{mode:'agent'},sources:[{...w.source,include:['src'],exclude:['src/index.js']},{...w.spec,key:'spec'}]});
  const check=(scope:unknown,status=400,adapters?:unknown)=>w.api('libraries/'+lib.id+'/check',{revision:lib.revision,scope,adapters},status);
  const row={key:'app'};
  for(const scope of [[],[row,row],[{...row,path:w.repo}],[{...row,include:[]}],[{...row,exclude:['../src']}]]){
    await check(scope);
  }
  await check([{key:'missing'}],409);
  await check([row],409,{spec:'openapi'});
  for(const path of ['src2','src/index.js','src/index.js/a','src/../private.txt','private.txt']){
    await check([{...row,include:[path]}]);
  }
  const {summary}=await check([{...row,exclude:['src/app.test.js']}],200);
  assert.deepEqual(summary.reports[0].include,['src']);
  assert.deepEqual(summary.reports[0].exclude,['src/app.test.js','src/index.js']);
  const next=await w.check(lib);
  assert.equal(next.summary.reports.length,2);
  assert.deepEqual(next.summary.reports[0].exclude,['src/index.js']);
  assert.deepEqual(await w.current(lib),lib);
});

test('Windows 新建库可保存带空格的仓库路径，仓内目录使用 Git 分隔符',async t=>{
  const w=await workspace(t);
  const lib=await w.create({sources:[]});
  const path=pastedPath('"D:\\研发 空间\\订单服务"');
  assert.equal(path,childPath('D:\\研发 空间','订单服务'));
  assert.equal(folderName(path),'订单服务');
  assert.equal(childPath('\\\\host\\share','repo'),'\\\\host\\share\\repo');
  assert.equal(childPath('/work','repo'),'/work/repo');
  const app={key:'app',path,include:[scopePath('src\\api\\')],exclude:[scopePath('src\\api\\test')]};
  const edit={revision:lib.revision,sources:[app]};
  const [saved]=(await w.api('libraries/'+lib.id,edit)).sources;
  assert.equal(saved.path,'D:\\研发 空间\\订单服务');
  assert.deepEqual(saved.include,['src/api']);
  assert.deepEqual(saved.exclude,['src/api/test']);
});

test('只选本机路径即可检查全仓。新增目录跟随下次检查，自动过滤仍生效',async t=>{
  const w=await workspace(t);
  const lib=await w.create({settings:{mode:'agent'},sources:[{key:'app',path:w.repo}]});
  const {summary,blocked}=await w.check(lib);
  assert.match(blocked,/模型/);
  const [report]=summary.reports;
  assert.equal(summary.files,3);
  assert.deepEqual(report.include,[]);
  assert.deepEqual(report.exclude,[]);
  assert.equal(report.skipped.sensitive,1);
  assert.equal(report.skipped.excluded,1);
  mkdirSync(join(w.repo,'new-module'));
  w.write('new-module/show.js','export const show = true');
  w.write('new-module/logo.bin',Buffer.from([0,1,2]));
  w.write('new-module/.env','never-send');
  assert.equal((await w.check(lib)).summary.snapshot_id,summary.snapshot_id);
  const next=w.commit();
  const checked=(await w.check(lib)).summary;
  assert.equal(checked.files,4);
  assert.equal(checked.reports[0].commit,next);
  assert.equal(checked.reports[0].skipped.binary,1);
  assert.equal(checked.reports[0].skipped.sensitive,2);
  assert.notEqual(checked.snapshot_id,summary.snapshot_id);
});

test('导入包含和排除目录后规则持久化，排除优先且不误伤同名前缀，范围参与快照',async t=>{
  const w=await workspace(t);
  for(const dir of ['src/api','src/api2','src2']) {
    mkdirSync(join(w.repo,dir));
    w.write(dir+'/view.js',dir);
  }
  w.commit();
  const repo={path:'code',include:['src/','src/api/view.js'],exclude:['src/api/','src/api','src/openapi.json','unknown']};
  writeFileSync(join(w.root,'scope.json'),JSON.stringify({product:'商品',repos:{app:repo}}));
  const lib=await w.create(await w.api('repo/manifest',{path:'scope.json'}));
  await w.restart();
  assert.deepEqual((await w.current(lib)).sources[0].exclude,['src/api','src/openapi.json','unknown']);
  const {summary}=await w.check(lib);
  const [report]=summary.reports;
  assert.deepEqual(report.exclude,['src/api','src/openapi.json','unknown']);
  assert.equal(report.selected,2);
  assert.equal(report.excludedByUser,2);
  assert.equal(report.skipped.outsideScope,2);
  assert.deepEqual(report.unmatched,['src/api/view.js']);
  assert.deepEqual(report.unmatchedExclude,['unknown']);
  assert.equal(report.tracked,report.selected+Object.values<number>(report.skipped).reduce((s,n)=>s+n,0));
  const edit=(lib:Wiki.Payload,exclude:unknown)=>w.api('libraries/'+lib.id,{revision:lib.revision,sources:[{...lib.sources[0],exclude}]});
  const reordered=await edit(lib,[...report.exclude].reverse());
  assert.equal((await w.check(reordered)).summary.snapshot_id,summary.snapshot_id);
  const changed=await edit(reordered,['src/api','src/openapi.json']);
  assert.notEqual((await w.check(changed)).summary.snapshot_id,summary.snapshot_id);
  const none=await edit(changed,['src']);
  assert.match((await w.check(none,400)).error,/没有可分析.*排除/);
});

test('整仓静态提取和单文件排除贯穿检查、生成、证据校验、重放和发布',async t=>{
  const w=await workspace(t);
  w.write('src/other.json','{}');
  w.write('src/bin.json',Buffer.from([1,0]));
  w.commit();
  const lib=await w.create({sources:[{...w.spec,include:[],exclude:['src/other.json']}]});
  const {summary}=await w.check(lib);
  assert.equal(summary.files,1);
  assert.equal(summary.reports[0].skipped.sensitive,1);
  assert.equal(summary.reports[0].skipped.binary,1);
  const job=await w.parse(lib);
  assert.equal(job.input.config.repos.app.wholeRepository,true);
  assert.deepEqual(job.input.summary,summary);
  const base=join(w.storage,'libraries',lib.id);
  const project=readProject(join(base,'jobs',job.id,'project.json'));
  assert.deepEqual([...project.sources.app.files.keys()],['src/openapi.json']);
  const file=(name:string)=>JSON.parse(readFileSync(join(base,'builds',job.buildIds[0],name+'.json')).toString());
  const e=file('evidence'),k=file('knowledge');
  assert.deepEqual(e.snapshot.repos.app.exclude,['src/other.json']);
  validateBundle(k,e,project);
  e.evidence[0].path='src/other.json';
  assert.throws(()=>validateBundle(k,e),/证据超出快照范围/);
  const published=await w.publish(lib,job.buildIds[0],'v1');
  assert.equal(published.current,job.buildIds[0]);
  const noFilters=await w.create({sources:[{...w.spec,include:[]}]});
  assert.equal((await w.check(noFilters)).summary.files,2);
});

test('排除规则约束模型的文件列表与读取工具，不能通过引用排除内容绕过范围',async t=>{
  const w=await workspace(t),peer=await provider(t);
  const model=await w.api('models',{name:'本机',model:'fixture',endpoint:peer.endpoint});
  await w.api('models/'+model.id+'/test',{revision:model.revision});
  mkdirSync(join(w.repo,'sensitive-area'));
  w.write('sensitive-area/customer.sql','never-send-customer');
  w.commit();
  for(const include of [[],['src','private.txt','sensitive-area']]){
    const lib=await w.create({settings:{mode:'agent',localOnly:true},sources:[{key:'app',path:w.repo,include,
      exclude:['src/openapi.json','private.txt','sensitive-area']}]});
    const job=await w.parse(lib);
    assert.equal(job.input.summary.files,1);
    assert.equal(job.input.summary.reports[0].excludedByUser,3);
  }
  const sent=JSON.stringify(peer.requests);
  assert.match(sent,/showItems/);
  assert.match(sent,/超出已选源码范围/);
  assert.doesNotMatch(sent,/never-send|sensitive-area|src\/openapi\.json/);
});

test('非法配置不能静默扩大范围，独立 CLI 清单仍须显式授权全仓或声明包含路径',async t=>{
  const w=await workspace(t);
  for(const exclude of ['src',null,[''],['.'],['/absolute'],['../x'],['src/.hidden'],['src\\outside'],['D:/repo'],[42]]) {
    await w.api('libraries',{name:'错误',sources:[{...w.spec,exclude}]},400);
  }
  await w.api('libraries',{name:'矛盾',sources:[{...w.spec,wholeRepository:true}]},400);
  const read=(opts:Wiki.Payload)=>readProjectConfig({product:'商品',repos:{app:{
    repository:'app',path:w.repo,commit:w.first,...opts}}},w.root);
  assert.throws(()=>read({}),/必须声明/);
  assert.throws(()=>read({include:[]}),/必须声明/);
  assert.throws(()=>read({include:['src'],wholeRepository:true}),/必须声明/);
  assert.throws(()=>read({wholeRepository:true,exclude:['../src']}),/排除范围/);
  assert.ok(read({wholeRepository:true}).sources.app.files.has('src/index.js'));
});
