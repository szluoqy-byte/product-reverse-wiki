import type * as Wiki from '../shared/knowledge.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {intentReview,intentSignals,screenIntents} from '../src/intent.ts';
import {maskIntents,checkJudgments,evaluateIntents} from '../src/intent-eval.ts';
import {intentBatches,runIntentPass} from '../src/intent-batches.ts';
import {dimensions,digest} from '../src/source.ts';
import {purpose} from '../src/boundary.ts';

function data(){
  const k:Wiki.Payload={purpose,build_id:'B',snapshot_id:'S',scope:'已有产品',gaps:['本轮只测这一例'],
    ...Object.fromEntries(dimensions.map(d=>[d,[]]))};
  const e:Wiki.Payload={build_id:k.build_id,snapshot:{snapshot_id:k.snapshot_id},product:{origin:{},report:{tasks:[{task:'one'}]}},
    evidence:[{id:'e',path:'只测这一例',repo:'app',lines:[1,2],anchor:'专门安排测试数据'}],
    semantic:{flows:[{id:'j',steps:[{step_id:'a',needs:['上一步返回的凭证'],edges:[['e']]}]}]}};
  const add=(d:Wiki.Dimension,id:string,fields:Wiki.Payload)=>{
    k[d].push({id,gaps:[],evidence_ids:['e'],...fields});
    e.product.origin[id]=['one'];
  };
  add('contexts','c',{actor:'活动发起人'});
  add('behaviors','b',{context_id:'c',action:'见到单号',input:'表单',observations:[{what:'收到提示'}]});
  add('journeys','j',{goal:'查看进度',steps:[{step_id:'a',behavior_id:'b',carry:['本次选择'],next:[]}],gaps:['交付时间未知']});
  add('rules','r',{subject:'复测申请的流转',effect:'系统更新复测申请'});
  add('rules','q',{subject:'结果',effect:'每个分组各走一遍，观察是否重复扣减'});
  return {knowledge:k as Wiki.Knowledge & Wiki.Payload,evidence:e as Wiki.Evidence & Wiki.Payload};
}

test('意图复核把跨字段暗示当提问，隔开不同条件，也不误把来源和内部标识计入正文',()=>{
  assert.ok(intentSignals({before:'先准备一个没有额度的用户',action:'打开支付页',after:'核对余额'}).some(x=>x.code==='framing'));
  assert.deepEqual(intentSignals({conditions:[{when:'先准备余额'},{when:'核对余额'}]}).filter(x=>x.code==='framing'),[]);
  assert.deepEqual(intentSignals({id:'测试人员',behavior_ids:['QA tester'],anchor:'before release',refs:['各走一遍']}),[]);
  assert.ok(intentSignals({field_id:'每组抽取一例'}).length);
  const {knowledge:k,evidence:e}=data(),state=screenIntents(k,e);
  assert.ok(state.review.some(x=>x.id==='r'));
  assert.ok(state.review.some(x=>x.id==='q'));
  assert.ok(!state.issues.some(x=>x.id==='r'));
  assert.ok(!state.review.some(x=>x.path.includes('/anchor')));
  assert.throws(()=>intentReview({knowledge:{...k,purpose:null} as unknown as Wiki.Knowledge,evidence:e}),/存量/);
});

test('筛查和证据核对分别有定位和分母，复核只允许匹配完整抽样',()=>{
  const one=data() as Pick<Wiki.Bundle,"knowledge"|"evidence">;
  const v=intentReview(one),s=v.selection(),card=v.page({id:'j',task:'one'});
  assert.equal(card.item.actions[0].action,'见到单号');
  assert.equal(card.item.locations[0].repo,'app');
  assert.equal(card.item.handoff.steps[0].needs[0],'上一步返回的凭证');
  assert.ok(v.page().metadata.some(x=>x.path.startsWith('/gaps')));
  assert.equal(v.page({limit:1}).next_start,2);
  assert.throws(()=>v.page({start:0}),/起点/);
  assert.throws(()=>v.page({task:'fake'}),/未知/);
  assert.throws(()=>v.page({id:'fake'}),/范围/);
  const review:Wiki.Payload={format:'record-review.v1',selection_digest:digest(s),decisions:{}};
  for(const x of s.items)review.decisions[x.id]={intent:x.id==='q'?'design':'product',support:'supported',note:'一条说明',refs:['e']};
  assert.equal(v.assess(review).design,1);
  assert.equal(v.assess(review).counts.unique_records,5);
  assert.throws(()=>intentReview(one,{all:true}).assess(review),/不匹配/);
  delete review.decisions.q;
  assert.throws(()=>v.assess(review),/无效/);
});

