import type * as Wiki from '../shared/knowledge.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {parse as parseYaml} from 'yaml';
import {workspace} from './workspace-fixture.ts';
import {withWiki} from '../service/wiki-client.ts';
import {readWiki,glossary} from '../service/wiki-reader.ts';

const port=(w:Wiki.Payload)=>Number(new URL(w.url).port);
const request=async(w:Wiki.Payload,route:string,body?:Wiki.Payload|null,client:string='agent')=>fetch(w.url+'/api/'+route,{
  method:body?'POST':'GET',headers:{'content-type':'application/json','X-Wiki-Client':client},
  body:body?JSON.stringify(body):undefined
});
async function setup(t:import('node:test').TestContext) {
  const w=await workspace(t),lib=await w.create();
  const [build_id]=(await w.parse(lib)).buildIds;
  return {w,lib,ref:{library_id:lib.id,build_id}};
}

test('Agent 客户端仅能调用已声明的查询，不返回管理目录、配置或未发布版本',async t=>{
  const {w,lib,ref}=await setup(t);
  const before=await w.api('workspace');
  for(const [route,data,status] of [['workspace',null,403],['agent',null,403],['libraries',{name:'越界'},403],
    ['libraries/'+lib.id+'/publish',{id:ref.build_id},403],['agent/probe',{},403],['agent/wiki_run',{},404],
    ['agent/wiki_search',null,405],['agent/wiki_search',{...ref,terms:['商品']},404],
    ['agent/wiki_search',{library_id:lib.id,terms:['商品']},400],['agent/wiki_list_baselines',{path:w.root},400],
    ['agent/wiki_list_baselines',{limit:21},400],['agent/wiki_list_baselines',{start:0},400],
    ['agent/wiki_list_baselines',{library_id:'../a'},400]] as const) {
    assert.equal((await request(w,route,data)).status,status,route);
  }
  assert.equal((await request(w,'agent/wiki_list_baselines',{},'other')).status,403);
  const no=await (await request(w,'agent/wiki_list_baselines',{history:true})).json();
  assert.equal(no.status,'no_published_baseline');
  assert.deepEqual(no.results,[]);
  assert.deepEqual(before,await w.api('workspace'));
});

test('接入页提供可独立安装的产品知识 Skill，名称、调用入口和 MCP 清单一致',async t=>{
  const w=await workspace(t);
  const guide=await w.api('agent');
  const folder=new URL('../.agents/skills/read-product-wiki/',import.meta.url);
  assert.equal(guide.skillText,readFileSync(new URL('SKILL.md',folder),'utf8'));
  const [,frontmatter]=guide.skillText.split(/^---$/m);
  const {name,description}=parseYaml(frontmatter);
  assert.equal(guide.skillName,name);
  assert.equal(name,'read-product-wiki');
  assert.ok(description.trim());
  const ui=parseYaml(readFileSync(new URL('agents/openai.yaml',folder),'utf8'));
  assert.ok(ui.interface.default_prompt.includes('$'+name));
  await withWiki(port(w),undefined,async(call,tools)=>{
    assert.deepEqual(guide.tools.map((t:Wiki.Payload)=>t.name),tools.map(t=>t.name));
    assert.equal((await call('wiki_list_baselines')).status,'no_published_baseline');
  });
});

