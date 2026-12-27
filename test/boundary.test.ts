import type * as Wiki from '../shared/knowledge.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {describeBuild} from '../service/versions.ts';
import {analyze} from '../src/build.ts';
import {applyCandidates} from '../src/host.ts';
import {mergeSuite,validatePlan} from '../src/product.ts';
import {assertFacts,boundaryReport} from '../src/boundary.ts';
import {newBundle,dimensions} from '../src/source.ts';
import {query,renderWiki} from '../src/views.ts';
import {renderReader} from '../scripts/reader.ts';
import {validateBundle} from '../src/validate.ts';
import {inputShape,wikiShape} from '../src/schema.ts';
import {diffBundles} from '../src/diff.ts';
import {revisionRequest,revise} from '../src/revise.ts';
import {draft} from '../src/draft.ts';
import {supportIndex} from '../src/support.ts';

function fixture() {
  const sources:Wiki.Payload={},repos:Wiki.Payload={},files:Wiki.Payload={},refs:Wiki.Payload={};
  const snapshot_id='sample';
  for(const [repo,path,lines] of [
    ['ui','src/view.js',{form:'onSave(name)',link:'navigate(result.id)',display:'show(item.status)',blocked:'onError(message)',retry:'showError(message)'}],
    ['api','src/items.py',{store:'return create(name)',fetch:'return get(id)'}]
  ] as const) {
    const body=Object.values(lines).join('\n');
    const meta={repository:repo,commit:'a'.repeat(40),adapter:'source',include:['src']};
    files[repo]={meta,files:new Map([[path,body]]),blobs:new Map([[path,(repo==='ui'?'c':'d').repeat(40)]]),
      coverage:{skipped:{},unmatched:[]}};
    repos[repo]=meta;
    for(const [i,[id,anchor]] of Object.entries(lines).entries()) {
      sources[id]={repo,path,anchor,start:i+1,end:i+1};
      refs[id]=[id];
    }
  }
  const project={snapshot:{snapshot_id,product:'目录',profile:'general',repos,runtime_observed:false},sources:files} as Wiki.Project;
  const cap='host.catalog.save',context='host.catalog.member',object='host.catalog.item',
    write='host.catalog.create',read='host.catalog.reload',display='host.catalog.show',error='host.catalog.error';
  const records:Wiki.Payload[]=[];
  function record(dimension:string,id:string,fields:Wiki.Payload,source:string){records.push({dimension,id,fields,refs:refs[source],gaps:[]});}
  record('capabilities',cap,{domain:'资料',feature_path:['目录'],name:'建立条目',entries:['表单'],aliases:[],depth:'detailed'},'form');
  const dependency={behavior_id:read,kind:'response',data:'条目编号',object_id:object,source:'创建响应的 result.id',refs:refs.link};
  record('contexts',context,{actor:'成员',prerequisites:[],configuration:[],data_dependencies:[dependency]},'form');
  record('objects',object,{name:'条目',identity:['id'],states:[]},'store');
  function behavior(id:string,action:string,source:string,outcome:string,what:string,access?:string) {
    record('behaviors',id,{capability_id:cap,context_id:context,object_id:object,entry:'目录',before:'已进入目录',
      input:'业务资料',action,rule_ids:[],observations:[{outcome,when:'处理结束',where:'目录',what,refs:refs[source]}],
      after:what,...(access&&{effects:[{object_id:object,access,detail:action}]})},source);
  }
  behavior(write,'点击保存','store','success','返回编号','create');
  const writer=records.at(-1)!;
  writer.fields.observations.push({outcome:'failure',where:'表单',when:'提交失败',what:'显示失败原因',refs:refs.blocked});
  behavior(read,'读取详情','fetch','success','返回条目','read');
  behavior(display,'显示状态','display','success','显示系统生成的状态');
  behavior(error,'显示错误消息','retry','failure','显示失败原因');
  const edge=(to_step:string,ref:string,exception?:Wiki.Payload)=>({to_step,when:'处理结束',refs:refs[ref],...(exception&&{exception})});
  const step=(step_id:string,behavior_id:string,needs:string[],provides:string[],next:Wiki.Payload[]=[])=>({step_id,behavior_id,needs,provides,next});
  const steps=[
    step('save',write,[],['编号'],[edge('read','link'),edge('failed','blocked',{observation:1,resolution:'stop'})]),
    step('read',read,['编号'],['详情'],[edge('view','display')]),
    step('view',display,['详情'],[]),step('failed',error,[],[])
  ];
  const readback={method:'direct',write:'save',read:'read',observe:'view',scope:['编号'],displayed:['状态'],
    observation:0,link:'创建响应的编号成为读取参数。',refs:{write:refs.store,read:refs.fetch,observe:refs.display,link:refs.link}};
  const flow={id:'host.catalog.flow',goal:'保存条目后查看状态',start:'目录',end:'显示状态或失败原因',steps,gaps:[],readback};
  const input={format:'semantic.v2',snapshot_id,sources,records,flows:[flow]};
  const plan={format:'discovery.v3',snapshot_id,sources:{form:sources.form},tasks:[
    {id:'catalog',title:'目录',scope:'创建和查看',roots:Object.keys(files).map(repo=>({repo,path:'src'})),
      journeys:[{id:flow.id,goal:flow.goal,refs:['form']}],
      features:[{domain:'资料',name:'目录',capabilities:[{id:cap,name:'建立条目',refs:['form']}]}]}
  ]};
  const suite={format:'product.v1',plan,parts:{catalog:input}};
  return {project,plan,suite,input,records,writer,flow,steps,dependency,readback,cap,write,read,object,display,
    run:()=>analyze(project,'B-1',input),all:()=>analyze(project,'B-2',suite)};
}