test('对照表达去标识后重排，不泄露规则结果。只复核提示仍可能漏过设计',()=>{
  const corpus={format:'intent-benchmark.v1',items:[
    {id:'do-not-show',truth:'design',text:'凑齐一大一小两单，结果相符才签字',reason:'unseen'},
    {id:'hide',truth:'product',text:'系统保留验收记录'}
  ]};
  const b=maskIntents(corpus),r:Wiki.Payload={format:'intent-judgments.v1',batch_digest:digest(b),decisions:{}};
  for(const {key,text} of b.entries)r.decisions[key]={intent:corpus.items.find(x=>x.text===text)!.truth,note:'按执行者判定'};
  assert.doesNotMatch(JSON.stringify(b),/do-not-show|unseen|reason|truth|warning/);
  assert.deepEqual(maskIntents({...corpus,items:corpus.items.toReversed()}),b);
  const s=evaluateIntents(corpus,r);
  assert.equal(s.semantic.design.design,1);
  assert.equal(s.cascade.design.product,1);
  assert.throws(()=>maskIntents({...corpus,items:[corpus.items[0],corpus.items[0]]}),/重复/);
  assert.throws(()=>checkJudgments(b,{...r,batch_digest:'different'}),/变化/);
  assert.throws(()=>checkJudgments(b,{...r,decisions:{...r.decisions,x:{}}}),/非选集/);
  delete r.decisions[b.entries[0].key];
  assert.throws(()=>checkJudgments(b,r),/裁决/);
});

test('全量复核不丢长文、缺口与步骤交接，逐条给出身份，不能漏包、漏理由或跨构建挪用判据',async()=>{
  const input=data() as Pick<Wiki.Bundle,"knowledge"|"evidence">,before=structuredClone(input);
  const options={budget:12,limit:1};
  const t=intentBatches(input,options);
  assert.equal(t.page().population,5);
  assert.equal(t.page().batches.length,6);
  assert.throws(()=>t.page('irrelevant'),/未知/);
  assert.throws(()=>intentBatches(input,{limit:101}),/参数/);
  const calls:Wiki.Payload[]=[];
  const {review,result}=await runIntentPass(input,async v=>{
    calls.push(v);
    const id=v.items[0].id,labels=({q:'d',j:'u','@scope':'d'} as Record<string,string>)[id]??'p';
    return {labels,note:'已按叙述主体核对',exceptions:labels==='p'?{}:{[id]:'由测试活动引出或尚不明确'}};
  },options);
  const journey=calls.find(v=>v.dimension==='journeys')!;
  assert.equal(journey.items.length,1);
  const texts=journey.items[0].texts;
  for(const x of ['见到单号','活动发起人','交付时间未知','本次选择','上一步返回的凭证'])assert.ok(texts.includes(x));
  assert.doesNotMatch(JSON.stringify(calls),/专门安排测试数据/);
  assert.deepEqual(result.total,{total:5,design:1,uncertain:1,product:3});
  assert.equal(result.metadata.design,1);
  assert.equal(result.attention.length,3);
  assert.deepEqual(input,before);
  const id=journey.id;
  for(const change of [(x:Wiki.Payload)=>delete x.decisions[id],(x:Wiki.Payload)=>x.decisions[id].labels='pu',(x:Wiki.Payload)=>x.decisions[id].labels='x',
    (x:Wiki.Payload)=>x.decisions[id].note=' ',(x:Wiki.Payload)=>x.decisions[id].exceptions={},(x:Wiki.Payload)=>x.decisions[id].exceptions.zz='extra']){
    const copy=structuredClone(review);change(copy);
    assert.throws(()=>t.assess(copy));
  }
  input.knowledge.scope='另一范围';
  assert.throws(()=>intentBatches(input,options).assess(review),/不匹配/);
  assert.deepEqual(t.assess(review),result);
});
