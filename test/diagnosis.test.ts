import type * as Wiki from '../shared/knowledge.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {dimensions,digest} from '../src/source.ts';
import {diagnosis,traceQuestions,reviewPage,balancedTickets,depthProfile} from '../src/balance.ts';
import {assertFacts,boundaryReport,purpose} from '../src/boundary.ts';
import {continuation} from '../src/continuation.ts';
import {classifyIntents,intentCounts,selectRecords,checkRecords} from '../src/assurance.ts';
import {scores} from '../scripts/reports.ts';

function data(){
  const base={snapshot_id:'S',build_id:'B'};
  const k:Wiki.Payload={...base,format:'product-wiki.v0.3',purpose,...Object.fromEntries(dimensions.map(d=>[d,[]]))};
  const e:Wiki.Payload={snapshot:{snapshot_id:'S'},build_id:'B',evidence:[],semantic:{flows:[]},
    product:{plan:{format:'discovery.v3',tasks:[{id:'one',roots:[{repo:'one',path:'src'}]},
      {id:'two',roots:[{repo:'two',path:'src'}]}]},report:{tasks:[{task:'one'},{task:'two'}],inspection:{items:[]}}}};
  const row=(d:string,id:string,fields:Wiki.Payload={},proof:string[]=['a'])=>k[d].push({id,...fields,evidence_ids:proof,gaps:[]});
  row('capabilities','add',{name:'新增条目'});
  row('capabilities','read',{name:'查看条目'},['b']);
  row('contexts','c',{actor:'访客',conditions:[{behavior_id:'post',otherwise:'被拒绝'}],
    data_dependencies:[{behavior_id:'fetch',kind:'response'}]});
  row('objects','o',{name:'条目',states:['启用','停用']});
  row('rules','r',{subject:'标识'});
  row('behaviors','post',{capability_id:'add',context_id:'c',object_id:'o',rule_ids:[],effects:[{access:'create',object_id:'o'}],
    observations:[{outcome:'success',refs:['a']},{outcome:'denied',refs:['a']}]});
  row('behaviors','fetch',{capability_id:'read',context_id:'c',object_id:'o',rule_ids:['r'],
    observations:[{outcome:'success',refs:['b']}],effects:[{access:'read',object_id:'o'}]},['b']);
  row('interactions','i',{behavior_id:'post',mode:'async',rule_ids:[]});
  row('relations','l',{from_id:'add',to_id:'read',kind:'data_consumer'});
  row('journeys','j',{steps:[{step_id:'x',behavior_id:'post',carry:['new'],next:[{to_step:'y'}]},
    {step_id:'y',behavior_id:'fetch',next:[],carry:[]}]});
  e.evidence=[{id:'a',repo:'one',path:'src/a/controller.m',lines:[1,1]},{id:'b',repo:'one',path:'src/b/controller.m',lines:[1,1]}];
  e.semantic.flows.push({id:'j',steps:[{step_id:'x',needs:[]},{step_id:'y',needs:['new']}]});
  return {knowledge:k as Wiki.Knowledge & Wiki.Payload,evidence:e as Wiki.Evidence & Wiki.Payload};
}

test('按动作衡量条件与数据来源，已有角色不能给所有动作自动补齐条件',()=>{
  const {knowledge:k,evidence:e}=data();
  const original=digest(k);
  const m=depthProfile(k,e);
  assert.deepEqual(Object.keys(m),dimensions);
  assert.deepEqual(m.contexts.metrics.map(x=>[x.found,x.of]),[[1,2],[1,2],[0,2]]);
  assert.deepEqual(m.objects.metrics.map(x=>x.found),[0,0,0]);
  assert.deepEqual(m.interactions.metrics.map(x=>x.found),[0,1,1]);
  assert.deepEqual(m.behaviors.metrics.map(x=>x.found),[2,1,1]);
  const issues:Wiki.Payload[]=[];
  traceQuestions(k,e,(focus,kind,subject,ids,question,extra)=>issues.push({focus,kind,subject,ids,question,...extra}));
  assert.deepEqual(new Set(issues.map(x=>x.axis)),new Set(dimensions));
  assert.deepEqual(issues.find(x=>x.kind==='exit')!.exits,[{step:'x',behavior_id:'post',observation:1,outcome:'denied',elsewhere:false}]);
  assert.equal(digest(k),original);
  k.journeys[0].steps[0].next.push({to_step:'y',exception:{observation:1}} as Wiki.Edge);
  k.relations[0].impact={write:{behavior_id:'post'} as Wiki.Endpoint,read:{behavior_id:'fetch'} as Wiki.Endpoint} as Wiki.Impact;
  const cleared:string[]=[];
  traceQuestions(k,e,(_,kind)=>cleared.push(kind));
  for(const kind of ['exit','unproved_effect','handover'])assert.ok(!cleared.includes(kind));
  assert.deepEqual(depthProfile(k,e).journeys.metrics.map(x=>x.found),[1,1,0]);
  assert.throws(()=>depthProfile({...k,purpose:null} as unknown as Wiki.Knowledge,e),/新版|格式/);
});

