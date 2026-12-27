import type * as Wiki from '../shared/knowledge.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {analyze} from '../src/build.ts';
import {mergeSuite,validatePlan} from '../src/product.ts';
import {propose,audit} from '../src/audit.ts';
import {renderWiki} from '../src/views.ts';

function fixture() {
  const sources:Wiki.Payload={},repos:Wiki.Payload={},parts:Wiki.Payload={};
  const plan:Wiki.Payload={format:'discovery.v1',snapshot_id:'sample',sources:{},tasks:[]};
  for(const repo of ['a','b']){
    const path='src/index',anchor='call '+repo;
    const meta={commit:repo.repeat(40),repository:repo,adapter:'source',include:['src']};
    repos[repo]=meta;
    sources[repo]={meta,files:new Map([[path,anchor]]),blobs:new Map([[path,repo.repeat(40)]]),
      coverage:{skipped:{},unmatched:[]}};
    const ref={repo,path,start:1,end:1,anchor};
    plan.sources[repo]=ref;
    const id='host.'+repo+'.read';
    plan.tasks.push({id:repo,title:repo,scope:'服务',roots:[{repo,path:'src'}],journeys:[],
      features:[{domain:'目录',name:'查询',capabilities:[{id,name:'读取',refs:[repo]}]}]});
    const fields={name:'读取',domain:'目录',feature_path:['查询'],aliases:[],entries:[repo],depth:'inventory'};
    parts[repo]={format:'semantic.v1',snapshot_id:plan.snapshot_id,sources:{local:ref},flows:[],
      records:[{dimension:'capabilities',id,fields,refs:['local'],gaps:[]}]};
  }
  const snapshot={snapshot_id:'sample',product:'示例',profile:'general',repos};
  const project={snapshot,sources} as Wiki.Project;
  const suite={format:'product.v1',parts,plan};
  const run=()=>analyze(project,'test',suite);
  return {project,plan,suite,parts,run};
}

test('计划只有同一快照、范围、归属明确且能回源才可派发',async()=>{
  for(const [change,error] of [
    [(p:Wiki.Payload)=>p.snapshot_id='other',/快照/],
    [(p:Wiki.Payload)=>p.sources.a.anchor='x',/锚点/],
    [(p:Wiki.Payload)=>p.tasks[0].roots[0].path='src2',/超出/],
    [(p:Wiki.Payload)=>p.tasks[0].id='../input',/格式/],
    [(p:Wiki.Payload)=>p.tasks[0].id='connections',/保留/],
    [(p:Wiki.Payload)=>p.tasks[0].features[0].capabilities[0].id='host.b.go',/归属/],
  ] as const){
    const {project,plan}=fixture();
    change(plan);
    assert.throws(()=>validatePlan(project,plan),error);
  }
  const {project,plan,run}=fixture();
  plan.tasks[0].roots[0].repo='b';
  assert.equal(validatePlan(project,plan).unassigned[0].repo,'a');
  await assert.rejects(run(),/未分配/);
});

test('同名来源按仓隔离，同 ID 同语义才合并。独立同名能力保留待审',async()=>{
  const {parts,run}=fixture();
  parts.b.records.push(structuredClone(parts.a.records[0]));
  const {knowledge:k,evidence:e}=await run();
  assert.equal(k.capabilities.length,2);
  assert.equal(k.capabilities[0].evidence_ids.length,2);
  assert.deepEqual(e.product!.origin['host.a.read'],['a','b']);
  assert.deepEqual(e.product!.report.merged,['host.a.read']);
  assert.equal(e.product!.report.review.length,1);
  assert.equal(e.product!.report.dimensions.capabilities.multi_repo.length,1);
  assert.match(renderWiki(k,e).get('coverage.md'),/仅盘点/);
  parts.b.records[1].fields.entries=['different'];
  await assert.rejects(run(),/冲突/);
});

test('不把有文件当作全交付，提示未返回项、计划外能力、名称改变与断开的关系',async()=>{
  const {parts,run,plan}=fixture();
  plan.tasks[0].journeys.push({id:'host.a.trip',goal:'验证',refs:['a']});
  parts.a.records[0].id='host.a.new';
  parts.b.records[0].fields.name='下载';
  const {report}= (await run()).evidence.product!;
  assert.equal(report.tasks[0].delivered,0);
  assert.equal(report.tasks[0].connected,0);
  assert.deepEqual(report.unplanned,['host.a.new']);
  assert.equal(report.wording[0].submitted,'下载');
  for(const s of ['仅盘点','尚未交付','尚未连通','未关联']) assert.ok(report.follow_up.some((x:Wiki.Payload)=>x.why.includes(s)));
  delete parts.b;
  await assert.rejects(run(),/任务未交付/);
});

test('保留跨任务关联。证据别名、任务快照和重复身份严格检查',async()=>{
  const {parts,suite,project,run}=fixture();
  parts.connections={...parts.a,records:[{dimension:'relations',id:'host.links.read',
    fields:{from_id:'host.a.read',to_id:'host.b.read',kind:'消费',reason:'指向同一目录'},refs:['local'],gaps:[]}]};
  assert.deepEqual((await run()).evidence.product!.report.dimensions.relations.cross_task,['host.links.read']);
  parts.connections.records[0].refs=['other'];
  assert.throws(()=>mergeSuite(project,suite),/本地来源/);
  parts.connections.snapshot_id='old';
  await assert.rejects(run(),/快照/);
});

test('证据交叠仅是线索。评分拒绝错维、无理由、重复参照及过期数据',async()=>{
  const {project,plan,run}=fixture(),data=await run();
  const ref={format:'audit.v1',snapshot_id:'sample',items:[
    {id:'read',dimension:'capabilities',label:'获取',source:plan.sources.a},
    {id:'check',dimension:'interactions',label:'验证',source:plan.sources.b},
  ]};
  const {review,leads}=propose(project,data,ref);
  const score=()=>audit(project,data,ref,review).counts;
  assert.equal(leads[0].candidates.length,1);
  assert.equal(score().capabilities.unreviewed,1);
  review.decisions.read={status:'hit',ids:['host.b.read']};
  assert.throws(score,/不同证据/);
  review.decisions.read.ids=['host.a.read'];
  review.decisions.check={status:'hit',ids:['host.b.read']};
  assert.throws(score,/同维/);
  review.decisions.check={status:'missing',ids:[]};
  assert.throws(score,/原因/);
  review.decisions.check.note='未列出调用';
  assert.equal(score().interactions.missing,1);
  assert.equal(score().capabilities.hit,1);
  data.knowledge.capabilities[0].name='换名';
  assert.throws(score,/重新评审/);
  ref.items.push(ref.items[0]);
  assert.throws(score,/重复/);
});
// The discovery input is intentionally incomplete. Only code, never an
// external reference set, is made available to downstream self-inspection.
import {inspector} from '../src/leads.ts';
import {revisionRequest,revise,summarizeRevision} from '../src/revise.ts';