test('固定代码中的操作、真实校验与自动事件可保留，明确的测试设计指令定位到具体字段',()=>{
  for(const text of [
    '验证码校验失败，系统提示请重试。','点击“测试连接”显示当前连接状态。',
    '审批人核对账单，选择通过或退回。','系统逐项核对申请表和原单。','管理员可管理测试用例与断言模板。',
    '用户输入邮箱并点击验证，校验成功后激活账户。','逐项检查客户可访问性。','逐项核对报销票据。','记住账号','支持重试，过期记录由后台自动清理。',
    'The user verifies their email.','The Test Connection button sends a request.',
    '本次复测结果由医生录入。','允许把描述留空，提交时显示错误。','覆盖原有设置后系统会重新加载配置。','支持将回归测试用例按标签分组。','对账服务检查实际金额是否一致。'
  ])assert.doesNotThrow(()=>assertFacts({action:text}),text);
  for(const text of [
    '测试人员应先检查已有订单。','请准备测试账号。','输入可辨认的描述，记下这两个值。','记下返回的 id。','逐项核对 title、body 与预期是否一致。',
    '验证点：新记录可见','断言状态为成功','预期结果：显示保存成功','测试用例：空输入','回归范围：支付及订单',
    '故意留空并提交，查看报错。','准备一组边界值','优先覆盖正常和异常场景','必测项：撤回已付款单','无需回归此入口。',
    '建议覆盖异常和边界值。','SIT 阶段重点回归新增条件','Create a test account.','Verify that the status changes.',
    'Assert that status is 200','Expected result: a toast','Run the test cases.'
  ])assert.throws(()=>assertFacts({gaps:[text]},'/record','host.example'),/host.example \/record\/gaps\/0/,text);
  assert.doesNotThrow(()=>assertFacts({sources:{s:{path:'a',anchor:'断言：成功'}},evidence_ids:['assert that']}));
});

test('输入和发布的 Schema 均拒绝业务字段夹带设计结构，嵌套对象不能充当第二个自由输出通道',async()=>{
  for(const change of [
    (f:Wiki.Payload)=>f.input.test_plan=[],(f:Wiki.Payload)=>f.records[1].fields.preparation=['样本'],(f:Wiki.Payload)=>f.writer.fields.expected_result='提示',
    (f:Wiki.Payload)=>f.writer.fields.observations[0].assertion='通过',(f:Wiki.Payload)=>delete f.writer.fields.observations[0].refs,
    (f:Wiki.Payload)=>f.records[1].fields.data_dependencies[0].test_data='自定义',(f:Wiki.Payload)=>f.flow.scenarios=[],
    (f:Wiki.Payload)=>f.flow.check={},(f:Wiki.Payload)=>f.readback.compare=['原值'],(f:Wiki.Payload)=>f.steps[0].priority='P0',
    (f:Wiki.Payload)=>f.steps[0].next[0].test_point='幂等',(f:Wiki.Payload)=>f.records.push({dimension:'rules',id:'host.r',refs:['form'],gaps:[],
      fields:{subject:'名称',layer:'UI',when:'打开',effect:'初值',field:{field_id:'f',initial_value:{testCases:[]}}}})
  ]) {
    const f=fixture();change(f);
    assert.equal(inputShape('semantic.v2')!(f.input),false,String(change));
    await assert.rejects(f.run(),/格式错误/);
  }
  const {knowledge:k,evidence:e}=await fixture().run();
  const schema=wikiShape(k);
  for(const change of [(x:Wiki.Payload)=>x.assertions=[],(x:Wiki.Payload)=>x.purpose='test_cases',(x:Wiki.Payload)=>x.contexts[0].preparation=[],
    (x:Wiki.Payload)=>x.journeys[0].verification_path=[],(x:Wiki.Payload)=>x.behaviors[0].observations[0].expected='ok']) {
    const copy=structuredClone(k);change(copy);
    assert.equal(schema(copy),false);
    assert.throws(()=>validateBundle(copy,e),/结构校验失败/);
  }
});

