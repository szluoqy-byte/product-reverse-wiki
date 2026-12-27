import type * as Wiki from '../shared/knowledge.ts';
// Claim-level citations. Only these paths are references, even if the product
// has a real business field called "refs". They go through both alias scopes.
import {unique} from './source.ts';

export function mapFactRefs({dimension,fields}:Wiki.Payload,resolve:(keys:string[])=>string[]) {
  const refs:string[]=[];
  const map=(keys:string[])=>{
    if(!Array.isArray(keys)||!keys.length||keys.some(k=>typeof k!=='string'||!k.trim()))
      throw Error('目标、条件、迁移、反馈或影响缺少分项依据');
    const ids=unique(resolve(keys));
    refs.push(...ids);
    return ids;
  };
  const list=dimension==='contexts'?'conditions':dimension==='behaviors'?'changes':dimension==='capabilities'?'goals':null;
  if(list&&Array.isArray(fields[list])){
    fields={...fields,[list]:fields[list].map(x=>({...x,refs:map(x?.refs)}))};
  }
  if(dimension==='contexts'&&Array.isArray(fields.data_dependencies))
    fields={...fields,data_dependencies:fields.data_dependencies.map((x:Wiki.Payload)=>({...x,refs:map(x.refs)}))};
  if(dimension==='journeys'&&fields.readback) {
    const {refs:proof,...rest}=fields.readback;
    fields={...fields,readback:{...rest,refs:Object.fromEntries(
      Object.entries<string[]>(proof).map(([role,keys])=>[role,map(keys)]))}};
  }
  // A receipt, a UI message and a later lookup need not have the same
  // source as the mutation. Never give sibling observations each other's refs.
  if(dimension==='behaviors'&&Array.isArray(fields.observations)){
    fields={...fields,observations:fields.observations.map((o:Wiki.Observation)=>{
      if(!o||!Object.hasOwn(o,'refs'))return o;
      const {refs,...text}=o,keys=map(refs!);
      return keys.length?{...text,refs:keys}:text;
    })};
  }
  if(dimension==='relations'&&fields.impact) {
    const proof=fields.impact.refs;
    if(!proof||typeof proof!=='object'||Array.isArray(proof)) throw Error('影响缺少两端与交接依据');
    fields={...fields,impact:{...fields.impact,refs:Object.fromEntries(
      Object.entries<string[]>(proof).map(([role,keys])=>[role,map(keys)]))}};
  }
  return {fields,refs:unique(refs)};
}

// Derived only from the recorded branch and the originating observation.
// The same result is available with or without a whole-product inspection.
export function exceptionBranches(journey:Wiki.Journey,index:{get(id:string):Wiki.IndexedFact|undefined}) {
  const rows=[];
  for(const step of journey.steps) for(const edge of step.next) if(edge.exception) {
    const {observation,resolution}=edge.exception;
    const {outcome}=index.get(step.behavior_id)!.observations![observation];
    rows.push({journey_id:journey.id,from:step.step_id,to:edge.to_step,
      behavior_id:step.behavior_id,outcome,observation,resolution});
  }
  return rows;
}

export const writers=new Set(['create','update','delete','publish']);
export const mutations=new Set(['create','update','delete']);
export const effectKey=({behavior_id,object_id,access}:Wiki.Endpoint)=>JSON.stringify([behavior_id,object_id,access]);
export const endpoint=({b,x}:{b:Wiki.Behavior;x:Wiki.Effect})=>({behavior_id:b.id,object_id:x.object_id,access:x.access});
export const conditionFor=(c:Wiki.Context,id:string)=>(c.conditions??[]).filter(x=>x.behavior_id===id);

