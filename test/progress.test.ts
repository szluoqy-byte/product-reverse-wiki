import type * as Wiki from '../shared/knowledge.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {progress} from '../src/progress.ts';

const obs=(what:string,outcome:string='denied')=>({outcome,what,when:'未满足条件',where:'页面'});
const obj=(id:string)=>({id,name:id,identity:[id],states:[],attributes:[],associations:[]} as unknown as Wiki.Entity);
function stage(id:string,observations:Wiki.Payload[],indices:number[]){
  const knowledge={build_id:id,snapshot_id:'fixed',capabilities:[{id:'a'},{id:'b'}],
    objects:[obj('left'),obj('right')],relations:[],journeys:[],
    behaviors:[{id:'action',capability_id:'a',observations}]};
  const branches=indices.map((observation,i)=>({behavior_id:'action',observation,journey_id:'flow'+i,
    from:'submit',to:'end',resolution:'stop'}));
  const inspection={branches,items:[],stats:{exception_journeys:indices.length}};
  const evidence={product:{origin:{a:['one'],b:['two']},report:{plan_digest:'plan',inspection}}};
  return {knowledge,evidence} as unknown as Pick<Wiki.Bundle,"knowledge"|"evidence">;
}

test('自查只比较同一快照和计划，不把改写、失去去向、重排和重复观察算作补齐',()=>{
  const a=stage('first',[obs('A'),obs('B'),obs('C'),obs('D'),obs('正常','success')],[0,2,3]) as Pick<Wiki.Bundle,"knowledge"|"evidence">;
  const b=stage('last',[obs('B'),obs('A'),obs('D'),obs('新C'),obs('A'),obs('未追')],[0,1,3,4]);
  const p=progress(a,b),x=p.exceptions;
  assert.equal(p.initial.distinct,4);
  assert.equal(p.revised.occurrences,6);
  assert.equal(p.revised.distinct,5);
  assert.deepEqual(x.counts,{now_traced:1,still_untraced:0,retained:1,lost_trace:1,
    new_traced:1,new_untraced:1,removed_or_reworded:1});
  assert.equal(x.retained[0].destinations.length,2);
  assert.deepEqual(x.lost_trace[0].indices,[2]);
  assert.deepEqual(x.now_traced[0].indices,[0]);
  assert.deepEqual(x.removed_or_reworded[0].indices,[2]);
  for(const change of [(s:Wiki.Payload)=>s.knowledge.snapshot_id='different',(s:Wiki.Payload)=>s.evidence.product.report.plan_digest='other',
    (s:Wiki.Payload)=>delete s.evidence.product.report.inspection,(s:Wiki.Payload)=>delete s.evidence.product]){
    const copy=structuredClone(b);
    change(copy);
    assert.throws(()=>progress(a,copy),/同一/);
  }
});

test('对象表示重分类、功能对方向和事实变化分开计数。更换来源不计入改写',()=>{
  const a=stage('x',[],[]) as Pick<Wiki.Bundle,"knowledge"|"evidence">,b=stage('y',[],[]);
  b.knowledge.objects[0].evidence_ids=['fresh'];
  b.knowledge.objects[1].states.push('待定');
  b.knowledge.objects.push(obj('child'));
  const relation=(id:string,from_id:string,to_id:string,kind:string='asks')=>({id,from_id,to_id,kind} as Wiki.Relation);
  a.knowledge.relations=[relation('r','a','b')];
  b.knowledge.relations=[relation('r','b','a'),relation('another','b','a'),relation('same','a','a'),
    relation('view','right','left','representation_of'),relation('data','a','left')];
  const {objects,impacts,revised}=progress(a,b);
  assert.deepEqual(objects.changed,['right']);
  assert.deepEqual(objects.added,['child']);
  assert.deepEqual(objects.roots,{added:['child'],removed:['right']});
  assert.deepEqual(objects.views.added,['right']);
  assert.deepEqual(impacts.added,[{from:'b',to:'a',cross_task:true,relations:['r','another']}]);
  assert.equal(impacts.removed[0].from,'a');
  assert.equal(revised.cross_task_pairs,1);
  b.evidence.product!.origin.b.push('one');
  assert.equal(progress(a,b).revised.cross_task_pairs,0);
});
