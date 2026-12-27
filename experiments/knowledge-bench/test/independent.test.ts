import {test} from 'node:test';
import assert from 'node:assert/strict';
import {independentFiles} from '../lib/independent.ts';

test('second opinion materials contain no provider grades, labels, gold or original citations in accuracy',()=>{
  const roster=['secretA','secretB'].map((key,i)=>({
    code:'u'+(i+1),arm:{key},rows:[{value:'# 主题'},{value:'原文'}],
    cards:[{n:1,body:'主题'},{n:2,body:'原文 '+i,refs:['F1:1-7']}],
    status:'previousVerdict',proof:['neverSend']
  }));
  const frames=Object.fromEntries(roster.map(x=>[x.code,{draw:[{n:2,dim:2}]}]));
  const input:Parameters<typeof independentFiles>[0]={roster,frames,reference:[['Q1B01','matchThis',['F1:1-5']]],seed:'a',files:[]};
  const a=independentFiles(input);
  assert.deepEqual(a,independentFiles(input));
  const content=JSON.stringify(a.coverage),accuracy=JSON.stringify(a.accuracy);
  for(const obj of [content,accuracy]){
    assert.doesNotMatch(obj,/secret[AB]|previousVerdict|neverSend|F1:1-|Q1B01/);
    assert.match(obj,/原文 0/);
    assert.match(obj,/原文 1/);
  }
  assert.doesNotMatch(accuracy,/matchThis/);
  assert.match(content,/matchThis/);
  assert.equal(a.keys.accuracy.length,2);
  assert.equal(new Set(a.keys.coverage.map(k=>k.id)).size,2);
  assert.equal(new Set(a.keys.accuracy.map(k=>k.method)).size,2);
  for(const mode of ['accuracy','coverage'] as const)for(const row of a.keys[mode])assert.ok(a[mode]['ballot.csv'].includes(row.id));
});
