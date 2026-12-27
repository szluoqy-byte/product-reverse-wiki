import type * as B from '../lib/types.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {supportedRows,pairTable} from '../lib/results.ts';
import {sheets} from '../lib/publish.ts';

test('evidence is paired on the full set and cannot change strict hits',()=>{
  const hits=[{id:'Q1B01',status:'H'},{id:'Q2D01',status:'P'},{id:'Q2D02',status:'H'}];
  const proof=[{q:'Q2D02',status:'S'},{q:'Q1B01',status:'P'}];
  assert.deepEqual(supportedRows(hits,proof).map(x=>x.status),['M','M','H']);
  assert.equal(hits[0].status,'H');
  assert.throws(()=>supportedRows(hits,[proof[0]]));
  assert.throws(()=>supportedRows(hits,[proof[0],proof[0]]));
  assert.throws(()=>supportedRows(hits,[proof[0],{q:'Q2D01',status:'S'}]));
  assert.throws(()=>supportedRows(hits,[proof[0],{q:'Q1B01',status:'H'}]));
});

test('any added workflow gets all unordered comparisons, axes and eight dimensions',()=>{
  const entries=Array.from('abcde',code=>({arm:{key:code,name:code,byDim:[]},code}));
  const roster=entries.map(row=>row.arm);
  const hits:B.Grades={},proof:B.Grades={};
  const dimensions=Array.from({length:8},(_,i)=>['dim-'+i]);
  for(const [at,{code}] of entries.entries()){
    hits[code]=dimensions.flatMap((_,i)=>['B','D'].map(axis=>({id:'Q'+(i+1)+axis+'01',status:i<at?'P':'H'})));
    proof[code]=hits[code].filter(row=>row.status==='H').map(row=>({q:row.id,status:row.id[2]==='B'?'S':'N'}));
  }
  const compare=pairTable(entries,{hits,proof});
  assert.equal(compare.length,20);
  for(const x of compare){
    const inverse=compare.find(v=>v.left===x.right&&v.right===x.left);
    assert(inverse);
    for(const field of ['overall','breadth','depth'] as const){
      assert.equal(x[field].leftOnly,inverse[field].rightOnly);
      assert.equal(x.direct[field].leftOnly,inverse.direct[field].rightOnly);
      assert.equal(x[field].n,x.direct[field].n);
    }
  }
  assert.equal(compare[0].direct.overall.delta,1/16);
  assert.equal(compare[0].direct.depth.neither,8);
  const data={summary:{compare,arms:roster,methodology:{dimensions},costs:{ledger:[]}},reference:[],detail:roster.map(a=>({key:a.key,accuracy:[],hits:[],proof:[],focus:[],cards:[],rows:[]}))};
  const lines=sheets(data)['pairings.csv'].trim().split('\r\n');
  assert.equal(lines.length,1+10*2*11);
  assert.equal(lines.filter(x=>x.includes('"H 且 S"')).length,110);
});

test('support sensitivity holds the set of questions fixed even when arms differ in recall',async ()=>{
  const {commonProof}=await import('../lib/results.ts');
  function arm(key:string,ids:string[],counts:number[]){
    return {key,hits:ids.map(id=>({id,status:'H'})),proof:ids.map((q,i)=>({q,status:i?'P':'S',lines:counts[i]}))};
  }
  const a=arm('a',['x','y','z'],[0,10,110]),b=arm('b',['z','y'],[3,11]);
  const paired=commonProof([a,b]);
  assert.deepEqual(paired.ids,['y','z']);
  assert.equal(paired.rows[0].shared.support.S,0);
  assert.equal(paired.rows[0].shared.median,60);
  assert.equal(paired.rows[0].allHits.over100,1);
  assert.equal(paired.rows[1].shared.support.S,1);
  assert.equal(commonProof([b,arm('c',['x'],[10])]).rows[0].shared.median,null);
});


test('pivot diagnostic handles supplementary Unicode and overlapping spans without changing eligibility',async()=>{
  const {containsPivot}=await import('../lib/results.ts');
  assert.equal(containsPivot('😀aab',{offset:2,quote:'b'}),false);
  assert.equal(containsPivot('😀aab',{offset:1,quote:'a'}),true);
  assert.equal(containsPivot('aaaa',{offset:3,quote:'aa'}),true);
  assert.equal(containsPivot('甲乙',{offset:2,quote:'乙'}),false);
});
