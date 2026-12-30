import test from 'node:test'
import assert from 'node:assert/strict'
import {axes,decision,grade,hash,metrics,summarize,verifyExam,type Exam,type Run,type Study} from '../lib/source-blind.ts'
import {verifyProofs,type Proofs} from '../lib/source-proof.ts'
import {resolve,type Vote} from '../lib/atomic-panel.ts'

const source='submit\r\nrevoke\r\n'
function exam():Exam {
  return {version:'source-exam.1',commit:'1'.repeat(40),questions:axes.map(axis=>({
    id:'D01-'+axis,axis,dimension:'维度'+axis,domain:'来源分区',q:'问题'+axis,
    facts:['入口','约束','结果'].map(text=>({text:text+axis,
      sources:[{path:'origin/product.ts',first:1,last:2,sha256:hash('submit\nrevoke')}]}))
  }))}
}
const vote=(yes:boolean):Vote=>yes?{status:'H',cited:[1]}:{status:'M',cited:[]}
function run(pair:string,arm:string,hit:number[]):Run{
  const facts=[0,1,2].map(i=>resolve([vote(hit.includes(i)),vote(hit.includes(i))]))
  return {pair,arm,digest:hash(pair+arm),tokens:123,
    scores:Object.fromEntries(exam().questions.map(q=>[q.id,structuredClone(facts)])),
    audit:[{id:'x',axis:1,status:'X',votes:['X','X']},{id:'s',axis:2,status:'S',votes:['S','S']},
      {id:'u',axis:2,status:'U',votes:['X','U','S']}]}
}
function study():Study{
  return {examHash:verifyExam(exam()),baseline:'a',current:'b',
    runs:['A','B','C'].flatMap(p=>[run(p,'a',[0,2]),run(p,'b',[0,1,2])])}
}

test('来源按提交和行段锁定，允许换行差异，拒绝越界、重复、缺证和篡改',()=>{
  const e=exam()
  assert.equal(verifyExam(e,()=>source),verifyExam(e))
  assert.throws(()=>verifyExam(e,()=>source.replace('revoke','lost')),/drift/)
  for(const edit of [
    (q:Exam)=>{q.questions.pop()},
    (q:Exam)=>{q.questions[0].facts.splice(1,1)},
    (q:Exam)=>{q.questions[0].facts[2].text=q.questions[0].facts[1].text},
    (q:Exam)=>{q.questions[1].q=q.questions[0].q},
    (q:Exam)=>{q.questions[0].facts[0].sources=[]},
    (q:Exam)=>{q.questions[0].facts[0].sources[0].last=9},
    (q:Exam)=>{q.questions[0].facts[0].sources[0].path='../other'}
  ]){const v=exam();edit(v);assert.throws(()=>verifyExam(v,()=>source))}
})

test('两轮独立乱序，版本、源文件、维度不随题面发送，分歧只采纳有争议的格',async()=>{
  const keys:string[]=[]
  const ballots=await grade(exam(),[{n:1,body:'匿名说明'}],async j=>{
    keys.push(j.key)
    for(const text of ['origin/product','来源分区','D01-','维度'])assert.ok(!j.prompt.includes(text))
    const n=j.key[0]
    return j.items.map((_,i)=>(i+1)+' '+(n==='3'?'!1 1 -':'1 '+(n==='1'?'1':'-')+' -')).join('\n')
  })
  assert.deepEqual(keys.sort(),['1-1','2-1','3-1'])
  assert.deepEqual(ballots['D01-1'].map(v=>[v.status,v.votes.length]),[['H',2],['H',3],['M',2]])
  await assert.rejects(grade(exam(),[{n:1,body:'a'},{n:1,body:'b'}],async()=>''),/invalid material/)
})

test('深度包括完全未提及的问题，空集没有稳定性，未决断言保留在核实率分母',()=>{
  const a=run('A','a',[0,1]),b=run('B','a',[0,2]),c=run('C','a',[])
  const result=metrics(exam().questions,[a,b,c])
  assert.equal(result.coverage,4/9)
  assert.equal(result.basic,2/3)
  assert.equal(result.depth,2/6)
  assert.equal(result.complete,0)
  assert.equal(result.stability,1/9)
  assert.equal(result.stableCoverage,0)
  assert.equal(result.accuracy,1/3)
  assert.equal(result.checkedAccuracy,1/2)
  assert.equal(result.disputedClaims,3)
  assert.equal(metrics(exam().questions,[c,c],3).stability,null)
  assert.equal(metrics(exam().questions,[a,b,c],3).accuracy,null)
  assert.equal(decision(['U','X','S']),'U')
  assert.throws(()=>decision(['U','S']))
  assert.throws(()=>decision(['X','X','S']))
})

