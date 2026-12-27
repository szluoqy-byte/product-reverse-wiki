import type * as Wiki from '../shared/knowledge.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {branchCheck} from '../src/branch-check.ts';

function sample() {
  const observations=[
    {outcome:'success',when:'成功',what:'返回记录'},
    {outcome:'invalid',when:'参数有误',what:'400，格式有误'},
    {outcome:'denied',when:'账号没有权限',what:'HTTP 403'},
    {outcome:'partial',when:'响应延迟',what:'500 毫秒'}];
  const k={build_id:'b',snapshot_id:'s',behaviors:[{id:'action',observations}],journeys:[
    {id:'journey',steps:[{step_id:'get',behavior_id:'action',next:[
      {to_step:'ok',when:'200'},
      ...['收到 403 后终止','账号没有权限','返回 400，最多 500 字符','时长超过 450 秒']
        .map((when,i)=>({to_step:'fail',when,exception:{observation:i===3?3:1,resolution:'stop'}}))
    ]}]}]};
  const e={product:{origin:{action:['one'],journey:['two']},report:{tasks:['one','two','three'].map(task=>({task}))}},
    semantic:{flows:[{id:'journey',steps:[{edges:[[],['a'],['b'],[],[]]}]}]}};
  return {k:k as unknown as Wiki.Knowledge,e:e as unknown as Wiki.Evidence};
}

test('按错误码与同动作条件找出错引，允许同一去向不同观察，保留原始证据，不自动改写',()=>{
  const {k,e}=sample();
  const before=structuredClone(k);
  const first=branchCheck(k,e,{task:'connections',limit:1});
  assert.equal(first.total,2);
  assert.equal(first.checked,4);
  assert.equal(first.items[0].reason,'status_disagreement');
  assert.equal(first.items[0].alternatives[0].index,2);
  assert.deepEqual(first.items[0].refs,['a']);
  const second=branchCheck(k,e,{task:'one',start:2});
  assert.equal(second.items.length,1);
  assert.equal(second.items[0].reason,'sibling_condition');
  assert.deepEqual(second.items[0].refs,['b']);
  assert.equal(branchCheck(k,e,{task:'three'}).checked,0);
  assert.deepEqual(k,before);
  for(const edge of k.journeys[0].steps[0].next.slice(1,3))edge.exception!.observation=2;
  assert.equal(branchCheck(k,e).total,0);
  assert.throws(()=>branchCheck(k,e,{task:'four'}),/任务/);
  assert.throws(()=>branchCheck(k,e,{start:0}),/正整数/);
  assert.throws(()=>branchCheck(k,e,{limit:201}),/200/);
});

test('按拒绝语义标出误挂的参数分支，保留同动作缺少明确替代项的疑点',()=>{
  const {k,e}=sample();
  const from=k.journeys[0].steps[0].next;
  from.splice(2);
  from[1].when='身份检查未通过，请求被拒绝';
  const [v]=branchCheck(k,e).items;
  assert.equal(v.reason,'denied_as_invalid');
  assert.deepEqual(v.alternatives.map(x=>x.index),[2]);
  from[1].when='当前权限允许操作，但输入格式有误';
  assert.equal(branchCheck(k,e).total,0);
  from[1].when='接口返回 499';
  const [q]=branchCheck(k,e).items;
  assert.equal(q.reason,'status_disagreement');
  assert.deepEqual(q.alternatives,[]);
});


test('相邻条件使用同一主体且取值相反，保留两端定位；不把询问、不同主体或观察结果当条件',()=>{
  const {k,e}=sample(),j=k.journeys[0];
  const incoming={to_step:'get',when:'识别出新增关联记录'};
  const edge={to_step:'fail',when:'程序返回空集',exception:{observation:1,resolution:'stop'}};
  j.steps[0].next=[edge];
  j.steps.unshift({step_id:'prior',behavior_id:'action',next:[incoming]} as Wiki.Step);
  e.semantic!.flows[0].steps=[{edges:[['p']]},{edges:[['q']]}];
  const observed=k.behaviors[0].observations[1];
  observed.when='没有新增关联记录';
  const [item]=branchCheck(k,e).items;
  assert.equal(item.reason,'guard_conflict');
  assert.equal(item.incoming![0].subject,'新增关联记录');
  assert.deepEqual(item.incoming![0].refs,['p']);
  assert.deepEqual(item.refs,['q']);
  for(const [before,after,total] of [
    ['有无新增记录','新增记录不存在',0],
    ['条目列表存在','条目列表为空集',1],
    ['订单不存在','订单存在',1],
    ['订单不存在','订单不存在',0],
    ['扩展编号已提供','扩展编号未提供',1],
    ['has a customer code','without the customer code',1],
    ['has no customer code','without the customer code',0],
    ['是否存在关联记录','没有关联记录',0],
    ['找到新增关联记录','缺少历史关联记录',0],
    ['找到新增关联记录','页面返回空集',0]
  ] as const){
    incoming.when=before;observed.when=after;observed.what='没有新增关联记录';
    assert.equal(branchCheck(k,e).total,total,before+'→'+after);
  }
});
