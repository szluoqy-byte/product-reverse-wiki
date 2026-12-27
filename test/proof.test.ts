import type * as Wiki from '../shared/knowledge.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {dimensions} from '../src/source.ts';
import {purpose} from '../src/boundary.ts';
import {supportIndex} from '../src/support.ts';
import {impactQueue,versionedSource} from '../src/impact-queue.ts';
import {statementChecks} from '../src/statement-checks.ts';

const build_id='B',snapshot_id='S';
const src=[
  'size = rows.length',
  'if (size) showButton()',
  '<label>{{name}}</label>',
  'if (!guest) draw()',
  'else renderLogin()',
  'return navigation',
  'save(model)',
  'unique_together = (space, slug)',
  'owner = foreignKey(nullable=true, on_delete=CASCADE)',
  'send_payload(projectKey)'
];
const project={snapshot:{snapshot_id},sources:{app:{files:new Map([['src/view',src.join('\n')],['migrations/100.sql','add column']])}}} as unknown as Wiki.Project;
const location=(start:number,end:number=start)=>({repo:'app',path:'src/view',start,end});
const check=(focus:string,claim:Wiki.Payload,refs:Wiki.Payload[])=>statementChecks(focus,claim,refs,project,new Map());

test('逐项提示计数与显示、夹在引文间的分支、保存与历史限制，邻行不成为引文',()=>{
  const q=check('goals',{result:'显示条目数量'},[location(1,3)]);
  assert.ok(q.some(x=>x.code==='quantity_binding'));
  assert.ok(!q.some(x=>x.code==='presentation_source'));
  for(const [line,visible] of [['<small v-if="count">查看</small>',false],['count && showMenu()',false],
    ['showBalance(total)',true],['<span>{{total}}</span>',true],['if (size) render(size)',true]] as const){
    const demo={sources:{app:{files:new Map([['src/view',line]])}}} as unknown as Wiki.Project;
    const checks=statementChecks('goals',{result:'显示条目数量'},[location(1)],demo,new Map());
    assert.equal(!checks.some(x=>x.code==='quantity_binding'),visible,line);
  }
  const t=check('conditions',{then:'显示菜单',otherwise:'展示登录入口'},[location(3),location(6)]);
  assert.deepEqual(t.find(x=>x.code==='between_branches')!.neighbors,[location(4,5)]);
  const save=check('conditions',{otherwise:'保存空集合'},[location(6)]);
  assert.deepEqual(save.find(x=>x.code==='mutation_source')!.neighbors,[location(7)]);
  assert.ok(!check('conditions',{otherwise:'保存空集合'},[location(6,7)]).some(x=>x.code==='mutation_source'));
  const def=check('objects',{identity:['空间及名称']},[location(8,9)]);
  assert.deepEqual(def.map(x=>x.code),['identity_scope','optional_value','dependent_state']);
  const old={repo:'app',path:'migrations/100.sql',start:1,end:1};
  assert.ok(check('objects',{},[old]).some(x=>x.code==='evolution_only'));
  assert.ok(!check('objects',{},[old,location(1)]).some(x=>x.code==='evolution_only'));
  assert.ok(!versionedSource('src/migrationHelper.js'));
  assert.ok(versionedSource('db/V1.2__create.sql'));
});

test('从目标回源保留各实际动作的引用，支持对象、未绑定规则、请求接收的独立定位',()=>{
  const k:Wiki.Payload={build_id,snapshot_id,purpose,...Object.fromEntries(dimensions.map(d=>[d,[]]))};
  const e:Wiki.Payload={build_id,snapshot:{snapshot_id},evidence:[],product:{origin:{},report:{tasks:[{task:'one'}]}}};
  for(const [n,lines] of [[1,[1,3]],[2,[8,9]],[3,[10,10]]])e.evidence.push({id:'s'+n,repo:'app',path:'src/view',lines});
  const row=(key:string,id:string,data:Wiki.Payload,ref:string)=>{
    k[key].push({id,...data,evidence_ids:[ref]});
    e.product.origin[id]=['one'];
  };
  row('capabilities','cap',{goals:[{actor:'发起人',goal:'查余额',scope:'本次',result:'显示条目数量',behavior_ids:['action'],refs:['s1']}]},'s1');
  row('objects','obj',{identity:['名称'],states:[]},'s2');
  row('contexts','ctx',{actor:'发起人'},'s3');
  row('rules','rule',{subject:'长度',field:{field_id:'projectKey'}},'s3');
  row('behaviors','action',{object_id:'obj',context_id:'ctx',rule_ids:[],capability_id:'cap',observations:[]},'s1');
  row('interactions','io',{behavior_id:'action',operation:'提交',rule_ids:[],mapping:[],correlation:[],result:'显示条目数量'},'s3');
  const before=structuredClone(k),view=supportIndex(project,{knowledge:k as Wiki.Knowledge,evidence:e as Wiki.Evidence});
  const [goal]=view({focus:'goals',subject:'action'}).items;
  assert.deepEqual(view({id:goal.id}).claim.roles,{action:['s1']});
  assert.ok(goal.checks.includes('quantity_binding'));
  assert.equal(view({focus:'objects',subject:'action'}).total,1);
  assert.equal(view({focus:'rules'}).total,1);
  assert.deepEqual(view({focus:'rules'}).items[0].behaviors,[]);
  const info=view({id:view({focus:'interactions'}).items[0].id});
  assert.ok(info.hints.some((x:Wiki.Payload)=>x.code==='same_file_handoff'));
  assert.equal(info.items[0].kind,'cited');
  assert.ok(info.hints.find((x:Wiki.Payload)=>x.code==='presentation_source')!.neighbors.length);
  assert.doesNotMatch(JSON.stringify(info),/showButton|renderLogin/);
  assert.deepEqual(k,before);
});

