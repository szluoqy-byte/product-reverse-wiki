import type * as Wiki from '../shared/knowledge.ts';
import MiniSearch from 'minisearch';
import { dimensions, digest, unique } from './source.ts';
import {objectIndex} from './objects.ts';
import {matchStatements,statementNames} from './statements.ts';
import {contract} from './boundary.ts';
import {conditionFor,exceptionBranches} from './facts.ts';

const priority:Record<string,string[]> = {
  SDV: ['contexts', 'behaviors', 'rules', 'objects'],
  SIT: ['interactions', 'relations', 'rules', 'objects'],
  SVT: ['journeys', 'contexts', 'objects', 'behaviors'],
};
const title = (r:Wiki.IndexedFact) => r.name ?? r.goal ?? r.actor ?? r.action ?? r.operation ?? r.reason ?? [r.subject, r.effect].join(' · ');
const goalsFor=(c:Wiki.Feature,id:string)=>(c.goals??[]).filter(g=>g.behavior_ids.includes(id));
const normalize = (s:string) => s.normalize('NFKC').trim().toLowerCase();
const segmenter = new Intl.Segmenter('zh', {granularity:'word'});
const stop = new Set(['的','时','在','是否','吗','为','可以','怎么','如何','了','能否','是','能','需要','哪里']);
const tokenize = (s:string) => Array.from(segmenter.segment(normalize(s)))
  .filter(w => w.isWordLike && !stop.has(w.segment)).map(w => w.segment);

function indices(k:Wiki.Knowledge, e:Wiki.Evidence) {
  if (e.build_id !== k.build_id || e.snapshot.snapshot_id !== k.snapshot_id) {
    throw new Error('知识包与证据版本不一致');
  }
  const records = new Map(), types = new Map(), links = new Map();
  for (const type of dimensions) for (const r of k[type]) {
    records.set(r.id, r);
    types.set(r.id, type);
    links.set(r.id, []);
  }
  const get = (id:string) => records.get(id);
  const scoped = (c:Wiki.Context,ids:Set<string>) => {
    const visible=(x:{behavior_id:string})=>ids.has(x.behavior_id);
    return {...c,...(c.conditions&&{conditions:c.conditions.filter(visible)}),
      ...(c.data_dependencies&&{data_dependencies:c.data_dependencies.filter(visible)})};
  };
  const summary = (r:Wiki.IndexedFact) => ({
    id:r.id, type:types.get(r.id), title:title(r), basis:r.basis, depth:r.depth,
    evidence_ids:r.evidence_ids, gaps:r.gaps,
  });
  // Typed links are explicit references, not guesses based on common names.
  function link(from:string, to:string, kind:string, source:Wiki.Metadata, reason:string,reverse=true) {
    const detail = {from_id:from, to_id:to, kind, via:source.id, reason,
      basis:source.basis, evidence_ids:source.evidence_ids, gaps:source.gaps};
    links.get(from).push({other:to, ...detail});
    if (reverse) links.get(to).push({other:from, ...detail});
  }
  for (const r of k.relations) {
    link(r.from_id,r.to_id,r.kind,r,r.reason);
    // A lookup by relation ID should reach both endpoints without listing each
    // relation twice (once as a path and again as a neighbour of its endpoints).
    link(r.id,r.from_id,'from',r,r.reason,false);
    link(r.id,r.to_id,'to',r,r.reason,false);
  }
  for(const obj of k.objects) for(const assoc of obj.associations??[])
    link(obj.id,assoc.target_id,'association',obj,assoc.description);
  for(const c of k.contexts)for(const dep of c.data_dependencies??[])if(dep.object_id)
    link(dep.behavior_id,dep.object_id,'data_dependency',{...c,evidence_ids:dep.refs},dep.data+' · '+dep.source);
  for (const b of k.behaviors) {
    link(b.id,b.capability_id,'capability',b,'所属功能');
    link(b.id,b.context_id,'context',b,'适用条件');
    link(b.id,b.object_id,'object',b,'操作对象');
    for(const item of b.effects??[]) link(b.id,item.object_id,item.access,b,item.detail);
  }
  for (const x of k.interactions) link(x.id,x.behavior_id,'interaction',x,'由此行为发起');
  for (const r of [...k.behaviors,...k.interactions]) {
    for (const id of r.rule_ids) link(r.id,id,'uses_rule',r,'引用规则');
  }
  for (const j of k.journeys) for (const s of j.steps) {
    link(j.id,s.behavior_id,'step',j,'旅程步骤 ' + s.step_id);
  }
  const order = unique(k.journeys.flatMap(j=>j.steps.map(s=>s.behavior_id)));
  const branchRank = (b:Wiki.Behavior) => {
    const step = order.indexOf(b.id);
    if (step>=0) return step;
    // With no journey, show entry actions before rule-bound operations.
    return order.length + (b.rule_ids.length ? 1 : 0);
  };
  const inputs=(b:Wiki.Behavior)=>(get(b.context_id).data_dependencies??[]).filter((x:Wiki.Payload)=>x.behavior_id===b.id&&x.object_id);
  function details(r:Wiki.IndexedFact) {
    const branches = k.behaviors.filter(b =>
      [b.id,b.capability_id,b.context_id,b.object_id].includes(r.id) || b.effects?.some(x=>x.object_id===r.id) || b.rule_ids.includes(r.id) ||
      inputs(b).some((x:Wiki.Payload)=>x.object_id===r.id) ||
      r.behavior_id === b.id || r.impact?.write.behavior_id===b.id || r.impact?.read.behavior_id===b.id ||
      r.steps?.some(s => s.behavior_id === b.id))
      .sort((a,b)=>branchRank(a)-branchRank(b));
    const ids = new Set(branches.map(b => b.id));
    const interactions = k.interactions.filter(x => ids.has(x.behavior_id) || x.rule_ids.includes(r.id));
    const used = new Set([...branches,...interactions].flatMap(b => b.rule_ids));
    const endpoints = new Set([r.id,...ids,...interactions.map(x => x.id)]);
    const relations = k.relations.filter(l => endpoints.has(l.from_id) || endpoints.has(l.to_id));
    // A declared contract may carry constraints before an actual caller has been located.
    for (const l of relations) if (l.kind==='uses_rule' && endpoints.has(l.from_id)) used.add(l.to_id);
    return {
      contexts: unique(branches.map(b => get(b.context_id))).map(c=>scoped(c,ids)),
      objects: unique(branches.flatMap(b=>[get(b.object_id),...(b.effects??[]).map(x=>get(x.object_id)),...inputs(b).map((x:Wiki.Payload)=>get(x.object_id))])),
      behaviors:branches, interactions,
      rules:k.rules.filter(rule => used.has(rule.id)),
      relations,
      journeys:k.journeys.filter(j => j.steps.some(s => ids.has(s.behavior_id))),
    };
  }
  return {get, summary, details, records, types, links,scoped};
}

