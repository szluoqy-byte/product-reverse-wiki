import type * as Wiki from '../shared/knowledge.ts';
// The host reads code. This module only binds its claims to the selected Git
// objects, compiles handoffs and checks business data dependencies on every path.
import {isCurrent,inputShape} from './schema.ts';
import {assertFacts} from './boundary.ts';
import {unique} from './source.ts';
import {applyCandidates,checkSource} from './host.ts';
import {mapFactRefs} from './facts.ts';

function expect(ok:unknown,why:string) {
  if(!ok) throw Error(why);
}

export function applySemantic(project:Wiki.Project,bundle:Wiki.Builder,input:Wiki.Payload) {
  const modern=isCurrent(bundle.k),shape=inputShape(modern?'semantic.v2':'semantic.v1');
  if(!shape!(input)) {
    const err=shape!.errors![0];
    throw Error('业务归纳格式错误 '+err.instancePath+' '+err.message+' '+JSON.stringify(err.params));
  }
  if(modern)assertFacts(input);
  expect(input.snapshot_id===project.snapshot.snapshot_id,'业务归纳与构建快照不一致');
  const sources=new Map(), cache=new Map();
  for(const [key,ref] of Object.entries<Wiki.Payload>(input.sources)) {
    const repo=Object.hasOwn(project.sources,ref.repo) && project.sources[ref.repo];
    const source={...ref,blob:(repo as Wiki.SourceFiles|undefined)?.blobs?.get(ref.path)};
    try { checkSource(project,source,cache); }
    catch(error) { throw Error('证据 '+key+' · '+(error instanceof Error?error.message:String(error))); }
    sources.set(key,source);
  }
  function resolve(keys:string[]) {
    return keys.map(key=>{
      expect(sources.has(key),'未定义证据 '+key);
      return sources.get(key);
    });
  }
  const records=input.records.map(({refs,...row}:Wiki.Payload)=>{
    const nested:Wiki.Payload[]=[];
    const {fields}=mapFactRefs(row,keys=>resolve(keys).map(source=>{
      nested.push(source);
      return bundle.cite(source.repo,source);
    }));
    return {...row,fields,sources:unique([...resolve(refs),...nested])};
  });
  const proofs=[];
  // Apply validation for ordinary host records and flows in a single batch.
  for(const flow of input.flows) {
    const {id,goal,start,end,gaps,check}=flow;
    const used=new Set();
    const cite=(keys:string[])=>unique(resolve(keys).map(source=>{
      used.add(source);
      return bundle.cite(source.repo,source);
    }));
    const proof:Wiki.Payload={id,steps:[]};
    const steps=flow.steps.map(({step_id,behavior_id,needs,provides,next}:Wiki.Payload)=>{
      const row=records.find((r:Wiki.Payload)=>r.id===behavior_id && r.dimension==='behaviors');
      if(row) row.sources.forEach((s:string)=>used.add(s));
      proof.steps.push({step_id,needs,edges:next.map((n:Wiki.Payload)=>cite(n.refs))});
      return {step_id,behavior_id,carry:provides,next:next.map(({when,to_step,exception}:Wiki.Payload)=>
        ({when,to_step,...(exception&&{exception})}))};
    });
    if(check) proof.check={...check,refs:Object.fromEntries(
      Object.entries<string[]>(check.refs).map(([kind,keys])=>[kind,cite(keys)]))};
    const fields:Wiki.Payload={goal,start,end,steps};
    if(flow.readback)fields.readback=mapFactRefs({dimension:'journeys',fields:flow},cite).fields.readback;
    proofs.push(proof);
    records.push({dimension:'journeys',id,fields,sources:[...used],gaps});
  }
  const count=applyCandidates(project,bundle,{snapshot_id:input.snapshot_id,records},cache);
  return {count,semantic:{format:input.format,flows:proofs}};
}

// For each step, compute the set of steps that every path from the entry
// must pass. Intersecting predecessors also handles loops and reconvergence.
// The existing journey validator has already rejected unreachable / trapped steps.
function dominators(steps:Wiki.Step[]) {
  const ids=steps.map(s=>s.step_id);
  const prev=new Map<string,string[]>(ids.map(id=>[id,[]]));
  for(const s of steps) for(const edge of s.next) prev.get(edge.to_step)!.push(s.step_id);
  const dom=new Map(ids.map((id,i)=>[id,new Set(i?ids:[id])]));
  let changed=true;
  while(changed) {
    changed=false;
    for(const id of ids.slice(1)) {
      const set=dom.get(id)!;
      for(const prior of set) if(prior!==id && prev.get(id)!.some(p=>!dom.get(p)!.has(prior))) {
        set.delete(prior);
        changed=true;
      }
    }
  }
  return (first:string,last:string)=>first!==last && dom.get(last)!.has(first);
}

