import assert from 'node:assert/strict'
import {test} from 'node:test'
import {checkLinks} from '../src/production/ownership.ts'
import type {Generation} from '../src/production/document.ts'
import {assignments} from './owner-fixture.ts'

const lines=Array.from({length:24},(_,i)=>'来源'+i+' F1:1')
const revision={round:1,edits:1,lines}
const items=lines.map((_,i)=>({row:{origins:[i+1],cells:['L','@1','@2','影响'+i],refs:['F1:1']},actions:['发送','查阅']}))

test('三类关联核对只补发无效凭据一次，拒绝缩写、跨轮复用和冲突否决',async()=>{
  for(const mode of ['general','journeys','transfers'] as const){
    let original:string[]=[],calls=0
    const generate=Object.assign(async({name,prompt}:Generation)=>{
      const rows=assignments(prompt)
      const keys=rows.map(row=>row.key)
      calls++
      if(!name.includes('-retry-')){
        original=keys
        return [keys[0]+'|Y',keys[1]+'|N',keys[2]+'|U','k4|Y',keys[4]+'|Y',keys[4]+'|Y',
          keys[5]+'|Y|extra',keys[7]+'|N',keys[7]+'|Y',keys[8]+'|U',keys[8]+'|Y'].join('\n')
      }
      assert.deepEqual(rows.map(row=>row.source[0]),['来源3','来源4','来源5','来源6'])
      assert.ok(keys.every(k=>!original.includes(k)))
      return [original[3]+'|Y',keys[1]+'|Y',keys[2]+'|Y',keys[2]+'|Y',keys[3]+'|N'].join('\n')
    },{projection:{repairLinks:true}})
    const accepted=await checkLinks(revision,items.slice(0,9),generate,mode)
    assert.deepEqual(accepted,[items[0],items[4]])
    assert.equal(calls,2)
  }
})

test('整批 24 项凭据缩写只分两组补票，乱序按凭据归还，老版本不补发',async()=>{
  for(const repairLinks of [true,false]){
    const sizes:number[]=[]
    const generate=Object.assign(async({name,prompt}:Generation)=>{
      const rows=assignments(prompt)
      sizes.push(rows.length)
      return rows.reverse().map(({key},i)=>name.includes('-retry-')?key+(i?'|Y':'|U'):key.split('_')[0]+'|Y').join('\n')
    },{projection:{repairLinks}})
    const observed=await checkLinks(revision,items,generate)
    assert.deepEqual(sizes,repairLinks?[24,12,12]:[24])
    assert.deepEqual(observed,repairLinks?items.filter((_,i)=>i!==11&&i!==23):[])
  }
})