function blind(){
  const f=fixture();
  for(const key of ['a','b']){
    const prefix='host.'+key+'.',part=f.parts[key];
    const file=key==='a'?'src/Submit.java':'src/export.py';
    const text=key==='a'?'if (!parcelId) cancelShipment()':'if parcel_id: retry_shipment()';
    const source=f.project.sources[key];
    source.files.set(file,text);
    source.blobs.set(file,'e'.repeat(40));
    source.files.set('src/index',['call '+key,'show shipment','submit(shipment.id)'].join('\n'));
    const add=(dimension:string,id:string,fields:Wiki.Payload,ref:string='local')=>part.records.push({dimension,id:prefix+id,fields,refs:[ref],gaps:[]});
    part.sources.common={repo:'a',path:'src/index',start:key==='a'?1:2,end:key==='a'?2:3,
      anchor:key==='a'?'call a':'show shipment'};
    part.records[0].fields.depth='detailed';
    add('contexts','context',{actor:'成员',configuration:[],prerequisites:[],preparation:[]});
    add('objects','shipment',{name:key==='a'?'运单':'发货详情',identity:['shipment ID'],states:[]},'common');
    add('behaviors','action',{capability_id:prefix+'read',object_id:prefix+'shipment',context_id:prefix+'context',
      entry:'详情页',before:'已登录',input:'本站运单',action:'查询',after:'展示',rule_ids:[],
      effects:[{object_id:prefix+'shipment',access:key==='a'?'delete':'read',detail:'变更状态',fields:['status']}],
      observations:[{when:'无效编号',where:'详情页',what:'未找到',outcome:'empty'}]});
  }
  return f;
}
test('反向发现未建档标识、交叠位置、删除后影响和没有后继的非成功观察，均不自动生成事实',async()=>{
  const f=blind(),data=await f.run(),{knowledge:k,evidence:e}=data;
  const {items,stats}=e.product!.report.inspection;
  assert.equal(k.objects.length,2);
  assert.deepEqual(k.relations,[]);
  const unknown=items.find((x:Wiki.Payload)=>x.kind==='identifier');
  assert.equal(unknown.term,'parcel');
  assert.deepEqual(unknown.tasks,['a','b']);
  assert.deepEqual(unknown.pointers.map((x:Wiki.Payload)=>x.repo),['a','b']);
  const join=items.find((x:Wiki.Payload)=>x.kind==='overlap');
  assert.deepEqual(join.sides.map((s:Wiki.Payload)=>s.writers),[['host.a.read'],[]]);
  assert.equal(join.focus,'impacts');
  assert.ok(items.some((x:Wiki.Payload)=>x.kind==='removal'&&x.subject==='host.a.shipment'));
  assert.ok(items.some((x:Wiki.Payload)=>x.kind==='description'&&x.fields.includes('status')));
  assert.equal(stats.with_effects,2);
  assert.equal(stats.traced_exceptions,0);
  assert.equal(stats.observed_exceptions,2);
  assert.equal(items.filter((x:Wiki.Payload)=>x.kind==='untraced').length,2);
  assert.match(renderWiki(k,e).get('impact.md'),/发货详情/);
  const check=inspector(f.project,data);
  const page=check.list({task:'connections',focus:'objects'});
  assert.ok(page.items.some((x:Wiki.Payload)=>x.id===unknown.id));
  assert.equal(check.list({limit:1,start:2}).items[0].id,items[1].id);
  const query=check.investigate(unknown.id,{topic:'async'});
  assert.equal(query.leads.length,2);
  assert.ok(query.leads.every(x=>x.uncited));
  assert.match(check.read(query.leads.find(x=>x.repo==='b')).lines![0].text,/parcel_id/);
  assert.throws(()=>check.list({task:'missing'}),/任务/);
  assert.throws(()=>check.list({focus:'unknown'}),/方向/);
  assert.throws(()=>check.list({limit:201}),/200/);
  assert.throws(()=>check.investigate('x'),/不存在/);
  assert.throws(()=>check.investigate(unknown.id,{topic:'other'}),/类别/);
  assert.throws(()=>check.investigate(unknown.id,{limit:-1}),/40/);
  assert.throws(()=>inspector({snapshot:{snapshot_id:'other'}} as Wiki.Project,data),/快照/);
  assert.equal(JSON.stringify(e.product!.report.inspection).includes('cancelShipment()'),false);
});
test('同路径跨仓不按位置合并，已覆盖的标识、单文件噪声与敏感名不产生对象问题',async()=>{
  const f=blind();
  f.parts.b.sources.common.repo='b';
  for(const key of ['a','b']) {
    const s=f.project.sources[key];
    s.files.set('src/index',s.files.get('src/index')!.replace('show shipment','show shipment(PackageID)'));
    const file=[...s.files.keys()][1];
    s.files.set(file,'if valid: processSecretKey(private_key)\n'+key+'SingleUseId');
  }
  const {items}=(await f.run()).evidence.product!.report.inspection;
  assert.equal(items.some((x:Wiki.Payload)=>['identifier','overlap'].includes(x.kind)),false);
});
test('同一对象上的影响由显式关系消解，事件交接仍须核实',async()=>{
  const f=blind();
  const b=f.parts.b.records.at(-1).fields;
  b.effects[0].object_id='host.a.shipment';
  b.effects.push({object_id:b.object_id,access:'publish',detail:'入队'});
  const first=await f.run();
  const before=first.evidence.product!.report.inspection.items;
  const pending=before.find((x:Wiki.Payload)=>x.kind==='downstream'&&x.subject==='host.a.shipment');
  assert.ok(pending.readers.includes('host.b.read'));
  assert.ok(before.some((x:Wiki.Payload)=>x.kind==='event'&&x.consumers.length===0));
  f.parts.a.records.push({dimension:'relations',id:'host.a.affects',fields:{from_id:'host.a.read',
    to_id:'host.b.read',kind:'隐藏',reason:'删除后不再返回'},refs:['local'],gaps:[]});
  assert.ok(summarizeRevision(first,await f.run()).cleared.includes(pending.id));
});

test('按任务复查保留原始证据，必须引用当前问题、版本、目标及理由',async()=>{
  const f=blind(),part=f.parts.a,base=structuredClone(part),data=await f.run();
  const job=revisionRequest(data,'a',part);
  assert.deepEqual(revisionRequest(data,'a'),job);
  const {task,snapshot_id,base_digest,inspection_digest}=job;
  const item=structuredClone(part.records.find((x:Wiki.Payload)=>x.dimension==='objects'));
  item.fields.attributes=['status'];
  const tickets=[job.items[0].id];
  const patch={format:'revision.v1',task,snapshot_id,base_digest,inspection_digest,records:[item],notes:[
    {tickets,ids:[item.id],reason:'核对了重新读取时的状态字段'}]};
  const updated=revise(job,part,patch);
  assert.deepEqual(part,base);
  assert.deepEqual(updated!.records.find((x:Wiki.Payload)=>x.id===item.id).fields.attributes,['status']);
  assert.equal(revise(job,part,{...patch,records:[],notes:[{tickets,ids:[],reason:'没有确认新影响'}]}),part);
  for(const [diff,re] of [
    [{review:{}},/格式/],[{notes:[]},/格式/],[{sources:part.sources},/别名/],
    [{task:'b'},/任务/],[{records:[item,item]},/重复/],
    [{notes:[{tickets:['Q-other'],ids:[item.id],reason:'跨问题'}]},/不属于/],
    [{notes:[{tickets,ids:[],reason:'遗漏'}]},/原因/],
    [{notes:[{tickets,ids:['host.missing'],reason:'无改动'}]},/未改动/],
    [{records:[part.records.at(-1)]},/未改动/],
    [{records:[{...item,dimension:'rules'}]},/跨维/],
  ])assert.throws(()=>revise(job,part,{...patch,...diff}),re);
  assert.throws(()=>revisionRequest(data,'other',part),/未知/);
  assert.throws(()=>revisionRequest(data,'a',updated),/不一致/);
  assert.throws(()=>revisionRequest(data,'a',part,0),/轮次/);
  assert.throws(()=>revise(revisionRequest(data,'a',part,2),part,patch),/不一致/);
  f.parts.b.records.at(-1).fields.input='其他条件';
  const stale=revisionRequest(await f.run(),'a',part);
  assert.throws(()=>revise(stale,part,patch),/不一致/);
  const other=revisionRequest(data,'connections');
  assert.ok(other.items.every((x:Wiki.Payload)=>x.tasks.length>1));
});

