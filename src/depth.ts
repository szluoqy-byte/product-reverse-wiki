import type * as Wiki from '../shared/knowledge.ts';
// Source-only self-inspection for discovery.v2. The same ID may be supported
// by several operations. Always ask about a specific operation, state or pair.
// Nearby conditions are leads, not a static interpretation of the guard.
import {unique} from './source.ts';
import {conditionFor,mutations,writers,endpoint,effectKey,factCounts} from './facts.ts';

const cues={
  role:'role privilege permission allowed forbidden authorize assigned owner 权限 角色 所属',
  configuration:'setting settings default enabled disabled config configuration flag option fallback 开关 默认 配置',
  time:'time date duration limit timeout expired expires deadline interval now timezone 时间 超时 期限',
  scope:'scope tenant filter assigned visible hidden restricted include exclude only 可见 归属 范围 筛选',
  state:'status state active pending blocked cancelled archived closed deleted locked 状态 失效 删除',
  input:'required invalid valid missing optional empty validate nullable format minimum maximum 必填 校验 为空'
};
const vocabulary=Object.entries(cues).map(([group,words])=>[group,words.split(' ')] as const);
const location=(r:string,p:string)=>JSON.stringify([r,p]);
const pair=(a:string,b:string)=>JSON.stringify([a,b]);
const focused=new Set(['conflict','expired','denied','partial','invalid']);
const asField=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/[\s_.-]/gu,'');
const common=new Set(['id','key','ids','name','编号','名称','标识']);
const groupByEndpoint=(rows:{b:Wiki.Behavior;x:Wiki.Effect}[])=>{
  const grouped=new Map();
  for(const row of rows) {
    const end=endpoint(row),key=effectKey(end);
    if(!grouped.has(key))grouped.set(key,{end,key,fields:new Map(),cap:row.b.capability_id});
    const entry=grouped.get(key);
    for(const f of row.x.fields??[])if(asField(f))entry.fields.set(asField(f),f);
  }
  return [...grouped.values()];
};

// No excerpts are copied into the task prompt. Use packet for the complete
// caller, callee and branch, including the alternative. Cache by repo and path.
function neighbors(project:Wiki.Project,e:Wiki.Evidence) {
  const cache=new Map(),refs=new Map(e.evidence.map(r=>[r.id,r]));
  function lines(repo:string,path:string) {
    const id=location(repo,path);
    if(cache.has(id))return cache.get(id);
    const result=(project?.sources[repo]?.files.get(path)??'').split(/\r\n?|\n/).map(line=>{
      if(!line||line.length>2000)return [];
      const text=line.replace(/([a-z\d])([A-Z])/g,'$1 $2').toLowerCase();
      const words=new Set(text.match(/[\p{L}\d]+/gu));
      return vocabulary.filter(([,keys])=>keys.some((k:string)=>words.has(k)||(/[\u4e00-\u9fff]/u.test(k)&&text.includes(k)))).map(([g])=>g);
    });
    cache.set(id,result);
    return result;
  }
  return (ids:string[],known:Wiki.Payload)=>{
    const sites=new Map();
    for(const id of ids) {
      const {repo,path,lines:[a,b]}=refs.get(id)!;
      const file=lines(repo,path);
      for(let n=Math.max(1,a-8);n<=Math.min(file.length,b+8);n++){
        for(const kind of file[n-1]){
          if(known.has(kind))continue;
          const distance=Math.max(0,a-n,n-b);
          if(!sites.has(kind)||distance<sites.get(kind).distance)
            sites.set(kind,{kind,repo,path,start:n,end:n,distance});
        }
      }
    }
    return [...sites.values()].sort((a,b)=>a.distance-b.distance||a.kind.localeCompare(b.kind,'en'));
  };
}

