import type * as Wiki from '../shared/knowledge.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {locate} from '../src/locate.ts';
import {packet} from '../src/host.ts';

function fixture() {
  const source = (entries:[string,string,string][]) => ({
    files:new Map(entries as unknown as [string,string][]),
    blobs:new Map(entries.map(([path,,id])=>[path,id.repeat(40)]))
  });
  return {snapshot:{snapshot_id:'fixture'},sources:{
    api:source([
      ['src/Order.java','class Order {\r\n\r\n  publish("order.paid");\r}', 'a'],
      ['src/worker.py','# 收款\rlisten("ORDER.PAID")\n# orderXpaid','b']
    ]),
    web:source([['ui/app.js','// 订阅\nsubscribe("Order.Paid", order.paid);\n','c']])
  }};
}

test('按字面量跨语言定位，保留原文和快照坐标，同一行只返回一次',()=>{
  const project = fixture() as unknown as Wiki.Project;
  const result = locate(project,'order.paid');
  assert.deepEqual(result,{snapshot_id:'fixture',total:3,truncated:false,matches:[
    {repo:'api',path:'src/Order.java',blob:'a'.repeat(40),line:3,text:'  publish("order.paid");'},
    {repo:'api',path:'src/worker.py',blob:'b'.repeat(40),line:2,text:'listen("ORDER.PAID")'},
    {repo:'web',path:'ui/app.js',blob:'c'.repeat(40),line:2,text:'subscribe("Order.Paid", order.paid);'}
  ]});
  for (const {repo,path,blob,line,text} of result.matches) {
    const fragment = packet(project,repo,path,{start:line,limit:1});
    assert.equal(fragment.blob,blob);
    assert.deepEqual(fragment.lines,[{line,text}]);
  }
  assert.deepEqual(locate(project,'order.*'),{snapshot_id:'fixture',total:0,truncated:false,matches:[]});
  assert.equal(locate(project,'收款').matches[0].line,1);
  assert.equal(locate(project,'publish("').total,1);
});

test('仓库筛选先于分页，按命中行序号取页并报告完整数量与后续页',()=>{
  const project = fixture() as unknown as Wiki.Project;
  const {matches} = locate(project,'order.paid');
  assert.deepEqual(locate(project,'order.paid',{repo:'api',start:2,limit:1}),
    {snapshot_id:'fixture',total:2,truncated:false,matches:[matches[1]]});
  assert.deepEqual(locate(project,'order.paid',{repo:'web'}).matches,[matches[2]]);
  assert.deepEqual(locate(project,'order.paid',{start:2,limit:1}),
    {snapshot_id:'fixture',total:3,truncated:true,matches:[matches[1]]});
  project.sources.web.files.set('ui/app.js','hit\n'.repeat(101));
  const first = locate(project,'hit');
  assert.equal(first.total,101);
  assert.equal(first.matches.length,30);
  assert.ok(first.truncated);
  assert.equal(locate(project,'hit',{limit:100,start:2}).matches.at(-1)!.line,101);
});

test('超长行截取命中附近原文，保留完整 Unicode 字符并标出省略位置',()=>{
  const project = fixture() as unknown as Wiki.Project;
  const prefix = 'İ'.repeat(600)+'🎯'.repeat(300);
  const suffix = '🎯'.repeat(800);
  project.sources.web.files.set('ui/app.js',['Hit'+suffix,prefix+'Hit'+suffix,prefix+'Hit'].join('\n'));
  const rows = locate(project,'hit').matches.map(m=>m.text);
  assert.equal(rows.length,3);
  for (const text of rows) {
    assert.ok(text.includes('Hit'));
    assert.ok(text.length<=500 && text.isWellFormed());
  }
  assert.ok(rows[0].startsWith('Hit') && rows[0].endsWith('…'));
  assert.ok(rows[1].startsWith('…') && rows[1].endsWith('…'));
  assert.ok(rows[2].startsWith('…') && rows[2].endsWith('Hit'));
});

test('拒绝空词、跨行检索、越界参数、未知仓库和缺失的 blob',()=>{
  const project = fixture() as unknown as Wiki.Project;
  for (const term of [null,7,'','  ','a\nb','a\rb'])
    assert.throws(()=>locate(project,term as string),/检索词/);
  for (const repo of ['','missing','../api','toString','__proto__',null,['api']])
    assert.throws(()=>locate(project,'order',{repo:repo as string}),/范围/);
  for (const start of [0,-1,1.5,'1',NaN,Infinity,4])
    assert.throws(()=>locate(project,'order.paid',{start:start as number}),/start/);
  for (const limit of [0,-1,1.5,'1',NaN,Infinity,101])
    assert.throws(()=>locate(project,'order.paid',{limit:limit as number}),/limit/);
  project.sources.api.blobs.clear();
  assert.throws(()=>locate(project,'order'),/blob/);
  assert.equal(locate(project,'order',{repo:'web'}).total,1);
});