// Each claim keeps just its own citations. Resolve observation positions to
// meaning so an inserted sibling or a moved citation does not change the claim.
export function factClaims({knowledge:k}:{knowledge:Wiki.Knowledge}){
  const groups:Record<string,Wiki.Payload[]>={conditions:[],lifecycle:[],causes:[]};
  for(const {id,conditions} of k.contexts)for(const {refs,...gate} of conditions??[])
    groups.conditions.push({id,...gate,evidence_ids:refs});
  for(const {id,changes,observations} of k.behaviors)for(const {refs,observation,...change} of changes??[]){
    const {refs:feedback,...text}=observations[observation];
    groups.lifecycle.push({id,...change,observation:text,
      ...(feedback?{roles:{state:refs,feedback},evidence_ids:unique([...refs,...feedback])}:{evidence_ids:refs})});
  }
  for(const {id,from_id,to_id,impact} of k.relations)if(impact){
    const {refs,...claim}=impact;
    groups.causes.push({id,from_id,to_id,...claim,roles:refs,evidence_ids:unique(Object.values(refs).flat())});
  }
  return groups;
}

// Validate the joins, not the truth of a natural-language explanation. A
// condition about one action does not automatically govern its siblings.
export function checkFacts(k:Wiki.Knowledge,e:Wiki.Evidence,requireId:<D extends Wiki.Dimension>(id:string,dimension:D,owner:string)=>D extends Wiki.Dimension ? Wiki.Rows[D] : Wiki.Fact,{root}:Wiki.Payload) {
  const spans=new Map(e.evidence.map(x=>[x.id,JSON.stringify([x.repo,x.path,...x.lines])]));
  const bound=Map.groupBy(k.interactions,x=>x.behavior_id);
  const assert=(row:Wiki.Payload,ok:unknown,message:string)=>{if(!ok)throw Error(row.id+' · '+message);};
  const cited=(row:Wiki.Payload,ids:string[])=>assert(row,ids.every(x=>row.evidence_ids.includes(x)),'分项依据不属于该记录');
  const actionSources=(b:Wiki.Behavior)=>new Set([...b.evidence_ids,...(bound.get(b.id)??[]).flatMap(i=>i.evidence_ids)]);
  for(const c of k.capabilities)if(c.goals){
    assert(c,c.depth==='detailed','只有已展开的功能可以归纳目标');
    const seen=new Set();
    for(const goal of c.goals){
      const key=JSON.stringify([goal.actor,goal.goal,goal.scope,goal.result].map(v=>v.trim().normalize('NFKC')));
      assert(c,!seen.has(key),'同一角色、范围与结果的目标重复，请合并操作入口');
      seen.add(key);
      cited(c,goal.refs);
      for(const id of goal.behavior_ids){
        const b=requireId(id,'behaviors',c.id);
        assert(c,b.capability_id===c.id,'目标引用其他功能的操作 '+id);
        const support=actionSources(b);
        assert(c,goal.refs.some(x=>support.has(x)),'目标缺少对应操作或交互的依据 '+id);
      }
    }
  }
  for(const c of k.contexts) for(const dep of c.data_dependencies??[]) {
    const b=requireId(dep.behavior_id,'behaviors',c.id);
    assert(c,b.context_id===c.id,'数据依赖指向未使用此上下文的行为');
    if(dep.object_id)requireId(dep.object_id,'objects',c.id);
    cited(c,dep.refs);
  }
  for(const c of k.contexts) for(const gate of c.conditions??[]) {
    const b=requireId(gate.behavior_id,'behaviors',c.id);
    assert(c,b.context_id===c.id,'条件指向未使用该上下文的行为');
    cited(c,gate.refs);
  }
  for(const b of k.behaviors) {
    for(const o of b.observations)if(o.refs)cited(b,o.refs);
    const seen=new Set();
    for(const t of b.changes??[]) {
      const o=requireId(t.object_id,'objects',b.id);
      const outcome=b.observations[t.observation]?.outcome;
      assert(b,!!outcome&&outcome===t.outcome,'状态分支与观察位置或结果类别不一致');
      assert(b,o.states.includes(t.from_state)&&o.states.includes(t.to_state),'迁移状态不属于指定对象 '+o.id);
      const same=t.from_state===t.to_state;
      // A failed operation may itself leave a durable failed job/receipt.
      // This is not a success path and must not produce a successful handoff.
      if(t.recorded_failure){
        assert(b,outcome==='failure'&&!same,'失败状态记录仅适用于产生状态变化的 failure 分支');
        assert(b,b.effects?.some(x=>x.object_id===o.id&&['create','update'].includes(x.access)),
          '失败记录缺少对应对象的新增或更新效果');
        const feedback=b.observations[t.observation].refs;
        assert(b,feedback?.length&&t.refs.some(a=>feedback.some(f=>spans.get(a)!==spans.get(f))),
          '失败状态记录需要可区分的状态与反馈依据');
      }
      if(!same){
        assert(b,(b.effects??[]).some(x=>x.object_id===o.id&&mutations.has(x.access)),
          '状态变化缺少该对象的新增、修改或删除效果');
        assert(b,['success','partial','pending'].includes(outcome!)||t.recorded_failure,
          '未完成操作不能直接断言产生变更，请区分已部分生效、失败记录与未生效');
      } else assert(b,o.id===b.object_id||b.effects?.some(x=>x.object_id===o.id),'保留状态的对象与行为无关');
      const key=JSON.stringify([o.id,t.observation,t.from_state,t.when]);
      assert(b,!seen.has(key),'同一对象、观察和前置状态重复或冲突，请拆分适用条件');
      seen.add(key);
      if(b.transition&&b.object_id===o.id)
        assert(b,b.transition.from_state===t.from_state&&b.transition.to_state===t.to_state,
          '多条状态分支不能与单一迁移相互矛盾');
      cited(b,t.refs);
    }
  }
  for(const r of k.relations) if(r.impact) {
    const {write,read,refs}=r.impact;
    assert(r,r.from_id!==r.to_id,'跨功能影响需连接不同能力');
    for(const [role,cap] of [['write',r.from_id],['read',r.to_id]] as const) {
      const x=r.impact[role], b=requireId(x.behavior_id,'behaviors',r.id);
      assert(r,b.capability_id===cap,'影响方向与行为所属功能不一致');
      assert(r,b.effects?.some((v:Wiki.Payload)=>v.object_id===x.object_id&&v.access===x.access),
        '影响端点缺少对应的对象读写效果 '+x.behavior_id);
      cited(r,refs[role]);
      const support=actionSources(b);
      assert(r,refs[role].every((key:string)=>support.has(key)),'影响依据不属于对应行为或交互 '+role);
    }
    assert(r,root(write.object_id)===root(read.object_id),'影响两端缺少同一对象或已证实的表示关系');
    assert(r,(write.access==='publish')===(read.access==='consume'),'事件发布需对应消费，普通数据变更需对应读取');
    assert(r,refs.write.some(a=>refs.read.some(b=>spans.get(a)!==spans.get(b))),
      '写入与消费缺少可区分的来源位置');
    cited(r,refs.link);
  }
}

