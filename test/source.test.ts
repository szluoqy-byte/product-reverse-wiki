import type * as Wiki from '../shared/knowledge.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {readProject} from '../src/source.ts';

function fixture(t:import('node:test').TestContext, files:Wiki.Payload) {
  const work = mkdtempSync(join(tmpdir(),'wiki-source-'));
  t.after(()=>rmSync(work,{recursive:true,force:true}));
  const root = join(work,'repo'), manifest = join(work,'project.json');
  const git = (...args:string[])=>execFileSync('git',['-C',root,'-c','core.hooksPath=/dev/null',
    '-c','commit.gpgsign=false','-c','user.email=fixture@example.invalid','-c','user.name=Fixture',
    ...args],{encoding:'utf8'}).trim();
  const write = (file:string,body:string)=>{
    const path = join(root,file);
    mkdirSync(dirname(path),{recursive:true});
    if (body === null) symlinkSync('../outside',path);
    else writeFileSync(path,body);
  };
  for (const [file,body] of Object.entries(files)) write(file,body);
  git('init','-q');
  git('add','-f','.');
  git('commit','-qm','fixture');
  const commit = git('rev-parse','HEAD');
  function read(overrides:Wiki.Payload={}) {
    const app = {path:'repo',repository:'sample',commit,adapter:'source',include:['src'],...overrides};
    writeFileSync(manifest,JSON.stringify({product:'Sample',repos:{app}}));
    return readProject(manifest);
  }
  return {git,write,read,commit,root};
}

test('source 按固定提交和声明范围读取任意后缀、无后缀源码、配置与模板',t=>{
  const selected = {
    'src/订单.业务规则':'允许提交 = true\n',
    'src/main.zig':'pub fn main() void {}',
    'src/checkout.liquid':'{{ cart.total }}',
    'src/views/show.html.erb':'<%= order.id %>',
    'src/settings.toml':'limit = 8',
    'src/app.json':'{"active":true}',
    'src/samples/catalog/spec-resolver.ts':'export const resolve = id => id',
    'src/Makefile':'build:\n\techo ok\n',
    'run':'#!/bin/sh\nexit 0\n'
  };
  const {git,write,read,commit} = fixture(t,{...selected,'src-other/ignore.py':'old','runner':'other'});
  write('src/Makefile','different');
  git('commit','-qam','new head');
  write('run','uncommitted');
  const project = read({include:['src','run']});
  const {files,blobs,coverage} = project.sources.app;
  assert.deepEqual(Object.fromEntries(files),selected);
  assert.equal(blobs.get('src/Makefile'),git('rev-parse',commit+':src/Makefile'));
  assert.deepEqual([...blobs.keys()],[...files.keys()]);
  assert.equal(coverage.skipped!.outsideScope,2);
  assert.deepEqual(coverage.unmatched,[]);
  assert.equal(read({include:['run','src','src']}).snapshot.snapshot_id,project.snapshot.snapshot_id);
  assert.deepEqual(read({include:['run','src'],adapter:undefined}).snapshot,project.snapshot);
  assert.throws(()=>read({commit:'HEAD'}),/完整/);
  for (const prefix of ['../src','src/../run','.hidden','src\\child','/src','src/'])
    assert.throws(()=>read({include:[prefix]}),/生产源文件/);
});

test('整仓发现 specs 下的标准契约，限定范围时仍须明确列出文件，排除优先',t=>{
  const file='specs/api/openapi.yml', testFile='tests/specs/openapi.yml';
  const {read}=fixture(t,{'src/run':'run',[file]:'api',[testFile]:'test','specs/other.yml':'other'});
  assert.deepEqual([...read({include:['src','specs']}).sources.app.files.keys()],['src/run']);
  assert.deepEqual([...read({include:[file,testFile]}).sources.app.files.keys()],[file]);
  const all={wholeRepository:true,include:[]};
  assert.deepEqual([...read(all).sources.app.files.keys()],[file,'src/run']);
  assert.deepEqual([...read({...all,adapter:'openapi'}).sources.app.files.keys()],[file]);
  assert.deepEqual([...read({...all,exclude:['specs']}).sources.app.files.keys()],['src/run']);
});

