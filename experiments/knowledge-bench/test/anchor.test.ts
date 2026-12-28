import test from 'node:test'
import assert from 'node:assert/strict'
import {sha} from '../lib/core.ts'
import {stage,scoreRound,verifyAnchor,verifyEdition,type Anchor,type Edition} from '../lib/anchor.ts'
import {located,passageCandidates,searchCandidates,prefixCandidates} from '../lib/access.ts'
import type {Query} from '../lib/delivery.ts'

const ids=Array.from({length:160},(_,i)=>'Q'+(1+Math.floor(i/20))+(i%20<10?'B':'D')+String(1+i%10).padStart(2,'0'))
const grades=(hits:number[])=>ids.map((id,i)=>({id,status:hits.includes(i)?'H':'P'}))
const ref=(name:string)=>({name,tokens:90,document:sha(name),...stage(name,grades([0,1,3]))})
const anchor:Anchor={
  ids,protocol:{snapshot:'S',packet:'packet',gold:'gold',queries:'terms',seed:'seed',model:'model',effort:'effort',
    cli:'cli',evaluator:'evaluator',renderer:'renderer',policy:'policy',client:'client'},
  references:{one:ref('one'),two:ref('two'),three:ref('three')}
}
const a:Edition={id:'run-1',anchor:sha(anchor),parent:null,build:'B-'+'1'.repeat(24),
  raw:stage('raw',grades([0,1,2,12])),stored:stage('stored',grades([0,1,2])),
  mcp:stage('prev',grades([1,2])),cost:{author:100,mapping:2,calls:320,characters:1000}}
const b:Edition={...a,id:'run-2',parent:sha(a),mcp:stage('current',grades([0,1,12]))}

test('同口径对照与上版分别配对，丢失不被新命中抵扣，文档对照不会伪造 MCP 结果',()=>{
  const result=scoreRound(anchor,a,b)
  assert.deepEqual(result.delta.mcp.total,{n:160,before:2,now:3,gain:2,loss:1,net:1,pp:.625})
  assert.deepEqual(result.common.total,{n:3,before:2,now:2,gain:1,loss:1,net:0,pp:0})
  assert.equal(result.external.one.stored.total.loss,1)
  assert.equal(result.external.one.stored.total.gain,1)
  assert.ok(!('mcp' in result.external.one))
  assert.equal(result.now.total.retained,2)
  assert.equal(result.delta.mcp.axes[0].depth.net,1)
  const next={...b,stored:stage('changed',grades([0,12]))}
  assert.equal(scoreRound(anchor,a,next).common.total.n,1)
})
test('拒绝换题、漏题、跳过上版、变更同稿评分和扩大预算',()=>{
  assert.throws(()=>scoreRound({...anchor,protocol:{...anchor.protocol,queries:'other'}},a,b))
  assert.throws(()=>verifyAnchor({...anchor,ids:[...ids.slice(1),ids[1]]}))
  assert.throws(()=>verifyAnchor({...anchor,ids:ids.slice(1)}))
  assert.throws(()=>scoreRound(anchor,a,{...b,parent:sha(b)}))
  assert.throws(()=>scoreRound(anchor,a,{...b,stored:stage('stored',grades([]))}))
  assert.throws(()=>verifyEdition(anchor,{...b,mcp:stage('bad',grades([]).slice(1))}))
  assert.throws(()=>verifyEdition(anchor,{...b,mcp:stage('bad',grades([]).map(g=>({...g,status:'?'})))}))
  assert.throws(()=>verifyEdition(anchor,{...b,cost:{...b.cost,calls:160*13+1}}))
  assert.throws(()=>stage('bad',[grades([])[0],grades([])[0]]))
})
test('统一文本定位限 12 行和 1600 字符，只认完整判定且须集齐同一判读中的所有引用',()=>{
  const q:Query={id:'a',terms:['预约'],q:'不可泄漏'}
  const rows=Array.from({length:15},(_,n)=>({n,body:n===0?q.q:'预约'}))
  const run=(body:string)=>passageCandidates([...rows,{n:15,body}],[q])
  const candidates=run('预约'.repeat(900))
  assert.equal(candidates.get('a')?.size,12)
  assert.ok(!candidates.get('a')!.has(0)&&!candidates.get('a')!.has(15))
  const h={id:'a',status:'H',cited:[1,14]}
  assert.equal(located([{...h,votes:[h]}],candidates).a,'M')
  assert.equal(located([{...h,votes:[h,{...h,cited:[1,2]}]}],candidates).a,'H')
  assert.equal(located([{...h,status:'P',votes:[{...h,cited:[1]}]}],candidates).a,'M')
  const many=rows.map(r=>({...r,body:'预约'.repeat(100)}))
  assert.equal(passageCandidates(many,[q]).get('a')?.size,8)
})
test('主记录定位只读搜索 ID，功能、共用上下文或后续章节不能冒充操作或规则',()=>{
  const note={id:'note',type:'A',body:'一项预约',evidence_ids:['e'],record_ids:['f','c','b']}
  const call=(id:string,kind?:string)=>({tool:'wiki_search',args:{limit:6,kind},results:[{id}],status:'ok',truncated:false})
  const data=searchCandidates([note,{...note,id:'n2',type:'R',record_ids:['r','b']}],
    [{id:'a',calls:[call('f'),call('c','detail'),call('b')]},{id:'b',calls:[call('f'),call('b','detail')]}])
  assert.deepEqual([...data.get('a')!],[])
  assert.deepEqual([...data.get('b')!],[1])
})
test('按同题可读字符数截取完整前缀，超长行不能跳过或截取',()=>{
  const rows=[{n:1,body:'🙂'},{n:2,body:'记录详情'},{n:3,body:'甲'}]
  assert.deepEqual([...prefixCandidates({a:rows},10).get('a')!],[1])
  assert.deepEqual([...prefixCandidates({a:rows},12).get('a')!],[1,2])
})