test('只接受至少三对完整投票，不能丢失困难样本、替换试卷、重复配对或改判',()=>{
  const x=summarize(exam(),study())
  assert.equal(x.byAxis.length,9)
  assert.equal(x.byAxis[0].before.intersection,16)
  assert.equal(x.byAxis[0].after.whole,24)
  assert.deepEqual(x.tokens.before,[123,123,123])
  for(const edit of [
    (s:Study)=>{s.examHash=''},
    (s:Study)=>{s.runs.splice(-2)},
    (s:Study)=>{s.runs[0].pair='B'},
    (s:Study)=>{delete s.runs[0].scores['D01-1']},
    (s:Study)=>{s.runs[0].scores['D01-1'][0].status='M'},
    (s:Study)=>{s.runs[0].scores['D01-1'][0].votes[0].cited=[]},
    (s:Study)=>{s.runs[0].audit[1].votes=['X','X']},
    (s:Study)=>{s.runs[0].audit=[]}
  ]){const s=study();edit(s);assert.throws(()=>summarize(exam(),s))}
})

test('封存包复核每份匿名材料、同组计划、原稿编号、源码行和被抽中的断言',()=>{
  const e=exam(),s=study(),p:Proofs={inputs:{},articles:{}}
  const digest=(x:unknown)=>hash(JSON.stringify(x))
  for(const r of s.runs){
    const id=r.arm+r.pair,cards=[{n:1,body:'claim '+id}]
    r.digest=digest(cards)
    p.inputs[id]={arm:r.arm,pair:r.pair,id,commit:e.commit,digest:r.digest,planHash:hash(r.pair)}
    p.articles[id]={cards,samples:r.audit.map(a=>({id:a.id,axis:a.axis,n:1,text:'claim',
      votes:a.votes.map(status=>({status,refs:status==='U'?[]:[{path:'source.ts',n:1}]}))}))}
  }
  const lock={examHash:digest(e),protocolHash:digest({}),materials:digest(p.inputs)}
  const verify=(z:Proofs)=>verifyProofs(e,s,lock,{},z,()=>source)
  verify(p)
  for(const edit of [
    (z:Proofs)=>{z.inputs.aA.planHash=hash('other')},
    (z:Proofs)=>{z.articles.aA.cards[0].body='other'},
    (z:Proofs)=>{z.articles.aA.samples[0].text='fabricated'},
    (z:Proofs)=>{z.articles.aA.samples[0].votes[0].refs[0].n=100},
    (z:Proofs)=>{z.articles.aA.samples[0].votes[0].refs=[]}
  ]){const v=structuredClone(p);edit(v);assert.throws(()=>verify(v))}
  s.runs[0].scores['D01-1'][0].votes[0].cited=[99]
  assert.throws(()=>verify(p),/citation/)
})

test('同题同事实判读交付，后段新增不能抵消前段丢失，MCP 只接受本题返回行',async()=>{
  const {deliverySummary}=await import('../lib/source-delivery.ts')
  const e=exam(),focus=e.questions.map(q=>q.id)
  const digest=(value:unknown)=>hash(JSON.stringify(value))
  const study:Study={baseline:'old',current:'new',examHash:verifyExam(e),
    runs:['A','B','C'].flatMap(k=>[run(k,'old',[0,1]),run(k,'new',[])])}
  const queries=e.questions.map(({id,q})=>({id,q,terms:['问题']}))
  const cards=[{n:1,body:'共同的依据'}]
  const stage=<T>(cards:T,hit:number[])=>({cards,digest:digest(cards),scores:run('dummy','test',hit).scores})
  const d={examHash:study.examHash,queries,focus,runs:study.runs.map(({arm,pair,digest})=>({
    arm,pair,draft:digest,build:'fixed',stored:stage(cards,[1,2]),
    mcp:stage(Object.fromEntries(focus.map(id=>[id,cards])),[1])
  }))}
  const protocol={focus,queries:digest(queries)}
  const result=deliverySummary(e,study,d,protocol)[0]
  assert.equal(result.before.toStorage.facts.retention,.5)
  assert.equal(result.before.toStorage.facts.added,24)
  assert.equal(result.after.toStorage.facts.retention,null)
  assert.equal(result.before.endToEnd.facts.kept,24)
  assert.throws(()=>deliverySummary(e,study,d,{...protocol,focus:focus.slice(1)}),/drift/)
  const mcp=d.runs[0].mcp
  mcp.cards[focus[0]]=[{n:2,body:'另一行'}]
  mcp.digest=digest(mcp.cards)
  assert.throws(()=>deliverySummary(e,study,d,protocol),/outside question/)
})
