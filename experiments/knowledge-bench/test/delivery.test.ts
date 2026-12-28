import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readQuestion,retention} from '../lib/delivery.ts'

test('按同题追踪实际流失和后续新增命中，净差不能掩盖两者',()=>{
  const grades=(txt:string)=>[...txt].map((status,i)=>({id:'q'+i,status}))
  const a=grades('HHHPMX'),b=grades('HHMHMP'),c=grades('HPHHMH')
  const result=retention(a,b,c.toReversed())
  assert.deepEqual(result,{n:6,extracted:3,stored:3,retrieved:4,
    lostMapping:1,onlyStored:1,lostRetrieval:1,onlyRetrieved:2,retained:1,matchedInput:2})
  assert.throws(()=>retention(a,b,c.slice(1)))
  assert.throws(()=>retention(a,b,[c[0],...c.slice(0,-1)]))
  assert.throws(()=>retention(a,b,grades('HHPHMM?')))
})

test('检索只传事先封存的词和已返回的 ID，独立事实不作为条目打开，每题有上限',async()=>{
  const q={id:'opaque',q:'问题正文不进入检索',terms:['主题','名称']}
  const ids=new Set<string>()
  const {calls}=await readQuestion(q,async(tool,args)=>{
    assert.ok(args)
    assert.ok(!JSON.stringify(args).includes(q.q))
    assert.equal(args.limit,6)
    if(tool==='wiki_search'){
      assert.deepEqual(args.terms,q.terms)
      const results=Array.from({length:6},(_,i)=>({id:String(args.kind)+i,kind:args.kind??(i?'feature':'journey')}))
      for(const r of results)ids.add(r.id)
      return {status:'ok',results,independent_statements:{results:[{id:'free',body:'独立陈述'}]}}
    }
    assert.ok(ids.has(String(args.id)))
    if(args.id==='undefined0'&&tool==='wiki_read')assert.notEqual(args.section,'record')
    return {status:'ok',results:[]}
  })
  assert.ok(calls[0].results.some(x=>x.id==='free'))
  assert.equal(calls.length,13)
  assert.equal(calls[2].args.section,'steps')
  assert.equal((await readQuestion(q,async()=>({status:'not_found',results:[]}))).calls.length,2)
})

test('MCP 评审只认本题可见的正文，跨题借行须重判。只有分歧题才交给第三次判读',async()=>{
  const {readerPaper,assessDelivery}=await import('../lib/delivery-panel.ts')
  const answers=await Promise.all(['alpha','beta'].map((id,i)=>readQuestion({id,q:'问题',terms:[id]},async(tool,args)=>{
    if(tool==='wiki_search'&&!args?.kind)return {status:'statements_only',results:[],
      independent_statements:{results:[{id:'note.'+i,body:'私有正文'+i,sources:[{path:'不得展示路径'}]}]}}
    return {status:'not_found',results:[]}
  })))
  const packets=readerPaper(answers)
  assert.notEqual(packets.alpha[0].n,packets.beta[0].n)
  assert.doesNotMatch(JSON.stringify(packets),/不得展示路径/)
  const jobs:string[]=[]
  const votes=await assessDelivery([['alpha','事实甲',[]],['beta','事实乙',[]]],packets,'seed',async(name,prompt)=>{
    jobs.push(name)
    const current=[...prompt.matchAll(/本题参照 (\d+)\|事实([甲乙])/g)]
    return current.map(([,i,letter])=>{
      const good=letter==='甲'?1:2
      if(name==='a-0'&&letter==='甲')return i+'|H|2|引用了另一道题的内容'
      if(name==='b-0'&&letter==='乙')return i+'|M|-|没有出现对应内容'
      return i+'|H|'+good+'|本题正文单独成立'
    }).join('\n')
  })
  assert.deepEqual(jobs,['a-0','a-0-format1','b-0','tie-0'])
  assert.deepEqual(votes.map(x=>x.status),['H','H'])
  assert.deepEqual(votes.map(x=>x.cited),[[1],[2]])
  assert.deepEqual(votes.map(x=>x.agreed),[true,false])
})

test('入库保留率用原稿命中做固定分母，新增命中不能填补损失，未命中维度不计为达标',async()=>{
  const {compareStorage}=await import('../lib/storage.ts')
  const raw=Array.from({length:160},(_,i)=>({id:'Q'+(1+Math.floor(i/20))+(i%20<10?'B':'D')+(i%10+1),
    status:i>=140?'M':'H'}))
  const old=raw.map((r,i)=>({...r,status:i%2?'M':'H'}))
  const changed=raw.map((r,i)=>({...r,status:i<119||i>=140?'H':'P'}))
  const result=compareStorage(raw,old,changed.toReversed())
  assert.equal(result.total.kept,119)
  assert.equal(result.total.additional,20)
  assert.equal(result.total.met,true)
  assert.equal(result.axes[7].total.met,null)
  assert.equal(result.axes[6].total.met,false)
  changed[0].status='P'
  assert.equal(compareStorage(raw,old,changed).total.met,false)
  assert.throws(()=>compareStorage(raw,old,changed.slice(2)))
})
