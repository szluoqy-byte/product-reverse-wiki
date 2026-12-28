import {test} from 'node:test';
import assert from 'node:assert/strict';
import {discover,rankText} from '../service/wiki-discovery.ts';
import type {Index,ProductStatement} from '../shared/knowledge.ts';
import type {Hit} from '../service/wiki-catalog.ts';

const base={basis:'inferred',gaps:[],evidence_ids:['s']};
const index:Index=new Map([
  ['feature',{type:'capabilities',row:{...base,id:'feature',name:'借阅管理'}}],
  ['context',{type:'contexts',row:{...base,id:'context',actor:'读者'}}],
  ['action',{type:'behaviors',row:{...base,id:'action',action:'借阅',context_id:'context'}}],
  ['retry',{type:'behaviors',row:{...base,id:'retry',action:'再次借阅',context_id:'context'}}],
  ['edge',{type:'relations',row:{...base,id:'edge',from_id:'action',to_id:'retry',reason:'返还后可以重新借阅'}}],
  ['api',{type:'interactions',row:{...base,id:'api',operation:'登记',behavior_id:'action'}}]
]);
const note=(id:string,type:string,body:string,...record_ids:string[]):ProductStatement=>({
  id,type,body,record_ids,evidence_ids:['s']
});
const statements=[
  note('a','A','读者提交借阅申请后占用额度','feature','context','action'),
  note('l','L','借阅归还后释放额度，读者可再次借阅','edge'),
  note('i','I','借阅登记由窗口提交并返回编号','api'),
  note('f','A','借阅人等待排队')
];
test('组合词须有足够依据，拉丁标识、全角形式、同义输入去重与结果稳定性',()=>{
  const docs=['医生取消门诊预约','取消请假','SQL','cancel my booking','RETRY_ID','预约登记'];
  assert.deepEqual(rankText(docs,['预约取消']).map(h=>h.i),[0]);
  assert.deepEqual(rankText(docs,['cancel booking']).map(h=>h.i),[3]);
  assert.deepEqual(rankText(docs,['预约取消','预约取消']),rankText(docs,['预约取消']));
  assert.deepEqual(rankText(docs,['ｒｅｔｒｙ＿ｉｄ']).map(h=>h.i),[4]);
  assert.deepEqual(rankText(docs,['RETRY_NAME']),[]);
  assert.deepEqual(rankText(docs,['申请取消','取消请款']),[]);
  assert.deepEqual(rankText(['甲乙甲乙','甲乙'],['甲乙甲乙']).map(h=>h.i),[0]);
});

test('仅用本版本明确绑定的原句，角色限制、独立事实和同名动作不能产生新连接',()=>{
  const run=(terms:string[],allowed=(id:string)=>index.has(id))=>discover({ordered:[],statements,index,terms,allowed});
  const hits=run(['占用额度']);
  assert.deepEqual(hits.map(x=>x.id),['feature','action']);
  assert.equal(hits[1].actor,'读者');
  assert.deepEqual(hits[0].quote,{id:'a',body:statements[0].body});
  assert.deepEqual(run(['占用额度'],id=>id!=='action'),[]);
  assert.deepEqual(run(['等待排队']),[]);
  assert.deepEqual(run(['释放额度'])[0].refs,{from_id:'action',to_id:'retry'});
  assert.deepEqual(run(['借阅登记'])[0].refs,{behavior_id:'action'});
  assert.deepEqual(run(['重新借阅']),[]);
  assert.ok(hits.every(x=>!x.refs));
  assert.deepEqual(discover({ordered:[],terms:['占用额度'],index,allowed:()=>true,
    statements:[note('x','A',statements[0].body,'feature','context','absent')]}),[]);
});
test('保持 ID 精确查找和旧版本，无附加事实时不重复生成，长文不截断为结论',()=>{
  const item:Hit={id:'retry',title:'再次借阅',type:'behaviors',matches:[{term:'retry',by:'id'}],rank:0,position:0};
  const input={ordered:[item],index,terms:['retry','归还'],allowed:()=>true};
  assert.strictEqual(discover({...input,statements:[]}),input.ordered);
  const result=discover({...input,statements});
  assert.strictEqual(result[0],item);
  assert.equal(result[1].id,'edge');
  const long=note('y','L','归还'.repeat(256),'edge');
  const hit=discover({...input,statements:[long]})[1];
  assert.equal(hit.id,'edge');
  assert.equal(hit.quote,undefined);
  assert.deepEqual(hit.refs,{from_id:'action',to_id:'retry'});
});