// Build the text index once for all synonyms in the same lookup.
function textIndex(idx:ReturnType<typeof indices>) {
  const engine = new MiniSearch({fields:['heading','conditions','body'],tokenize});
  const documents = [];
  function words(value:unknown):string {
    if (typeof value === 'string') return value;
    if (value && typeof value === 'object') return Object.values(value).map(words).join(' ');
    return '';
  }
  for (const r of idx.records.values()) {
    const {id,gaps,evidence_ids,basis,...fields} = r;
    const names=[id,title(r),...r.aliases??[],...(r.goals??[]).map((x:Wiki.Payload)=>x.goal)];
    const heading=names.join(' ');
    const cap = idx.get(r.capability_id);
    const body = [words(fields),cap?.name,...(r.rule_ids??[]).map((i:string) => title(idx.get(i)))].join(' ');
    const gates=r.context_id?conditionFor(idx.get(r.context_id),id):[];
    const data=r.context_id?(idx.get(r.context_id).data_dependencies??[]).filter((x:Wiki.Payload)=>x.behavior_id===id):[];
    const conditions = [r.before,r.input,...data.flatMap((x:Wiki.Payload)=>[x.data,x.source]),...gates.flatMap(g=>[g.when,g.then,g.otherwise])].join(' ');
    engine.add({id,heading,conditions,body});
    documents.push({id,names,heading,conditions,body,conditional:gates.length||data.length});
  }
  return {documents,engine};
}

function search(idx:ReturnType<typeof indices>, term:string) {
  const q = normalize(term);
  if (idx.get(term)) return [{...idx.summary(idx.get(term)),match:'id'}];
  const {documents,engine}=(idx as typeof idx & {text?:ReturnType<typeof textIndex>}).text??=textIndex(idx);
  const matches = new Map();
  const tokens=tokenize(q);
  for(const {id,names,heading,conditions,body,conditional} of documents) {
    const exact = names.find((v:string) => normalize(v) === q);
    if (exact) matches.set(id, {match:'exact',score:4});
    else if (normalize(heading).includes(q)) matches.set(id,{match:'title',score:3});
    else if (tokens.length>1&&tokens.every(w=>normalize(title(idx.get(id))).includes(w)))
      matches.set(id,{match:'title_terms',score:2.8});
    else if (conditional&&normalize(conditions).includes(q)) matches.set(id,{match:'condition',score:2.5});
    else if (normalize(body).includes(q)) matches.set(id,{match:'text',score:2});
  }
  // AND is deliberate. A shared verb alone must not retrieve another product object.
  // A branch's own input is more specific than a shared rule inherited via rule_ids.
  for (const hit of engine.search(term,{combineWith:'AND',boost:{conditions:5,heading:2}})) {
    if (!matches.has(hit.id)) matches.set(hit.id,{match:'all_terms',score:1,rank:hit.score});
  }
  return [...matches].sort(([,a],[,b]) => b.score-a.score || (b.rank??0)-(a.rank??0))
    .map(([id,m]) => ({...idx.summary(idx.get(id)),match:m.match}));
}

export function searchTerms(k:Wiki.Knowledge,e:Wiki.Evidence,terms:string[]) {
  const idx=indices(k,e);
  return terms.map(term=>search(idx,term));
}

// Follow actual edges to the checked observation. Storage order may interleave
// branches, and retry cycles must not cause repeated instructions.
function verificationPath(journey:Wiki.Journey,check:Wiki.Readback) {
  const steps=new Map(journey.steps.map(s=>[s.step_id,s]));
  const parents=new Map<string,string|null>([[journey.steps[0].step_id,null]]);
  for(const id of parents.keys()) {
    if(id===check!.observe) {
      const route=[];
      for(let step:string|null=id;step!==null;step=parents.get(step)!) route.push(step);
      return route.reverse();
    }
    for(const edge of steps.get(id)!.next) if(!edge.exception&&!parents.has(edge.to_step)) parents.set(edge.to_step,id);
  }
  throw Error('未找到可达的回查步骤 '+check!.observe);
}

// A single high-fan-out action can have more readers than an agent can take
// in one response. Page by statement, retaining both ends of a causal link.
function explainFacts(idx:ReturnType<typeof indices>,focus:string,branches:Wiki.Payload[],edges:Wiki.Payload[],inScope:(id:string)=>boolean) {
  const action=(b:Wiki.Payload)=>({behavior_id:b.id,capability_id:b.capability_id,
    capability:idx.get(b.capability_id).name,action:b.action});
  if(focus==='causes'){
    const ids=new Set(branches.map(b=>b.id));
    return edges.flatMap(r=>{
      const {write,read}=r.impact;
      const matched=['write','read'].filter(role=>ids.has(r.impact[role].behavior_id));
      if(!matched.length)return [];
      const endpoint=(x:Wiki.Payload)=>({...action(idx.get(x.behavior_id)),...x,object:idx.get(x.object_id).name});
      return [{id:r.id,matched,...r.impact,write:endpoint(write),read:endpoint(read),gaps:r.gaps}];
    });
  }
  return branches.flatMap(b=>{
    const context=idx.get(b.context_id);
    if(focus==='data')return (context.data_dependencies??[]).flatMap((dep:Wiki.Payload,index:number)=>dep.behavior_id===b.id&&
      inScope(dep.object_id??b.object_id)?[{...action(b),context_id:context.id,actor:context.actor,index,...dep,gaps:context.gaps}]:[]);
    if(focus==='conditions')return (context.conditions??[]).flatMap((gate:Wiki.Payload,index:number)=>gate.behavior_id===b.id?[{
      ...action(b),context_id:context.id,actor:context.actor,index,...gate,gaps:context.gaps
    }]:[]);
    return (b.changes??[]).flatMap((t:Wiki.Payload,index:number)=>inScope(t.object_id)?[{
      ...action(b),index,...t,object:idx.get(t.object_id).name,
      observed:b.observations[t.observation],gaps:b.gaps
    }]:[]);
  });
}