test('按范围排除需有本任务的计划依据，不能排除已有交付或遮掩其他任务的未交付',async()=>{
  const f=fixture(),a=f.parts.a;
  a.out_of_scope=[{id:a.records[0].id,reason:'仅内部诊断，不产生产品结果'}];
  await assert.rejects(f.run(),/既排除/);
  a.records=[];
  const {report}=(await f.run()).evidence.product!;
  assert.equal(report.excluded[0].id,'host.a.read');
  assert.equal(report.tasks[0].capabilities,0);
  assert.equal(report.tasks[0].features.length,0);
  assert.equal(report.follow_up.some((x:Wiki.Payload)=>x.id==='host.a.read'),false);
  a.out_of_scope[0].id='host.b.read';
  await assert.rejects(f.run(),/当前任务/);
});
import {query} from '../src/views.ts';

test('有明确对象表示关系才可按主体联合查漏和检索，不把共享读写扩展成因果',async()=>{
  const f=blind(),first=await f.run();
  const impact=(data:Wiki.Payload)=>query(data.knowledge,data.evidence,'impact','host.b.shipment').results[0];
  assert.equal(impact(first).operations.length,1);
  const rel={dimension:'relations',id:'host.a.form',fields:{from_id:'host.b.shipment',to_id:'host.a.shipment',
    kind:'representation_of',reason:'同一运单的另一显示方式，复用运单编号。'},refs:['common'],gaps:[]};
  f.parts.a.records.push(rel);
  const data=await f.run(),result=impact(data);
  assert.equal(result.object.id,'host.a.shipment');
  assert.equal(result.representations[0].id,rel.id);
  assert.equal(result.operations.length,2);
  assert.equal(result.relations.length,0);
  const {report}=data.evidence.product!;
  assert.equal(report.dimensions.objects.groups,1);
  assert.equal(report.inspection.items.some((x:Wiki.Payload)=>x.kind==='overlap'),false);
  assert.ok(report.inspection.items.find((x:Wiki.Payload)=>x.kind==='downstream'&&x.readers.includes('host.b.read')));
  assert.match(renderWiki(data.knowledge,data.evidence).get('impact.md'),/复用运单编号/);
  f.parts.a.records.push({...rel,id:'host.a.reverse',fields:{...rel.fields,from_id:'host.a.shipment',to_id:'host.b.shipment'}});
  await assert.rejects(f.run(),/成环/);
  f.parts.a.records.pop();
  rel.fields.from_id='host.a.read';
  await assert.rejects(f.run(),/业务对象/);
});
test('后续复查从未入旅程的功能、同主体读写和任务内未取证文件找下一步',async()=>{
  const f=blind();
  const round=(data:Pick<Wiki.Bundle,"knowledge"|"evidence">,id:string,n:number=2)=>revisionRequest(data,id,f.parts[id],n);
  const base=await f.run();
  assert.equal(round(base,'a',1).recheck,undefined);
  const start=round(base,'a').recheck;
  assert.equal(start.format,'recheck.v1');
  assert.deepEqual(start.candidates.map((c:Wiki.Payload)=>c.id),['host.a.read']);
  assert.ok(start.candidates[0].reasons.includes('no_journey'));
  assert.deepEqual(start.candidates[0].other_tasks,[]);
  assert.deepEqual(start.uncited,[{repo:'a',path:'src/Submit.java'}]);
  assert.deepEqual(round(base,'b').recheck.uncited,[{repo:'b',path:'src/export.py'}]);
  assert.equal(round(base,'connections').recheck.candidates.length,0);
  f.parts.b.records.push({dimension:'relations',id:'host.b.projection',fields:{
    from_id:'host.b.shipment',to_id:'host.a.shipment',kind:'representation_of',reason:'同一运单编号'
  },refs:['common'],gaps:[]});
  const next=await f.run(), {recheck}=round(next,'a');
  assert.deepEqual(recheck.candidates[0].other_tasks,['b']);
  assert.ok(recheck.candidates[0].reasons.includes('shared_write'));
  assert.equal(recheck.candidates[0].untraced.length,1);
  assert.deepEqual(recheck.objects[0].read,['host.b.read']);
  assert.deepEqual(recheck.objects[0].written,['host.a.read']);
  const joined=round(next,'connections');
  assert.equal(joined.recheck.candidates.length,2);
  assert.ok(joined.recheck.candidates.flatMap((c:Wiki.Payload)=>c.questions).every((id:string)=>joined.items.some((q:Wiki.Payload)=>q.id===id)));
  assert.equal(next.knowledge.journeys.length,0);
  f.parts.b.records.find((x:Wiki.Payload)=>x.dimension==='behaviors').fields.effects[0].access='update';
  const onlyWriters=await f.run();
  assert.equal(round(onlyWriters,'connections').recheck.candidates.length,0);
  assert.ok(!round(onlyWriters,'a').recheck.candidates[0].reasons.includes('shared_write'));
});
test('从源码反查未入清单的片段，区分同路径不同仓、行内空白和已取证区间',async()=>{
  const f=fixture();
  f.project.sources.a.files.set('src/index','call a invalidate\nstore(unique)\nrequired\nretry');
  f.project.sources.b.files.set('src/index','call b\n取消后不可用');
  const proof={...f.plan.sources.a,start:3,end:3,anchor:'required'};
  f.parts.a.sources.other=proof;
  f.parts.a.records[0].refs.push('other');
  f.plan.tasks[1].roots.push({repo:'a',path:'src/index'});
  const data=await f.run(),check=inspector(f.project,data);
  const rows=check.uncovered();
  assert.equal(rows.total,3);
  assert.deepEqual(rows.totals,{objects:1,impacts:0,exceptions:2});
  const cross=check.uncovered({task:'connections'});
  assert.deepEqual(cross.items.map(x=>x.start).sort(),[2,4]);
  assert.deepEqual(cross.items.map(x=>x.tasks),[['a','b'],['a','b']]);
  const lead=check.uncovered({task:'a',focus:'objects'}).items[0];
  assert.equal(lead.end,2);assert.equal(lead.uncited_file,false);
  assert.deepEqual(lead.terms,['unique']);
  assert.equal(check.read(lead).lines![0].text,'store(unique)');
  assert.equal(check.uncovered({focus:'exceptions'}).items.filter(x=>x.repo==='b').length,1);
  assert.ok(!JSON.stringify(rows).includes('取消后'));
  assert.deepEqual(check.uncovered({limit:1,start:3}).items,rows.items.slice(2));
  assert.throws(()=>check.uncovered({limit:0}),/200/);
  assert.throws(()=>check.uncovered({focus:'inventory'}),/objects/);
  assert.throws(()=>check.uncovered({task:'other'}),/任务/);
  lead.terms.push('leak');assert.ok(!JSON.stringify(check.uncovered()).includes('leak'));
});
test('同名目录重复提示保留所有位置并优先返回不同文件的片段',async()=>{
  const f=fixture(),s=f.project.sources.a;
  function add(path:string,body:string) {
    s.files.set(path,body);
    s.blobs.set(path,'e'.repeat(40));
  }
  for(const l of ['en','fr','es'])add('src/'+l+'/labels','invalid required retry');
  add('src/Store.unknown','deleteCustomer()\n'+('key'.repeat(1000))+'\nemit()');
  const data=await f.run(),rows=inspector(f.project,data).uncovered().items;
  assert.equal(rows.length,5);
  assert.equal(rows[1].path,'src/Store.unknown');
  assert.deepEqual(rows.filter(x=>x.path.endsWith('labels')).map(x=>x.repeat),[0,1,2]);
  assert.equal(rows.filter(x=>x.path.endsWith('unknown')).length,2);
  assert.ok(rows.every(x=>x.uncited_file));
  assert.equal(data.knowledge.objects.length,0);
});