test('交替取普通、未引及历史来源，重复定位保留一次，短队列耗尽不截断长尾',()=>{
  const page=(items:Wiki.Payload[],field:string)=>(options:Wiki.Payload)=>{
    if(options.id!=null)return {item:items.find(x=>x.id===options.id),question:field};
    return {items:items.slice(options.start-1,options.start-1+options.limit),total:items.length};
  };
  const first=Array.from({length:8},(_,i)=>({...location(i+1),id:'P'+i,kind:'delta'}));
  const list=Array.from({length:225},(_,i)=>({...location(100+i),path:i%2?'migrations/100.sql':'src/other'}));
  list.push(location(1));
  const view=impactQueue({build_id,snapshot_id} as Wiki.Knowledge,page(first,'delta'),page(list,'unseen'));
  const {items,total,counts}=view({limit:6});
  assert.equal(total,233);
  assert.deepEqual(counts,{propagation:8,uncovered:113,evolution:112});
  assert.deepEqual(items.map((x:Wiki.Payload)=>x.track),['propagation','uncovered','propagation','evolution','propagation','uncovered']);
  assert.match(view({id:items[3].id}).question,/后续/);
  assert.equal(view({id:items[0].id}).question,'delta');
  assert.equal(view({start:231}).items.length,3);
  assert.throws(()=>view({start:0}));
  assert.throws(()=>view({id:'extra'}));
});

test('无提示声明也进入模型首屏，组内逐轮轮换且不泄露其他任务或被调用方改写',async()=>{
  const {proofPlanner}=await import('../src/proof-planner.ts');
  const k={build_id,snapshot_id} as Wiki.Knowledge,items=Array.from({length:202},(_,i)=>({
    id:'P-'+i,record:'action'+i,index:i,focus:i===201?'rules':'lifecycle',checks:i<198?['unseen_literal']:[]}));
  items[196].checks=['adjacent_condition'];
  let calls=0;
  const view=proofPlanner(k,({task,start,limit})=>{
    calls++;
    if(task==='unknown')throw Error('未知任务');
    const list=task==='empty'?[]:items;
    return {items:list.slice(start-1,start-1+limit),next_start:start+limit<=list.length?start+limit:null};
  });
  const a=view({task:'one'}),b=view({task:'one',round:2});
  assert.equal(calls,2);
  assert.equal(a.items.length,2);
  assert.equal(a.items[0].unprompted.population,3);
  assert.equal(a.items[0].prompted.population,197);
  assert.equal(a.items[0].adjacent.population,1);
  assert.deepEqual(b.items[0].adjacent.checks,['adjacent_condition']);
  assert.notEqual(a.items[0].unprompted.id,b.items[0].unprompted.id);
  assert.notEqual(a.items[0].prompted.id,b.items[0].prompted.id);
  assert.equal(a.items[1].prompted,undefined);
  assert.deepEqual(a.items[0].unprompted,view({task:'one',round:4}).items[0].unprompted);
  a.items[0].prompted.checks.length=0;
  assert.equal(view({task:'one'}).items[0].prompted.checks.length,1);
  assert.equal(view({task:'one',focus:'rules'}).items.length,1);
  assert.equal(view({task:'empty'}).items.length,0);
  for(const bad of [{task:'unknown'},{round:0},{focus:'x'}])assert.throws(()=>view(bad));
});