export function query(k:Wiki.Knowledge,e:Wiki.Evidence,command:string,term?:string|null,{stage,limit=10,start=1,focus}:{stage?:string;limit?:number;start?:number;focus?:string}={}):Wiki.Payload & {results:Wiki.Payload[];total:number} {
  if (stage != null && !Object.hasOwn(priority,stage)) throw new Error('阶段应为 SDV、SIT 或 SVT');
  if (!Number.isSafeInteger(limit) || limit < 1) throw new Error('limit 必须为正整数');
  if (!Number.isSafeInteger(start) || start < 1) throw new Error('start 必须为正整数，从 1 开始');
  if (focus!=null && (command!=='explain'||!['conditions','data','lifecycle','causes'].includes(focus)))
    throw new Error('explain 的 focus 应为 conditions、data、lifecycle 或 causes');
  if (typeof term !== 'string' || !term.trim()) throw new Error('查询词不能为空');
  const idx = indices(k,e), record = idx.get(term);
  const envelope:Wiki.Payload = {snapshot_id:k.snapshot_id,build_id:k.build_id,command,term,stage,
    scope:k.scope,gaps:k.gaps,...contract(k),origin:e.origin,runtime_observed:e.snapshot.runtime_observed};
  let results = [];
  switch (command) {
    case 'facts':
      results=matchStatements(e,[term]).map(x=>({...x,label:statementNames[x.type],
        indexed:x.record_ids.length>0,sources:e.evidence.filter(s=>x.evidence_ids.includes(s.id))}));
      break;
    case 'search':
      results = search(idx,term);
      break;
    case 'describe': {
      if (!record) break;
      const sets:Record<string,Wiki.Payload[]> = idx.details(record);
      const sections = unique([...(priority[stage!]??[]),...Object.keys(sets)])
        .filter(key => sets[key].length);
      results = [{...idx.summary(record),record,sections:Object.fromEntries(sections.map(key=>[key,sets[key]]))}];
      break;
    }
    case 'explain': {
      if(focus)envelope.focus=focus;
      if(!record)break;
      const named=(r:Wiki.Payload)=>({...r,from:idx.get(r.from_id).name,to:idx.get(r.to_id).name});
      const index=objectIndex(k);
      const target=idx.types.get(term)==='objects'?index.root(term):null;
      const inScope=(id:string)=>!target||index.root(id)===target;
      const edges=k.relations.filter(r=>r.impact&&inScope(r.impact.write.object_id)&&
        (!record.impact||r.id===term));
      const branches=target?k.behaviors.filter(b=>index.root(b.object_id)===target||
        b.effects?.some(x=>index.root(x.object_id)===target)||
        (idx.get(b.context_id).data_dependencies??[]).some((x:Wiki.Payload)=>x.behavior_id===b.id&&x.object_id&&index.root(x.object_id)===target))
        :idx.details(record).behaviors;
      results=focus?explainFacts(idx,focus,branches,edges,inScope):branches.map(b=>{
        const c=idx.scoped(idx.get(b.context_id),new Set([b.id]));
        return {id:b.id,capability:idx.get(b.capability_id).name,capability_id:b.capability_id,
          ...(idx.get(b.capability_id).goals?{goals:goalsFor(idx.get(b.capability_id),b.id)}:{}),
          action:b.action,entry:b.entry,before:b.before,input:b.input,context:c,
          rules:b.rule_ids.map(id=>idx.get(id)),interaction_ids:k.interactions.filter(x=>x.behavior_id===b.id).map(x=>x.id),
          effects:(b.effects??[]).filter(x=>inScope(x.object_id)),
          changes:(b.changes??[]).filter(t=>inScope(t.object_id))
            .map(t=>({...t,object:idx.get(t.object_id).name,observed:b.observations[t.observation]})),
          incoming:edges.filter(r=>r.impact!.read.behavior_id===b.id).map(named),
          outgoing:edges.filter(r=>r.impact!.write.behavior_id===b.id).map(named),
          journeys:k.journeys.filter(j=>j.steps.some(s=>s.behavior_id===b.id)).map(j=>j.id),
          observations:b.observations,after:b.after,gaps:b.gaps,evidence_ids:b.evidence_ids};
      });
      envelope.interpretation=focus==='data'
        ?'只列具体动作使用的数据与来源。空项表示尚无分项依据，不能据此推断动作没有数据依赖。'
        :'仅列明示的动作条件、数据来源、状态分支和有读写依据的直接影响。空项表示尚未结构化取证。相邻影响需分别核对范围，不能自动串成端到端结论。';
      break;
    }
    case 'impact': {
      if(!record)break;
      const {root,byRoot,participants,views}=objectIndex(k);
      const keys=idx.types.get(term)==='objects'?[root(term)]:unique(idx.details(record).behaviors
        .flatMap(b=>[root(b.object_id),...(b.effects??[]).map(x=>root(x.object_id))]));
      results=keys.map(id=>{
        const operations=(participants.get(id)??[]).map(({b,x})=>({
          ...x,behavior_id:b.id,capability_id:b.capability_id,capability:idx.get(b.capability_id).name,
          context_id:b.context_id,evidence_ids:b.evidence_ids,gaps:b.gaps}));
        const caps=new Set(operations.map(x=>x.capability_id));
        return {object:idx.summary(idx.get(id)),representations:views.get(id)??[],
          forms:byRoot.get(id)!.map(o=>({id:o.id,name:o.name,identity:o.identity,attributes:o.attributes})),
          operations,relations:k.relations.filter(r=>caps.has(r.from_id)&&caps.has(r.to_id)&&
            (!r.impact||root(r.impact.write.object_id)===id))};
      });
      envelope.interpretation='共用对象只提供调查方向。功能关系另列来源和生效条件，不能据读写清单推定因果。';
      break;
    }
    case 'related': {
      if (!record) break;
      const groups = new Map();
      for (const {other,...path} of idx.links.get(term)) {
        if (!groups.has(other)) groups.set(other,{...idx.summary(idx.get(other)),paths:[]});
        groups.get(other).paths.push(path);
      }
      const rank = (item:Wiki.Payload) => Math.min(...item.paths.map((p:Wiki.Payload) =>
        ['shared_rule','shared_contract'].includes(p.kind) ? 0 :
        p.kind==='uses_rule' ? 3 : idx.types.get(p.via)==='relations' ? 1 : 2));
      results = [...groups.values()].sort((a,b)=>rank(a)-rank(b));
      break;
    }
    case 'journey': {
      const key=normalize(term);
      const journeys = !record ? k.journeys.filter(j=> normalize(j.goal).includes(key) ||
        j.steps.some(s=>{
          const cap=idx.get(idx.get(s.behavior_id).capability_id);
          return [cap.name,...cap.aliases,...goalsFor(cap,s.behavior_id).map(g=>g.goal)]
            .some(label=>normalize(label).includes(key));
        })) :
        idx.types.get(term) === 'journeys' ? [record] : idx.details(record).journeys;
      results = journeys.map(j => {
        const proof=e.semantic?.flows.find((f:Wiki.Payload)=>f.id===j.id);
        const verified=proof?.check?{check:proof.check,verification_path:verificationPath(j,proof.check)}:{};
        return {...j,...verified,steps:j.steps.map((s:Wiki.Step,i:number) => {
          const b = idx.get(s.behavior_id);
          const step=proof?.steps[i];
          const handoff=step?{needs:step.needs,provides:s.carry,
            next:s.next.map((n:Wiki.Edge,index:number)=>({...n,evidence_ids:step.edges[index]})),
            interactions:k.interactions.filter(x=>x.behavior_id===b.id)}:{};
          return {...s,...handoff,behavior:b,context:idx.scoped(idx.get(b.context_id),new Set([b.id])),object:idx.get(b.object_id)};
        })};
      });
      break;
    }
    case 'trace': {
      const wanted = new Set(record ? record.evidence_ids : [term]);
      results = e.evidence.filter(r=>wanted.has(r.id))
        .map(r=>({...r,commit:e.snapshot.repos[r.repo].commit}));
      if (record) envelope.source = idx.summary(record);
      break;
    }
    default: throw new Error('未知的查询操作 ' + command);
  }
  const end=start-1+limit;
  return {...envelope,status:results.length?'ok':record?'no_links':'not_found',start,
    total:results.length,truncated:results.length>end,results:results.slice(start-1,end)};
}

