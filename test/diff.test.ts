import type * as Wiki from '../shared/knowledge.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { diffBundles } from '../src/diff.ts';

function build(build_id:string) {
  const records = (rows:Wiki.Payload[]) => rows.map(row => ({...row,evidence_ids:['E','F']}));
  const behavior = (id:string,capability_id:string,rule_ids:string[]=[])=>({id,capability_id,object_id:'book',context_id:'actor',rule_ids});
  const knowledge = {
    build_id,
    capabilities:records([{id:'create'},{id:'edit'},{id:'read'},{id:'other'}]),
    rules:records([{id:'required',field:{name:'title',required:true}}]),
    contexts:records([{id:'actor'}]),
    objects:records([{id:'book'}]),
    behaviors:records([behavior('submit','create',['required']),behavior('open','create'),
      behavior('update','edit',['required']),behavior('unrelated','other')]),
    interactions:records([{id:'request',behavior_id:'submit',rule_ids:[]}]),
    relations:records([{id:'consumer',kind:'data_consumer',from_id:'create',to_id:'read',reason:'列表展示'}]),
    journeys:records([{id:'e2e',steps:[{step_id:'S',behavior_id:'submit'}]}]),
  };
  const evidence = {snapshot:{product:'library'},evidence:['E','F'].map(id=>({
    id,repo:'web',path:id+'.ts',lines:[2,4],anchor:id,blob:'blob-'+build_id
  }))};
  return {knowledge,evidence} as unknown as Pick<Wiki.Bundle,"knowledge"|"evidence">;
}

test('ignore changed file blob, JSON property order and citation order',()=>{
  const a=build('old') as Pick<Wiki.Bundle,"knowledge"|"evidence">,b=build('new');
  b.knowledge.rules[0].field={required:true,name:'title'} as unknown as Wiki.Field;
  b.knowledge.rules[0].evidence_ids.reverse();
  assert.deepEqual(diffBundles(a,b),{before:'old',after:'new',added:[],removed:[],changed:[],relocated:[],affected:[],via:[]});
});

test('line, symbol and file moves are location-only when meaning is unchanged',()=>{
  for (const edit of [{lines:[4,6]},{path:'moved.ts'},{anchor:'other'}]) {
    const a=build('old') as Pick<Wiki.Bundle,"knowledge"|"evidence">,b=build('new');
    b.evidence.evidence.push({...b.evidence.evidence[0],id:'new',...edit} as Wiki.Citation);
    b.knowledge.rules[0].evidence_ids=['new','F'];
    const delta=diffBundles(a,b);
    assert.deepEqual(delta.relocated,['required']);
    assert.deepEqual(delta.changed,[]);
    assert.deepEqual(delta.affected,[]);
  }
});

test('shared rule affects both branches and their consumers, not siblings or the whole object',()=>{
  const a=build('old') as Pick<Wiki.Bundle,"knowledge"|"evidence">,b=build('new');
  b.knowledge.rules[0].field!.required=false;
  const delta=diffBundles(a,b);
  assert.deepEqual(delta.changed,['required']);
  assert.deepEqual(delta.affected,['consumer','create','e2e','edit','read','request','submit','update']);
  assert.ok(delta.via.some(r=>r.from==='submit' && r.id==='e2e'));
});

test('added and revoked associations report affected endpoints in the respective builds',()=>{
  const a=build('old'),b=build('new');
  b.knowledge.relations = [];
  for (const [before,after,kind] of [[a,b,'removed'],[b,a,'added']] as const) {
    const delta=diffBundles(before,after);
    assert.deepEqual(delta[kind],['consumer']);
    assert.deepEqual(delta.affected,['create','read']);
    assert.ok(delta.via.every(r=>r.build_id==='old'));
  }
});

test('reject comparisons across products and records without a source',()=>{
  const a=build('old') as Pick<Wiki.Bundle,"knowledge"|"evidence">,b=build('new');
  b.evidence.snapshot.product='elsewhere';
  assert.throws(()=>diffBundles(a,b),/同一产品/);
  b.evidence.snapshot.product='library';
  b.evidence.evidence=[];
  assert.throws(()=>diffBundles(a,b),/缺少证据/);
});