test('source 拒绝非 UTF-8 的 Git 路径，防止同名证据覆盖',t=>{
  const {git,root,read} = fixture(t,{'src/\ufffd.tmpl':'valid','other':'invalid path content'});
  const blob = git('rev-parse','HEAD:other');
  execFileSync('git',['-C',root,'update-index','--index-info'],{
    input:'100644 '+blob+'\t"src/\\377.tmpl"\n'
  });
  git('commit','-qm','non-UTF-8 path');
  const {files,coverage} = read({commit:git('rev-parse','HEAD')}).sources.app;
  assert.deepEqual([...files],[['src/\ufffd.tmpl','valid']]);
  assert.equal(coverage.skipped!.unsafePath,1);
});

test('source 按原因统计被跳过的文件，遗漏的声明范围可见，不暴露其内容',t=>{
  const excluded = ['tests/index.go','__fixtures__/data.json','e2e/run','docs/page.html',
    'node_modules/lib/index.js','vendor/file','README','design.md','manual.rst','LICENSE.txt',
    'cart.test.js','checkout_spec.rb','billing_test.exs','test_main.py','OrderTests.cs',
    'OrderSpec.scala','PayIT.java','TestItem.kt','Store.Tests/Main.cs','mock-data.json'];
  const sensitive = ['.env.local','prod.env','service.pem','deploy.key','id_rsa','credentials.json',
    'secrets/config.yaml','app.secrets.json','client_secret_dev.json','vault.p12'];
  const {read} = fixture(t,{
    ...Object.fromEntries([...excluded,...sensitive].map(name=>['src/'+name,'omitted'])),
    'outside':'outside','src/link':null,'src/.hidden/config':'hidden',
    'src/object.dat':Buffer.from([65,0,66]),'src/control':Buffer.from([1,2,3]),
    'src/invalid':Buffer.from([0xc3,0x28]),'src/other':'-----BEGIN OPENSSH PRIVATE KEY-----\n',
    'src/valid':'ok'
  });
  const {files,blobs,coverage} = read({include:['src','src/invalid','src/docs','missing']}).sources.app;
  assert.deepEqual([...files],[['src/valid','ok']]);
  assert.deepEqual([...blobs.keys()],['src/valid']);
  assert.deepEqual(coverage.unmatched,['missing','src/docs','src/invalid']);
  assert.deepEqual(coverage.skipped,{outsideScope:1,notRegular:1,unsafePath:1,excluded:excluded.length,
    sensitive:sensitive.length+1,tooLarge:0,binary:2,nonUtf8:1});
  assert.equal(coverage.tracked,coverage.selected+Object.values(coverage.skipped).reduce((a,b)=>a+b));
  assert.throws(()=>read({include:['src/object.dat','src/invalid']}),/没有可分析.*"binary":1,"nonUtf8":1/);
});

test('angular 与 openapi 继续限定后缀，显式契约例外和二进制报错保持不变',t=>{
  const {read} = fixture(t,{'src/view.ts':'view','src/view.html':'html','src/page.liquid':'template',
    'src/models.java':'model','src/specs/openapi.yaml':'api','src/other.toml':'config','bad.ts':'a\0b'});
  const angular = read({adapter:'angular'}).sources.app;
  assert.deepEqual([...angular.files.keys()],['src/view.html','src/view.ts']);
  assert.deepEqual(angular.coverage,{tracked:7,selected:2,unmatched:[]});
  const api = read({adapter:'openapi',include:['src','src/specs/openapi.yaml']}).sources.app;
  assert.deepEqual([...api.files.keys()],['src/models.java','src/specs/openapi.yaml']);
  assert.throws(()=>read({adapter:'angular',include:['bad.ts']}),/二进制输入/);
});
import {runProduct} from '../src/run.ts';
import {readFileSync,existsSync} from 'node:fs';
import {loadBuild} from '../src/build.ts';
import {comparison,verifyFreeze} from '../src/trial.ts';

