import type * as Wiki from '../shared/knowledge.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {compareScores} from '../src/compare.ts';
import {comparison,verifyFreeze} from '../src/trial.ts';
import {dimensions} from '../src/source.ts';

const decision=(id:string,status:string,dimension:string='objects')=>({id,status,dimension});
const result=(items:Wiki.Payload[])=>({reference_digest:'same',snapshot_id:'fixed',items});

test('比较逐项判断，未覆盖或仅部分支持不能计入命中，分母为零不报告百分比',()=>{
  const a=decision('a','partial'), b=decision('b','missing'), c=decision('c','hit','journeys');
  const d=compareScores(result([a,b,c]),result([{...c,status:'partial'},{...b,status:'partial'},{...a,status:'hit'}]));
  assert.equal(d.total.initial_percent,33.3);
  assert.equal(d.total.revised_percent,33.3);
  assert.equal(d.by_dimension.rules.revised_percent,null);
  assert.equal(d.by_dimension.objects.delta_points,50);
  assert.deepEqual(d.total.new_hits,['a']);
  assert.deepEqual(d.total.gained.sort(),['a','b']);
  assert.deepEqual(d.total.regressed,['c']);
  assert.deepEqual(d.total.unresolved.sort(),['b','c']);
});
test('不接受遗漏、重复、错维、未评审或改换参照产生的比较',()=>{
  const a=decision('a','hit'), b=decision('b','missing');
  for(const list of [[a],[a,a],[a,{...b,dimension:'contexts'}],[a,{...b,status:'unreviewed'}],[a,{...b,status:'good'}]])
    assert.throws(()=>compareScores(result([a,b]),result(list)));
  assert.throws(()=>compareScores(result([a,a]),result([a])));
  assert.throws(()=>compareScores(result([a]),{...result([a]),reference_digest:'changed'}));
});

test('封存覆盖同一计划、各轮提交、证据、交接与查漏，允许生成器换构建编号',()=>{
  const make=(build_id:string)=>({
    knowledge:{snapshot_id:'S',build_id,...Object.fromEntries(dimensions.map(d=>[d,[]]))},
    evidence:{evidence:[],semantic:[],product:{part_digests:{a:'a'},report:{plan_digest:'p',inspection:{items:[]}}}}
  } as unknown as Pick<Wiki.Bundle,"knowledge"|"evidence">);
  const initial=make('first'),updated=make('last'),edits=[{a:{reason:'check'}}];
  const freeze={format:'blind.v1',reference:{sha256:'f'.repeat(64)},trial:comparison([initial,updated],edits)};
  verifyFreeze(freeze,comparison([initial,make('later')],edits));
  for(const change of [(x:Wiki.Payload)=>x.knowledge.objects.push({}),(x:Wiki.Payload)=>x.evidence.evidence.push({}),
    (x:Wiki.Payload)=>x.evidence.semantic.push({}),(x:Wiki.Payload)=>x.evidence.product.report.inspection.items.push({}),
    (x:Wiki.Payload)=>x.evidence.product.part_digests.a='new',(x:Wiki.Payload)=>x.knowledge.snapshot_id='other',
    (x:Wiki.Payload)=>x.evidence.product.report.plan_digest='other']){
    const altered=make('last');
    change(altered);
    assert.throws(()=>verifyFreeze(freeze,comparison([initial,altered],edits)));
  }
  assert.throws(()=>verifyFreeze(freeze,comparison([initial,updated],[{a:{reason:'other'}}])));
  assert.throws(()=>comparison([initial,updated],[]));
  assert.throws(()=>verifyFreeze({...freeze,reference:{}},freeze.trial));
});
import {sampleDelta,checkSample} from '../src/sampling.ts';
import {digest} from '../src/source.ts';
test('只按变化抽输出事实，每条记录最多一个，不把引证位置变化或对象表示计作产品影响',()=>{
  const obj=(id:string,attributes:string[])=>({id,attributes,evidence_ids:['o']});
  const edge=({from_id='c',to_id='d',id='z'}={})=>({from_id,to_id,kind:'reads',id,evidence_ids:['r']});
  const before={knowledge:{snapshot_id:'S',capabilities:[{id:'c'},{id:'d'}],
    objects:[obj('A',['原有'])],relations:[],journeys:[],behaviors:[]},evidence:{semantic:{flows:[]}}} as unknown as Pick<Wiki.Bundle,"knowledge"|"evidence">;
  const after=structuredClone(before),k:Wiki.Payload=after.knowledge;
  k.objects[0].evidence_ids.push('more');
  k.objects.push(obj('B',['新一','新二']),obj('C',['第三']));
  k.relations.push(edge(),edge({id:'o',to_id:'B'}));
  k.behaviors.push({id:'try',observations:[{outcome:'conflict'}],evidence_ids:['x']},
    {id:'exit',evidence_ids:['y']});
  k.journeys.push({id:'journey',steps:[{step_id:'open',behavior_id:'try',next:[
    {when:'有冲突',to_step:'fail',exception:{observation:0,resolution:'stop'}}
  ]},{step_id:'fail',behavior_id:'exit',next:[]}]});
  after.evidence.semantic!.flows.push({id:'journey',steps:[{edges:[['p']]},{edges:[]}]});
  const result=sampleDelta(before,after),{objects,exceptions,impacts}=result.groups;
  assert.deepEqual([objects.claims,objects.records,objects.items.length],[3,2,2]);
  assert.equal(impacts.claims,1);
  assert.deepEqual(exceptions.items[0].evidence_ids,['p','x','y']);
  assert.equal(exceptions.items[0].to,'exit');
  k.objects.reverse();
  assert.deepEqual(sampleDelta(before,after),result);
  assert.throws(()=>sampleDelta(before,after,0));
  assert.throws(()=>sampleDelta(before,{knowledge:{snapshot_id:'x'}} as Pick<Wiki.Bundle,"knowledge"|"evidence">));
  const decisions=Object.fromEntries(Object.values(result.groups).flatMap(x=>x.items)
    .map(x=>[x.key,{status:'supported',refs:x.evidence_ids,note:'核到条件'}]));
  const review={format:'sample-review.v1',decisions,selection_digest:digest(result)};
  assert.equal(checkSample(result,review).objects.supported,2);
  const out=exceptions.items[0];
  for(const bad of [{refs:[]},{refs:['other']},{status:'unknown'},{note:''}]){
    const copy=structuredClone(review);
    Object.assign(copy.decisions[out.key],bad);
    assert.throws(()=>checkSample(result,copy));
  }
  assert.throws(()=>checkSample(result,{...review,selection_digest:'stale'}));
  assert.throws(()=>checkSample(result,{...review,decisions:{...decisions,extra:{}}}));
  delete decisions[out.key];
  assert.throws(()=>checkSample(result,review));
});