test('保留长尾问题，首屏维度轮换与精确定位相互独立，支持后续轮次换起点',()=>{
  const source=data() as Pick<Wiki.Bundle,"knowledge"|"evidence">;
  const items=source.evidence.product!.report.inspection.items;
  const add=(n:number,axis:string,kind:string='query')=>{
    for(let i=0;i<n;i++)items.push({id:axis+i,axis,focus:'depth',kind,subject:'c',priority:1,
      title:axis,question:'操作位置',tasks:['one'],related:['r']});
  };
  add(120,'contexts');
  for(const d of [...dimensions,'boundary'])if(d!=='contexts')add(1,d);
  items.push({id:'s',focus:'depth',axis:'contexts',kind:'another',subject:'c',tasks:['one','two'],related:[],priority:1});
  const original=digest(items);
  const a=diagnosis(source,{limit:9});
  assert.deepEqual(a.queue.items.map((x:Wiki.Payload)=>x.axis),['boundary',...dimensions]);
  assert.equal(a.queue.next_start,10);
  assert.equal(diagnosis(source,{task:'connections'}).queue.total,1);
  assert.equal(diagnosis(source,{task:'two',id:'s'}).queue.id,'s');
  assert.throws(()=>diagnosis(source,{task:'two',id:'rules0'}),/不属于/);
  assert.throws(()=>diagnosis(source,{task:'other'}),/未知/);
  assert.throws(()=>diagnosis(source,{axis:'tests'}),/未知/);
  assert.throws(()=>reviewPage(items,{start:0}),/起点/);
  assert.throws(()=>reviewPage(items,{round:0}),/轮次/);
  assert.equal(reviewPage(items,{axis:'contexts',round:2}).items[0].id,'contexts1');
  assert.equal(reviewPage(items,{axis:'contexts'}).items[1].id,'s');
  const all=balancedTickets(items);
  assert.equal(new Set(all.map(q=>q.id)).size,items.length);
  assert.equal(reviewPage(items,{start:items.length}).next_start,null);
  assert.equal(digest(items),original);
});

test('从已引源码向其他仓和同类入口找线索，不把命名习惯、原文或密钥写入问题',()=>{
  const {knowledge:k,evidence:e}=data();
  const files={
    one:{files:new Map([['src/a/controller.m','setShippingAddress(parcelIdentifier)'],
      ['src/b/controller.m','getShippingAddress()'],['src/c/controller.m','unknownAction()'],
      ['src/not-the-same.ext','unknownAction()'],['src2/d/controller.m','setShippingAddress()']])},
    two:{files:new Map([['src/z/file.ext','ignore\nset_shipping_address(parcel_identifier) // raw should never be printed'],
      ['src/z/adapter.ext','set-shipping-address'],['src/z/helper.ext','get()']])}
  };
  const issues:Wiki.Payload[]=[];
  const run=()=>continuation({sources:files} as unknown as Wiki.Project,e.product!.plan,k,e,(_,kind,id,related,text,opts,priority,tasks)=>
    issues.push({kind,id,related,text,opts,priority,tasks}));
  run();
  const peer=issues.find(x=>x.opts.matches===2)!;
  assert.ok(peer.opts.cross_repo);
  assert.deepEqual(peer.tasks,['one','two']);
  assert.equal(peer.opts.pointers[1].start,2);
  assert.equal(issues.filter(x=>x.kind==='peer').length,2);
  assert.equal(issues.find(x=>x.kind==='sibling')!.opts.pointers[0].path,'src/c/controller.m');
  assert.doesNotMatch(JSON.stringify(issues),/shipping|parcel|never|src2|helper|not-the-same/iu);
  e.evidence.push({id:'c',repo:'two',path:'src/z/file.ext',lines:[2,2]} as Wiki.Citation);
  k.behaviors[0].evidence_ids.push('c');
  issues.length=0;run();
  assert.ok(!issues.some(x=>x.opts.pointers.some((p:Wiki.Payload)=>p.path==='src/z/file.ext')));
});

