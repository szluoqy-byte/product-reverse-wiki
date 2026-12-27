import type * as Wiki from '../shared/knowledge.ts';
// Demo selection, frozen fingerprints and replay checks. This module never
// opens an evaluation directory or imports a scoring implementation.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {digest} from '../src/source.ts';
import {sampleDelta,sampleFinal} from '../src/sampling.ts';

export const sha256=(data:string|Buffer)=>createHash('sha256').update(data).digest('hex');
export function paths(name='fider'){
  if(!['fider','appointments','linkding','taiga'].includes(name))throw Error('未收录的盲测样本');
  const root=fileURLToPath(new URL('../',import.meta.url)),source=join(root,'examples',name);
  return {root,name,source,config:join(source,'project.json'),out:join(root,'out',name)};
}

export function sampleTrial(stages:Wiki.Bundle[],{limit,population}:Wiki.Payload){
  if(population==='final')return sampleFinal(stages.at(-1)!,limit);
  if(population!=null&&population!=='delta')throw Error('不支持的抽查范围');
  return sampleDelta(stages[0],stages.at(-1)!,limit);
}

// For a split reference, the sealed fingerprint is a digest of the *ordered*
// metadata only. This lets a host freeze outputs without seeing either file.
export function checkProtocol(source:string,seal:Wiki.Payload,selection:Wiki.Payload){
  if(!seal.protocol_sha256&&!seal.reference?.fragments&&selection.format==='sample.v1')return;
  const p=readFileSync(join(source,'protocol.json')),policy=JSON.parse(p.toString());
  const fragments=seal.reference.fragments;
  const whole=policy.format==='trial-policy.v2';
  if(sha256(p)!==seal.protocol_sha256||!whole&&policy.format!=='trial-policy.v1'||
      policy.snapshot_id!==selection.snapshot_id||policy.stages.length!==seal.trial.builds.length||
      (policy.sampling.population??'delta')!==(selection.format==='sample.v3'?'final':'delta')||
      policy.sampling.per_group!==selection.limit||digest(policy.sampling.groups)!==digest(Object.keys(selection.groups)))
    throw Error('试验与事先登记的方案不符');
  if(whole){
    if(policy.plan_digest!==seal.trial.builds[0].plan_digest||digest(policy.reference)!==digest(seal.reference)||
       seal.reference?.algorithm!=='sha256-json'||!/^([a-f0-9]{64})$/.test(seal.reference.sha256)||
       !(Date.parse(seal.reference_at)<Date.parse(seal.first_at))||
       !seal.outputs||seal.outputs.limit!==policy.assurance?.limit||seal.intent_digest!==policy.intent?.digest)
      throw Error('盲测计划、独立参照、抽样或边界对照未按约定封存');
  }else if(!fragments||!Object.keys(fragments).length||digest(fragments)!==seal.reference.sha256||
    Object.entries<Wiki.Payload>(fragments).some(([name,f])=>!/^[a-z][a-z0-9_-]*$/.test(name)||
      ![f.sha256,f.scope_sha256].every(s=>/^[0-9a-f]{64}$/.test(s))||
      !(Date.parse(f.sealed_at)<Date.parse(seal.first_at))))
    throw Error('参照片段封存记录无效');
  const sequence=[policy.created_at,seal.first_at,...seal.trial.revisions.slice(1).map((_:Wiki.Payload,i:number)=>seal['round'+(i+1)+'_at']),seal.completed_at].map(Date.parse);
  if(sequence.some((t,i)=>!Number.isFinite(t)||(i>0&&t<=sequence[i-1])))throw Error('试验时间顺序无效');
}
