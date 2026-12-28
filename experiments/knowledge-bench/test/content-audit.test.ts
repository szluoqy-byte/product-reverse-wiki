import test from 'node:test'
import assert from 'node:assert/strict'
import type {Knowledge,ProductStatement,Citation} from '../../../shared/knowledge.ts'
import {compareContent,returnedPassages} from '../lib/content-audit.ts'
import {auditReader} from '../lib/reader-audit.ts'
import type {measureMcp} from '../lib/delivery.ts'

type Result=Awaited<ReturnType<typeof measureMcp>>
const meta={basis:'inferred',gaps:[],evidence_ids:['e']}
const k={build_id:'b',snapshot_id:'s',objects:[],contexts:[],rules:[],interactions:[],journeys:[],relations:[],
  capabilities:[{id:'feature',name:'修改登记',...meta}],
  behaviors:[{id:'op',capability_id:'feature',action:'登记',after:'提交后询问是否继续',...meta,
    observations:[{where:'面板',when:'继续',what:'进入确认页'},{where:'取消',when:'取消',what:'回到列表'}]},
    {id:'back',action:'回查登记',after:'显示登记详情',...meta}]} as unknown as Knowledge
const notes:ProductStatement[]=[
  {id:'1',type:'A',body:'登记 提交后询问是否继续',record_ids:['feature','context','op'],evidence_ids:['s1']},
  {id:'2',type:'A',body:'回查登记 显示登记详情',record_ids:['feature2','context2','back'],evidence_ids:['s2']}
]
const sources=['s1','s2'].map(id=>({id,repo:'r',path:'ui/views/page.rb',anchor:'view'})) as Citation[]
const h={id:'Q8D01',status:'H',cited:[1,2]},votes=[{...h,votes:[h]}]
const packet=(summary:string):Result=>({
  build:'b',snapshot:'s',catalog:[],volume:[{characters:500,bytes:605}],
  answers:[{id:h.id,calls:[
    {tool:'wiki_search',args:{terms:['登记'],limit:6},status:'ok',truncated:false,results:[
      {id:'feature',type:'capabilities',summary,refs:{behavior_id:'op'},nearby:[{id:'back',body:'显示登记详情',by:'same_file'}]}]},
    {tool:'wiki_search',args:{terms:['登记'],kind:'detail',limit:6},status:'ok',truncated:false,results:[]},
    {tool:'wiki_read',args:{id:'feature',section:'actions'},status:'ok',truncated:false,results:[{id:'op',action:'登记'}]}
  ]}]
})

test('An ID or two disjoint strings do not replace an intact result in a question',()=>{
  const old=packet('提交后询问'),fresh=packet('提交后询问是否继续')
  old.answers[0].calls[0].results[0].other='是否继续'
  const x=compareContent(k,notes,votes,old,fresh)
  assert.equal(x.previous[h.id],'M')
  assert.equal(x.current[h.id],'H')
  assert.equal(x.delta.axes[7].depth.gain,1)
  assert.equal(auditReader(k,notes,votes,fresh,sources).linked[h.id],'H')
  old.answers[0].calls[0].results[0].matches=[{term:'提交后询问是否继续'}]
  assert.equal(returnedPassages(k,notes,votes,old)[h.id],'M')
  assert.throws(()=>returnedPassages(k,notes,votes,{...fresh,build:'x'}),/Wrong build/)
})

test('Content-only diagnosis rejects request, rank and non-search changes',()=>{
  const original=packet('提取结果')
  for(const change of ['request','rank','record']){
    const copy=structuredClone(original),c=copy.answers[0].calls
    if(change==='request')c[1].args.limit=10
    if(change==='rank')c[0].results[0].id='different'
    if(change==='record')c[2].results[0].action='修改操作'
    assert.throws(()=>compareContent(k,notes,votes,original,copy),/Different requests|Non-search/)
  }
})

test('Audit cannot pair a branch condition with a different outcome or a different source',()=>{
  const run=(x:Result)=>auditReader(k,notes,votes,x,sources)
  const p=packet('提交后询问是否继续\n继续 → 进入确认页\n取消 → 回到列表')
  assert.equal(run(p).stats.nearby,1)
  assert.throws(()=>run(packet('提交后询问是否继续\n继续 → 回到列表')),/Summary/)
  const clue=p.answers[0].calls[0].results[0].nearby[0]
  clue.by='file_reference'
  assert.throws(()=>run(p),/neighbor/)
  clue.by='shared_terms'
  assert.throws(()=>run(p),/neighbor/)
  clue.by='same_file'
  assert.throws(()=>auditReader(k,notes,votes,p,[sources[0],{...sources[1],repo:'other'}]),/neighbor/)
})