// Source text is data. Never interpolate it into URLs, Markdown controls or file paths.
function md(value:unknown) {
  return String(value).replace(/[\u0000-\u001f\u007f\u2028\u2029]+/gu,' ')
    .replace(/[&<>|[*_\]!`~\\]/gu,c=>'&#'+c.charCodeAt(0)+';');
}
function filename(id:string,seen:Set<string>) {
  if (/^[A-Za-z0-9][A-Za-z0-9_.-]{0,90}$/.test(id) && !seen.has(id.toLowerCase())) {
    seen.add(id.toLowerCase());
    return id+'.md';
  }
  return '_'+digest(id)+'.md';
}
const list = (values:unknown[],fallback='未确认') => values.map(md).join('、').replace(/([。！？])、/gu,'$1 ') || fallback;
const gaps = (r:Wiki.IndexedFact,covered:string[]=[]) => {
  const remaining=r.gaps.filter(g=>!covered.includes(g));
  return remaining.length ? '待确认 · '+list(remaining) : '';
};
const table = (labels:string[],rows:unknown[][]) => [
  '| '+labels.join(' | ')+' |',
  '| '+labels.map(()=>'---').join(' | ')+' |',
  ...rows.map(row=>'| '+row.join(' | ')+' |'),
].join('\n');
const access:Record<string,string>={create:'新增',read:'读取',update:'修改',delete:'删除',publish:'发布',consume:'消费'};
const outcomes:Record<string,string>={success:'成功',invalid:'输入无效',denied:'拒绝',conflict:'冲突',empty:'无结果',cancelled:'取消',failure:'失败',expired:'过期',partial:'部分完成',pending:'等待'};
const resolutions:Record<string,string>={stop:'结束',retry:'重试',recover:'恢复或替代',wait:'等待'};
const stages:Record<string,string>={entry:'进入',submit:'提交',receiver:'接收处理',readback:'回查',background:'后台处理'};
const facets:Record<string,string>={role:'角色',configuration:'配置',scope:'范围',data:'数据',input:'输入',state:'状态',time:'时间'};
const observation=(o:Wiki.Observation)=>(o.outcome?'【'+outcomes[o.outcome]+'】':'')+md(o.when)+' → '+md(o.where)+' · '+md(o.what);
const after = (b:Wiki.Behavior) => b.observations.some(o=>o.what===b.after) ? '' : '之后 · '+md(b.after);
const labels:Record<string,string> = {
  field_id:'字段',value_type:'类型',initial_value:'初始值',required:'必填',allow_blank:'允许空白',
  min_length:'最短',max_length:'最长',minimum:'最小',maximum:'最大',options_source:'选项来源',
  options:'选项',format:'格式',
};
function field(r:Wiki.Rule) {
  return Object.entries(r.field??{}).filter(([name])=>name!=='field_id').map(([name,v])=>{
    const rendered = name==='initial_value' ? JSON.stringify(v) : v===true?'是':v===false?'否':v;
    return labels[name]+' '+md(rendered);
  }).join(' · ');
}
function contexts(items:Wiki.Context[],evidence:(record:Wiki.IndexedFact)=>string) {
  return items.map(c => [
    '**'+md(c.actor)+'**',
    '适用配置 · '+list(c.configuration),
    '已有条件 · '+list(c.prerequisites),
    c.preparation?.length&&'旧版补充 · '+list(c.preparation),
    gaps(c),evidence(c),
  ].filter(Boolean).join('  \n')).join('\n\n');
}
function ruleTable(items:Wiki.Rule[],evidence:(record:Wiki.IndexedFact)=>string) {
  return table(['字段与作用层','条件','规则及约束','依据与缺口'], items.map(r=>[
    md(r.subject)+' · '+md(r.layer),md(r.when),[md(r.effect),field(r)].filter(Boolean).join('<br>'),
    [evidence(r),gaps(r)].filter(Boolean).join('<br>'),
  ]));
}

export function renderWiki(k:Wiki.Knowledge,e:Wiki.Evidence) {
  const idx = indices(k,e), files = new Map(), paths = new Map(), seen=new Set<string>();
  const detailed = k.capabilities.filter(c=>c.depth==='detailed');
  const inventory = k.capabilities.filter(c=>c.depth==='inventory').sort((a,b)=>
    a.domain.localeCompare(b.domain,'zh') ||
    a.feature_path.join('/').localeCompare(b.feature_path.join('/'),'zh') ||
    a.entries.join(' ').localeCompare(b.entries.join(' '),'en'));
  for (const c of detailed) paths.set(c.id,'features/'+filename(c.id,seen));
  for (const j of k.journeys) paths.set(j.id,'journeys/'+filename(j.id,seen));
  function link(r:Wiki.IndexedFact,base:string='') {
    return paths.has(r.id) ? '['+md(title(r))+']('+base+paths.get(r.id)+')' : md(title(r));
  }
  const sourceNumbers = new Map(e.evidence.map((s,i)=>[s.id,i+1]));
  const groups = new Map();
  const sourceLinks = (numbers:number[],base?:string) => numbers.map(n=>'['+n+']('+base+'evidence.md#ev-'+n+')').join(' ');
  const cite = (base:string) => (r:Wiki.Payload) => {
    const numbers = r.evidence_ids.map((id:string)=>sourceNumbers.get(id)!).sort((a:number,b:number)=>a-b);
    const basis = (r.id.startsWith('host.')||r.id.startsWith('note.'))?'Agent 归纳，待复核':r.basis==='direct'?'直接依据':'静态推断';
    if (numbers.length<=3||r.id.startsWith('note.')) return basis+' · '+sourceLinks(numbers,base);
    if (!groups.has(r.id)) groups.set(r.id,{anchor:'record-'+(groups.size+1),numbers});
    return '['+basis+' · '+numbers.length+' 处来源]('+base+'evidence.md#'+groups.get(r.id).anchor+')';
  };
  const evidence = cite(''), nested = cite('../');
  const inspection=e.product?.report?.inspection;
  const {effects,participants:byObject,views}=objectIndex(k);
  const exceptions:Wiki.Payload[]=k.purpose?k.journeys.flatMap(j=>exceptionBranches(j,idx)):inspection?.branches??[];
  const gates=k.contexts.flatMap(c=>(c.conditions??[]).map(x=>({c,x,b:idx.get(x.behavior_id)})));
  const dependencies=k.contexts.flatMap(c=>(c.data_dependencies??[]).map(x=>({c,x,b:idx.get(x.behavior_id)})));
  const changes=k.behaviors.flatMap(b=>(b.changes??[]).map(x=>({b,x})));
  const goals=k.capabilities.flatMap(c=>(c.goals??[]).map(goal=>({c,goal})));
  const impacts=k.relations.filter(r=>r.impact);
  const refs=(ids:string[],base?:string)=>sourceLinks(ids.map(id=>sourceNumbers.get(id)!),base);
  const feedback=(o:Wiki.Observation,base:string='')=>observation(o)+(o.refs?'　反馈依据 '+refs(o.refs,base):'');
  const observe=(b:Wiki.Behavior)=>b.observations.map(o=>feedback(o,'../')).join('<br>');
  const condition=(x:Wiki.Condition,base?:string)=>stages[x.stage]+' · '+facets[x.kind]+'　'+md(x.when)+' → '+md(x.then)+
    (x.otherwise?'。另一分支 · '+md(x.otherwise):'')+'　'+refs(x.refs,base);
  const transition=(t:Wiki.Change,base?:string)=>md(idx.get(t.object_id).name)+' · '+md(t.when)+'　'+md(t.from_state)+
    (t.from_state===t.to_state?'（保持）':' → '+md(t.to_state))+'　'+outcomes[t.outcome]+
    (t.recorded_failure?' · 已记录失败　'+md(t.recorded_failure):'')+'　'+refs(t.refs,base);
  const causal=(x:Wiki.Impact,base?:string)=>[
    md(x.scope),md(x.when),md(x.timing)+' → '+md(x.result),x.except&&('边界 · '+md(x.except)),
    '写入 '+refs(x.refs.write,base)+'　交接 '+refs(x.refs.link,base)+'　读取 '+refs(x.refs.read,base)
  ].filter(Boolean).join('　');
  const dependency=(x:Wiki.Dependency,base?:string)=>md(x.data)+' · '+md(x.source)+(x.object_id?'（'+md(idx.get(x.object_id).name)+'）':'')+'　'+refs(x.refs,base);
  const perAction=(b:Wiki.Behavior)=>[
    ...(idx.get(b.context_id).data_dependencies??[]).filter((x:Wiki.Payload)=>x.behavior_id===b.id).map((x:Wiki.Dependency)=>'- 数据来源 · '+dependency(x,'../')),
    ...conditionFor(idx.get(b.context_id),b.id).map(g=>'- '+condition(g,'../')),
    ...(b.changes??[]).map(t=>'- '+transition(t,'../'))
  ].join('\n');
  function page(path:string,heading:string,body:unknown[]) {
    const up = path.includes('/')?'../':'';
    const menu = [['首页','index.md'],...(e.product?.statements?.length?[['逐条事实','facts.md']]:[]),...(e.product&&!k.purpose?[['覆盖与查漏','coverage.md']]:[]),
      ...(goals.length?[['用户目标','goals.md']]:[]),
      ...(gates.length?[['操作条件','conditions.md']]:[]),
      ...(dependencies.length?[['数据来源','data.md']]:[]),
      ...(changes.length?[['状态与保留','lifecycle.md']]:[]),
      ...(impacts.length?[['影响路径','causes.md']]:[]),
      ...(effects.length?[['对象读写与影响','impact.md']]:[]),
      ...(exceptions.length?[['异常与恢复','exceptions.md']]:[]),
      ['对象与规则','objects.md'],['待确认','gaps.md'],['来源','evidence.md']]
      .filter(([,target])=>target!==path).map(([label,target])=>'['+label+']('+up+target+')').join(' · ');
    files.set(path,['# '+md(heading),menu,
      k.purpose?'固定源码中的已有行为 · 未运行系统':'旧版回放 · 可能含测试建议，未按新版产品知识约定提取。',
      ...body,'基线 '+md(k.snapshot_id)+' · 构建 '+md(k.build_id)]
      .filter(Boolean).join('\n\n')+'\n');
  }
  const statements=e.product?.statements;
  if(statements?.length){
    const alone=statements.filter(x=>!x.record_ids.length).length;
    page('facts.md','逐条事实与证据',[
      '共 '+statements.length+' 条有源码定位的陈述，含 '+alone+' 条独立陈述。独立陈述保留原始业务说明，未建立完整的对象、操作或因果关联。所有陈述仍需核实语义。',
      ...Array.from(Map.groupBy(statements,x=>x.type),([type,rows])=>[
        '## '+statementNames[type],
        ...rows.map(x=>'- '+md(x.body)+' · '+(x.record_ids.length?'已索引':'独立陈述')+' · '+evidence(x))
      ]).flat()
    ]);
  }
  function capTable(items:Wiki.Feature[],grouped:boolean=false) {
    const feature = (c:Wiki.Feature) => c.feature_path.filter(name=>name!==c.domain);
    const hasFeature = !grouped || items.some(c=>feature(c).length);
    return table([...(hasFeature?[grouped?'特性':'业务域 / 特性']:[]),'功能或入口','操作位置','依据与缺口'],items.map(c=>[
      ...(hasFeature?[list(grouped?feature(c):[c.domain,...feature(c)])]:[]),link(c),list(c.entries),
      [evidence(c),gaps(c)].filter(Boolean).join('<br>'),
    ]));
  }
  const landscape=[];
  const goalTable=(items:{c:Wiki.Feature;goal:Wiki.Goal}[],base:string='')=>table(['功能与目标','角色与范围','可观察结果','关联操作与依据'],
    items.map(({c,goal:g})=>[(base?'':link(c)+'<br>')+md(g.goal),md(g.actor)+'<br>'+md(g.scope),
      md(g.result),g.behavior_ids.map((id:string)=>md(idx.get(id).action)).join('<br>')+'<br>'+refs(g.refs,base)]));
  if(goals.length)page('goals.md','从用户目标查找功能',[
    '同一目标可以有多个入口。关联操作列用于定位，顺序和分支见具体旅程。未归纳目标的能力仍可从首页查询。',
    ...Object.entries(Object.groupBy(goals,x=>x.c.domain)).flatMap(([domain,items])=>['## '+md(domain),goalTable(items!)])
  ]);
  const action=(b:Wiki.Behavior)=>link(idx.get(b.capability_id))+'<br>'+md(b.action);
  if(dependencies.length)page('data.md','各动作使用的业务数据',[
    table(['功能与动作','角色','数据与来源'],dependencies.map(({b,c,x})=>[action(b),md(c.actor),dependency(x,'')]))
  ]);
  if(gates.length)page('conditions.md','操作条件与分支',[
    '以下条件仅适用于对应动作与阶段。入口可见不能证明提交获准。未列出的分支尚无依据。',
    table(['功能与动作','角色与前提','生效阶段、条件及结果'],gates.map(({b,c,x})=>[
      action(b),md(c.actor)+'<br>'+list([...c.prerequisites,...(c.preparation??[])]),condition(x,'')]))
  ]);
  if(changes.length)page('lifecycle.md','业务对象的状态变化与保留',[
    '按对象列出各操作带来的状态变化和保留。未取证的迁移保持未知。',
    ...[...Map.groupBy(changes,row=>row.x.object_id)].flatMap(([id,rows])=>[
      '## '+md(idx.get(id).name),list(idx.get(id).identity)+'　'+evidence(idx.get(id)),
      table(['功能与动作','条件与状态','观察位置与反馈'],rows.map(({b,x})=>[
        action(b),transition(x,''),feedback(b.observations[x.observation])]))
    ])
  ]);
  if(impacts.length)page('causes.md','有条件的跨功能影响',[
    '按写入和消费对象分组。每行有独立的作用范围、时点与端点依据。多个影响相连时需要另外确认交接条件。',
    ...[...Map.groupBy(impacts,r=>r.impact!.write.object_id)].flatMap(([id,rows])=>[
      '## '+md(idx.get(id).name),
      table(['发起功能','消费功能','何时发生、影响谁、如何观察'],rows.map(({impact:x})=>[
        action(idx.get(x!.write.behavior_id)),action(idx.get(x!.read.behavior_id)),causal(x!,'')]))
    ])
  ]);
  if(effects.length) {
    const entries=(rows:Wiki.Payload[],types:string[])=>unique(rows.filter(({x})=>types.includes(x.access))
      .map(({b})=>link(idx.get(b.capability_id)))).join('<br>')||'—';
    page('impact.md','对象读写与影响',[
      '先找谁改变了数据，再找谁读取或消费。两项操作共用同一对象，只提供排查线索。功能页的关联说明给出已追到的影响和适用条件。',
      table(['对象','新增或修改','读取','删除','发布','消费'],[...byObject].map(([id,rows])=>[
        md(idx.get(id).name),entries(rows,['create','update']),entries(rows,['read']),
        entries(rows,['delete']),entries(rows,['publish']),entries(rows,['consume'])])),
      '## 对象与读写操作',
      ...[...byObject].flatMap(([id,rows])=>[
        '### '+md(idx.get(id).name)+' · '+md(id),
        '识别方式 · '+list(idx.get(id).identity),
        ...(views.get(id)??[]).map(r=>'关联表示 · '+md(idx.get(r.from_id).name)+' · '+md(r.reason)+' '+evidence(r)),
        table(['操作','功能','对象表示','条件与影响','字段','依据'],rows.map(({b,x})=>[
          access[x.access],link(idx.get(b.capability_id)),md(idx.get(x.object_id).name),md(x.detail),list(x.fields??[],'—'),evidence(b)]))
      ])
    ]);
  }
  if(exceptions.length) {
    page('exceptions.md','异常与恢复',[
      '只列有观察与后续去向证据的路径。未能连接的失败现象仍保留在对应功能页。等待结果不代表已完成。',
      ...Object.entries(Object.groupBy(exceptions,x=>x.outcome)).flatMap(([key,rows])=>[
        '## '+outcomes[key],
        table(['旅程和步骤','触发条件及反馈','处理方式','下一步','来源'],rows!.map(x=>{
          const j=idx.get(x.journey_id),i=j.steps.findIndex((s:Wiki.Step)=>s.step_id===x.from);
          const step=j.steps[i],b=idx.get(step.behavior_id);
          const n=step.next.findIndex((edge:Wiki.Payload)=>edge.to_step===x.to&&edge.exception?.observation===x.observation
            &&edge.exception.resolution===x.resolution);
          const refs=e.semantic!.flows.find((f:Wiki.Payload)=>f.id===j.id).steps[i].edges[n];
          const next=idx.get(j.steps.find((s:Wiki.Step)=>s.step_id===x.to).behavior_id);
          return [link(j)+' · '+(i+1),feedback(b.observations[x.observation]),
            resolutions[x.resolution],md(step.next[n].when)+' → '+md(next.action),
            sourceLinks(refs.map((id:string)=>sourceNumbers.get(id)!),'')];
        }))
      ])
    ]);
  }
  if(k.purpose){
    const features=Map.groupBy(k.capabilities,c=>JSON.stringify([c.domain,c.feature_path]));
    landscape.push('## 业务域与特性',table(['业务域','特性','功能'],[...features.values()].map(items=>[
      md(items[0].domain),items[0].feature_path.map(md).join(' / '),items.map(x=>link(x)).join(' · ')])));
  }else if(e.product) {
    const r=e.product.report,d=r.dimensions;
    landscape.push('## 业务域与特性',
      table(['业务域','特性','功能'],r.tasks.flatMap((t:Wiki.Payload)=>t.features.map((f:Wiki.Payload)=>[
        md(f.domain),md(f.name),f.present.map((id:string)=>link(idx.get(id))).join(' · ')||'尚待取证'
      ]))));
    const extra=r.unplanned.map((id:string)=>idx.get(id)).filter((row:Wiki.Payload)=>row.domain);
    if(extra.length) landscape.push('盘点后补充的功能　'+extra.map((row:Wiki.IndexedFact)=>link(row)).join(' · '));
    const checks=[
      ['能力',d.capabilities,'已展开 '+d.capabilities.expanded.length+'，关联多仓证据 '+d.capabilities.multi_repo.length],
      ['适用条件',d.contexts,'被行为引用 '+d.contexts.used.length],
      ['业务对象',d.objects,'有属性 '+d.objects.with_attributes.length+'，有关联 '+d.objects.with_associations.length+'，有状态描述 '+d.objects.with_states.length],
      ['规则',d.rules,'被引用 '+d.rules.used.length],
      ['行为',d.behaviors,'有观察点 '+d.behaviors.with_observations.length+'，有状态迁移 '+d.behaviors.transitions.length],
      ['关系',d.relations,'连接不同任务 '+d.relations.cross_task.length],
      ['交互',d.interactions,'多仓证据 '+d.interactions.multi_repo.length+'，单仓证据 '+d.interactions.single_repo.length],
      ['旅程',d.journeys,'有写入回查链 '+d.journeys.with_readback.length+'，有分支 '+d.journeys.with_branches.length+'，复用其他任务步骤 '+d.journeys.cross_task.length],
    ];
    page('coverage.md','覆盖与查漏',[
      '以下统计针对已提交的计划与知识。多仓引用只说明证据来源，无法证明系统实际联通。召回率需要独立参照。',
      '## 八维知识',table(['维度','条目','结构核查'],checks.map(([name,dim,note])=>[name,dim.count,note])),
      inspection&&'## 自主查漏',
      inspection&&('已标注读写的行为 '+inspection.stats.with_effects+' 项，有明确非成功结果的观察 '+
        inspection.stats.observed_exceptions+' 项，其中 '+inspection.stats.traced_exceptions+
        ' 项有后续去向，涉及 '+inspection.stats.exception_journeys+' 条旅程。'),
      inspection&&('可用 inspect 回源的复核问题共 '+inspection.items.length+' 个，包含对已知行为的反向核对。问题数不等于错误数。'),
      inspection?.stats.depth&&('按动作取证的条件 '+gates.length+' 条，状态变化 '+inspection.stats.depth.transitions+
        ' 条，状态保留 '+inspection.stats.depth.retentions+' 条，具有双端依据的直接影响 '+impacts.length+' 条。'),
      r.excluded?.length&&'## 已发现但不纳入本次范围',
      r.excluded?.length&&table(['任务','候选目标','依据'],r.excluded.map((x:Wiki.Payload)=>[md(x.task),md(x.title),md(x.reason)])),
      '## 任务交付',table(['任务','功能交付 / 计划','旅程交付 / 计划'],r.tasks.map((t:Wiki.Payload)=>[
        md(t.title),t.delivered+' / '+t.capabilities,t.connected+' / '+t.journeys])),
      '交付按归属与 ID 对齐，语义仍需复核。'+(r.unplanned.length?'额外发现　'+r.unplanned.map((id:string)=>link(idx.get(id))).join(' · '):''),
      r.wording.length && table(['任务','原目标','交付表述'],r.wording.map((x:Wiki.Payload)=>[md(x.task),md(x.planned),link(idx.get(x.id))])),
      '## 取证范围',table(['仓库','选中文本','直接引用','未直接引用'],r.repos.map((s:Wiki.Payload)=>[
        md(s.repo),s.selected,s.cited,s.uncited.length])),
      '未直接引用的文件可能包含资源、配置或遗漏的入口。运行 coverage 查看文件清单和单仓交互 ID。',
      '## 需复核的关联',
      ...r.dimensions.relations.cross_task.map((id:string)=>{
        const row=idx.get(id);
        return '- '+link(idx.get(row.from_id))+' → '+link(idx.get(row.to_id))+'　'+md(row.reason)+'　'+evidence(row);
      }),
      ...r.review.map((v:Wiki.Payload)=>'- '+md(v.reason)+'　'+md(v.label)+'　'+v.ids.map((id:string)=>{
        const row=idx.get(id);
        return v.dimension==='interactions'?link(idx.get(idx.get(row.behavior_id).capability_id)):link(row);
      }).join(' / ')),
      d.interactions.single_repo.length && '## 仅单仓取证的交互',
      ...d.interactions.single_repo.map((id:string)=>{
        const row=idx.get(id);
        return '- '+link(idx.get(idx.get(row.behavior_id).capability_id))+'　'+md(row.operation)+'　'+evidence(row);
      }),
      '## 待补查',
      r.follow_up.length?table(['负责方','知识 ID','原因'],r.follow_up.map((x:Wiki.Payload)=>[
        md(x.task),md(x.id),md(x.why)])):'当前结构检查未提示缺项。仍需对照独立参照核验语义。',
    ]);
  }
  page('index.md','产品能力地图',[
    md(k.scope),
    '**'+detailed.length+' 项已展开 · '+inventory.length+' 项仅盘点 · '+k.journeys.length+' 条候选旅程**',
    '本页描述已选版本的实现与证据边界。实际配置、运行结果和新增需求预期另行确认。',
    k.gaps.map(g=>'- '+md(g)).join('\n'),
    ...landscape,
    '## 端到端旅程',
    k.journeys.map(j=>'- '+link(j)+'　'+md(j.start)+' → '+md(j.end)).join('\n') || '证据不足，暂未连接完整旅程。',
    detailed.length && '## 已展开的功能', detailed.length && capTable(detailed),
    inventory.length && '## 仅盘点的入口',inventory.length && '仅确认入口或契约声明，用户动作与结果有待核实。',
    ...Object.entries(Object.groupBy(inventory,c=>c.domain))
      .flatMap(([domain,items])=>['### '+md(domain)+' · '+items!.length+' 项',capTable(items!,true)]),
  ]);

  for (const c of detailed) {
    const d = idx.details(c);
    const endpoint = (id:string) => link(idx.get(id),'../');
    page(paths.get(c.id),c.name,[
      unique([c.domain,...c.feature_path]).map(md).join(' / ')+' · '+md(c.id),
      '入口 · '+list(c.entries), c.aliases.length && '其他名称 · '+list(c.aliases),
      nested(c),gaps(c),
      ...(c.goals?['## 用户目标',goalTable(c.goals.map(goal=>({c,goal})),'../')]:[]),
      '## 角色与适用条件',contexts(d.contexts,nested)||'待确认',
      '## 操作与观察',
      ...d.behaviors.map(b=>[
        '### '+md(b.action),
        md(b.entry)+' · '+md(b.before)+'  \n输入 · '+md(b.input),
        perAction(b),
        ...b.observations.map(o=>'- '+feedback(o,'../')),
        ...(b.effects??[]).map(x=>'**'+access[x.access]+'** '+md(idx.get(x.object_id).name)+'　'+md(x.detail)),
        after(b),gaps(b),md(b.id)+' · '+nested(b),
      ].filter(Boolean).join('\n\n')),
      d.rules.length && '## 字段与规则',d.rules.length && ruleTable(d.rules,nested),
      d.interactions.length && '## 接口与交接',
      ...d.interactions.map(x=>[
        '### '+md(x.operation),
        md(x.sender)+' → '+md(x.receiver)+' · '+({sync:'同步',async:'异步',unknown:'模式待确认'})[x.mode],
        '关联标识 · '+list(x.correlation),'字段传递 · '+list(x.mapping),
        '接收结果 · '+md(x.result),gaps(x),nested(x),
      ].filter(Boolean).join('\n\n')),
      d.relations.some(l=>l.kind!=='uses_rule') && '## 关联线索',
      ...d.relations.filter(l=>l.kind!=='uses_rule').map(l=>
        [endpoint(l.from_id)+' → '+endpoint(l.to_id),md(l.reason),l.impact&&causal(l.impact,'../'),nested(l),gaps(l)].filter(Boolean).join(' · ')),
      d.journeys.length && '## 所在旅程',
      d.journeys.map(j=>'- '+link(j,'../')).join('\n'),
    ]);
  }
  for (const j of k.journeys) {
    const stepNumbers = new Map(j.steps.map((s,i)=>[s.step_id,i+1]));
    const seenContexts = new Set();
    const proof=e.semantic?.flows.find((f:Wiki.Payload)=>f.id===j.id), check=proof?.check;
    const sources=(ids:string[])=>sourceLinks(ids.map(id=>sourceNumbers.get(id)!),'../');
    const r=j.readback;
    const checkSummary=r?[
      '## 写入后的读取与展示',
      '**'+(r.method==='indirect'?'按原有范围读取':'按返回标识读取')+'**　'+md(r.link)+'　'+sources(r.refs.link),
      table(['环节','步骤','关联信息','来源'],[
        ['提交',stepNumbers.get(r.write),md(idx.get(j.steps[stepNumbers.get(r.write)!-1].behavior_id).action),sources(r.refs.write)],
        ['重新读取',stepNumbers.get(r.read),list(r.scope),sources(r.refs.read)],
        ['展示字段',stepNumbers.get(r.observe),list(r.displayed),sources(r.refs.observe)]
      ]),
      r.limitation&&'**关联限制**　'+md(r.limitation)
    ]:check?[
      '## 一条可回查路径',
      verificationPath(j,check).map((key,i)=>{
        const s=j.steps[stepNumbers.get(key)!-1], b=idx.get(s.behavior_id);
        return (i+1)+'. '+md(b.action);
      }).join('\n'),
      '## 怎样确认是同一笔业务',
      '**'+(check.method==='indirect'?'间接回查':'直接回查')+'**　'+md(check.link)+'　'+sources(check.refs.link),
      table(['环节','步骤','核对内容','来源'],[
        ['提交',stepNumbers.get(check.write),list(check.compare),sources(check.refs.write)],
        ['重新读取',stepNumbers.get(check.read),list(check.scope),sources(check.refs.read)],
        ['核对展示',stepNumbers.get(check.observe),list([...check.scope,...check.compare]),sources(check.refs.observe)]
      ]),
      '**容易误判的情况**　'+md(check.ambiguity),
    ]:[];
    const overview = j.steps.map((s,i)=>{
      const b = idx.get(s.behavior_id);
      const next = s.next.map((n,index)=>(n.exception?'【'+outcomes[b.observations[n.exception.observation].outcome]+
        ' · '+resolutions[n.exception.resolution]+'】':'')+md(n.when)+' → **'+stepNumbers.get(n.to_step)+'**'+
        (proof?'　'+sources(proof.steps[i].edges[index]):'')).join('<br>');
      return [i+1,md(b.action),next||'本分支结束'];
    });
    page(paths.get(j.id),j.goal,[
      '起点 · '+md(j.start),'目标与出口 · '+md(j.end),gaps(j),nested(j),
      ...checkSummary,
      '## 步骤与分支',table(k.purpose?['步骤','操作或事件','条件与去向']:['步骤','操作','按条件继续'],overview),
      '## 操作与观察',
      ...j.steps.map((s,i)=>{
        const b = idx.get(s.behavior_id), c = idx.get(b.context_id);
        const first = !seenContexts.has(c.id);
        seenContexts.add(c.id);
        const setup = [...c.prerequisites,...(c.preparation??[])].filter(v=>![b.before,b.input,b.action].includes(v));
        return [
          '### '+(i+1)+' · '+md(b.action),
          link(idx.get(b.capability_id),'../')+' · '+md(c.actor),
          first && c.configuration.length && '适用配置 · '+list(c.configuration),
          first && setup.length && '已有条件 · '+list(unique(setup)),
          '位置与前提 · '+md(b.entry)+' · '+md(b.before)+'  \n输入 · '+md(b.input),
          perAction(b),
          proof?.steps[i].needs.length && '沿用前序数据 · '+list(proof.steps[i].needs),
          s.carry.length && (proof?'本步提供 · ':'沿用数据 · ')+list(s.carry),
          b.observations.length&&'产品反馈 · '+observe(b),after(b),first && gaps(c,j.gaps),gaps(b,[...j.gaps,...c.gaps]),
          md(b.id)+' · '+nested(b)+(first?'　条件 · '+nested(c):''),
        ].filter(Boolean).join('\n\n');
      }),
    ]);
  }

  function users(id:string) {
    const capabilities = [];
    for (const edge of idx.links.get(id)) {
      if (!['uses_rule','object'].includes(edge.kind)&&!Object.hasOwn(access,edge.kind)) continue;
      const record = idx.get(edge.other);
      const source = record.behavior_id ? idx.get(record.behavior_id) : record;
      if (source.capability_id) capabilities.push(idx.get(source.capability_id));
      if (idx.types.get(source.id)==='capabilities') capabilities.push(source);
    }
    return unique(capabilities).map(c=>link(c));
  }
  page('objects.md','对象与规则',[
    '## 业务对象', ...k.objects.map(o=>[
      '### '+md(o.name),'关联标识 · '+list(o.identity),'已知业务状态 · '+list(o.states),
      o.attributes?.length && '字段与初始值 · '+list(o.attributes),
      o.associations?.map(a=>'- '+md(idx.get(a.target_id).name)+'　'+md(a.description)).join('\n'),
      '相关功能 · '+(users(o.id).join('、')||'未定位'),gaps(o),evidence(o),
    ].filter(Boolean).join('\n\n')),
    '## 字段与规则',k.rules.length && ruleTable(k.rules,evidence),
    k.rules.length && table(['规则','引用该规则的功能'],k.rules.map(r=>[md(r.id)+' · '+md(r.subject)+' · '+md(r.when),users(r.id).join('、')||'未定位'])),
  ]);
  page('gaps.md','待确认事项',[
    ...k.gaps.map(g=>'- '+md(g)),
    ...[...idx.records.values()].filter(r=>r.gaps.length).map(r=>'- '+link(r)+' · '+md(r.id)+' · '+list(r.gaps)),
  ]);
  page('evidence.md','来源与版本',[
    ...Object.entries(e.snapshot.repos).map(([id,r])=>'- '+md(id)+' · '+md(r.repository)+' · '+md(r.commit)),
    groups.size && '## 多处来源的记录',
    ...Array.from(groups,([id,{anchor,numbers}])=>
      '<a name="'+anchor+'"></a>**'+md(id)+'** · '+md(title(idx.get(id)))+'  \n'+sourceLinks(numbers,'')),
    '## 代码位置',
    table(['证据','来源位置','定位标记'],e.evidence.map((s,i)=>{
      const loc = md(s.repo)+' / '+md(s.path)+' · '+s.lines.map(md).join('–');
      const repo = e.snapshot.repos[s.repo];
      const url = 'https://github.com/'+repo.repository+'/blob/'+repo.commit+'/'+s.path+'#L'+s.lines[0]+'-L'+s.lines[1];
      const safe = s.url===url && /^https:\/\/github\.com\/[\w./#-]+$/.test(url);
      return ['<a name="ev-'+(i+1)+'"></a>'+(i+1)+' · '+md(s.id),safe?'['+loc+']('+url+')':loc,md(s.anchor??'')];
    })),
  ]);
  return files;
}
