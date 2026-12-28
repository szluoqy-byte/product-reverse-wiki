import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Index,ProductStatement,IndexedFact,Dimension} from '../shared/knowledge.ts';
import {jointSearch} from '../service/wiki-joint.ts';
import {connections} from '../service/wiki-links.ts';
import type {Hit} from '../service/wiki-catalog.ts';

function fixture(){
  const index:Index=new Map(),notes:ProductStatement[]=[];
  function add(id:string,type:Dimension,fields:Partial<IndexedFact>){
    index.set(id,{type,row:{basis:'inferred',gaps:[],evidence_ids:['e.'+id],id,...fields}});
  }
  function note(id:string,type:string,body:string,...record_ids:string[]){
    notes.push({id:'n.'+id,body,type,record_ids,evidence_ids:['e.'+id]});
  }
  function action(id:string,title:string,before:string,after:string,object_id='ticket'){
    add('f.'+id,'capabilities',{name:title,entries:[id],feature_path:[title]});
    add('c.'+id,'contexts',{actor:'operator'});
    add(id,'behaviors',{action:title,before,after,entry:id,capability_id:'f.'+id,context_id:'c.'+id,object_id});
    note(id,'A',[title,before,after].join(' · '),'f.'+id,'c.'+id,id);
  }
  add('ticket','objects',{name:'借阅记录'});
  note('ticket','O','借阅记录按编号识别','ticket');
  action('a','提交预约','持有借阅证','预约受理，显示唯一编号');
  action('b','确认入馆','预约提交后','闸机记录进馆时间');
  action('r','重新签到','凭证过期','柜台登记');
  action('z','领用钥匙','核对姓名','发放钥匙');
  add('rel','relations',{from_id:'a',to_id:'z',kind:'affects',reason:'以预约编号领用钥匙'});
  note('rel','L','提交预约产生的预约编号决定能否领用钥匙','rel');
  add('journey','journeys',{goal:'办结入馆',steps:[
    {step_id:'s1',behavior_id:'a',carry:[],next:[{when:'有效',to_step:'s2'},{when:'逾期',to_step:'r'}]},
    {step_id:'r',behavior_id:'r',carry:[],next:[{when:'重试',to_step:'s1'}]},
    {step_id:'s2',behavior_id:'b',carry:[],next:[]}
  ]});
  note('journey','J','提交预约后，逾期转重新签到，有效才确认入馆','journey');
  add('wire','interactions',{behavior_id:'b',operation:'issueTicket'});
  note('wire','I','issueTicket 返回凭证号','wire');
  add('limit','rules',{subject:'借阅证',layer:'接待处',when:'预约时',effect:'每人仅能提交一次'});
  note('limit','R','借阅证在接待处预约时每人仅能提交一次','limit','a');
  index.get('a')!.row.rule_ids=['limit'];
  const query=(terms:string[],allowed=(id:string)=>index.has(id),limit=5,ordered:Hit[]=[])=>jointSearch({terms,ordered,statements:notes,index,allowed,limit});
  return {index,notes,query,add,action};
}

test('Explicit step edges survive interleaved branches, retries and reverse lookups',()=>{
  const {index,notes,query}=fixture();
  const links=connections(index,notes,()=>true);
  const by=(a:string,b:string)=>[...links(a)].find(n=>n.id===b);
  assert.deepEqual(by('a','b'),{id:'b',by:'handoff',weight:1,via:'journey'});
  assert.equal(by('r','a')?.by,'handoff');
  assert.equal(by('r','b')?.by,'shared_object');
  assert.equal(by('a','z')?.via,'rel');
  assert.equal(by('b','wire')?.by,'interface');
  assert.equal(by('a','limit')?.by,'uses');
  const results=query(['唯一编号']);
  assert.ok(results.some(h=>h.id==='journey'));
  assert.ok(results.some(h=>h.id==='b'));
  assert.ok(results.some(h=>h.id==='r'));
  assert.deepEqual(results.find(h=>h.id==='rel')?.refs,{from_id:'a',to_id:'z'});
  assert.deepEqual(query(['确认入馆']).find(h=>h.id==='wire')?.refs,{behavior_id:'b'});
  assert.deepEqual(query(['唯一编号']),results);
  assert.equal(new Set(results.map(r=>r.id)).size,results.length);
});

