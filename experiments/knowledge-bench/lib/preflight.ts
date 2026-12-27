import type * as B from './types.ts';
import {resolve,join} from 'node:path';
import {check,guide,root,snapshot,json,sha,id,save,sums} from './core.ts';
import {feeText} from './runner.ts';
import {adapters} from './adapters.ts';

export function validateMethods(arms:B.Method[]){
  check(Array.isArray(arms)&&arms.length>=2,'Register at least two arms');
  check(new Set(arms.map(a=>id(a.key))).size===arms.length,'Duplicate method key');
  for(const arm of arms){
    id('author-'+arm.key);
    check(arm.strategy?.trim()&&arm.name?.trim(),'Missing method name or strategy');
    check(Object.hasOwn(adapters,arm.adapter),'Unsupported adapter '+arm.adapter);
    check(!arm.repository===!arm.commit,'Supply a pinned repository and commit together');
    if(arm.repository)check(/^[\w.-]+\/[\w.-]+$/.test(arm.repository)&&/^[a-f0-9]{40}$/.test(arm.commit??''),'Pin a full public commit');
    for(const f of ['files','plan_files','write_files','review_files'] as const)if(arm[f]){
      check(Array.isArray(arm[f])&&arm[f].every(k=>typeof k==='string'&&k.split('/').every(x=>x&&x!=='.'&&x!=='..')),'Invalid method file');
    }
  }
  return arms;
}
export function preflight(caseId:string,roster='methods.json',settings='protocol.json'){
  const arms=validateMethods(json<B.Method[]>(resolve(root,roster))),p=json<B.Protocol>(resolve(root,settings));
  const src=snapshot(join(root,'cases',id(caseId)+'.json'));
  if(p.calibration?.mode==='compact-01')check(sha(p.calibration.script)===sha(sums(root,['lib/calibration.ts'])),'Compact policy changed');
  const b=p.budget;
  check(p.mode==='same-host-workflow'&&p.provider==='codex-exec-json','Use a separate cohort for different runtimes');
  check(p.dimensions?.length===8&&p.dimensions.every(d=>d.length===3),'The reader rubric must have eight dimensions');
  check(Number.isInteger(p.references.perAxis)&&p.references.perAxis>=1&&p.references.perAxis<=99,'Reference index range 01 to 99');
  check(Number.isInteger(p.assessment.accuracyPerDimension)&&p.assessment.accuracyPerDimension>0,'Accuracy sample must be positive');
  check(b.normalCalls===5&&b.maxCalls===6&&b.targets?.length===5&&b.targets.every(Number.isSafeInteger),'This adapter uses 5+1 turns');
  check(b.outputTokens<=b.totalTokens&&b.targets.reduce((s,n)=>s+n,0)<=b.outputTokens,'Nominal budget exceeds cap');
  const specs=arms.map(arm=>{
    const size=Object.fromEntries(['plan','write','review'].map(stage=>{
      const body=guide(arm,stage);
      return [stage,{chars:body.length,hash:sha(body),estimatedBaseWithSource:feeText(src.packet+body)}];
    }));
    return {key:arm.key,style:arm.adapter,manual:size};
  });
  return {caseId,snapshot:src.project.snapshot.snapshot_id,files:src.manifest.files.length,lines:src.manifest.lines,
    packet:src.manifest.packet_sha256,recordedSourceEstimate:feeText(src.packet),
    model:p.model,effort:p.effort,capPerArm:{gross:b.totalTokens,output:b.outputTokens},
    specs,referenceCount:p.references.perAxis*16,maxSamplePerArm:p.assessment.accuracyPerDimension*8,
    note:'输入估算含预留，基础长度不含各批正文和完整指令。先确认模型能容纳全文与前序产物。此命令不调用模型。'};
}
export function extend(roster:string,descriptor:string,output:string){
  const existing=json<B.Method[]>(resolve(root,roster)),extra=json<B.Method>(resolve(root,descriptor));
  const arms=validateMethods([...existing,extra]);
  save(resolve(root,output),arms);
  return arms.map(a=>a.key);
}