import {diffBundles} from '../src/diff.ts';
import {citation,draft} from '../src/draft.ts';
import {contractHints} from '../src/contracts.ts';

function depth(withProof:boolean=true){
  const f=blind();
  f.plan.format='discovery.v2';
  const at=(repo:string,name:string)=>f.parts[repo].records.find((x:Wiki.Payload)=>x.dimension===name).fields;
  const o=at('a','objects'),c=at('a','contexts'),b=at('a','behaviors');
  const path='src/index';
  f.project.sources.a.files.set(path,'call a\nshow shipment\nsubmit(shipment.id)\nif role.enabled then pending');
  if(withProof)f.parts.a.sources.guard=citation(f.project,'a',path,4);
  o.states=['已发运','已撤销'];
  b.observations.unshift({outcome:'success',when:'可撤销',where:'详情',what:'撤销完成'});
  b.observations.push({outcome:'denied',when:'无权限',where:'详情',what:'拒绝撤销'});
  at('b','behaviors').effects[0].object_id='host.a.shipment';
  f.parts.a.records.push({dimension:'behaviors',id:'host.a.other',refs:['local'],gaps:[],
    fields:{...b,effects:[{object_id:b.object_id,access:'read',detail:'刷新同一行'}]}});
  const r:Wiki.Payload={from_id:'host.a.read',to_id:'host.b.read',kind:'data_consumer',reason:'清单按运单编号过滤'};
  f.parts.connections={format:'semantic.v1',snapshot_id:'sample',sources:{
    lhs:f.parts.a.sources.local,rhs:f.parts.b.sources.local,common:f.parts.a.sources.common},
    records:[{id:'host.connections.bridge',dimension:'relations',fields:r,refs:['common'],gaps:[]}],flows:[]};
  if(withProof){
    c.conditions=[{behavior_id:'host.a.action',stage:'receiver',kind:'role',when:'操作员可撤销',
      then:'受理申请',otherwise:'拒绝撤销',refs:['guard']}];
    b.changes=[{object_id:b.object_id,from_state:'已发运',to_state:'已撤销',
      when:'撤销成功',observation:0,outcome:'success',refs:['local']},
      {object_id:b.object_id,from_state:'已发运',to_state:'已发运',
        when:'没有权限',observation:2,outcome:'denied',refs:['guard']}];
    r.impact={write:{object_id:b.object_id,behavior_id:'host.a.action',access:'delete'},
      read:{object_id:b.object_id,behavior_id:'host.b.action',access:'read'},scope:'相同运单号',
      when:'已确认',timing:'重新加载后',result:'清单不再列出该运单',except:'缓存仍保留',
      refs:{write:['lhs'],read:['rhs'],link:['common']}};
  }
  return {...f,r,b,c,at};
}

