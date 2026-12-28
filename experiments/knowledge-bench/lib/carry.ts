import type * as B from './types.ts';
import {join} from 'node:path';
import {check,exists,id,save,sha,sums,text} from './core.ts';
import {openRun,aggregate} from './runner.ts';

// One pre-scoring delivery calibration. All original external responses
// and the exact shared draft must be retained. Neither review can be reused.
export function registerCarry(src:B.Run,controls:B.Method[]){
  const spec=src.p.paired,outputs=src.read('outputs-seal.json');
  check(spec&&!spec.carry&&!exists(join(src.dir,'assessment-protocol.json'))&&
    !exists(join(src.dir,'calls','coverage'))&&!exists(join(src.dir,'assessment')),'Calibration requires an ungraded first delivery');
  const first=src.read('artifacts/structure/lock.json');
  check(outputs.hashes.structure===sha(first)&&first.status==='partial_build'&&first.quarantined>first.acceptedLines,
    'Require a severe delivery failure before scoring');
  const paths=[...controls.map(m=>m.key),'draft'].flatMap(key=>{
    const folder='author-'+id(key);
    return Object.keys(sums(join(src.dir,'calls',folder))).map(f=>folder+'/'+f);
  });
  const copied=sums(join(src.dir,'calls'),paths);
  for(const method of controls){
    const lock=src.read('artifacts/'+method.key+'/lock.json');
    check(outputs.hashes[method.key]===sha(lock)&&sha(sums(join(src.dir,'calls','author-'+method.key)))===sha(lock.requests),
      'Unverified original '+method.key);
  }
  const draft=src.read('artifacts/draft/lock.json');
  check(outputs.hashes.draft===sha(draft)&&Object.entries(draft.requests).every(([key,value])=>copied[key]===value),
    'Original draft changed');
  const other=Object.keys(sums(join(src.dir,'calls'))).filter(f=>f.startsWith('author-')&&
    f.endsWith('.meter.json')&&!Object.hasOwn(copied,f));
  check(sha(other.sort())===sha(['author-ordinary/review.meter.json','author-product/review.meter.json']),
    'Cannot discard control or writing calls');
  return {source:src.run,registration:sha(src.seal),outputs:sha(outputs),since:src.read('extraction-protocol.json').at,
    through:outputs.at,copied,other,isolated:aggregate(other.map(key=>src.read('calls/'+key))),
    reason:'三批合并后多数原稿无法进入严格索引。尚未启动判读。冻结旧结果和计量。仅修改通用事实绑定、歧义隔离和诊断，不换模型、产品、计划、对照、题目或短行首稿，两种复查全部重做。'};
}
export type Carry=ReturnType<typeof registerCarry>;
export function loadCarry(ctx:B.Run,copy=false){
  const carry=ctx.p.paired?.carry;
  if(!carry)return;
  const src=openRun(carry.source);
  check(carry.through<=ctx.seal.at&&sha(src.seal)===carry.registration&&sha(src.read('outputs-seal.json'))===carry.outputs&&
    sha(sums(join(src.dir,'calls'),Object.keys(carry.copied)))===sha(carry.copied)&&
    src.seal.source===ctx.seal.source&&sha(ctx.seal.argv)===sha(src.seal.argv)&&ctx.seal.cli===src.seal.cli&&
    src.p.paired?.gold===ctx.p.paired?.gold,'Prior calibration changed');
  if(copy)for(const f of Object.keys(carry.copied))
    save(join(ctx.dir,'calls',f),text(join(src.dir,'calls',f)));
  check(sha(sums(join(ctx.dir,'calls'),Object.keys(carry.copied)))===sha(carry.copied),'Shared calls changed');
}
export function carried(ctx:B.Run,m:B.Payload){
  const carry=ctx.p.paired?.carry;
  if(!carry)return false;
  const name=m.phase+'/'+m.job;
  return carry.copied[name+'.txt']===m.response&&carry.copied[name+'.meter.json']===sha(JSON.stringify(m,null,2)+'\n')&&
    m.at>=carry.since&&m.done<=carry.through;
}
