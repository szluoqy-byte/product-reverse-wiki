import type * as Wiki from '../shared/knowledge.ts';
// Compare outputs without reading a reference, score, or list of missed facts.
// Knowledge includes every submitted claim and all raw hand-off proofs, but
// excludes generator metadata, local work paths and the generated build name.
import {digest,dimensions} from './source.ts';

export function profile({knowledge:k,evidence:e}:Pick<Wiki.Bundle,"knowledge"|"evidence">) {
  const r=e.product!.report, d=r.dimensions;
  return {build_id:k.build_id,counts:Object.fromEntries(dimensions.map(key=>[key,k[key].length])),
    tasks:r.tasks.length,domains:r.domains.length,features:r.features,excluded:r.excluded.length,
    cross_task_links:d.relations.cross_task.length,cross_task_journeys:d.journeys.cross_task.length,
    readbacks:d.journeys.with_readback.length,exception_edges:r.inspection.branches.length,
    ...r.inspection.stats,questions:r.inspection.totals};
}

export function knowledgeDigest({knowledge:k,evidence:e}:Pick<Wiki.Bundle,"knowledge"|"evidence">) {
  return digest([dimensions.map(d=>k[d]),e.evidence,e.semantic]);
}

export function fingerprint(data:Pick<Wiki.Bundle,"knowledge"|"evidence">) {
  const {knowledge:k,evidence:e}=data;
  const {part_digests,report}=e.product!;
  if(!report.inspection||!part_digests) throw Error('只有带查漏记录的全产品构建可以封存');
  return {snapshot_id:k.snapshot_id,plan_digest:report.plan_digest,part_digests,
    knowledge_digest:knowledgeDigest(data),inspection_digest:digest(report.inspection)};
}

export function comparison(stages:Pick<Wiki.Bundle,"knowledge"|"evidence">[],edits:Wiki.Payload[]) {
  if(stages.length<2||stages.length!==edits.length+1) throw Error('首轮与复查轮次不一致');
  const builds=stages.map(fingerprint);
  if(!builds.every(x=>x.snapshot_id===builds[0].snapshot_id && x.plan_digest===builds[0].plan_digest))
    throw Error('同组比较必须使用同一快照与计划');
  return {builds,revisions:edits.map(entries=>Object.fromEntries(
    Object.keys(entries).sort().map(id=>[id,digest(entries[id])])))};
}

// This seal is an integrity check, not a trusted timestamp or access control.
export function verifyFreeze(freeze:Wiki.Payload,trial:Wiki.Payload) {
  if(freeze?.format!=='blind.v1'||!/^[a-f0-9]{64}$/.test(freeze.reference?.sha256)
    ||digest(freeze.trial)!==digest(trial))throw Error('封存记录与当前试验不符，禁止沿用原评估');
}
