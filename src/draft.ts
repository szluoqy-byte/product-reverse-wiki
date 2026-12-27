import type * as Wiki from '../shared/knowledge.ts';
// Host-side helpers follow the discovery protocol selected by the caller.
import {semanticFormat,isNewPlan} from './schema.ts';
// No model, target-code execution, filesystem I/O or product-specific mapping.
import {digest,unique} from './source.ts';
import {packet,checkSource} from './host.ts';
import {mapFactRefs,writers} from './facts.ts';

export function citation(project:Wiki.Project,repo:string,path:string,start:number,end:number=start,anchor?:string) {
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<1||end<start)
    throw Error('引用区间无效 '+path);
  const chunk=packet(project,repo,path,{start,limit:end-start+1});
  if(chunk.end!==end)throw Error('引用越界 '+path+' '+start+'-'+end);
  // Suggest only an actual non-empty source fragment. Hosts must still check
  // its relevance and redact private material before sharing a submission.
  if(anchor===undefined){
    const lines=chunk.lines.map(x=>x.text.trim()).filter(Boolean);
    anchor=(lines.find(x=>x.length>=5)??lines[0])?.slice(0,76);
  }
  if(typeof anchor!=='string'||!anchor.trim()||!chunk.lines.some(x=>x.text.includes(anchor)))
    throw Error('锚点未命中 '+path+' '+start+'-'+end);
  return {repo,path,start,end,anchor};
}