test('v2 查漏从共享上下文、邻接条件、写入保留和已有的弱关系反查，不能自动断言',async()=>{
  const f=depth(false),data=await f.run(),check=inspector(f.project,data);
  const q=check.list({focus:'conditions',task:'a'}).items[0];
  assert.ok(q.checks.some((x:Wiki.Payload)=>x.reasons.includes('shared_context')));
  assert.ok(q.checks.some((x:Wiki.Payload)=>x.reasons.includes('alternative')));
  assert.equal(JSON.stringify(q).includes('if role.enabled'),false);
  const lead=check.investigate(q.id).neighbors.find(x=>x.kind==='role');
  assert.equal(lead.start,4);
  assert.match(check.read(lead).lines![0].text,/if role/);
  assert.ok(check.list({focus:'lifecycle'}).items[0].checks[0].no_change);
  const cause=check.list({focus:'causes',task:'connections'}).items[0];
  assert.deepEqual(cause.candidates[0].fields,['status']);
  assert.equal(cause.candidates[0].cross_task,true);
  assert.equal(data.knowledge.relations[0].impact,undefined);
  assert.equal(data.evidence.product!.report.inspection.stats.depth.impacts,0);
  const before=revisionRequest(data,'a',f.parts.a);
  f.project.sources.a.files.set('src/index','call a\nshow shipment\nsubmit(shipment.id)\nif separate_scope');
  const after=revisionRequest(await f.run(),'a',f.parts.a);
  assert.notEqual(before.inspection_digest,after.inspection_digest);
});
test('分项证据经过任务别名和快照绑定，按具体动作展示，不把同一人的不同权限混用',async()=>{
  const f=depth(),{knowledge:k,evidence:e}=await f.run(),report=e.product!.report;
  const {depth:stats}=report.inspection.stats;
  assert.deepEqual([stats.conditions,stats.transitions,stats.retentions,stats.impacts],[1,1,1,1]);
  assert.ok(!report.inspection.items.some((q:Wiki.Payload)=>q.focus==='causes'));
  const gates=k.contexts.find(x=>x.id==='host.a.context')!;
  assert.ok(gates.evidence_ids.includes(gates.conditions![0].refs[0]));
  assert.equal(e.evidence.find(x=>x.id===gates.conditions![0].refs[0])!.lines[0],4);
  const r=query(k,e,'explain','host.a.action').results[0];
  assert.equal(r.changes[1].observed.outcome,'denied');
  assert.equal(r.outgoing[0].impact.read.behavior_id,'host.b.action');
  assert.equal(query(k,e,'explain','host.b.action').results[0].incoming.length,1);
  assert.deepEqual(query(k,e,'explain','host.a.other').results[0].context.conditions,[]);
  assert.deepEqual(query(k,e,'describe','host.a.other').results[0].sections.contexts[0].conditions,[]);
  const refs=r.outgoing[0].impact.refs;
  assert.deepEqual([refs.write[0],refs.read[0]].map(id=>e.evidence.find(x=>x.id===id)!.repo),['a','b']);
  const pages=renderWiki(k,e);
  for(const [page,word] of [['lifecycle','保持'],['conditions','受理申请'],['causes','重新加载后']]){
    assert.ok(pages.get(page+'.md').includes(word));
    assert.ok(pages.get('index.md').includes(page+'.md'));
    assert.ok(!pages.get(page+'.md').includes('undefined'));
  }
});
test('拒绝串错角色、来源、状态、异常、读写方向和交接主体',async()=>{
  for(const [breakIt,error] of [
    [(f:Wiki.Payload)=>f.c.conditions[0].behavior_id='host.b.action',/上下文/],
    [(f:Wiki.Payload)=>f.c.conditions[0].refs=['no'],/来源/],
    [(f:Wiki.Payload)=>f.c.conditions[0].refs=[],/依据/],
    [(f:Wiki.Payload)=>f.b.changes[0].observation=1,/观察/],
    [(f:Wiki.Payload)=>f.b.changes[0].to_state='虚构',/状态/],
    [(f:Wiki.Payload)=>f.b.changes[1].to_state='已撤销',/部分生效/],
    [(f:Wiki.Payload)=>f.b.changes.push({...f.b.changes[0],to_state:'已发运'}),/重复或冲突/],
    [(f:Wiki.Payload)=>f.b.effects[0].access='read',/新增/],
    [(f:Wiki.Payload)=>f.r.impact.write.behavior_id='host.b.action',/方向/],
    [(f:Wiki.Payload)=>f.r.impact.write.access='publish',/对象读写/],
    [(f:Wiki.Payload)=>f.r.impact.refs.read=['lhs'],/对应行为/],
    [(f:Wiki.Payload)=>delete f.r.impact.refs.link,/字段无效/],
    [(f:Wiki.Payload)=>{f.r.impact.read.object_id='host.b.shipment';f.at('b','behaviors').effects[0].object_id='host.b.shipment';},/同一对象/],
    [(f:Wiki.Payload)=>{f.r.impact.read.access='consume';f.at('b','behaviors').effects[0].access='consume';},/事件发布/],
    [(f:Wiki.Payload)=>{f.parts.connections.sources.rhs=f.parts.connections.sources.lhs;f.parts.b.sources.local=f.parts.connections.sources.lhs;},/可区分/]
  ] as const){
    const f=depth();breakIt(f);
    await assert.rejects(f.run(),error);
  }
});
test('显式对象表示允许跨仓不同读模型，单纯的关联不能建立直接因果',async()=>{
  const f=depth();
  f.r.impact.read.object_id='host.b.shipment';
  f.at('b','behaviors').effects[0].object_id='host.b.shipment';
  f.parts.b.records.push({dimension:'relations',id:'host.b.view',fields:{from_id:'host.b.shipment',
    to_id:'host.a.shipment',kind:'representation_of',reason:'按相同运单号展示'},refs:['common'],gaps:[]});
  const data=await f.run();
  assert.equal(query(data.knowledge,data.evidence,'explain','host.b.shipment').total,3);
  f.parts.b.records.at(-1).fields.kind='associated';
  await assert.rejects(f.run(),/同一对象/);
});
test('同一声明的分项位置变化只报告重定位，修改业务条件报告知识变化',async()=>{
  const f=depth(),first=await f.run();
  f.parts.a.sources.guard=citation(f.project,'a','src/index',3);
  const second=await f.run();
  const delta=diffBundles(first,second);
  assert.deepEqual(delta.changed,[]);
  assert.deepEqual(delta.relocated,['host.a.action','host.a.context']);
  f.c.conditions[0].otherwise='原先可操作';
  assert.deepEqual(diffBundles(second,await f.run()).changed,['host.a.context']);
});
test('草稿助手仅携带用到的依据，针对本任务生成可重放的修订，不能覆盖旧别名',async()=>{
  const f=depth(),base=f.parts.a,job=revisionRequest(await f.run(),'a',base);
  const d=draft(f.project,f.plan,'a',{job,base});
  assert.throws(()=>citation(f.project,'b','src/index',3,4),/越界/);
  assert.throws(()=>citation(f.project,'b','src/index',1,1,'不存在'),/锚点/);
  assert.throws(()=>draft(f.project,f.plan,'b',{job,base}),/复查包/);
  assert.throws(()=>d.source('local',f.plan.sources.b),/冲突/);
  d.source('unused',f.plan.sources.b);
  d.source('more',citation(f.project,'a','src/index',2));
  d.edit('context',x=>x.fields.conditions[0].refs.push('more'));
  d.note([] ,['context'],'核实其他前提');
  const change=d.finish(),newPart=revise(job,base,change);
  assert.deepEqual(Object.keys(change.sources),['more']);
  assert.equal(base.records[1].fields.conditions[0].refs.length,1);
  f.parts.a=newPart;
  assert.equal((await f.run()).knowledge.contexts[0].conditions![0].refs.length,2);
});
test('OpenAPI 盘点与行为互相核对，路径模板只产生线索，多个实现与缺失分别披露',async()=>{
  const p=fixture().project;
  const body='openapi: 3.0.3\ninfo: { title: demo, version: "1" }\npaths:\n  /x/{key}:\n    get:\n      responses: { "200": {description: ok} }\n  /z:\n    post:\n      responses: { "200": {description: ok} }';
  p.sources.a.files.set('src/api.yaml',body);
  const k={snapshot_id:p.snapshot.snapshot_id,interactions:[{id:'a',operation:'GET /x/{id}'},{id:'z',operation:'POST /xx'}]};
  const hints=()=>contractHints(p,{knowledge:k as Wiki.Knowledge});
  assert.deepEqual((await contractHints(p)).totals,{declaration:2});
  assert.deepEqual((await hints()).totals,{candidate:1,unmatched:1});
  assert.deepEqual((await hints()).additional,['z']);
  p.sources.b.files.set('src/other.json',JSON.stringify({openapi:'3.0.3',info:{title:'b',version:'1'},paths:{'/x/{number}':{get:{responses:{}}}}}));
  assert.equal((await hints()).totals.ambiguous,2);
  k.snapshot_id='wrong';
  await assert.rejects(hints(),/快照/);
});

import {sampleDelta,checkSample} from '../src/sampling.ts';
import {digest} from '../src/source.ts';
test('v2 抽查按分项证据取样，去重多分支，引用搬迁和观察改序不冒充新发现',async()=>{
  const a=await depth(false).run(),b=await depth().run();
  const selection=sampleDelta(a,b);
  const {conditions,lifecycle,causes}=selection.groups;
  assert.equal(selection.format,'sample.v2');
  assert.equal(conditions.items.length,1);
  assert.deepEqual(conditions.items[0].evidence_ids,b.knowledge.contexts[0].conditions![0].refs);
  assert.equal(lifecycle.claims,2);
  assert.equal(lifecycle.items.length,1);
  assert.equal(causes.items.length,1);
  const review={format:'sample-review.v1',selection_digest:digest(selection),
    decisions:Object.fromEntries(Object.values(selection.groups).flatMap(g=>g.items.map((x:Wiki.Payload)=>
      [x.key,{status:'supported',note:'逐项核实',refs:x.evidence_ids}])))};
  assert.equal(checkSample(selection,review).causes.supported,1);
  review.decisions[causes.items[0].key].refs=causes.items[0].roles.write;
  assert.throws(()=>checkSample(selection,review),/交接/);
  const c=structuredClone(b),row=c.knowledge.behaviors.find(x=>x.changes)!;
  row.observations.unshift({outcome:'empty',when:'无输入',where:'表单',what:'无内容'} as Wiki.Observation);
  row.changes!.forEach(m=>{m.observation++;m.refs=['relocated'];});
  c.knowledge.relations.find(x=>x.impact)!.impact!.refs.link=['other'];
  assert.ok(Object.values(sampleDelta(b,c).groups).every(g=>g.claims===0));
  row.observations[1].what='已撤销并退款';
  assert.equal(sampleDelta(b,c).groups.lifecycle.claims,1);
});

