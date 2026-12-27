import type * as Wiki from '../shared/knowledge.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {handoffIndex} from '../src/handoffs.ts';

function sample(ops:string[][]){
  const origin:Wiki.Payload={},interactions=[];
  for(const [id,task,operation,...evidence_ids] of ops){
    origin[id]=[task];
    interactions.push({id,operation,evidence_ids,behavior_id:'action',mapping:['amount']});
  }
  return {knowledge:{build_id:'B',snapshot_id:'S',interactions,behaviors:[{id:'action',capability_id:'cap'}]},
    evidence:{build_id:'B',snapshot:{snapshot_id:'S'},product:{origin,report:{tasks:[{task:'client'},{task:'service'}]}},
      evidence:['app','core'].map(id=>({id,repo:id,path:'src/code',lines:[2,5]}))}};
}

test('交接按方法和相对路径分组，保留不同操作与原始参数，按任务选组仍能回读对端',()=>{
  const data=sample([
    ['list','client','GET /v1/run?scope=mine','app'],
    ['load','client','GET /v1/run/\${item.id}?show=true','app'],
    ['fetch','client','GET /v1/run/:uid#detail','app','core'],
    ['receiver','service','get /v1/run/<uuid:pk>/','core'],
    ['handler','service','GET /v1/run/{object}/','core'],
    ['write','service','POST /v1/run/{id}','core'],
    ['button','client','Open','app']]) as unknown as Pick<Wiki.Bundle,"knowledge"|"evidence">;
  const view=handoffIndex(data);
  const rows=view({task:'client',limit:1});
  assert.equal(rows.total,2);
  assert.equal(rows.multiple_repos,1);
  assert.equal(rows.cross_task,1);
  assert.equal(rows.skipped,1);
  assert.equal(rows.next_start,2);
  assert.equal(rows.items[0].count,4);
  assert.equal(rows.items[0].route,'GET /v1/run/{}');
  assert.ok(rows.items[0].checks.includes('mixed_sources'));
  assert.equal(view({task:'connections'}).groups,1);
  assert.equal(view({subject:'write',task:'client'}).total,0);
  const detail=view({subject:'load',task:'service',start:2,limit:2});
  assert.equal(detail.total,4);
  assert.equal(detail.next_start,4);
  assert.deepEqual(detail.items.map(i=>i.id),['fetch','receiver']);
  assert.deepEqual(detail.items[0].sources[1],{repo:'core',path:'src/code',start:2,end:5,evidence_id:'core'});
  assert.equal(detail.items[0].operation,'GET /v1/run/:uid#detail');
  assert.equal(detail.items[0].capability_id,'cap');
  detail.items[0].mapping[0]='';
  assert.equal(view({subject:'fetch'}).items[1].mapping[0],'amount');
  assert.equal(view({subject:'button'}).items[0].id,'button');
});

test('交接不推测未知前缀、动态值、绝对地址、大小写或事件操作，不把同仓线索当作跨仓',()=>{
  const mixed=['GET /v1/Task/{taskId}','GET /Task/{taskId}','GET /v1/Task/101','GET /v1/task/{key}',
    'GET /v1/Task/%7Bkey%7D','GET /v1/Task//','GET //other/a','GET https://other/a',
    'GET /v1/../a','GET /v1/x/(a) or b','POST action','emit event','GET /file/{id}.txt'];
  const data=sample(mixed.map((x,i)=>['x'+i,'service',x,'core'])) as unknown as Pick<Wiki.Bundle,"knowledge"|"evidence">;
  const view=handoffIndex(data);
  assert.equal(view().total,6);
  assert.equal(view().skipped,7);
  assert.ok(view().items.every(x=>x.count===1));
  assert.equal(view({task:'connections'}).total,0);
  for(const bad of [{subject:'action'},{task:'missing'},{start:0},{limit:201},{limit:0.5}])
    assert.throws(()=>view(bad));
  data.evidence.snapshot.snapshot_id='new';
  assert.throws(()=>handoffIndex(data),/同一快照/);
});