export function factCounts(k:Wiki.Knowledge) {
  const gates=k.contexts.flatMap(c=>c.conditions??[]);
  const changes=k.behaviors.flatMap(b=>(b.changes??[]).map(t=>({...t,behavior_id:b.id})));
  const moves=changes.filter(t=>t.from_state!==t.to_state);
  const causes=k.relations.filter(r=>r.impact);
  const count=<T>(xs:T[],key:(x:T)=>unknown)=>new Set(xs.map(key)).size;
  return {
    conditions:gates.length,with_alternative:gates.filter(x=>x.otherwise).length,
    conditioned_behaviors:count(gates,(g:Wiki.Payload)=>g.behavior_id),behaviors:k.behaviors.length,
    transitions:moves.length,retentions:changes.length-moves.length,
    changed_objects:count(moves,(x:Wiki.Payload)=>x.object_id),changing_behaviors:count(moves,(x:Wiki.Payload)=>x.behavior_id),
    writing_behaviors:k.behaviors.filter(b=>b.effects?.some(x=>mutations.has(x.access))).length,
    impacts:causes.length,with_exception:causes.filter(r=>r.impact!.except).length,
    impact_pairs:count(causes,(r:Wiki.Payload)=>JSON.stringify([r.from_id,r.to_id]))
  };
}