test('共享对象的候选列表按需展开，不受八条预览的限制，显式影响不重复入题',async()=>{
  const f=depth();
  const base=f.parts.b.records.find((x:Wiki.Payload)=>x.dimension==='behaviors');
  for(let i=0;i<13;i++)f.parts.b.records.push({...base,id:'host.b.another'+i});
  const data=await f.run(),check=inspector(f.project,data),q=check.list({focus:'causes'}).items[0];
  assert.deepEqual([q.candidates.length,q.total,q.omitted],[8,13,5]);
  const union=[...check.readers(q.id,{start:1,limit:8}).items,...check.readers(q.id,{start:9}).items];
  assert.deepEqual(union.slice(0,8),q.candidates);
  assert.equal(new Set(union.map(x=>x.read.behavior_id)).size,13);
  assert.equal(union.some(x=>x.read.behavior_id===base.id),false);
  assert.throws(()=>check.readers(q.id,{limit:201}),/200/);
  assert.throws(()=>check.readers(check.list({focus:'conditions'}).items[0].id),/跨功能影响/);
});

test('复查按指定行为绑定条件和观察，可安全复用同一快照下的其他来源',async()=>{
  const f=depth(false),base=f.parts.a,job=revisionRequest(await f.run(),'a',base);
  const d=draft(f.project,f.plan,'a',{job,base});
  const refs=d.borrow(f.parts.b,['local']);
  assert.deepEqual(refs,d.borrow(f.parts.b,['local','local']));
  assert.throws(()=>d.borrow({...base,snapshot_id:'wrong'},['local']),/快照/);
  assert.throws(()=>d.borrow(f.parts.b,['bad']),/未找到/);
  const guard={stage:'receiver',kind:'role',when:'有权限',then:'受理撤销',refs};
  assert.throws(()=>d.condition('action',{...guard,behavior_id:'unrelated'}),/实际行为/);
  const c=d.condition('action',guard);
  const branch={object_id:'host.a.shipment',from_state:'已发运',to_state:'已撤销',when:'撤销成功',observation:0,refs:['local']};
  assert.throws(()=>d.change('action',{...branch,outcome:'denied'}),/匹配的观察/);
  const b=d.change('action',branch);
  d.get('action').fields.changes.length=0;
  assert.equal(d.get('action').fields.changes[0].outcome,'success');
  d.note([],[c,b],'核对动作条件及分支');
  f.parts.a=revise(job,base,d.finish());
  const {knowledge:k}=await f.run();
  assert.equal(k.contexts[0].conditions![0].behavior_id,b);
  assert.equal(k.behaviors.find(x=>x.id===b)!.changes![0].to_state,'已撤销');
  assert.ok(!base.records.find((x:Wiki.Payload)=>x.id===c).fields.conditions);
});

test('改动单个动作门槛只追该动作和已证明的消费，修改共同准备仍覆盖所有动作',async()=>{
  const f=depth(),a=await f.run();
  f.c.conditions[0].otherwise='交给调度员处理';
  const b=await f.run(),d=diffBundles(a,b);
  assert.deepEqual(d.changed,['host.a.context']);
  assert.ok(d.affected.includes('host.a.action')&&d.affected.includes('host.b.action'));
  assert.ok(!d.affected.includes('host.a.other'));
  const hit=query(b.knowledge,b.evidence,'search','交给调度员处理').results;
  assert.equal(hit[0].id,'host.a.action');
  assert.ok(!hit.some(x=>x.id==='host.a.other'));
  f.c.preparation.push('取得原始运单号');
  assert.ok(diffBundles(b,await f.run()).affected.includes('host.a.other'));
  f.c.preparation.pop();
  const sibling=f.parts.a.records.find((r:Wiki.Payload)=>r.id==='host.a.other');
  sibling.fields.action='另一种只读导出';
  assert.ok(!diffBundles(b,await f.run()).affected.includes('host.b.action'));
});

test('宿主可把两个任务的同名来源分别绑定到跨仓影响。旧关系只补证据，不更改原意',async()=>{
  const f=depth(false),base=f.parts.connections;
  const job=revisionRequest(await f.run(),'connections',base);
  const d=draft(f.project,f.plan,'connections',{job,base});
  const x=depth().r.impact;
  const proof={...x,refs:{write:['local'],read:['local'],link:['common']}};
  const parts={writePart:f.parts.a,readPart:f.parts.b};
  assert.throws(()=>d.impact('bridge',{...proof,read:{...x.read,access:'consume'}},parts),/匹配/);
  assert.throws(()=>d.impact('bridge',proof,{...parts,readPart:f.parts.a}),/端点/);
  assert.throws(()=>d.impact('bridge',proof,{...parts,readPart:{...f.parts.b,snapshot_id:'old'}}),/同快照/);
  assert.throws(()=>d.impact('bridge',{...proof,refs:{...proof.refs,link:['unknown']}},parts),/未知草稿来源/);
  const id=d.impact('bridge',proof,parts);
  assert.throws(()=>d.impact('bridge',proof,parts),/已有影响/);
  d.note([],[id],'核对运单编号与清单过滤');
  const patch=d.finish();
  assert.equal(Object.keys(patch.sources).length,2);
  f.parts.connections=revise(job,base,patch);
  const {knowledge:k,evidence:e}=await f.run();
  const r=k.relations.find(z=>z.id===id)!;
  assert.equal(r.reason,f.r.reason);
  assert.equal(r.impact!.scope,x.scope);
  assert.equal(base.records[0].fields.impact,undefined);
  const getRepo=(key:keyof Wiki.Impact["refs"])=>e.evidence.find(z=>z.id===r.impact!.refs[key][0])!.repo;
  assert.deepEqual((['write','read'] as const).map(getRepo),['a','b']);

  const next=draft(f.project,f.plan,'connections');
  const link=next.borrow(f.parts.a,['common']);
  const key=next.impact('fresh',{...proof,refs:{...proof.refs,link}},parts);
  const row=next.get(key);
  assert.equal(row.fields.from_id,'host.a.read');
  assert.equal(row.fields.to_id,'host.b.read');
  assert.equal(row.fields.reason,proof.result);
  f.parts.connections=next.finish();
  assert.equal((await f.run()).knowledge.relations.find(z=>z.id===key)!.impact!.when,proof.when);
});

test('explain 可按声明翻页，共用上下文不串用，两端同属查询范围时仅列一次影响',async()=>{
  const {knowledge:k,evidence:e}=await depth().run();
  const show=(id:string,focus:string,opts:Wiki.Payload={})=>query(k,e,'explain',id,{focus,...opts});
  const id='host.a.action';
  const conditions=show('host.a.context','conditions');
  assert.equal(conditions.total,1);
  const [row]=conditions.results;
  assert.equal(row.behavior_id,id);
  assert.deepEqual(row.refs,k.contexts.find(c=>c.id===row.context_id)!.conditions![row.index].refs);
  assert.equal(show('host.a.other','conditions').total,0);
  const first=show(id,'lifecycle',{limit:1});
  assert.equal(first.total,2);
  assert.equal(first.start,1);
  assert.ok(first.truncated);
  const second=show(id,'lifecycle',{limit:1,start:2});
  assert.equal(second.start,2);
  assert.equal(second.truncated,false);
  assert.equal(second.results[0].observed.outcome,'denied');
  assert.deepEqual([...first.results,...second.results],show(id,'lifecycle').results);
  assert.equal(show(id,'lifecycle',{start:3}).results.length,0);
  const both=show('host.a.shipment','causes');
  assert.equal(both.total,1);
  const [impact]=both.results;
  assert.deepEqual(impact.matched,['write','read']);
  assert.deepEqual(impact.refs,k.relations.find(r=>r.id===impact.id)!.impact!.refs);
  assert.equal(impact.except,'缓存仍保留');
  for(const role of ['write','read']){
    const page=show(impact[role].behavior_id,'causes');
    assert.deepEqual(page.results[0].matched,[role]);
    assert.equal(page.results[0].id,impact.id);
  }
  assert.equal(show('host.a.other','causes').total,0);
  assert.throws(()=>show(id,'all'),/focus/);
  assert.throws(()=>show(id,'conditions',{start:0}),/start/);
  assert.throws(()=>show(id,'causes',{start:2.5}),/start/);
  assert.throws(()=>query(k,e,'search',id,{focus:'conditions'}),/focus/);
});