test('发现、宿主、任务合并、复查、新包回读均守住边界，旧格式不能混入新计划',async()=>{
  const f=fixture(),{plan,project,input,suite,writer}=f;
  const normal=await f.all();
  const job=revisionRequest(normal,'catalog',input);
  const d=draft(project,plan,'catalog',{job,base:input});
  d.edit('create',b=>{b.fields.action='测试人员应逐项核对返回值。'});
  d.note([],['create'],'检查返回值');
  const patch=d.finish();
  assert.equal(patch.format,'revision.v2');
  assert.throws(()=>revise(job,input,patch),/系统知识边界/);
  assert.throws(()=>revise(job,input,{...patch,format:'revision.v1'}),/格式错误/);
  const bundle=newBundle(project,'demo');
  const raw:Wiki.Payload={...input.records[0],sources:[{...input.sources.form,blob:'c'.repeat(40)}]};
  delete raw.refs;
  raw.gaps=['测试步骤：先登录'];
  assert.throws(()=>applyCandidates(project,bundle,{snapshot_id:plan.snapshot_id,records:[raw]}),/系统知识边界/);
  assert.equal(bundle.k.capabilities.length,0);
  normal.knowledge.behaviors[0].after='预期结果：成功';
  assert.throws(()=>validateBundle(normal.knowledge,normal.evidence),/系统知识边界/);
  writer!.fields.action='记下本次提交的编号';
  await assert.rejects(f.run(),/系统知识边界/);
  assert.throws(()=>mergeSuite(project,suite),/系统知识边界/);
  input.format='semantic.v1';
  assert.throws(()=>mergeSuite(project,suite),/格式错误/);
  plan.tasks[0].journeys[0].goal='设计测试场景';
  assert.throws(()=>validatePlan(project,plan),/系统知识边界/);
});


test('真实回查只需前一操作提供标识，展示消费重读响应，可见字段可由服务端生成',async()=>{
  const f=fixture(),bundle=await f.all();
  const {knowledge:k,evidence:e}=bundle;
  assert.equal(k.purpose,'existing_product_behavior');
  assert.equal(e.semantic!.format,'semantic.v2');
  assert.equal(e.product!.report.dimensions.contexts.data_dependencies,1);
  assert.deepEqual(e.product!.report.dimensions.journeys.with_readback,[f.flow.id]);
  const reply=query(k,e,'journey',f.flow.id);
  assert.equal(reply.purpose,k.purpose);
  assert.equal(reply.runtime_observed,false);
  const [j]=reply.results;
  assert.deepEqual(j.steps[2].needs,['详情']);
  assert.deepEqual(j.readback.displayed,['状态']);
  assert.equal(j.steps[0].next[1].exception.resolution,'stop');
  assert.ok(!('check' in j)&&!('verification_path' in j));
  assert.equal(j.steps[0].context.data_dependencies.length,0);
  assert.equal(j.steps[1].context.data_dependencies.length,1);
  const [dep]=query(k,e,'explain',f.cap,{focus:'data'}).results;
  assert.equal(dep.behavior_id,f.read);
  assert.equal(dep.source,'创建响应的 result.id');
  assert.deepEqual(query(k,e,'explain',f.write,{focus:'data'}).results,[]);
  assert.equal(query(k,e,'trace',dep.refs[0]).results[0].repo,'ui');
  assert.equal(query(k,e,'trace',j.readback.refs.write[0]).results[0].repo,'api');
  const support=supportIndex(f.project,bundle);
  for(const focus of ['data','readback']){
    const {items}=support({focus});
    assert.equal(items.length,1);
    const detail=support({id:items[0].id});
    assert.ok(detail.items.some((x:Wiki.Payload)=>x.kind==='cited'));
    if(focus==='readback')assert.deepEqual(detail.claim.participants,[f.write,f.read,f.display]);
  }
  assert.doesNotMatch(JSON.stringify(e.product!.report.inspection),/"setup"/);
  const pages=renderWiki(k,e);
  assert.ok(pages.has('data.md')&&!pages.has('coverage.md'));
  assert.match(pages.get('data.md'),/创建响应的 result.id/);
  const md=pages.get('journeys/'+j.id+'.md');
  assert.match(md,/展示字段.*状态/);
  assert.doesNotMatch([...pages.values()].join('\n'),/一条可回查路径|核对内容|逐项核对|准备数据|数据准备|造数|比对资料|查漏问题|测试用例|测试点/);
  const html=renderReader(bundle);
  const payload=JSON.parse(html.match(/id="data">([^<]+)<\/script>/)![1]);
  assert.deepEqual(payload.knowledge,k);
  assert.deepEqual(payload.flows,e.semantic!.flows);
  assert.doesNotMatch(JSON.stringify(payload),/verification_path|"check"|"compare"|"preparation"|"inspection"/);
  assert.deepEqual(boundaryReport(k,e).issues,[]);
  for(const stage of ['SDV','SIT','SVT']){
    const sections=query(k,e,'describe',f.cap,{stage}).results[0].sections;
    assert.deepEqual(sections.behaviors,query(k,e,'describe',f.cap).results[0].sections.behaviors);
  }
});

