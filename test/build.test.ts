import type * as Wiki from '../shared/knowledge.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,writeFileSync,rmSync,mkdirSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build,loadBuild,selectBuild,generator} from '../src/build.ts';
import {readProject} from '../src/source.ts';
import {diffBundles} from '../src/diff.ts';

const contract=(required:boolean)=>`openapi: 3.0.1
info: { title: Sample, version: "1" }
paths:
  /items:
    post:
      operationId: addItem
      requestBody:
        content:
          application/json:
            schema:
              type: object
              `+(required?'required: [title]':'')+`
              properties:
                title: {type: string}
      responses:
        "201": {description: Created}
`;

function fixture(t:import('node:test').TestContext) {
  const work=mkdtempSync(join(tmpdir(),'wiki-test-'));
  t.after(()=>rmSync(work,{recursive:true,force:true}));
  const root=join(work,'code'), config=join(work,'project.json'),out=join(work,'out');
  const git=(...args:string[])=>execFileSync('git',['-c','core.hooksPath=/dev/null','-c','commit.gpgsign=false',
    '-c','user.email=sample@example.invalid','-c','user.name=Fixture','-C',root,...args],{encoding:'utf8'}).trim();
  mkdirSync(join(root,'src','e2e'),{recursive:true});
  git('init','-q');
  writeFileSync(join(root,'src/e2e/openapi.yml'),contract(true));
  writeFileSync(join(root,'src/feature.spec.yml'),contract(false));
  symlinkSync('openapi.yml',join(root,'src/copy.yml'));
  const path=join(root,'src/openapi.yml');
  const data:Wiki.Payload={product:'example',profile:'inventory',repos:{
    item:{path:'code',repository:'items',commit:'',adapter:'openapi',include:['src']}
  }};
  const save=()=>writeFileSync(config,JSON.stringify(data));
  function commit(source:string){
    writeFileSync(path,source);
    git('add','src');
    git('commit','-qm','fixture');
    data.repos.item.commit=git('rev-parse','HEAD');
    save();
  }
  commit(contract(true));
  return {config,out,path,data,save,commit};
}

test('只读指定提交，忽略未提交、新 HEAD、测试和仓内链接；缓存命中与失败保留原构建',async t=>{
  const {config,out,path,commit,save,data}=fixture(t);
  const pinned=data.repos.item.commit;
  commit(contract(false));
  data.repos.item.commit=pinned;
  save();
  writeFileSync(path,'invalid content');
  const project=readProject(config);
  assert.deepEqual([...project.sources.item.files.keys()],['src/openapi.yml']);
  const v0=await build(config,out);
  assert.equal(loadBuild(out).knowledge.rules[0].field!.required,true);
  assert.equal((await build(config,out)).reused,true);
  assert.equal(readFileSync(path,'utf8'),'invalid content');
  commit('invalid content');
  await assert.rejects(build(config,out));
  assert.equal(loadBuild(out).knowledge.build_id,v0.build_id);
  data.repos.item.commit='HEAD'; save();
  assert.throws(()=>readProject(config),/完整/);
  data.repos.item.commit=pinned;data.historyCases=[];save();
  assert.throws(()=>readProject(config),/不支持/);
});

test('字段语义修订保留 ID，旧版本独立可读，支持选择和命令行查询',async t=>{
  const {config,out,commit}=fixture(t);
  const v0=await build(config,out);
  commit(contract(false));
  const v1=await build(config,out);
  const previous=loadBuild(out,v0.build_id);
  const current=loadBuild(out,v1.build_id,{project:readProject(config),checkPages:true});
  assert.equal(current.knowledge.rules[0].field!.required,false);
  assert.deepEqual(diffBundles(previous,current).changed,[previous.knowledge.rules[0].id]);
  assert.equal(previous.knowledge.rules[0].field!.required,true);
  selectBuild(out,v0.build_id);
  const cli=fileURLToPath(new URL('../cli.ts',import.meta.url));
  const run=(...args:string[])=>JSON.parse(execFileSync(process.execPath,['--experimental-strip-types',cli,...args],{encoding:'utf8'}));
  assert.equal(run('search',out,'addItem').build_id,v0.build_id);
  assert.equal(run('search',out,'addItem','--build',v1.build_id).build_id,v1.build_id);
  assert.equal(run('verify',out,'--build',v1.build_id,'--project',config).source_checked,true);
  assert.throws(()=>loadBuild(out,'../anything'),/构建 ID/);
});

test('拒绝切换已损坏的版本和读取被修改的知识记录',async t=>{
  const {config,out,commit}=fixture(t);
  const v0=await build(config,out);
  commit(contract(false));
  const v1=await build(config,out);
  writeFileSync(join(out,'builds',v0.build_id,'wiki/index.md'),'modified');
  assert.throws(()=>selectBuild(out,v0.build_id),/页面内容/);
  assert.equal(loadBuild(out).knowledge.build_id,v1.build_id);
  writeFileSync(join(out,'builds',v0.build_id,'knowledge.json'),'{}');
  assert.throws(()=>loadBuild(out,v0.build_id),/版本/);
});

test('生成器指纹跟踪 TS 引擎、共享知识类型与协议，忽略说明文件和目录顺序',t=>{
  const root=mkdtempSync(join(tmpdir(),'wiki-fingerprint-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  for(const dir of ['schemas','shared','src']) mkdirSync(join(root,dir));
  const write=(path:string,content='{}')=>writeFileSync(join(root,path),content);
  for(const path of ['package.json','pnpm-lock.yaml','tsconfig.json'])write(path);
  const inputs=['src/views.ts','src/angular.ts','shared/knowledge.ts','schemas/product-wiki.schema.json'];
  for(const path of inputs)write(path);
  const original=generator(root);
  write('src/README.md','engine');
  assert.deepEqual(generator(root),original);
  for(const path of inputs){
    write(path,'{ }');
    assert.notEqual(generator(root).revision,original.revision,path);
    rmSync(join(root,path));
    write(path);
    assert.deepEqual(generator(root),original);
  }
});