function checkConditions(k:Wiki.Knowledge,e:Wiki.Evidence,project:Wiki.Project,add:Wiki.Ask) {
  const nearby=neighbors(project,e);
  const contexts=new Map(k.contexts.map(x=>[x.id,x]));
  const bindings=Map.groupBy(k.interactions,x=>x.behavior_id);
  const usages=Map.groupBy(k.behaviors,b=>b.context_id);
  for(const [cap,bs] of Map.groupBy(k.behaviors,b=>b.capability_id)) {
    const checks=[];
    for(const b of bs) {
      const c=contexts.get(b.context_id)!,gates=conditionFor(c!,b.id);
      const io=bindings.get(b.id)??[];
      const kinds=unique(gates.map(x=>x.kind)),stages=unique(gates.map(x=>x.stage));
      const outcomes=unique(b.observations.map(x=>x.outcome).filter(x=>focused.has(x!)));
      const clues=nearby(unique([...b.evidence_ids,...io.flatMap(x=>x.evidence_ids)]),new Set(kinds));
      const reasons=[];
      if(!gates.length)reasons.push('unscoped');
      if(io.length&&stages.length&&stages.every(x=>['entry','submit'].includes(x)))reasons.push('client_only');
      if(outcomes.length&&!gates.some(g=>g.otherwise))reasons.push('alternative');
      if(k.format==='product-wiki.v0.2'&&!c.preparation!.length&&!c.prerequisites.length)reasons.push('setup');
      if(!gates.length&&usages.get(c.id)!.length>1)reasons.push('shared_context');
      if(clues.length)reasons.push('nearby');
      if(reasons.length)checks.push({behavior_id:b.id,context_id:c.id,kinds,stages,outcomes,reasons,clues});
    }
    if(checks.length)add('conditions','applicability',cap,checks.flatMap(x=>[x.behavior_id,x.context_id]),
      k.format==='product-wiki.v0.2'
        ?'逐动作对照入口、提交、接收、后台与再次读取。角色及数据从哪里准备？配置、范围、时间或状态改变后有什么不同？核实相邻分支归属。'
        :'回到源码定位动作的角色、适用范围与实际数据来源。入口、提交、接收、后台、再读取各自有哪些生效条件？只记录有依据的分支。',
      {checks},checks.some(x=>x.reasons.some(v=>['unscoped','alternative','client_only'].includes(v)))?1:3);
  }
}

function checkLifecycle(k:Wiki.Knowledge,add:Wiki.Ask) {
  const touch=new Map();
  for(const b of k.behaviors)for(const eid of unique([b.object_id,...(b.effects??[]).map(x=>x.object_id)])){
    if(!touch.has(eid))touch.set(eid,[]);
    touch.get(eid).push(b);
  }
  for(const o of k.objects){
    const checks=[],states=new Set(),targets=new Set<string>();
    for(const b of touch.get(o.id)??[]){
      const access=unique((b.effects??[]).filter((x:Wiki.Payload)=>x.object_id===o.id&&mutations.has(x.access)).map((x:Wiki.Payload)=>x.access));
      const changes=(b.changes??[]).filter((t:Wiki.Payload)=>t.object_id===o.id);
      for(const t of changes){states.add(t.from_state);states.add(t.to_state);}
      if(!access.length)continue;
      const untraced=b.observations.flatMap(({outcome}:Wiki.Payload,i:number)=>
        outcome&&!changes.some((t:Wiki.Change)=>t.observation===i)?[{observation:i,outcome}]:[]);
      const no_change=!changes.some((t:Wiki.Change)=>t.from_state!==t.to_state);
      if(no_change||untraced.length){
        targets.add(b.id);
        checks.push({behavior_id:b.id,access,no_change,untraced});
      }
    }
    const isolated=o.states.filter(x=>!states.has(x));
    if(checks.length||(isolated.length&&states.size))
      add('lifecycle','state_paths',o.id,[...targets],
        '沿每个写入与分支核实前态、动作、结果状态和观察位置。失败后是原状、部分生效，还是无法判断？枚举值、界面选中或瞬时缓存不能证明持久迁移。',
        {checks,isolated},checks.some(x=>x.no_change&&(x.access.includes('delete')||x.untraced.length>1))?1:2);
  }
}