test('不存在重读也可以表达完整业务出口，未知反馈留缺口，无需生成断言或凑路径',async()=>{
  const f=fixture();
  delete (f.flow as Wiki.Payload).readback;
  f.steps.splice(1);
  f.steps[0].next=[];
  f.writer!.fields.observations=[];
  f.writer!.gaps=['提交后的反馈位置没有找到。'];
  f.flow.goal='保存条目';
  f.flow.end='发出保存请求。';
  const {knowledge:k,evidence:e}=await f.run();
  const [row]=query(k,e,'journey',f.flow.id).results;
  assert.equal(row.steps.length,1);
  assert.deepEqual(row.steps[0].behavior.observations,[]);
  assert.ok(!row.readback&&!row.verification_path);
  assert.doesNotMatch(renderWiki(k,e).get('journeys/'+row.id+'.md'),/写入后的读取|成功回查/);
});

test('关联必须有写、读、展示三处依据，不能借失败分支、其他反馈或不存在的范围',async()=>{
  for(const [mutate,error] of [
    [(f:Wiki.Payload)=>f.dependency.behavior_id=f.cap,/类型不符/],
    [(f:Wiki.Payload)=>f.dependency.object_id=f.read,/类型不符/],
    [(f:Wiki.Payload)=>f.dependency.refs=['absent'],/未定义证据/],
    [(f:Wiki.Payload)=>f.readback.refs.observe=['store'],/独立来源/],
    [(f:Wiki.Payload)=>f.readback.observation=1,/成功反馈/],
    [(f:Wiki.Payload)=>f.steps[2].needs=['编号'],/未消费/],
    [(f:Wiki.Payload)=>f.steps[1].needs=[],/未使用/],
    [(f:Wiki.Payload)=>f.readback.scope=['其他编号'],/直接回查标识/],
    [(f:Wiki.Payload)=>f.readback.method='indirect',/limitation/],
    [(f:Wiki.Payload)=>{f.readback.method='indirect';f.readback.limitation='范围不唯一';},/间接回查范围/],
    [(f:Wiki.Payload)=>{f.steps[0].next[1].to_step='read';f.steps[0].next[1].exception.resolution='recover';f.steps.pop();},/失败操作|成功核对/],
    [(f:Wiki.Payload)=>f.readback.link='断言状态为成功',/系统知识边界/],
    [(f:Wiki.Payload)=>f.steps[0].next[0].when='建议覆盖所有成功分支',/系统知识边界/]
  ] as const){
    const f=fixture();mutate(f);
    await assert.rejects(f.run(),error,String(mutate));
  }
  const {knowledge:k,evidence:e}=await fixture().run();
  const d=structuredClone(e);
  delete d.semantic;
  assert.throws(()=>validateBundle(k,d),/交接证据/);
  e.semantic!.flows[0].check={};
  assert.throws(()=>validateBundle(k,e),/业务交接/);
});

