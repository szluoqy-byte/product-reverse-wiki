import type * as B from '../lib/types.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import fs from 'node:fs';
import {check,id,root,json,save} from '../lib/core.ts';
import {terminal} from '../lib/limit.ts';
import {internalPlan} from '../lib/plan-transport.ts';
import {parseLabels,parseGrades,pivotPoint,resolveVotes,tracePool,spanText} from '../lib/panels.ts';
import {revise} from '../lib/adapters.ts';
import {batches,ordered,projectRows,sampleCards} from '../lib/blind.ts';
import {aggregate,allowed,budgetGuard} from '../lib/runner.ts';
import {compareRows,count,consistency,estimate} from '../lib/results.ts';
import {expected} from '../lib/reference.ts';

const p=json<B.Protocol>(join(root,'protocol.json'));
test('reference grid is balanced and stable',()=>{
  const q=[...expected(p,0),...expected(p,1)];
  assert.equal(q.length,16*p.references.perAxis);
  assert.equal(new Set(q).size,q.length);
  assert.deepEqual(q.filter(x=>x.startsWith('Q8D')).length,p.references.perAxis);
  assert.equal(batches(q,80).flat().join(),q.join());
});
test('token accounting includes cache and does not double-charge reasoning',()=>{
  const meter={ms:1000,usage:{input_tokens:100,cached_input_tokens:40,output_tokens:20,reasoning_output_tokens:9}};
  const totals=aggregate([meter,meter]);
  assert.deepEqual(totals,{calls:2,input:200,cached:80,output:40,reasoning:18,gross:240,uncached:160,seconds:2});
  const b={totalTokens:240,outputTokens:40,maxCalls:2};
  assert.equal(allowed(totals,b),true);
  assert.equal(allowed({...totals,output:41},b),false);
  assert.equal(budgetGuard(totals,b,0,1),false);
  assert.throws(()=>aggregate([{...meter,usage:{...meter.usage,cached_input_tokens:101}}]));
});
test('no selective truncation or voluntary early budget stop',()=>{
  const m=(job:string,n:number)=>({job,ms:1,usage:{input_tokens:100,cached_input_tokens:0,output_tokens:n,reasoning_output_tokens:5}});
  const r=[m('plan',3010),m('part-1',11000),m('part-2',17000)];
  assert.throws(()=>terminal(r,p.budget));
  const partial=terminal([...r,m('part-3',22000)],p.budget);
  assert.equal(partial.status,'budget_guard');
  assert.equal(partial.keep.length,4);
  const over=terminal([...r,m('part-3',27000)],p.budget);
  assert.equal(over.status,'over_limit');
  assert.deepEqual(over.isolated,['part-3']);
  assert.equal(over.accepted.output,31010);
  assert.equal(over.totals.output,58010);
});
test('plans intersect ranges only at their right endpoint, no real facts adjusted',()=>{
  const scope={src:{files:{F9:{lines:9}}}};
  const original='F9:3-11 F9:8 F9:10-20 F7:2-8';
  assert.deepEqual(internalPlan(scope,original),{shortened:{'F9:3-11':'F9:3-9'},plan:'F9:3-9 F9:8 F9:10-20 F7:2-8'});
  const x=projectRows({adapter:'text'},[{value:'附带证据 '+original}]);
  assert.equal(x[0].refs[0],'F9:3-11');
  assert.equal(x[0].body,'附带证据');
});
test('anonymisation preserves claims, actual URLs and explicit connections',()=>{
  const text=projectRows({adapter:'text'},[{value:'## codewiki'},{value:'[订单](/orders) 3*2 F3:5-17'}, {value:'|---|---|'}]);
  assert.equal(text.length,2);
  assert.ok(!text[0].body.includes('codewiki')&&text[1].body.includes('/orders')&&text[1].body.includes('3*2'));
  const rec=(d:string,id:string,f:B.Payload)=>({value:JSON.stringify([d,'host.task.'+id,['F2:1-2'],f])});
  const rows=projectRows({adapter:'semantic'},[rec('objects','one',{name:'订单'}),rec('behaviors','two',{object_id:'host.task.one',action:'关闭',observations:[{what:'已关闭',refs:['F1:3']}]})]);
  assert.ok(rows[1].body.includes('@1')&&rows[1].body.includes('已关闭'));
  assert.ok(!rows[1].body.includes('host.')&&!rows[1].body.includes('F1:'));
  assert.deepEqual(rows[1].refs,['F2:1-2','F1:3']);
});
test('invalid or missing model citations cannot earn a counted decision',()=>{
  const items=[{id:'only',allowed:['F1:1-3']}];
  const opts={kind:'hit',available:new Set([9])};
  assert.equal(parseGrades('1|H|8|未找到行',items,opts).absent.length,1);
  assert.equal(parseGrades('1|H|@9|有支持行',items,opts).complete.get(0).status,'H');
  assert.equal(parseGrades('1|M|-|未述',items,opts).complete.size,1);
  assert.equal(parseGrades('1|S|F1:1|不能换范围',items,{kind:'support'}).complete.size,0);
  assert.equal(parseGrades('1|S|F1:1-3|正确',items,{kind:'support'}).complete.size,1);
  const src={range:(r:string)=>check(r==='F1:1','Invalid')};
  assert.equal(parseGrades('1|C|F8:33|越界',items,{kind:'accuracy',src}).complete.size,0);
  assert.equal(parseGrades('1|X|F1:1|不符',items,{kind:'accuracy',src}).complete.size,1);
  const entry=[{id:'f',body:'原文不改写'}];
  assert.equal(parseGrades('1|C|F1:1|成立|原文',entry,{kind:'focus',src}).complete.size,1);
  assert.equal(parseGrades('1|C|F1:1|成立|改写内容',entry,{kind:'focus',src}).complete.size,0);
});
test('one random position is reproducible, labels and draws exclude exact duplicates and metadata',()=>{
  const seed=p.assessment.seed;
  const a=pivotPoint(seed,'订单🟢创建了');
  assert.equal(a.marked.replace(/[▶◀]/gu,''),'订单🟢创建了');
  assert.deepEqual(a,pivotPoint(seed,'订单🟢创建了'));
  const tags=parseLabels('@8|2|P\n9|0|U\n10|9|P',[8,9,10]);
  assert.deepEqual([...tags.keys()],[8,9]);
  const cards=['忽略','甲',' 甲  ','乙',...Array.from({length:20},(_,n)=>'结果'+n)].map((body,n)=>({body,n}));
  const labels=[0,1,1,2,...Array(20).fill(3)];
  const r=sampleCards(cards,labels,p);
  assert.deepEqual(r.population,[1,1,20,0,0,0,0,0]);
  assert.equal(r.sample.length,10);
  assert.deepEqual(r,sampleCards(cards,labels,p));
  assert.equal(ordered(seed,Array.from('cba')).join(),ordered(seed,Array.from('abc')).join());
});
test('third panel only resolves disagreements, citation union does not include dissent',()=>{
  const v=(status:string,cited:number[])=>({id:'q',status,cited});
  const left=[v('H',[1])],right=[v('P',[2])];
  assert.throws(()=>resolveVotes(left,right));
  assert.throws(()=>resolveVotes(left,left,left));
  const joined=resolveVotes(left,right,[v('H',[3])]);
  assert.deepEqual(joined[0].cited,[1,3]);
  assert.equal(joined[0].agreed,false);
  assert.equal(resolveVotes(left,right,[v('M',[])])[0].status,'M');
  const {both,either,same}=consistency(joined,'H');
  assert.deepEqual([both,either,same],[0,1,0]);
});
test('citation pass can only see valid original lines, overlapping intervals deduplicate',()=>{
  const ctx={read:():B.Reference[]=>[['Q1B01','事实',['F1:4']]],src:{files:{F1:{path:'src',body:['1','2','3','4']}},
    range:(r:string)=>{if(r==='F1:1-9')throw Error();return {key:'F1',start:r==='F1:1-2'?1:2,end:r==='F1:1-2'?2:3}}}};
  const rows=tracePool(ctx,[{code:'u1',cards:[{n:4,refs:['F1:1-2','F1:1-9','F1:2-3']}]}],{u1:[{id:'Q1B01',status:'H',cited:[4]}]});
  assert.deepEqual(rows[0].invalid,['F1:1-9']);
  assert.equal(rows[0].lines,3);
  assert.equal(spanText(ctx.src,rows),'F1 src\n1|1\n2|2\n3|3');
});
test('paired comparison uses common IDs, missing dimensions cannot claim a full macro score',()=>{
  const arr=(s:string)=>Array.from(s,(status,i)=>({id:i,status}));
  assert.deepEqual(compareRows(arr('HHPM'),arr('HMPH').reverse()),{n:4,both:1,leftOnly:1,rightOnly:1,neither:1,delta:0});
  assert.throws(()=>compareRows(arr('MH'),arr('H')));
  assert.throws(()=>count(arr('HZ'),'HPMX'));
  const by=[{population:100,accuracy:{n:8,C:4}},{population:4,accuracy:{n:4,C:4}}];
  assert.equal(estimate(by).macro,0.75);
  assert.equal(estimate(by).weighted,54/104);
  assert.equal(estimate([...by,{population:0,accuracy:{n:0,C:0}}]).macro,null);
});
test('locked artifacts cannot be overwritten, syntax pass cannot append a line',()=>{
  const path=fs.mkdtempSync(join(tmpdir(),'knowledge-bench-'));
  try{
    save(join(path,'seal'),{x:1});
    assert.throws(()=>save(join(path,'seal'),{x:2}));
    assert.throws(()=>id('../unsafe'));
    assert.throws(()=>revise([{value:'A'}],'+ extra','a',true));
    assert.throws(()=>revise([{value:'A'}],'=1 B\n=1 C','a',false));
  }finally{fs.rmSync(path,{recursive:true,force:true})}
});

