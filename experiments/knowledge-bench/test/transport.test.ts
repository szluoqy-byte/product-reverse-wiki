import type * as B from '../lib/types.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {root,json,sha,sums} from '../lib/core.ts';
import {guard} from '../lib/format-guard.ts';
import {validateMethods} from '../lib/preflight.ts';
import {csv} from '../lib/publish.ts';
import {report} from '../lib/report.ts';
import {Script} from 'node:vm';

test('syntax round may not add facts, erase rows or rewrite evidence',()=>{
  const r=(value:string)=>[{value}];
  const a=r('["id",["F3:3-5"],{"x":"提交成功"},]');
  assert.equal(guard(a,r('["id", ["F3:3-5"], {"x":"提交成功"}]')).apply,true);
  assert.equal(guard(a,r('["id", ["F3:3-6"], {"x":"提交成功"}]')).apply,false);
  assert.equal(guard(a,r('["id", ["F3:3-5"], {"x":"已收到邮件"}]')).apply,false);
  assert.equal(guard(a,[]).apply,false);
});
test('new text workflow descriptor extends the cohort without product scripts',()=>{
  const list=json<B.Method[]>(join(root,'methods.json')),descriptor=json<B.Method>(join(root,'examples/extra-workflow.json'));
  assert.equal(validateMethods([...list,descriptor]).length,5);
  assert.throws(()=>validateMethods([...list,descriptor,descriptor]));
  assert.throws(()=>validateMethods([...list,{...descriptor,commit:'main'}]));
  assert.throws(()=>validateMethods([...list,{...descriptor,adapter:'other' as B.Method['adapter']}]));
  assert.throws(()=>validateMethods([...list,{...descriptor,files:['../README.md']}]));
  const compact=json(join(root,'protocol-compact.json'));
  assert.equal(sha(compact.calibration.script),sha(sums(root,['lib/calibration.ts'])));
});
test('spreadsheet exports quote newlines and neutralize formulas',()=>{
  const out=csv([['x','y'],['"quoted"\nx','=1+3']]);
  assert.ok(out.startsWith('\uFEFF"x","y"\r\n"""quoted""\nx","\'=1+3"'));
});
test('standalone audit scripts parse and model content cannot close a script tag',()=>{
  const markup=report({summary:{product:'</title>',run:'hello'},reference:[['</script><script>untrusted()</script>']]});
  const scripts=Array.from(markup.matchAll(/<script(?: [^>]+)?>([\s\S]*?)<\/script>/g),m=>m[1]);
  assert.equal(scripts.length,2);
  assert.equal(JSON.parse(scripts[0]).reference[0][0],'</script><script>untrusted()</script>');
  assert.doesNotThrow(()=>new Script(scripts[1]));
  assert.ok(!markup.includes('src="https://'));
});


test('a separate external-scope view cannot change full scores or hide repeated support',async()=>{
  const {sensitivity}=await import('../lib/results.ts');
  const formula:Parameters<typeof sensitivity>[0]={summary:{methodology:{dimensions:[['A'],['B']]}},reference:[['Q1B01','a',['F1:1']],['Q1D01','b',['F1:1']],['Q2B01','c',['F2:1']]],
    detail:[{key:'demo',hits:[{id:'Q1B01',status:'H'},{id:'Q1D01',status:'M'},{id:'Q2B01',status:'H'}]}]};
  const before=sha(formula);
  const scope=sensitivity(formula,[{id:'Q1B01',keep:true},{id:'Q1D01',keep:false},{id:'Q2B01',keep:true}]);
  assert.equal(scope.rows[0].grouped,.75);
  assert.equal(scope.rows[0].breadth.macro,1);
  assert.equal(scope.rows[0].depth.macro,null);
  assert.equal(scope.jointlyExternal,2);
  assert.equal(sha(formula),before);
});
test('registration substitution is rejected before scoring',async t=>{
  const {verifyCollection}=await import('../lib/verify.ts');
  const {openRun}=await import('../lib/runner.ts');
  const {exists}=await import('../lib/core.ts');
  if(!exists(join(root,'../../.local/inputs/microblog'))||!exists(join(root,'../../.local/compare1/methods/reverse')))return t.skip('Run setup to verify a real registration');
  const ctx=openRun('microblog-02');
  assert.throws(()=>verifyCollection({...ctx,seal:{...ctx.seal,run:'unexpected-substitution'}}),/integrity|mismatch|changed/iu);
});