test('独立归纳的异常去向由旅程事实生成，不能省略交接证据或引用查漏报告代替',async()=>{
  const f=fixture();
  delete (f.flow as Wiki.Payload).readback;
  const {knowledge:k,evidence:e}=await f.run();
  assert.equal(e.product,undefined);
  const page=renderWiki(k,e).get('exceptions.md');
  assert.match(page,/显示失败原因/);
  assert.match(page,/显示错误消息/);
  assert.doesNotMatch(JSON.stringify(k),/宿主归纳记录|语义待复核/);
  delete e.semantic;
  assert.throws(()=>validateBundle(k,e),/异常分支缺少交接证据/);
});

test('数据依赖独立修订只传播到所用行为，回查语义与引证移动分开计量',async()=>{
  const f=fixture(),before=await f.all();
  const job=revisionRequest(before,'catalog',f.input);
  const d=draft(f.project,f.plan,'catalog',{job,base:f.input});
  const id=d.dependency('reload',{kind:'input',data:'路径参数',source:'navigate 参数',refs:['link']});
  d.note([],[id],'补录读取参数');
  const updated=revise(job,f.input,d.finish());
  f.suite.parts.catalog=updated as typeof f.suite.parts.catalog;
  const after=await f.all(),delta=diffBundles(before,after);
  assert.deepEqual(delta.changed,[id]);
  assert.ok(delta.affected.includes(f.read)&&!delta.affected.includes(f.write));
  updated!.flows[0].readback.limitation='结果只显示状态。';
  const changed=await f.all();
  assert.deepEqual(diffBundles(after,changed).changed,[f.flow.id]);
  updated!.sources.link.anchor='result.id';
  const moved=diffBundles(changed,await f.all());
  assert.ok(moved.relocated.includes(f.flow.id)&&moved.relocated.includes(id));
  assert.deepEqual(moved.changed,[]);
});

test('版本信息能从旧证据恢复引证文件数，同仓同文件合并，跨仓同路径分别计数',()=>{
  const manifest={input:{},coverage:{ui:{selected:2},api:{selected:1}}};
  const knowledge={format:'product-wiki.v0.2',gaps:[]};
  const evidence={snapshot:{repos:{}},evidence:[
    {repo:'ui',path:'src/item'},{repo:'ui',path:'src/item'},{repo:'api',path:'src/item'}]};
  const summary=describeBuild({manifest,knowledge,evidence} as unknown as Wiki.Bundle);
  assert.equal(summary.files,3);
  assert.equal(summary.cited,2);
  assert.match(summary.warning!,/旧版知识/);
});

test('旧包单独给出审视清单，不把旧字段默认为已整改的系统知识',()=>{
  const old:Wiki.Payload={format:'product-wiki.v0.2',...Object.fromEntries(dimensions.map(d=>[d,[]]))} as Wiki.Knowledge;
  old.contexts=[{id:'old',preparation:['先记下返回的编号']}];
  const evidence={semantic:{flows:[{id:'journey',check:{compare:['本次录入值']}}]}};
  const report=boundaryReport(old as Wiki.Knowledge,evidence as unknown as Wiki.Evidence);
  assert.equal(report.status,'legacy');
  assert.deepEqual(report.legacy_fields,{preparation:1,check:1});
  assert.equal(report.issues[0].path,'/contexts/0/preparation/0');
  assert.equal(old.contexts[0].preparation[0],'先记下返回的编号');
});


test('产品中的真实检查只触发回源问题，问题、优先级和调查建议均不进入 Wiki',async()=>{
  const f=fixture();
  f.writer!.fields.action='逐项检查客户可访问性。';
  const {knowledge:k,evidence:e}=await f.all();
  const audit=boundaryReport(k,e);
  assert.equal(audit.status,'review');
  assert.equal(audit.issues.length,0);
  assert.equal(audit.review[0].id,f.write);
  const item=e.product!.report.inspection.items.find((x:Wiki.Payload)=>x.focus==='boundary');
  assert.deepEqual(item.tasks,['catalog']);
  assert.deepEqual(item.paths,[audit.review[0].path]);
  assert.ok(k.behaviors.some(b=>b.action===f.writer!.fields.action));
  assert.doesNotMatch(JSON.stringify(k),/请回源确认|review_actor|priority/);
  assert.doesNotMatch([...renderWiki(k,e).values()].join(''),/请回源确认|review_actor|priority/);
});
