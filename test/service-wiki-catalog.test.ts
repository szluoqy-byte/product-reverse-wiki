import type * as Wiki from '../shared/knowledge.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import rawKnowledge from '../examples/petclinic/knowledge.json' with {type:'json'};
import rawEvidence from '../examples/petclinic/evidence.json' with {type:'json'};
import {queries} from '../service/engine.ts';
import type {ToolInput} from '../service/wiki-tools.ts';
import {dimensions} from '../src/source.ts';
import {catalog} from '../service/wiki-catalog.ts';
import {readEntry,neighbors} from '../service/wiki-consumer.ts';

function fixture(id:string) {
  const index=new Map(dimensions.flatMap(type=>k[type].map(row=>[row.id,{type,row}])));
  const get=(key:string)=>index.get(key)!.row;
  const lookup=queries(k,e,id);
  const ctx={catalog:catalog(k,index),record:get(id),get,lookup,describe:()=>lookup('describe').results[0].sections};
  const ref={library_id:'petclinic',build_id:k.build_id};
  const unused=():never=>assert.fail('不应读取详情');
  const directory={...ctx.catalog,browse:(opts:Omit<ToolInput<'wiki_browse'>,'library_id'|'build_id'>)=>ctx.catalog.browse({...ref,...opts})};
  const summary=():Wiki.Payload=>readEntry(ctx,{...ref,id},unused,unused).results[0];
  const related=(relation?:ToolInput<'wiki_related'>['relation'])=>neighbors(ctx,{...ref,id,relation,limit:20},unused) as {results:Wiki.Payload[]};
  return {directory,summary,related};
}
const k=rawKnowledge as unknown as Wiki.Knowledge, e=rawEvidence as unknown as Wiki.Evidence;

test('业务域目录允许跨域旅程，角色条件来自关联动作，盘点入口不伪造角色',()=>{
  const {directory}=fixture('visit.create');
  const domains=directory.browse({group_by:'domain'}).results;
  assert.deepEqual(domains.map(r=>r.domain),['主人管理','就诊管理']);
  assert.ok(domains.every(r=>r.journey===1));
  assert.equal(directory.browse({kind:'journey'}).total,1);
  const features=directory.browse({kind:'feature',domain:'就诊管理'}).results;
  assert.equal(features.at(-1).depth,'inventory');
  for(const id of ['visit.create','obj.visit','J.create'])assert.ok(directory.hasActor(id,'操作人员'));
  assert.equal(directory.hasActor('visit.edit','操作人员'),false);
  assert.equal(directory.hasActor('J.create','不存在的角色'),false);
});

test('按三类条目给出不同摘要。旅程只列分支索引，旧测试建议不混入摘要',()=>{
  const feature=fixture('visit.create').summary();
  assert.ok(feature.available_sections.includes('rules')&&feature.available_sections.includes('interfaces'));
  assert.ok(feature.journeys.some((j:Wiki.Rows["journeys"])=>j.id==='J.create'));
  const obj=fixture('obj.visit').summary();
  assert.ok(obj.identity.includes('visit.id')&&obj.features.some((f:Wiki.Payload)=>f.id==='visit.create'));
  assert.ok(obj.gaps.length&&obj.counts.actions>0);
  const flow=fixture('J.create').summary();
  assert.ok(flow.outline.some((s:Wiki.Payload)=>s.next.length===3));
  assert.equal(flow.step_count,flow.outline.length);
  assert.ok(!flow.steps&&!flow.check&&!flow.available_sections.includes('record'));
  assert.ok(!fixture('CTX.pet').summary().preparation);
  assert.equal(fixture('rule.date.ui').summary().effect,k.rules[0].effect);
});

test('从对象、旅程、规则回到功能，双向查询保留原始方向与原因',()=>{
  const create=fixture('visit.create'),edit=fixture('visit.edit');
  const forward=create.related('features').results.find(r=>r.id==='visit.edit')!;
  const back=edit.related('features').results.find(r=>r.id==='visit.create')!;
  assert.deepEqual(back.paths,forward.paths);
  assert.ok(forward.paths.some((p:Wiki.Payload)=>p.kind==='shared_rule'&&p.reason));
  for(const id of ['obj.visit','J.create','rule.date.ui']){
    const result=fixture(id).related('features');
    assert.ok(result.results.some(r=>r.id==='visit.create'&&r.paths[0].via));
    assert.ok(result.results.every(r=>r.kind==='feature'));
  }
  assert.ok(create.related('journeys').results.some(j=>j.id==='J.create'));
});