test('MCP 旧版兼容模式保留六个工具、基线绑定、术语、翻页和批量回查',async t=>{
  const {w,lib,ref}=await setup(t);
  await w.publish(lib,ref.build_id,'商城初版');
  const other=await w.create({name:'另一个商城'});
  await w.publish(other,(await w.parse(other)).buildIds[0],'另一个版本');
  const termsFile=join(w.root,'terms.json');
  writeFileSync(termsFile,JSON.stringify({[lib.id]:{'目录入口':'查看商品'}}));
  w.opts.termsFile=termsFile;
  await w.restart();
  const before=await w.api('workspace');
  await withWiki(port(w),lib.id,async(call,tools)=>{
    assert.equal(tools.length,6);
    for(const tool of tools) {
      assert.equal(tool.annotations!.readOnlyHint,true);
      assert.equal(tool.annotations!.openWorldHint,false);
      if(tool.name!=='wiki_list_baselines') {
        assert.ok(tool.inputSchema.required!.includes('build_id'));
        assert.ok(tool.inputSchema.required!.includes('library_id'));
      }
    }
    const list=await call('wiki_list_baselines');
    assert.deepEqual(list.results.map((a:Wiki.Payload)=>a.library_id),[lib.id]);
    assert.equal(list.results[0].build_id,ref.build_id);
    assert.equal(list.results[0].purpose,'existing_product_behavior');
    assert.equal(list.results[0].repos[0].commit,w.first);
    assert.ok(!JSON.stringify(list).includes(w.root));
    await assert.rejects(call('wiki_list_baselines',{library_id:other.id}),/未开放/);
    await assert.rejects(call('wiki_search',{terms:['查看商品'],library_id:lib.id}));
    await assert.rejects(call('wiki_search',{...ref,terms:['   ']}));
    await assert.rejects(call('wiki_search',{...ref,terms:['查看商品'],path:w.repo}));
    const q=await call('wiki_search',{...ref,terms:['目录入口','查看商品'],type:'capabilities'});
    assert.equal(q.total,1);
    const {id}=q.results[0];
    assert.equal(q.results[0].title,'查看商品');
    assert.equal((await fetch(q.results[0].reader)).status,200);
    const expanded=await call('wiki_search',{...ref,terms:['目录入口']});
    assert.ok(Array.isArray(expanded.terms)&&expanded.terms.some((t:Wiki.Payload)=>t.expanded&&t.count));
    assert.equal((await call('wiki_search',{...ref,terms:['未命中1234']})).status,'not_found');
    assert.equal((await call('wiki_search',{...ref,terms:['查看商品'],start:999})).status,'page_out_of_range');
    for(const [name,args] of [['wiki_get_behavior',{id,view:'record'}],['wiki_get_impact',{id}],
      ['wiki_get_journey',{id}],['wiki_trace',{id}]] as const) {
      const r=await call(name,{...ref,...args});
      assert.equal(r.build_id,ref.build_id);
      assert.equal(r.snapshot_id,q.snapshot_id);
      assert.equal(r.runtime_observed,false);
      assert.ok(!JSON.stringify(r).includes(w.repo));
    }
    assert.equal((await call('wiki_get_behavior',{...ref,id})).status,'inventory_only');
    assert.equal((await call('wiki_get_journey',{...ref,id})).status,'no_links');
    assert.equal((await call('wiki_get_behavior',{...ref,id:'missing'})).status,'not_found');
    await assert.rejects(call('wiki_get_behavior',{...ref,id,field:'x'}),/rules/);
    const traced=await call('wiki_trace',{...ref,id,limit:1});
    assert.equal(traced.results[0].commit,w.first);
    assert.equal(traced.results[0].path,'src/openapi.json');
    const evidence=traced.results[0].id;
    const single=await call('wiki_trace',{...ref,id:evidence});
    assert.equal((single.subject as {type:string}).type,'evidence');
    const batch=await call('wiki_trace',{...ref,id:[id,evidence,'missing']});
    assert.equal(batch.status,'partial');
    assert.deepEqual(batch.missing_ids,['missing']);
    assert.deepEqual(batch.results.find((item:Wiki.Payload)=>item.id===evidence)!.for_ids,[id,evidence]);
    assert.equal(batch.total,traced.total);
    assert.ok(!JSON.stringify(batch).includes('never-send'));
  },{legacy:true});
  const guide=await w.api('agent');
  assert.equal(guide.tools.length,5);
  assert.ok(guide.launch.args.includes(String(port(w))));
  const checked=await w.api('agent/probe',{library_id:lib.id,terms:['目录入口']});
  assert.equal(checked.tool_count,5);
  assert.ok(checked.total>0);
  assert.deepEqual(before,await w.api('workspace'));
});

test('版本切换不中途刷新 Agent 基线，归档后已连接的客户端也不能继续读取',async t=>{
  const {w,lib,ref}=await setup(t);
  const v1=await w.publish(lib,ref.build_id,'首版');
  await withWiki(port(w),undefined,async call=>{
    const first=(await call('wiki_list_baselines')).results[0];
    w.contract('查询最新商品');
    w.commit();
    const [second]=(await w.parse(v1)).buildIds;
    const search=(build_id:string)=>call('wiki_search',{...ref,build_id,terms:['查看商品'],kind:'feature'});
    await assert.rejects(search(second),/已发布/);
    const v2=await w.publish(v1,second,'新版');
    assert.equal((await call('wiki_list_baselines')).results[0].build_id,second);
    const page=await call('wiki_list_baselines',{history:true,limit:1});
    assert.equal(page.next_start,2);
    const previous=await call('wiki_list_baselines',{history:true,limit:1,start:page.next_start});
    assert.equal(previous.results[0].build_id,first.build_id);
    const original=await search(ref.build_id);
    assert.equal(original.results[0].title,'查看商品');
    assert.equal(original.snapshot_id,first.snapshot_id);
    assert.notEqual((await search(second)).snapshot_id,first.snapshot_id);
    await w.api('libraries/'+lib.id,{archived:true,revision:v2.revision});
    assert.equal((await call('wiki_list_baselines',{history:true})).total,0);
    await assert.rejects(search(ref.build_id),/已发布/);
  });
});