test('产品原生操作和测试指令分流，提示仅要求核对主体，跨字段仍可发现',()=>{
  for(const text of ['点击“测试连接”后显示成功或错误信息','消息中心发送测试请求并记录响应',
    '平台显示“测试步骤：配置来源”字段。','出纳在到账后核对原始发票与账单。','审批人通过后系统保存回执。',
    '管理员在项目里管理测试用例和断言模板。','Select “Test connection” to get the status.'])
    assert.doesNotThrow(()=>assertFacts({action:text}),text);
  for(const text of ['列入本次冒烟测试','需要在 SIT 阶段验证批量操作。','预期应当显示空列表。',
    '刻意把类型清空。','用例优先级：P0','构造一条不存在的记录','建议补测负向用例',
    '采用等价类划分法设计输入。','用例结束后删除本次数据。','点击“确认”后，断言数量不变。',
    '演示后。预 期 结 果：失败。','Expected response: 200.','Deliberately leave the address blank.',
    'Include this in the regression suite.'])
    assert.throws(()=>assertFacts({action:text}),/系统知识边界/,text);
  assert.throws(()=>assertFacts({field:{field_id:'用例编号：A'}}),/field_id/);
  const {knowledge:k,evidence:e}=data();
  k.journeys[0].readback={displayed:['分别输入多个取值并检查结果是否正确。']} as Wiki.Readback;
  assert.equal(boundaryReport(k,e).review[0].id,'j');
  assert.doesNotThrow(()=>assertFacts({id:'测试点：A',sources:{a:{anchor:'断言输出'}}}));
});

test('输出侧记录抽查分层去重、复核证据与抽样摘要绑定，不以零规则命中代替正确性',()=>{
  const d=data() as Pick<Wiki.Bundle,"knowledge"|"evidence">,k=d.knowledge;
  k.behaviors.forEach((b:Wiki.Rows["behaviors"])=>b.action='点击测试按钮');
  const s=selectRecords(d,1);
  assert.equal(s.items.length,9);
  const review={format:'record-review.v1',selection_digest:digest(s),decisions:Object.fromEntries(s.items.map(x=>
    [x.id,{intent:'product',support:'supported',note:'局部依据充分',refs:[x.evidence_ids[0]]}]))};
  const result=checkRecords(s,review);
  assert.equal(result.overlap,1);
  assert.deepEqual([result.sampled.total,result.flagged.total],[8,2]);
  assert.throws(()=>checkRecords(s,{...review,selection_digest:'stale'}),/不匹配/);
  review.decisions.add.refs=['wrong'];
  assert.throws(()=>checkRecords(s,review),/依据/);
  const cases={format:'intent-benchmark.v1',items:[
    {id:'a',truth:'design',text:'预期结果：返回成功'},{id:'b',truth:'product',text:'收到测试消息。'},
    {id:'c',truth:'product',text:'打开统计详情。'}]};
  const labels=classifyIntents(cases);
  assert.deepEqual(intentCounts(cases,labels),{design:{total:1,blocked:1,review:0,clear:0},product:{total:2,blocked:0,review:1,clear:1}});
  assert.throws(()=>intentCounts({...cases,items:cases.items.slice(1)},labels),/不一致/);
});

test('同维广度和深度按参照项分别计数，部分命中不计分，标注漂移拒绝比较',()=>{
  const b={reference_digest:'ref',snapshot_id:'S',items:dimensions.flatMap(d=>['breadth','depth'].map(axis=>({
    dimension:d,axis,id:d+axis,status:'partial'})))};
  const a=structuredClone(b);
  a.items[0].status='hit';a.items[1].status='missing';
  const result=scores(b,a);
  assert.equal(result.axes!.breadth.capabilities.revised.hit,1);
  assert.equal(result.axes!.depth.capabilities.revised.hit,0);
  assert.equal(result.inventory.total,8);
  assert.equal(result.probes.total,8);
  assert.equal(result.total.regressed.length,1);
  a.items[0].axis='depth';
  assert.throws(()=>scores(b,a),/标注/);
});