test('A typed pointer and bounded excerpts never cross filtered bindings or imply new edges',()=>{
  const {query,notes,index}=fixture();
  const results=query(['唯一编号'],()=>true,1);
  assert.deepEqual(results.find(h=>h.id==='f.a')?.refs,{behavior_id:'a'});
  const previews=results.flatMap(h=>h.preview?.nearby??[]);
  assert.ok(previews.length>0);
  const ids=new Set<string>();
  for(const x of previews){
    assert.ok(!ids.has(x.id)&&index.has(x.id));
    ids.add(x.id);
    assert.ok(notes.some(n=>n.record_ids.includes(x.id)&&n.body.includes(x.body))||x.id==='limit');
  }
  assert.deepEqual(query(['唯一编号'],id=>id!=='a'),[]);
  const filtered=query(['唯一编号'],id=>['a','ticket','c.a','f.a'].includes(id));
  assert.ok(!JSON.stringify(filtered).includes('闸机'));
  assert.deepEqual(query(['从未见过的标识9999']),[]);
  const only:Hit={id:'a',title:'提交预约',type:'behaviors',rank:0,position:0,matches:[{term:'a',by:'id'}]};
  assert.deepEqual(query(['a'],()=>true,5,[only]).map(h=>h.id),['a']);
});

test('Name, entry and identifier matches remain hints and never create executable steps',()=>{
  const {index,notes,action,query}=fixture();
  action('x','开通权限','审核通过','调用 /svc/v1/accept 写入标识');
  action('y','记录审计','权限开通以后','从 /svc/v1/accept 读取返回码');
  action('w','打印日志','在柜台选择日期','在 /svc/v1/accepted 输出');
  index.get('x')!.row.entry='统一入口';
  index.get('z')!.row.entry='统一入口';
  const links=connections(index,notes,()=>true);
  assert.equal([...links('x')].find(l=>l.id==='y')?.by,'mention');
  assert.equal([...links('x')].find(l=>l.id==='z')?.by,'shared_entry');
  assert.ok(![...links('x')].some(l=>l.id==='w'&&l.by==='identifier'));
  index.get('y')!.row.before='接收返回码';
  const literal=connections(index,notes,()=>true);
  assert.equal([...literal('x')].find(l=>l.id==='y')?.by,'identifier');
  assert.ok(!query(['审核通过']).some(h=>h.refs&&'from_id' in h.refs&&h.refs.from_id==='x'));
  assert.ok(![...index.values()].filter(t=>t.type==='journeys').some(t=>t.row.steps?.some(z=>z.behavior_id==='y')));
});

test('No traversal through a hidden object or a hidden journey, even across separate actors',()=>{
  const {index,notes}=fixture();
  const links=connections(index,notes,id=>!['ticket','journey','b'].includes(id));
  assert.ok(![...links('r')].some(x=>x.id==='a'||x.id==='b'));
  assert.ok(![...links('a')].some(x=>x.id==='b'));
  assert.deepEqual([...links('b')],[]);
});

test('A shared object or a widely cited source does not fan out across the whole catalog',()=>{
  const {index,notes,action,query}=fixture();
  for(let i=0;i<60;i++)action('worker'+i,'归档记录'+i,'完成后','生成存档');
  for(const note of notes)note.evidence_ids=['shared'];
  const links=connections(index,notes,()=>true);
  assert.ok(![...links('a')].some(x=>x.id.startsWith('worker')));
  assert.ok(!query(['唯一编号']).some(x=>x.id.startsWith('worker')));
  const lines=query(['唯一编号'],()=>true,3);
  const size=lines.flatMap(x=>x.preview?.nearby??[]).reduce((n,c)=>n+JSON.stringify(c).length,0);
  assert.ok(size<=2*3*130);
});