test('读取固定构建前重新核验内容，拒绝手改证据及版本错配',async t=>{
  const {w,lib,ref}=await setup(t);
  const published=await w.publish(lib,ref.build_id,'初版');
  const path=join(w.storage,'libraries',lib.id);
  const db={state:{libraries:[published]},dir:()=>path};
  const read=()=>readWiki(db as unknown as Parameters<typeof readWiki>[0],'wiki_search',{...ref,terms:['商品']},glossary(),w.url);
  const r=read();
  assert.equal(r.status,'ok');
  const original=published.versions[0].snapshot;
  published.versions[0].snapshot='another';
  assert.throws(read,/不匹配/);
  published.versions[0].snapshot=original;
  const file=join(path,'builds',ref.build_id,'evidence.json');
  const e=JSON.parse(readFileSync(file).toString());
  e.evidence[0].path='bad';
  writeFileSync(file,JSON.stringify(e));
  assert.throws(read,/校验/);
});

test('默认 MCP 的五个业务工具支持空词浏览、直达条目、区分覆盖缺口和严格参数',async t=>{
  const {w,lib,ref}=await setup(t);
  await w.publish(lib,ref.build_id,'商品');
  const before=await w.api('workspace');
  await withWiki(port(w),lib.id,async(call,tools)=>{
    assert.deepEqual(tools.map(t=>t.name),['wiki_list_baselines','wiki_browse','wiki_search','wiki_read','wiki_related']);
    for(const tool of tools){
      assert.ok(tool.annotations!.readOnlyHint&&tool.outputSchema!.properties!.results);
      if(tool.name!=='wiki_list_baselines'){
        assert.ok(tool.inputSchema.required!.includes('library_id'));
        assert.ok(tool.inputSchema.required!.includes('build_id'));
      }
    }
    await assert.rejects(call('wiki_trace',{...ref,id:'x'}));
    await assert.rejects(call('wiki_search',{...ref,type:'objects',terms:['商品']}));
    await assert.rejects(call('wiki_read',{...ref,id:'x',path:'/'}));
    await assert.rejects(call('wiki_browse',{...ref,library_id:'other'}),/未开放/);
    const read=(tool:string,args:Wiki.Payload={})=>call('wiki_'+tool,{...ref,...args});
    const root=await read('browse');
    assert.deepEqual(root.results.map((x:Wiki.Payload)=>x.kind),['feature','object','journey']);
    assert.equal(root.results[2].status,'not_collected');
    assert.equal((await read('browse',{kind:'journey'})).status,'not_collected');
    const domain=(await read('browse',{group_by:'domain'})).results[0].domain;
    assert.ok(domain);
    const feature=(await read('browse',{kind:'feature',domain})).results[0];
    assert.equal(feature.title,'查看商品');
    assert.ok(feature.reader.endsWith('#'+feature.id));
    assert.equal((await read('browse',{domain:'无此域'})).status,'not_found');
    await assert.rejects(read('browse',{kind:'feature',group_by:'domain'}),/单独/);
    const id=feature.id;
    const overview=await read('read',{id});
    assert.equal(overview.section,'overview');
    assert.equal(overview.results[0].depth,'inventory');
    assert.ok(overview.results[0].available_sections.includes('record'));
    assert.equal((await read('read',{id,section:'actions'})).status,'inventory_only');
    assert.equal((await read('read',{id:'bad'})).status,'not_found');
    assert.equal((await read('related',{id,relation:'journeys'})).status,'not_collected');
    assert.equal((await read('search',{terms:['商品'],kind:'feature'})).results[0].id,id);
    assert.equal((await read('search',{terms:['missing'],kind:'feature'})).status,'not_found');
    assert.equal((await read('search',{terms:['商品'],kind:'journey'})).status,'not_collected');
    await assert.rejects(read('read',{id,step_id:'submit'}),/旅程 ID/);
    await assert.rejects(read('read',{id,section:'actions',field:'x'}),/rules/);
    await assert.rejects(read('read',{id,section:'actions',step_id:'s'}),/steps/);
    for(const row of [root,overview]){
      assert.equal(row.snapshot_id,root.snapshot_id);
      assert.ok(!JSON.stringify(row).includes(w.root));
    }
  });
  const browser={url:'http://localhost:'+port(w)};
  const direct=await (await request(browser,'agent/wiki_browse',{...ref,kind:'feature'})).json();
  const probe=await (await request(browser,'agent/probe',{library_id:lib.id,terms:[],kind:'feature'},'workspace')).json();
  assert.equal(probe.tool,'wiki_browse');
  assert.equal(probe.results[0].title,'查看商品');
  assert.equal(new URL(probe.results[0].reader).origin,browser.url);
  assert.equal(direct.results[0].reader,probe.results[0].reader);
  assert.equal((await fetch(probe.results[0].reader)).status,200);
  await w.api('agent/probe',{library_id:lib.id,terms:[],kind:'detail'},400);
  assert.deepEqual(before,await w.api('workspace'));
});