test('没有参照文件也能单任务查漏和补交；CLI 与宿主生成相同预览并拒绝过期响应',async t=>{
  const {root,read}=fixture(t,{'src/view.js':'cancelCart(cartId)','src/read.py':'if cart_id: retry_cart()'});
  const project=read(),{snapshot_id}=project.snapshot;
  const work=dirname(root),config=join(work,'project.json'),out=join(work,'out'),initial=join(work,'tasks');
  const src={repo:'app',path:'src/view.js',start:1,end:1,anchor:'cancelCart'};
  const id='host.cart.drop',f={domain:'购买',name:'购物车'};
  const plan={format:'discovery.v1',snapshot_id,sources:{first:src},tasks:[{
    id:'cart',scope:'购物车',title:'购物车',roots:[{repo:'app',path:'src'}],journeys:[],
    features:[{...f,capabilities:[{id,name:'取消',refs:['first']}]}]}]};
  const record={dimension:'capabilities',id,fields:{domain:f.domain,name:'取消',entries:['页面'],
    depth:'inventory',aliases:[],feature_path:[f.name]},refs:['first'],gaps:[]};
  const part={format:'semantic.v1',snapshot_id,sources:{first:src},records:[record],flows:[]};
  const cli=(...args:string[])=>JSON.parse(execFileSync(process.execPath,['--experimental-strip-types','cli.ts',...args],
    {encoding:'utf8',stdio:['ignore','pipe','pipe']}));
  const phases:string[]=[];
  let change!:Wiki.Payload;
  const agent=async(job:Wiki.Payload,tools:Wiki.Payload)=>{
    phases.push(job.phase);
    if(job.phase==='discover'){
      assert.equal(tools.draft,undefined);
      assert.deepEqual(tools.citation('app','src/view.js',1,1,'cancelCart'),src);
      assert.equal((await tools.contracts()).operations.length,0);
      return plan;
    }
    if(job.phase==='extract'){
      const d=tools.draft();
      d.put(record);
      assert.deepEqual(d.finish(),part);
      assert.deepEqual(tools.draft().finish().records,[]);
      return d.finish();
    }
    if(job.phase==='connect'){
      assert.equal(tools.draft().id('link'),'host.connections.link');
      return null;
    }
    if(job.task==='connections'){
      assert.equal(tools.draft().finish().task,'connections');
      return null;
    }
    assert.equal(job.format,'inspect.v1');
    if(job.round===2){
      const prior=tools.progress();
      assert.ok(job.recheck);
      assert.notEqual(prior.initial.build_id,prior.revised.build_id);
      assert.equal(prior.format,'progress.v1');
      prior.objects.added.push('local-only');
      assert.deepEqual(tools.progress().objects.added,[]);
      return null;
    }
    assert.equal(tools.progress(),null);
    assert.ok(tools.brief().inspection.includes('revision.v2'));
    assert.deepEqual(tools.part(job.task),part);
    assert.equal('reference' in tools,false);
    assert.equal(tools.support({task:job.task}).build_id,tools.questions().build_id);
    assert.equal(tools.handoffs({task:job.task}).build_id,tools.questions().build_id);
    assert.equal(tools.goals({task:job.task}).build_id,tools.questions().build_id);
    const q=job.items.find((x:Wiki.Payload)=>x.kind==='identifier');
    const hit=tools.investigate(q.id,{topic:'async'}).leads.at(0);
    assert.ok(tools.readLead(hit).lines.some((x:Wiki.Payload)=>x.text.includes('cart_id')));
    const d=tools.draft();
    d.edit('drop',(r:Wiki.Payload)=>{r.gaps=['尚未证明实际取消成功。'];});
    d.note([q.id],['drop'],'应区分调用和最终结果。');
    change=d.finish();
    assert.deepEqual(tools.part(job.task),part);
    assert.equal((await tools.contracts()).build_id,tools.questions().build_id);
    return change;
  };
  const result=await runProduct(config,initial,out,agent,{perTask:true,rounds:2});
  assert.equal(result.previews.length,2);
  assert.deepEqual(phases,['discover','extract','connect','review','review','review','review']);
  assert.equal(result.rounds[0].responses.with_changes,1);
  assert.deepEqual(result.rounds[0].responses.edited_ids,[id]);
  assert.deepEqual(JSON.parse(readFileSync(join(initial,'cart.json')).toString()),part);
  assert.equal(existsSync(join(out,'current.json')),false);
  const [start,end]=result.previews;
  const data=result.previews.map(key=>loadBuild(out,key,{project,checkPages:true}));
  const trial=comparison(data,[{cart:change}]);
  const freeze={format:'blind.v1',reference:{sha256:'a'.repeat(64)},trial};
  verifyFreeze(freeze,trial);
  assert.throws(()=>verifyFreeze(freeze,comparison(data,[{cart:{...change,notes:[]}}])),/封存/);
  const args=['--project',config,'--build',start];
  const job=cli('inspect',out,'--job','cart',...args);
  assert.equal(job.inspection_digest,change!.inspection_digest);
  const q=cli('inspect',out,...args,'--focus','objects').items.at(0);
  assert.equal(cli('inspect',out,q.id,...args,'--topic','async').leads[0].path,'src/read.py');
  const apply=(s:string)=>cli('revise',config,s,join(initial,'review-1'),out);
  assert.equal(apply(initial).build_id,end);
  assert.throws(()=>apply(result.directory),/不一致/);
});
