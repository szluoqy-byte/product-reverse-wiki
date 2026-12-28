import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {bounds,changedDraw} from '../lib/changes.ts';
import {checkpoint} from '../lib/checkpoints.ts';
import {sha,json,save} from '../lib/core.ts';
import type {Frame,Run} from '../lib/types.ts';

test('内容改动分开于引文修订，已删除、同义排版、复写和非事实均不算新增样本',()=>{
  const cards=(ss:string[])=>ss.map((body,i)=>({body,n:i+1,refs:[]}));
  const current=cards(['保 留','界面','提示','提示','重新提交','待确认','章节']);
  const frame:Frame={labels:current.map(({n})=>({n,dim:n===7?0:4,intent:n===6?'U':'P'})),population:[],draw:[]};
  assert.deepEqual(changedDraw(current,[{n:2,body:'保留',refs:['F4:2']},...cards(['界面','删除'])],frame),
    [{n:3,dim:4},{n:5,dim:4}]);
});
test('交换顺序两票一致才算稳定净增，界限仅按两次实际判定计算',()=>{
  const ballots=[['00','00'],['11','11'],['01','01'],['01','00'],['01','10'],['10','10']];
  assert.deepEqual(bounds(ballots.map(votes=>({votes}))),{gain:1,loss:1,same:2,split:2,min:-1,max:2,net:0});
  assert.throws(()=>bounds([{votes:['01','0x']}]));
  assert.deepEqual(bounds([]),{gain:0,loss:0,same:0,split:0,min:0,max:0,net:0});
});
test('共享路径按真实会话计量，不允许重复、少计计划或不符合条件的计量',t=>{
  const dir=mkdtempSync(join(tmpdir(),'paired-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const since='00',through='06',job='plan',phase='author-writing';
  const file=join(dir,'calls',phase,job);
  const usage={input_tokens:42,cached_input_tokens:22,output_tokens:20,reasoning_output_tokens:6};
  const meter={job,phase,model:'fixed',effort:'medium',cli:'v0',tools:[],at:'01',done:'05',ms:20,usage,response:sha('answer')};
  save(file+'.meter.json',meter);
  save(file+'.txt','answer');
  const trial=(path:string[],totalTokens=62)=>checkpoint({dir,seal:{cli:'v0'},read:(s:string)=>json(join(dir,s)),
    p:{model:'fixed',effort:'medium',paired:{branches:{first:path}},budget:{normalCalls:2,maxCalls:3,totalTokens,outputTokens:20}}} as unknown as Run,'first',since,through);
  const names=['writing/plan'];
  assert.deepEqual(trial(names).totals,{input:42,gross:62,output:20,reasoning:6,cached:22,calls:1,seconds:0,uncached:40});
  assert.throws(()=>trial([]));
  assert.throws(()=>trial(names,61));
  assert.throws(()=>trial([...names,...names]));
  assert.throws(()=>trial(['../plan']));
  for(const change of [{tools:['tool']},{at:'10'},{cli:'wrong'},{phase:'other'},{response:'wrong'}]){
    save(file+'.meter.json',{...meter,...change},{replace:true});
    assert.throws(()=>trial(names));
  }
});

import {transportNotice,requestPrefix} from '../lib/transport.ts';
import {effect,exactText} from '../lib/pair-stats.ts';
import type {Detail} from '../lib/types.ts';

test('只有事件、正文及计量一致的 CLI 内部传输切换提示可重分类，实际工具、未知错误和重试票均拒绝',()=>{
  const usage={input_tokens:41,output_tokens:5,reasoning_output_tokens:2};
  const raw={request:'example',tools:['error'],messages:1,usage,prompt:sha('p'),response:sha('answer')};
  const reset='Falling back from WebSockets to HTTPS transport. stream disconnected before completion: Connection reset by peer (os error 54)';
  const records=[{type:'thread.started',thread_id:'example'},{type:'turn.started'},
    {type:'item.completed',item:{type:'error',message:reset}},
    {type:'item.completed',item:{type:'agent_message',text:'answer'}},{type:'turn.completed',usage}];
  const events=records.map(row=>JSON.stringify(row)).join('\n');
  const review=(e:string,m:Record<string,unknown>={})=>transportNotice({...raw,...m},e,'p','answer');
  const {transport,tools,...kept}=review(events);
  assert.deepEqual({...kept,tools:raw.tools},raw);
  assert.deepEqual(tools,[]);
  assert.deepEqual(raw.tools,['error']);
  assert.equal(transport.events,sha(events));
  assert.throws(()=>review(events.replace(reset,'arbitrary')));
  assert.throws(()=>review(events.replace('item.completed','item.started')));
  assert.throws(()=>review(events.replace('answer','different')));
  assert.throws(()=>review(events,{tools:['command_execution']}));
  assert.throws(()=>review(events,{usage:{...usage,output_tokens:0}}));
  assert.throws(()=>review(events+'\n'+JSON.stringify(records.at(-1))));
  assert.throws(()=>review(events.replace('agent_message','command_execution')));
});
test('增益按相同题号和维度计算，追溯以全部题计，准确率不将缺测维度当零',()=>{
  const rows=(key:string,good:string[],body:string,correct:boolean)=>({
    key,cards:[{n:1,body,refs:[]}],
    hits:['Q1B01','Q1B02','Q1D01','Q2B01','Q2D01'].map(id=>({id,status:good.includes(id)?'H':'P',cited:[1]})),
    proof:good.map((q,i)=>({q,status:i===0?'S':'P'})),
    accuracy:[{dim:1,status:correct?'C':'P'}]
  }) as unknown as Detail;
  const a=rows('a',['Q1B01'],'original',false),b=rows('b',['Q1B02','Q1D01'],'original',true);
  const scope=new Set(['Q1D01','Q2B01']);
  const d=effect(a,b,scope,'role');
  assert.equal(d.breadth,0);assert.equal(d.depth,0.5);
  assert.equal(d.accuracy,null);assert.equal(d.direct,0);assert.equal(d.external,0.5);
  assert.deepEqual(d.lost,['Q1B01']);assert.deepEqual(d.gain,['Q1B02','Q1D01']);
  assert.deepEqual(d.addedHitOnOldText,d.gain);assert.deepEqual(d.lostHitOnKeptText,d.lost);
  assert.equal(effect(a,b,scope,'role',1).accuracy,1);
  assert.equal(effect(a,b,scope,'role',1).depth,1);
  assert.equal(effect(a,b,scope,'role',2).accuracy,null);
});


import {lineOrigins} from '../lib/pair-delivery.ts';

test('补丁溯源按原稿行号处理删除、证据变更、内容重写和新增，不按新稿行号硬配',()=>{
  const base=['K|a|x|F1:1','K|b|x|F1:1','K|c|x|F1:1','K|d|x|F1:1'];
  const edits='-1\n@2 F2:1\n=3 K|C|x|F1:1\n+ K|e|x|F1:2';
  const actual=['K|b|x|F2:1','K|C|x|F1:1',base[3],'K|e|x|F1:2'];
  assert.deepEqual(lineOrigins(base,edits,actual),{removed:[1],lines:[
    {source:2,edit:'sources'},{source:3,edit:'body'},{source:4,edit:'unchanged'},{source:0,edit:'add'}
  ]});
  assert.throws(()=>lineOrigins(base,edits,actual.reverse()),/differs/);
});


import {comparePositions} from '../lib/pair-delivery.ts';

test('查漏诊断只按同一文件和位置去重，区间命中不等于语义命中',()=>{
  const votes=new Map(['draft','structure','ordinary','product'].map(k=>[k,new Map([['q1',k==='structure'?'P':'H'],['q2','M']])]));
  const range=(ref:string)=>{
    const [key,start,end]=ref.split(/[:-]/);
    return {key,start:Number(start),end:Number(end??start)};
  };
  const info=comparePositions([['q1','a',['F1:3-5','F1:4']],['q2','b',['F2:3-4']]],votes,['F1:1-5','F1:4-6'],
    {signals:[{at:'F2:3'}],spans:[{at:'F2:3-4'}],questions:[],junctions:[]},range);
  assert.deepEqual(info.lines,{prior:6,hinted:2,signals:1,spans:2});
  assert.equal(info.rows[0].total,3);assert.equal(info.rows[0].prior,3);
  assert.equal(info.rows[0].hinted,0);assert.equal(info.rows[1].hinted,2);
  assert.deepEqual(info.subsets[1].touched,['q2']);
  assert.deepEqual(info.subsets[5].touched,[]);
  assert.equal(info.subsets[5].total,1);
});


test('共同准确性样本按匿名正文逐字配对，跳过未抽到与重复项，区分全对和非全对',()=>{
  const side=(s:string[],verdict:string[],ref:string)=>({
    cards:s.map((body,i)=>({body,n:i+1,refs:[ref]})),
    accuracy:verdict.flatMap((status,i)=>status?[{n:i+1,status}]:[])
  });
  const a=side(['甲','乙','丙','丁','丁','戊'],['C','P','C','C','P','C'],'F1:2');
  const b=side(['丁','乙','甲','丙','戊 '],['X','X','P','','C'],'F2:1');
  assert.deepEqual(exactText(a,b),{left:5,right:5,shared:4,rows:[
    {i:1,j:3,first:'C',second:'P',different:true},
    {i:2,j:2,first:'P',second:'X',different:false}
  ]});
});


import {attached} from '../lib/placement.ts';
test('排版敏感性只认明确标识的邻接证据与同标题连续列表，保留坏引文，拒绝跨块认领',()=>{
  const links=attached(['一项陈述','证据：`F8:1-3`','第二项 F9:34-35','来源：F9:1',
    '## 一组','- 甲','- 乙','- 证据：F1:4-8','## 另一组','| 表 |','证据：F2:2',
    '## 范围','- 直接 F1:2','- 项','- 证据：F3:3','## 标题','证据：F2:4',
    '末段','Evidence: F3:5-9','其他正文','F2:3']);
  assert.deepEqual([...links],[[1,2],[6,8],[7,8],[18,19]]);
  assert.equal(attached(['## 小节','- 一','- 证据：F1:1','- 二']).size,0);
});


test('日志只允许回执同毫秒或用时精确反推的前一毫秒，并拒绝失败及二义日志',t=>{
  const dir=mkdtempSync(join(tmpdir(),'stamp-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const m={phase:'evidence',job:'p1',at:new Date(501).toISOString(),done:new Date(560).toISOString(),ms:60};
  const name=(stamp:number)=>join(dir,'trial','evidence','p1-'+stamp);
  const record=(stamp:number)=>{save(name(stamp)+'.prompt','question'); save(name(stamp)+'.events','content')};
  record(500);
  assert.equal(requestPrefix('trial',m,dir),name(500));
  assert.equal(requestPrefix('trial',{...m,ms:59},dir),undefined);
  record(501);
  assert.throws(()=>requestPrefix('trial',m,dir),/Ambiguous/);
  save(name(500)+'.failure.json',{});
  assert.equal(requestPrefix('trial',m,dir),name(501));
  save(name(501)+'.failure.json',{});
  assert.equal(requestPrefix('trial',m,dir),undefined);
});


import {indexedVote} from '../lib/placement-amendment.ts';
test('补充引文仅允许选择冻结区间的序号，不得发明、缩短或扩大范围',()=>{
  const row={id:'doc-1',allowed:['F1:1-10','F2:3-7']};
  assert.deepEqual(indexedVote('1|P|2,1|仍缺返回分支',row).cited,['F2:3-7','F1:1-10']);
  assert.deepEqual(indexedVote('1|N|-|没有根据',row).cited,[]);
  for(const s of ['1|S|0|无效序号','1|P|3|超界','1|S|F2:3-4|子区间','1|X|1|错误','1|S|-|缺出处',
      '1|S|1|多条回复\n1|N|-|重投'])assert.equal(indexedVote(s,row),undefined);
});

