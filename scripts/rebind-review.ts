import type * as Wiki from '../shared/knowledge.ts';
// Build identifiers include package scripts, engine versions and ICU. Replay
// may change these without changing a single submitted fact. Only the offline
// scorer may transfer judgments, after checking the full trial and exact
// selection. The live CLI still rejects all stale IDs and manifests.
import {digest} from '../src/source.ts';
import {fingerprint} from '../src/trial.ts';
import {intentBatches} from '../src/intent-batches.ts';

export function confirmReplay(final:Pick<Wiki.Bundle,"knowledge"|"evidence">,originalId:string,seal:Wiki.Payload){
  if(!/^B-[0-9a-f]{24}$/u.test(originalId)||
    digest(fingerprint(final))!==digest(seal.trial.builds.at(-1)))throw Error('无法复用不同知识、取证或查漏内容的复核');
  return {knowledge:{...final.knowledge,build_id:originalId},evidence:{...final.evidence,build_id:originalId}};
}
export function rebindPass(recorded:Pick<Wiki.Bundle,"knowledge"|"evidence">,live:Wiki.Payload,review:Wiki.Payload){
  const before=intentBatches(recorded),prior=before.page(),current=live.page();
  before.assess(review);
  const decisions:Wiki.Payload={};
  if(prior.batches.length!==current.batches.length)throw Error('全量评审批次已变化');
  for(const [i,batch] of prior.batches.entries()){
    const key=current.batches[i].id;
    const content=({id,index_digest,build_id,...rest}:Wiki.Payload)=>digest(rest);
    if(content(before.page(batch.id))!==content(live.page(key)))throw Error('全量评审批次正文不一致');
    decisions[key]=review.decisions[batch.id];
  }
  return {...review,index_digest:current.index_digest,decisions};
}