test('契约区分相对路径与服务器前缀，保留同名入口，不复制服务凭据或解析部署变量',async()=>{
  const p=fixture().project;
  const ops={get:{responses:{200:{description:'ok'}}}};
  const spec={openapi:'3.0.3',info:{title:'sample',version:'1'},
    servers:[{url:'https://api.example.org/app/v1/'},{url:'/app/v1'},{url:'../other'},{url:'/{version}'}],
    paths:{'/jobs/{number}':ops,'/queue':{get:{...ops.get,servers:[{url:'https://host.example.net/gw/?tag=opaque'}]}}}};
  p.sources.a.files.set('src/routes.json',JSON.stringify(spec));
  const k={snapshot_id:p.snapshot.snapshot_id,interactions:[
    {id:'list',operation:'GET /app/v1/jobs/{id}'},{id:'q',operation:'GET /gw/queue'},
    {id:'p',operation:'GET /app/v1/queue'},{id:'other',operation:'GET /v0/jobs/{id}'}]};
  const hints=()=>contractHints(p,{knowledge:k as Wiki.Knowledge});
  const row=await hints();
  assert.equal(row.totals.candidate,2);
  assert.deepEqual(row.additional,['p','other']);
  const [jobs,queue]=row.operations;
  assert.deepEqual(jobs.candidates,['list']);
  assert.deepEqual(jobs.relative_candidates,[]);
  assert.deepEqual(jobs.servers.map((x:Wiki.Payload)=>x.path),['/app/v1/jobs/{number}','/app/v1/jobs/{number}',null,null]);
  assert.deepEqual(queue.servers[0].candidates,['q']);
  assert.doesNotMatch(JSON.stringify(row),/opaque|example\.net|example\.org/);
  k.interactions.push({id:'legacy',operation:'GET /jobs/{label}'});
  assert.equal((await hints()).operations[0].status,'ambiguous');
  p.sources.b.files.set('src/api.yaml',JSON.stringify({...spec,servers:[],paths:{'/gw/queue':ops}}));
  const shared=await hints();
  assert.equal(shared.totals.ambiguous,3);
});

test('声明核对分清直接引证、同一操作的候选和未单列的反馈。宿主只能显式回源补上',async()=>{
  const f=depth(),base=f.parts.a,files=f.project.sources.a.files;
  files.set('src/index',files.get('src/index')+'\nshow receipt_done 204');
  base.sources.sent=citation(f.project,'a','src/index',5);
  base.records.find((x:Wiki.Payload)=>x.id==='host.a.action').refs.push('sent');
  f.b.observations=structuredClone(f.b.observations);
  f.b.observations[0].what='receipt_done 204';
  const pre=await f.run(),check=inspector(f.project,pre);
  const options={subject:'host.a.action',task:'a',focus:'lifecycle',limit:1};
  const rows=check.support(options);
  assert.equal(rows.total,2);
  assert.equal(rows.next_start,2);
  assert.equal(rows.items[0].candidates,1);
  assert.ok(rows.items[0].checks.includes('feedback_not_separate'));
  assert.equal(JSON.stringify(rows).includes('show receipt_done'),false);
  const {id}=rows.items[0],detail=check.support({id});
  assert.deepEqual(detail.items.map((x:Wiki.Payload)=>x.kind),['cited','candidate']);
  assert.deepEqual(detail.items[0].roles,['state']);
  assert.deepEqual(detail.items[1].matched,['receipt_done','204']);
  assert.match(check.read(detail.items[1]).lines![0].text,/show receipt_done/);
  detail.items[0].roles.length=0;
  assert.deepEqual(check.support({id}).items[0].roles,['state']);
  assert.equal(check.support({task:'connections',focus:'causes'}).total,1);
  assert.equal(check.support({subject:'host.a.other',focus:'lifecycle'}).total,0);
  for(const bad of [{id,task:'a'},{id:'P-fake'},{subject:'bad'},{task:'no'},{focus:'toString'},{limit:201},{start:0}])
    assert.throws(()=>check.support(bad));
  const job=revisionRequest(pre,'a',base),d=draft(f.project,f.plan,'a',{job,base});
  assert.throws(()=>d.observe('context',0,['sent']),/已有观察/);
  assert.throws(()=>d.observe('action',7,['sent']),/已有观察/);
  assert.throws(()=>d.observe('action',0,[]),/指定/);
  const record=d.observe('action',0,['sent']);
  d.observe('action',2,['sent']);
  assert.throws(()=>d.observe('action',0,['sent']),/已有独立/);
  d.note([],[record],'确认显示反馈与状态变化的代码位置');
  f.parts.a=revise(job,base,d.finish());
  const post=await f.run(),after=inspector(f.project,post);
  const action=post.knowledge.behaviors.find(x=>x.id===record)!;
  assert.equal(action.observations[1].refs,undefined);
  assert.equal(action.observations[0].refs!.length,1);
  assert.equal(after.support(options).items.find((x:Wiki.Payload)=>x.index===0)?.checks.length,0);
  assert.throws(()=>after.support({id}),/不存在/);
  assert.deepEqual(diffBundles(pre,post).changed,[]);
  assert.equal(sampleDelta(pre,post).groups.lifecycle.claims,0);
  const sel=sampleDelta(await depth(false).run(),post),item=sel.groups.lifecycle.items[0];
  assert.equal(item.roles.state.length,1);
  assert.deepEqual(item.roles.feedback,action.observations[0].refs);
  const review={format:'sample-review.v1',selection_digest:digest(sel),
    decisions:Object.fromEntries(Object.values(sel.groups).flatMap(g=>g.items.map((x:Wiki.Payload)=>
      [x.key,{status:'supported',note:'逐项核实',refs:x.evidence_ids}])))};
  assert.equal(checkSample(sel,review).lifecycle.supported,1);
  review.decisions[item.key].refs=item.roles.state;
  assert.throws(()=>checkSample(sel,review),/状态与反馈/);
  const wiki=renderWiki(post.knowledge,post.evidence);
  const number=1+post.evidence.evidence.findIndex(x=>x.id===item.roles.feedback[0]);
  assert.ok(wiki.get('lifecycle.md').includes('反馈依据 ['+number+'](evidence.md#ev-'+number+')'));
  for(const refs of [['not_here'],[]]){
    f.parts.a.records.find((x:Wiki.Payload)=>x.id===record).fields.observations[0].refs=refs;
    await assert.rejects(f.run(),/来源|依据/);
  }
});