// Recompute a single writer's candidates when the host asks for a later page.
// Keep the persistent inspection bounded even for very common business objects.
function* propagation(k:Wiki.Knowledge,origin:Wiki.Payload,{participants}:Wiki.Payload,subjectId?:string,writerKey?:string) {
  const linked=Map.groupBy(k.relations,r=>pair(r.from_id,r.to_id));
  const known=new Set(k.relations.filter(r=>r.impact).map(({impact:x})=>pair(effectKey(x!.write),effectKey(x!.read))));
  for(const [subject,family] of participants) {
    if(subjectId&&subject!==subjectId)continue;
    const endpoints=groupByEndpoint(family);
    const consumers=endpoints.filter(x=>!writers.has(x.end.access));
    for(const w of endpoints) {
      if(!writers.has(w.end.access)||(writerKey&&w.key!==writerKey))continue;
      const matches=[];
      for(const r of consumers) {
        if(w.cap===r.cap||(w.end.access==='publish')!==(r.end.access==='consume')||known.has(pair(w.key,r.key)))continue;
        const fields=[...w.fields.keys()].filter(key=>r.fields.has(key)&&!common.has(key)).map(key=>w.fields.get(key));
        const related=(linked.get(pair(w.cap,r.cap))??[]).map(x=>x.id);
        const cross=!origin[w.cap].some((t:string)=>origin[r.cap].includes(t));
        if(!fields.length&&!related.length&&!['delete','publish','create'].includes(w.end.access))continue;
        const rank=(fields.length?8:0)+(related.length?4:0)+(cross?2:0)+(r.end.access==='consume'?1:0);
        matches.push({read:r.end,fields,cross_task:cross,related,rank});
      }
      if(!matches.length)continue;
      matches.sort((a,b)=>b.rank-a.rank||a.read.behavior_id.localeCompare(b.read.behavior_id,'en'));
      yield {subject,w,matches};
    }
  }
}

export function readerPage(k:Wiki.Knowledge,origin:Wiki.Payload,index:Wiki.Payload,item:Wiki.Payload,{start=1,limit=30}={}) {
  if(item?.kind!=='propagation')throw Error('需要跨功能影响的查漏问题');
  if(!Number.isSafeInteger(start)||start<1||!Number.isSafeInteger(limit)||limit<1||limit>200)
    throw Error('起点须为正整数，单次返回 1 至 200 项');
  const {matches}=propagation(k,origin,index,item.subject,item.key).next().value??{};
  if(matches?.length!==item.total)throw Error('消费端候选与原构建不一致，请重新构建');
  return {build_id:k.build_id,snapshot_id:k.snapshot_id,id:item.id,subject:item.subject,
    write:item.write,total:matches!.length,start,items:matches!.slice(start-1,start-1+limit)};
}

function checkImpacts(k:Wiki.Knowledge,origin:Wiki.Payload,index:Wiki.Payload,add:Wiki.Ask) {
  for(const {subject,w,matches} of propagation(k,origin,index)){
    const sample=matches.slice(0,8);
    add('causes','propagation',subject,[w.end.behavior_id,...sample.flatMap(x=>[x.read.behavior_id,...x.related])],
      '从写入字段或事件反查实际消费端。确认同一标识、配置、先后时点、可见范围和不生效分支。关系文字及共用字段都只是线索。',
      {key:w.key,write:w.end,candidates:sample,total:matches.length,omitted:matches.length-sample.length},sample[0].rank>=8?1:2,
      matches.slice(sample.length).flatMap(r=>origin[r.read.behavior_id]));
  }
}

export function inspectDepth(k:Wiki.Knowledge,e:Wiki.Evidence,origin:Wiki.Payload,project:Wiki.Project,index:Wiki.Payload,add:Wiki.Ask) {
  checkConditions(k,e,project,add);
  checkLifecycle(k,add);
  checkImpacts(k,origin,index,add);
  return factCounts(k);
}