// Dominance is necessary but insufficient when "save" itself can fail. A
// failed attempt does not produce its success-only outputs. Follow that edge
// up to (but not through) a new attempt, including joins and nested loops.
function checkExceptions(k:Wiki.Knowledge,named:Wiki.Payload,proof:Wiki.Payload,assert:(ok:unknown,message:string)=>void,readback:Wiki.Payload) {
  const normal=new Set([proof.steps[0].step_id]);
  for(const id of normal) for(const edge of named.get(id).next)
    if(!edge.exception) normal.add(edge.to_step);
  if(readback) assert(normal.has(readback.observe),'没有避开异常边的正常回查路径');
  for(const [i,s] of [...named.values()].entries()) for(const [j,edge] of s.next.entries()) {
    if(!edge.exception) continue;
    const {observation,resolution}=edge.exception;
    const behavior=k.behaviors.find(b=>b.id===s.behavior_id)!;
    const o=behavior.observations[observation];
    assert(o?.outcome&&o.outcome!=='success',s.step_id+' 异常边须对应本步骤明确的非成功观察项');
    const sources=new Set([...behavior.evidence_ids,...k.interactions
      .filter(x=>x.behavior_id===behavior.id).flatMap(x=>x.evidence_ids)]);
    assert(proof.steps[i].edges[j].some((key:string)=>sources.has(key)),s.step_id+' 异常去向缺少本行为或交互的直接依据');
    const seen=new Set([edge.to_step]);
    if(resolution==='stop') assert(!named.get(edge.to_step).next.length,s.step_id+' 终止分支未指向出口');
    for(const id of seen) {
      if(id===s.step_id) continue;
      const other=named.get(id);
      assert(!other.needs.some((value:Wiki.Payload)=>s.carry.includes(value)),id+' 使用了失败操作 '+s.step_id+' 的成功产物');
      if(readback && [readback.write,readback.read].includes(s.step_id))
        assert(id!==readback.observe,'提交或重读失败后仍可直接到达成功核对或展示');
      for(const next of other.next) seen.add(next.to_step);
    }
    if(resolution==='retry') assert(seen.has(s.step_id),s.step_id+' 重试路径无法回到原操作');
  }
}