export function draft(project:Wiki.Project,plan:Wiki.Payload,task:string,{base,job}:{base?:Wiki.Payload;job?:Wiki.Payload}={}) {
  const {snapshot_id}=project.snapshot;
  if(plan.snapshot_id!==snapshot_id||(!plan.tasks.some((t:Wiki.Payload)=>t.id===task)&&task!=='connections'))
    throw Error('任务或草稿快照不匹配');
  if((base&&(!job||base.snapshot_id!==snapshot_id))||(job&&(job.task!==task||job.snapshot_id!==snapshot_id||
    job.base_digest!==digest(base??null))))throw Error('草稿缺少匹配的复查包或原任务');
  const sources=new Map<string,Wiki.Payload>(Object.entries(base?.sources??{}));
  const previous=new Map([...(base?.records??[]),...(base?.flows??[])].map(r=>[r.id,r]));
  const used=new Set<string>(),notes:Wiki.Payload[]=[],cache=new Map(),pending=new Map();
  const id=(key:string)=>key.startsWith('host.')?key:'host.'+task+'.'+key;
  function source(key:string,ref:Wiki.Payload) {
    if(!key?.trim())throw Error('证据别名为空');
    const {repo,path,start,end,anchor}=ref;
    const value={repo,path,start,end,anchor};
    const blob=project.sources[repo]?.blobs.get(path);
    checkSource(project,{...value,blob},cache);
    if(sources.has(key)){
      const same=sources.get(key);
      if(Object.entries(value).some(([n,v])=>same![n]!==v))throw Error('证据别名冲突 '+key);
    }
    sources.set(key,value);
    return key;
  }
  // Re-use a verified span from another task without importing its alias
  // namespace. The merge will still check the correct endpoint for each proof.
  function borrow(part:Wiki.Payload,keys?:string[]) {
    if(part?.snapshot_id!==snapshot_id||!Array.isArray(keys)||!keys.length)
      throw Error('跨任务引用需要同快照的提交和来源短名');
    return unique(keys.map(key=>{
      if(!Object.hasOwn(part.sources,key))throw Error('未找到跨任务来源 '+key);
      const ref=part.sources[key];
      return source('ref_'+digest([ref.repo,ref.path,ref.start,ref.end,ref.anchor]).slice(0,20),ref);
    }));
  }
  function refs(keys:string[]) {
    if(!Array.isArray(keys)||!keys.length)throw Error('草稿缺少来源');
    return unique(keys.map(key=>{
      if(!sources.has(key)&&Object.hasOwn(plan.sources,key))source(key,plan.sources[key]);
      if(!sources.has(key))throw Error('未知草稿来源 '+key);
      used.add(key);
      return key;
    }));
  }
  function put(record:Wiki.Payload) {
    const key=id(record.id);
    if(pending.has(key))throw Error('重复草稿记录，请用 edit 修订 '+key);
    pending.set(key,structuredClone({...record,id:key}));
    return key;
  }
  function edit(key:string,fn:(value:Wiki.Payload)=>void) {
    key=id(key);
    const record=pending.get(key)??previous.get(key);
    if(!record)throw Error('不能编辑其他任务或缺失记录 '+key);
    const copy=structuredClone(record);
    fn(copy);
    if(copy.id!==key||copy.dimension!==record.dimension)throw Error('禁止改写标识或维度 '+key);
    pending.set(key,copy);
    return key;
  }
  function get(key:string){
    const name=id(key);
    return structuredClone(pending.get(name)??previous.get(name));
  }
  function goal(capability:string,item:Wiki.Payload) {
    return edit(capability,c=>{
      if(c.dimension!=='capabilities'||c.fields.depth!=='detailed'||!Array.isArray(item?.behavior_ids)||!item.behavior_ids.length)
        throw Error('目标必须绑定已展开的功能及具体操作 '+capability);
      const behavior_ids=item.behavior_ids.map(id);
      for(const key of behavior_ids){
        const b=get(key);
        if(b&&(b.dimension!=='behaviors'||b.fields.capability_id!==c.id))
          throw Error('目标需要本功能的操作 '+key);
      }
      (c.fields.goals??=[]).push({...structuredClone(item),behavior_ids});
    });
  }
  function condition(behavior:string,gate:Wiki.Payload) {
    const b=get(behavior);
    if(b?.dimension!=='behaviors'||('behavior_id' in gate&&gate.behavior_id!==b.id))
      throw Error('条件需绑定本任务的实际行为 '+behavior);
    return edit(b.fields.context_id,context=>{
      if(context.dimension!=='contexts')throw Error('行为缺少对应上下文 '+behavior);
      (context.fields.conditions??=[]).push({...structuredClone(gate),behavior_id:b.id});
    });
  }
  function dependency(behavior:string,item:Wiki.Payload) {
    const b=get(behavior);
    if(b?.dimension!=='behaviors'||('behavior_id' in item&&item.behavior_id!==b.id))
      throw Error('数据来源需绑定本任务的实际行为 '+behavior);
    return edit(b.fields.context_id,c=>{
      if(c.dimension!=='contexts')throw Error('行为缺少对应上下文 '+behavior);
      (c.fields.data_dependencies??=[]).push({...structuredClone(item),behavior_id:b.id});
    });
  }
  function observe(behavior:string,index:number,keys:string[]) {
    return edit(behavior,b=>{
      const o=b.fields.observations?.[index];
      if(b.dimension!=='behaviors'||!Number.isSafeInteger(index)||!o)
        throw Error('反馈必须绑定已有观察项 '+behavior);
      if(!Array.isArray(keys)||!keys.length)throw Error('请指定当前观察的依据');
      if(o.refs)throw Error('已有独立反馈依据，请用 edit 显式修订 '+behavior);
      o.refs=unique(keys);
    });
  }
  function change(behavior:string,branch:Wiki.Payload) {
    return edit(behavior,b=>{
      const outcome=b.fields?.observations?.[branch.observation]?.outcome;
      if(b.dimension!=='behaviors'||!outcome||('outcome' in branch&&outcome!==branch.outcome))
        throw Error('状态变更需要匹配的观察及结果 '+behavior);
      (b.fields.changes??=[]).push({...structuredClone(branch),outcome});
    });
  }
  // The host selects both effects and describes the actual handoff. Each
  // endpoint uses aliases from its own part. Link evidence is local here.
  function impact(key:string,proof:Wiki.Payload,{writePart,readPart,kind='data_consumer',reason,gaps=[]}:Wiki.Payload={}) {
    if(!writers.has(proof?.write?.access)||
      proof?.read?.access!==(proof.write.access==='publish'?'consume':'read'))
      throw Error('影响需要匹配的写入与读取，或发布与消费');
    function side(role:"write"|"read",part:Wiki.Payload) {
      const end=proof[role];
      // An external record must be identified by its full, stable ID.
      const b=part?part.records?.find((r:Wiki.Payload)=>r.id===end.behavior_id):get(end.behavior_id);
      if(b?.dimension!=='behaviors'||!b.fields.effects?.some((x:Wiki.Payload)=>
        x.object_id===end.object_id&&x.access===end.access))
        throw Error('影响端点与行为效果不符 '+role+' '+end.behavior_id);
      const keys=proof.refs?.[role];
      return {cap:b.fields.capability_id,behavior_id:b.id,
        refs:part?borrow(part,keys):refs(keys)};
    }
    const w=side('write',writePart),r=side('read',readPart);
    if(w.cap===r.cap)throw Error('跨功能影响需连接不同能力');
    const ref=refs(proof.refs.link);
    const value=structuredClone({...proof,write:{...proof.write,behavior_id:w.behavior_id},
      read:{...proof.read,behavior_id:r.behavior_id},refs:{write:w.refs,read:r.refs,link:ref}});
    const row=get(key);
    if(row){
      if(row.dimension!=='relations'||row.fields.from_id!==w.cap||row.fields.to_id!==r.cap)
        throw Error('已有关系方向与两端能力不符 '+key);
      if(row.fields.impact)throw Error('已有影响，请用 edit 显式修订 '+key);
      return edit(key,x=>{x.fields.impact=value;});
    }
    return put({id:key,dimension:'relations',fields:{from_id:w.cap,to_id:r.cap,kind,
      reason:reason??proof.result,impact:value},refs:ref,gaps});
  }
  function note(tickets:string[],keys:string[],reason:string) {
    if(!job)throw Error('复查说明需要任务包');
    notes.push({tickets:unique(tickets),ids:unique(keys.map(id)),reason});
  }
  function finish() {
    used.clear();
    const records=[],flows=[];
    for(const row of pending.values()){
      const copy=structuredClone(row);
      if(copy.dimension){
        copy.refs=refs(copy.refs);
        copy.fields=mapFactRefs(copy,refs).fields;
        records.push(copy);
      }else{
        for(const s of copy.steps)for(const edge of s.next)edge.refs=refs(edge.refs);
        const relation=copy.readback??copy.check;
        if(relation)for(const [role,keys] of Object.entries<string[]>(relation.refs))relation.refs[role]=refs(keys);
        flows.push(copy);
      }
    }
    const added=Object.fromEntries([...used].filter(k=>!Object.hasOwn(base?.sources??{},k)).map(k=>[k,sources.get(k)]));
    const body={snapshot_id,sources:added,records,flows};
    if(!job)return structuredClone({format:semanticFormat(plan),...body});
    const {base_digest,inspection_digest}=job;
    return structuredClone({format:isNewPlan(plan)?'revision.v2':'revision.v1',task,base_digest,inspection_digest,...body,notes});
  }
  return {id,source,borrow,get,put,edit,goal,condition,dependency,observe,change,impact,note,finish};
}
