import type * as Wiki from '../shared/knowledge.ts';
import {checkSource} from './host.ts';
import {dimensions,digest} from './source.ts';
import {knowledgeDigest} from './trial.ts';

const named=(s:unknown)=>typeof s==='string'&&s.trim().length>0;
const record=(o:unknown)=>!!o&&typeof o==='object'&&!Array.isArray(o);
function assert(ok:unknown,msg:string){ if(!ok) throw Error(msg); }

// A reference is collected without seeing the generated inventory. The two
// digests invalidate judgments on either a modified reference or changed facts.
function prepare(project:Wiki.Project,{knowledge:k,evidence:e}:Pick<Wiki.Bundle,"knowledge"|"evidence">,ref:Wiki.Payload) {
  const {snapshot_id}=k;
  assert(ref?.format==='audit.v1' && ref.snapshot_id===snapshot_id && project.snapshot.snapshot_id===snapshot_id &&
    Array.isArray(ref.items) && ref.items.length,'参照清单或快照无效');
  const ids=new Set(),cache=new Map();
  for(const {id,dimension,label,source} of ref.items) {
    assert(named(id)&&!ids.has(id)&&dimensions.includes(dimension)&&named(label)&&record(source),'参照项重复或格式错误 '+id);
    ids.add(id);
    checkSource(project,{...source,blob:project.sources[source.repo]?.blobs?.get(source.path)},cache);
  }
  const header={format:'review.v1',snapshot_id,reference_digest:digest(ref),
    knowledge_digest:knowledgeDigest({knowledge:k,evidence:e})};
  return {header,ids};
}

// Location overlap is useful for triage but insufficient for a semantic match.
// Give the reviewer leads separately from the initially empty decision map.
export function propose(project:Wiki.Project,data:Pick<Wiki.Bundle,"knowledge"|"evidence">,ref:Wiki.Payload) {
  const {header}=prepare(project,data,ref);
  return {review:{...header,decisions:{} as Record<string,Wiki.Payload>},leads:overlaps(data,ref)};
}

function overlaps(data:Pick<Wiki.Bundle,"knowledge"|"evidence">,ref:Wiki.Payload) {
  const locations=new Map(data.evidence.evidence.map(row=>[row.id,row]));
  const leads=ref.items.map(({id,dimension,label,source:s}:Wiki.Payload)=>{
    const candidates=data.knowledge[dimension as Wiki.Dimension].flatMap((row:Wiki.Payload)=>{
      const refs=row.evidence_ids.filter((key:string)=>{
        const x=locations.get(key)!;
        return x.repo===s.repo && x.path===s.path && x.lines[0]<=s.end && x.lines[1]>=s.start;
      });
      return refs.length?[{id:row.id,refs}]:[];
    });
    return {id,dimension,label,candidates};
  });
  return leads;
}

export function audit(project:Wiki.Project,data:Pick<Wiki.Bundle,"knowledge"|"evidence">,ref:Wiki.Payload,review?:Wiki.Payload) {
  const {header,ids}=prepare(project,data,ref);
  const leads=overlaps(data,ref);
  assert(record(review) && Object.entries(header).every(([key,value])=>review![key]===value),
    '评审版本与快照、参照或知识内容不一致，请重新评审');
  const {decisions}=review!;
  assert(record(decisions) && Object.keys(decisions).every(id=>ids.has(id)),'评审引用无效的参照项');
  const {knowledge:k}=data;
  const rows=new Map(dimensions.flatMap(d=>k[d].map(row=>[row.id,{d,row}])));
  const counts=Object.fromEntries(dimensions.map(d=>[d,{total:0,hit:0,partial:0,missing:0,unreviewed:0}]));
  const items=ref.items.map((item:Wiki.Payload,i:number)=>{
    const {id,dimension}=item;
    const decision=Object.hasOwn(decisions,id)?decisions[id]:{status:'unreviewed',ids:[]};
    assert(record(decision),'评审格式无效 '+id);
    const {status,ids:matches,note}=decision;
    if(Object.hasOwn(decisions,id)) {
      assert(['hit','partial','missing'].includes(status) && Array.isArray(matches) &&
        new Set(matches).size===matches.length && (status==='missing')===(matches.length===0) &&
        (note===undefined?status==='hit':named(note)),'评审结论、关联 ID 或原因无效 '+id);
      for(const key of matches) {
        const found=rows.get(key)!;
        assert(found?.d===dimension && found.row.evidence_ids.length,'评审须关联同维且有证据的知识 '+id+' '+key);
      }
      if(status==='hit'&&!leads[i].candidates.some((x:Wiki.Payload)=>matches.includes(x.id)))
        assert(named(note),'不同证据位置的命中需要说明 '+id);
    }
    counts[dimension].total++;
    (counts[dimension] as Record<string,number>)[status]++;
    return {...item,status,ids:matches,note};
  });
  return {build_id:k.build_id,...header,format:'audit-result.v1',counts,items};
}