function checkFlow(k:Wiki.Knowledge,journey:Wiki.Journey,proof:Wiki.Payload,positions:Wiki.Payload) {
  const {steps,id}=journey;
  const assert=(ok:unknown,msg:string)=>expect(ok,id+' · '+msg);
  assert(proof.steps?.length===steps.length,'步骤交接数量不一致');
  const prior=dominators(steps);
  const named=new Map(), produced=new Map();
  const cited=(keys:string[])=>{
    assert(Array.isArray(keys) && keys.length>0 && keys.every(key=>journey.evidence_ids.includes(key)),
      '步骤交接证据缺失或不属于本旅程');
  };
  for(const [i,step] of steps.entries()) {
    const {step_id,carry,next}=step, detail=proof.steps[i];
    assert(detail.step_id===step_id && detail.edges?.length===next.length,'步骤交接顺序或分支数量不一致');
    assert(Array.isArray(detail.needs) && detail.needs.every((n:string)=>typeof n==='string' && n.trim()),'步骤输入无效');
    detail.edges.forEach(cited);
    named.set(step_id,{...step,needs:detail.needs});
    for(const value of carry) {
      assert(!produced.has(value),'沿用数据重复定义 '+value);
      produced.set(value,step_id);
    }
  }
  for(const {step_id,needs} of named.values()) for(const value of needs) {
    assert(prior(produced.get(value),step_id),step_id+' 的输入并非在所有到达路径都已取得 · '+value);
  }
  const c=journey.readback??proof.check;
  checkExceptions(k,named,proof,assert,c);

  if(!c) return;
  const w=named.get(c.write), r=named.get(c.read), o=named.get(c.observe);
  assert(w && r && o && prior(c.write,c.read) && (r===o || prior(c.read,c.observe)),
    '存在绕过提交或重新读取的回查路径');
  assert(w.behavior_id!==r.behavior_id,'提交与回查不能复用同一个行为');
  if(!journey.readback)assert(['direct','indirect'].includes(c.method) && c.scope?.length && c.compare?.length &&
    c.link?.trim() && c.ambiguity?.trim(),'回查范围、比对内容、依据或歧义说明缺失');
  const includes=(all:string[],subset:string[])=>subset.every(v=>all.includes(v));
  assert(includes(c.method==='indirect'?w.needs:w.carry,c.scope),
    c.method==='indirect'?'间接回查范围未在提交前取得':'直接回查标识未由提交产生');
  if(journey.readback) {
    // A view consumes what the product reloaded. The user need not remember
    // earlier input, pass it to the view or be able to prove equality.
    assert(includes(r.needs,c.scope),'重新读取未使用已取得的范围');
    const feedback=k.behaviors.find(b=>b.id===o.behavior_id)!.observations[c.observation];
    assert(feedback&&feedback.outcome==='success'&&includes(feedback.refs!,c.refs.observe),
      '展示需绑定对应行为的成功反馈及其独立来源');
  } else {
    assert(includes(r.needs,c.scope) && includes(o.needs,c.scope),'读取或观察未沿用相同的回查范围');
    assert(includes(w.carry,c.compare) && includes(o.needs,c.compare) &&
      !c.compare.some((v:string)=>c.scope.includes(v)),'观察值未对应本次提交，或仅重复了定位标识');
  }
  if(r!==o) assert(r.carry.some((v:string)=>o.needs.includes(v)),'展示步骤未消费重新读取的结果');

  for(const role of ['write','read','observe','link']) {
    const keys=c.refs[role];
    cited(keys);
    if(role==='link') continue;
    const step=named.get(c[role]);
    const row=k.behaviors.find(b=>b.id===step.behavior_id)!;
    const xs=k.interactions.filter(x=>x.behavior_id===step.behavior_id);
    if(role!=='observe'){
      const effects=role==='write'?['create','update','delete','publish']:['read','consume'];
      assert(xs.length>0||journey.readback&&row.effects?.some(x=>effects.includes(x.access)),
        (journey.readback?'回查缺少对应的交互或对象效果 ':'回查缺少对应的交互 ')+role);
    }
    const support=[...row.evidence_ids,...xs.flatMap(x=>x.evidence_ids)];
    assert(includes(support,keys),role+' 的证据不属于该行为或交互');
  }
  // Distinct aliases or textual anchors in the same span are not independent sources.
  const groups=['write','read','observe'].map(role=>new Set(c.refs[role].map((key:string)=>positions.get(key))));
  assert([...groups[0]].some(a=>[...groups[1]].some(b=>a!==b && [...groups[2]].some(d=>d!==a && d!==b))),
    '提交、读取、展示缺少可区分的来源位置');
}

export function checkSemantics(k:Wiki.Knowledge,e:Wiki.Evidence,project?:Wiki.Project) {
  // The unversioned host API has no per-edge proof. It cannot certify a
  // recovery branch or readback by placing metadata on a bare journey.
  if(isCurrent(k)) for(const j of k.journeys) {
    if(j.readback||j.steps.some(s=>s.next.some(n=>n.exception)))
      expect(e.semantic&&j.id.startsWith('host.'),j.id+' · 回查或异常分支缺少交接证据，请使用 semantic.v2');
  }
  if(!e.semantic) return;
  const {format,flows}=e.semantic;
  const targets=k.journeys.filter(j=>j.id.startsWith('host.'));
  if(isCurrent(k)){
    const only=(o:Wiki.Payload,names:string[])=>o&&Object.keys(o).every(name=>names.includes(name));
    expect(only(e.semantic,['format','flows'])&&Array.isArray(flows)&&flows.every(f=>
      only(f,['id','steps'])&&Array.isArray(f.steps)&&f.steps.every((s:Wiki.Payload)=>only(s,['step_id','needs','edges']))),
      '业务交接仅允许步骤、数据依赖与分支证据');
  }
  expect(format===(isCurrent(k)?'semantic.v2':'semantic.v1') && Array.isArray(flows) && flows.length===targets.length &&
    new Set(flows.map(f=>f.id)).size===targets.length,'业务归纳证明与旅程数量不匹配');
  const positions=new Map(e.evidence.map(row=>[row.id,JSON.stringify([row.repo,row.path,...row.lines])]));
  for(const proof of flows) {
    const journey=targets.find(j=>j.id===proof.id);
    expect(journey,'缺少对应旅程 '+proof.id);
    checkFlow(k,journey!,proof,positions);
  }
  if(project) {
    const used=new Set(Object.values(k).filter(Array.isArray).flatMap(rows=>rows
      .filter(row=>row.id?.startsWith('host.')).flatMap(row=>row.evidence_ids)));
    const cache=new Map();
    for(const {id,repo,path,blob,lines:[start,end],anchor} of e.evidence) {
      if(used.has(id)) checkSource(project,{repo,path,blob,start,end,anchor},cache);
    }
  }
}
