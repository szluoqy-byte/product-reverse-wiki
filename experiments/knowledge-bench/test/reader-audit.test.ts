import test from 'node:test'
import assert from 'node:assert/strict'
import {auditReader,threshold} from '../lib/reader-audit.ts'
import type {Knowledge,ProductStatement} from '../../../shared/knowledge.ts'
import type {measureMcp} from '../lib/delivery.ts'

test('85% uses only jointly complete answers and must not round up a miss',()=>{
  const cohort=(n:number)=>Object.fromEntries(Array.from({length:160},(_,i)=>[String(i),i<n?'H':'P']))
  assert.deepEqual(threshold(cohort(121),cohort(102)),{stored:121,kept:102,required:103,shortfall:1,met:false,percent:85})
  assert.equal(threshold(cohort(121),cohort(103)).met,true)
  assert.equal(threshold(cohort(0),cohort(160)).met,null)
  assert.throws(()=>threshold({a:'H'},{b:'H'}))
})

test('Only actual targets and verifiable spellings count, reject altered or wrong-direction hints',()=>{
  const meta={basis:'inferred',evidence_ids:['s'],gaps:[]}
  const k={build_id:'b',snapshot_id:'s',objects:[],contexts:[],rules:[],interactions:[],journeys:[],
    capabilities:[{id:'f',name:'提交',...meta}],
    behaviors:[{id:'op',capability_id:'f',action:'提交',after:'生成编号',...meta},{id:'get',action:'查询',after:'显示结果',...meta}],
    relations:[{id:'link',from_id:'op',to_id:'get',kind:'affects',reason:'按编号查询',...meta}]} as unknown as Knowledge
  const statements:ProductStatement[]=[
    {id:'1',type:'A',body:'提交后生成编号',record_ids:['f','ctx','op'],evidence_ids:['s1']},
    {id:'2',type:'A',body:'查询显示结果',record_ids:['f2','ctx2','get'],evidence_ids:['s2']}
  ]
  const clue={id:'get',by:'relationship',via:'link',body:'显示结果'}
  const feature={id:'f',type:'capabilities',refs:{behavior_id:'op'},summary:'生成编号',nearby:[clue]}
  const edge={id:'link',type:'relations',refs:{from_id:'op',to_id:'get'}}
  const result:Awaited<ReturnType<typeof measureMcp>>={build:'b',snapshot:'s',catalog:[],volume:[{characters:500,bytes:600}],
    answers:[{id:'q',calls:[{tool:'wiki_search',args:{limit:6},status:'ok',truncated:false,results:[feature]},
      {tool:'wiki_search',args:{limit:6,kind:'detail'},status:'ok',truncated:false,results:[edge]}]}]}
  const h={id:'q',status:'H',cited:[1,2]}
  const run=()=>auditReader(k,statements,[{...h,votes:[h]}],result)
  assert.equal(run().stats.top,0)
  assert.equal(run().stats.linked,1)
  assert.equal(run().stats.excerpts,1)
  edge.refs.to_id='op'
  assert.throws(run,/endpoint/)
  edge.refs.to_id='get'
  clue.body='已通过审核'
  assert.throws(run,/excerpt/)
  clue.body='显示结果'
  clue.by='step'
  assert.throws(run,/neighbor/)
})