test('从已有操作反查用户目标，分开处理只有入口、未绑定、共用目标和不同任务',async()=>{
  const f=depth(),base=f.parts.a,pre=await f.run(),ins=inspector(f.project,pre);
  const {items,total,unbound,entry_only,next_start}=ins.goals({limit:1});
  assert.deepEqual([total,unbound,entry_only,next_start],[3,3,0,2]);
  assert.ok(items[0].checks.includes('multiple_actions'));
  assert.equal(ins.goals({task:'a',start:2}).items.length,1);
  assert.equal(ins.goals({subject:'host.a.read'}).total,2);
  assert.equal(ins.goals({subject:'host.a.other',task:'b'}).total,0);
  const detail=ins.goals({subject:'host.a.action'}).items[0];
  assert.equal(detail.actor,'成员');
  assert.equal(detail.object,'运单');
  const lead=detail.sources.find((x:Wiki.Payload)=>x.start===4);
  assert.match(ins.read(lead).lines![0].text,/if role/);
  assert.ok(!JSON.stringify(detail).includes('if role'));
  for(const bad of [{task:'?bad'},{subject:'host.a.shipment'},{limit:-1},{start:1.2}])
    assert.throws(()=>ins.goals(bad));
  const x=fixture();
  assert.equal(inspector(x.project,await x.run()).goals().entry_only,2);
  const job=revisionRequest(pre,'a',base),d=draft(f.project,f.plan,'a',{job,base});
  const goal={actor:'操作员',goal:'撤销错发运单',scope:'本站已发运的运单',result:'运单转为已撤销',
    behavior_ids:['action'],refs:['guard']};
  assert.throws(()=>d.goal('context',goal),/已展开/);
  assert.throws(()=>d.goal('read',{...goal,behavior_ids:['read']}),/本功能/);
  const cap=d.goal('read',goal);
  d.note([],[cap],'从操作和可观察的结果回溯原有能力');
  f.parts.a=revise(job,base,d.finish());
  const post=await f.run(),{knowledge:k,evidence:e}=post;
  const rows=inspector(f.project,post).goals({subject:cap});
  assert.deepEqual([rows.linked,rows.unbound],[1,1]);
  assert.equal(rows.items[0].behavior_id,'host.a.other');
  assert.equal(rows.items.at(-1).goals[0].goal,goal.goal);
  rows.items.at(-1).goals[0].result='污染';
  assert.deepEqual(query(k,e,'search',goal.goal).results.map(x=>[x.id,x.match]),[[cap,'exact']]);
  const one=(key:string)=>query(k,e,'explain','host.a.'+key).results[0];
  assert.equal(one('action').goals[0].result,goal.result);
  assert.deepEqual(one('other').goals,[]);
  const pages=renderWiki(k,e);
  for(const name of ['goals.md','features/'+cap+'.md'])assert.ok(pages.get(name).includes(goal.goal));
  assert.ok(!renderWiki(pre.knowledge,pre.evidence).has('goals.md'));
  const c=f.parts.a.records.find((x:Wiki.Payload)=>x.id===cap).fields;
  const savedGoal=structuredClone(c.goals[0]);
  for(const [change,error]of [
    [(g:Wiki.Payload)=>g.refs=[],/依据/],[(g:Wiki.Payload)=>g.scope=' ',/字段/],[(g:Wiki.Payload)=>g.refs=['common'],/操作或交互/],
    [(g:Wiki.Payload)=>g.behavior_ids=['host.b.action'],/其他功能/],
    [(g:Wiki.Payload)=>g.behavior_ids.push('host.a.other'),/操作或交互/],
    [(g:Wiki.Payload)=>c.goals.push({...g,refs:['local']}),/目标重复/]
  ] as const){
    c.goals=[structuredClone(savedGoal)];change(c.goals[0]);
    await assert.rejects(f.run(),error);
  }
  c.goals=[{...savedGoal,behavior_ids:['host.a.action','host.a.other'],refs:['local']}];
  assert.ok(inspector(f.project,await f.run()).goals({task:'a'}).items.every((x:Wiki.Payload)=>x.checks.includes('shared_goal')));
  c.depth='inventory';
  await assert.rejects(f.run(),/已展开/);
});


import {sampleFinal} from '../src/sampling.ts';
test('末版按目标、条件、状态和影响预先选样，原有声明同样入选，多操作缺少端点依据不能判充分',async()=>{
  const f=depth();
  f.b.observations=structuredClone(f.b.observations);
  for(const o of f.b.observations)o.refs=['common'];
  const other=f.parts.a.records.find((r:Wiki.Payload)=>r.id==='host.a.other');
  other.refs=['local'];
  f.at('a','capabilities').goals=[{actor:'成员',goal:'查询处理结果',scope:'本站运单',result:'状态可见',
    behavior_ids:['host.a.action','host.a.other'],refs:['guard','local']}];
  const data=await f.run(),s=sampleFinal(data);
  assert.deepEqual(Object.keys(s.groups),['goals','conditions','lifecycle','causes']);
  assert.equal(s.format,'sample.v3');
  assert.equal(sampleDelta(data,data).groups.lifecycle.claims,0);
  assert.equal(s.groups.lifecycle.claims,2);
  const item=s.groups.goals.items[0];
  assert.equal(item.roles['host.a.other'].length,1);
  assert.throws(()=>sampleFinal(data,0),/正整数/);
  const review=(selection:Wiki.Payload)=>({format:'sample-review.v1',selection_digest:digest(selection),
    decisions:Object.fromEntries(Object.values<Wiki.Payload>(selection.groups).flatMap(g=>g.items.map((x:Wiki.Payload)=>
      [x.key,{status:'supported',note:'逐项核实',refs:x.evidence_ids}])))});
  const r=review(s);
  assert.equal(checkSample(s,r).goals.supported,1);
  r.decisions[item.key].refs=item.evidence_ids.filter((id:string)=>!item.roles['host.a.other'].includes(id));
  assert.throws(()=>checkSample(s,r),/每个关联操作/);
  for(const o of f.b.observations)delete o.refs;
  const old=sampleFinal(await f.run());
  assert.throws(()=>checkSample(old,review(old)),/反馈依据/);
});


test('失败状态确实保存时允许记录迁移，仍保持 failure，要求单独反馈和明确的同对象写入',async()=>{
  function jobs(){
    const f=depth();
    f.b.observations=structuredClone(f.b.observations);
    f.b.observations[0]={outcome:'failure',when:'提交处理失败',where:'任务详情',what:'处理失败',refs:['guard']};
    f.b.effects[0].access='update';
    f.r.impact.write.access='update';
    f.at('a','objects').states.push('已标记失败');
    Object.assign(f.b.changes[0],{when:'保存了失败标记',outcome:'failure',to_state:'已标记失败',
      recorded_failure:'任务状态已保存为失败，成功结果不可用。'});
    return f;
  }
  const {knowledge:k,evidence:e}=await jobs().run();
  const result=query(k,e,'explain','host.a.action',{focus:'lifecycle'}).results[0];
  assert.equal(result.observed.outcome,'failure');
  assert.ok(renderWiki(k,e).get('lifecycle.md').includes('任务状态已保存为失败'));
  for(const [alter,pattern]of [
    [(f:Wiki.Payload)=>delete f.b.changes[0].recorded_failure,/未完成/],
    [(f:Wiki.Payload)=>delete f.b.observations[0].refs,/状态与反馈/],
    [(f:Wiki.Payload)=>f.b.observations[0].refs=['local'],/状态与反馈/],
    [(f:Wiki.Payload)=>f.b.effects[0].access='delete',/新增或更新/],
    [(f:Wiki.Payload)=>f.b.changes[0].to_state='已发运',/仅适用于/],
    [(f:Wiki.Payload)=>{f.b.observations[0].outcome=f.b.changes[0].outcome='success'},/仅适用于/]
  ] as const){
    const f=jobs();alter(f);
    await assert.rejects(f.run(),pattern);
  }
});
