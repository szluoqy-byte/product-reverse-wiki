import type * as Wiki from '../shared/knowledge.ts';
// Look for a second effect even if a writer and reader were never modeled
// against the same object. This index is solely for directing a host back to
// code. It never creates relations, merges identities, or asserts reachability.
import {digest,unique} from './source.ts';
import {sourceFiles} from './continuation.ts';

const vocabulary={
  binding:'connect register hook handler listener observer receiver signal signals callback sender listen subscribe subscribed subscription watch trigger intercept delegate 监听 注册 订阅 信号 回调 触发',
  event:'publish emit broadcast enqueue dispatch events event notify notification notified push send sent fired message stream 发送 发布 通知 消息 事件',
  mutate:'save saved saving create created insert add copy clone move update updated edit change modified persist write append set store attach detach clear remove removed destroy delete deleted archive reset modify close open 新建 写入 更新 保存 清除 删除 关闭',
  before:'previous prev prior old original initial former existing historical 旧 之前 原有 原值 上次',
  after:'new current now next incoming changed added replaced updated removed after delta diff difference changes dirty 新值 当前 变更 差异',
  guard:'if else case except skip ignore reject exclude when unless without return continue abort prevent disable limit 忽略 排除 跳过 条件 取消',
  link:'foreign references cascade dependent propagate propagation sync synchronize inherit constraint orphan nullable nullify reference related relation parent child children 关联 外键 级联 引用 同步',
  derive:'derive calculate recalculate recompute aggregate sum total average count increment decrement merge rebuild refresh reload invalidate convert migrate transform transfer apply reconcile populate computed recomputed reindex 重算 汇总 计算 计数 刷新 迁移 转换',
  persist:'cache cached storage session persist local preference preferences settings remember retain restore snapshot config memoize 缓存 存储 会话 偏好 保留 快照',
  consume:'consume fetch load read get use restore apply resolve select lookup find receive load list render display 获取 接收 读取 加载 恢复'
};
const categories=new Map(),han=new Map();
for(const [name,words] of Object.entries(vocabulary))for(const w of words.split(' ')){
  categories.set(w,name);
  if(/\p{Script=Han}/u.test(w))han.set(w,name);
}
const prompts:Record<string,string>={
  hook:'定位注册、触发及回调。谁在何时执行，条件不成立时跳过哪些处理，实际改写或通知了哪些对象？',
  delta:'沿同一标识比较变更前后两端。原归属和新归属是否分别更新，有无仅在成员变化时才生效的操作？',
  dependency:'检查被引用对象变化或删除时，依赖方是清空、级联、保留、阻止还是重建？区分对象身份和使用关系。',
  refresh:'从事件或写入定位消费侧的刷新、派生、统计与异常出口。列出依据、范围和可见结果，不以投递代替生效。',
  retained:'定位写入范围和后续读取者。值按哪个身份或上下文保留、失效或被替换，重新进入时如何应用？'
};
const note='只提供源码定位。先核对触发、范围、实际处理和可见去向。共享名字、共现或已有引文均不能证明因果。不同对象不得合并成同一身份。';
const compare=(a:Wiki.Payload,b:Wiki.Payload)=>a===b?0:a<b?-1:1;
function parseLine(raw:string){
  const text=raw.trim();
  if(text.length<3||text.length>2000||/^(?:#\s|\/\/|\/\*|\* |<!--|--\s|["'][^"']+["']\s*:)/u.test(text)||
      !/[(){};@$=:.<>]|->|\b(?:update|insert|delete|references|cascade|trigger)\b/iu.test(text))return;
  const tokens=text.normalize('NFKC').replace(/([a-z\d])([A-Z])/gu,'$1_$2').replace(/([A-Z])([A-Z][a-z])/gu,'$1_$2')
    .toLowerCase().match(/[\p{L}][\p{L}\p{N}_-]*/gu)??[];
  const flags=new Set(),symbols=new Set();
  for(const token of tokens){
    const parts=token.split(/[_-]+/u).filter(Boolean);
    for(const p of parts)if(categories.has(p))flags.add(categories.get(p));
    if(parts.length>1&&parts.some(p=>p.length>2&&!categories.has(p))&&token.length>=6&&token.length<=120)
      symbols.add(parts.join('_'));
    if(parts.length>1&&['on','after','before','pre','post'].includes(parts[0])&&
      (text.includes('(')||text.includes('@')||text.includes(':')))flags.add('binding');
  }
  if(/\p{Script=Han}/u.test(text))for(const [w,cat] of han)if(text.includes(w))flags.add(cat);
  if(/(?:[.$]on|@on)\s*\(/iu.test(text))flags.add('binding');
  if(/(?:!==?|<>|==|\.equals\s*\()/iu.test(text))flags.add('compare');
  if(flags.has('binding')||flags.has('event')){
    // Quoted event topics can pair a publisher and a subscription across repositories.
    for(const [,topic] of text.matchAll(/["']([\p{L}][\p{L}\d_.:/-]{4,94})["']/gu))
      if(/[.:/_-]/u.test(topic))symbols.add('topic '+topic.toLowerCase());
  }
  if(!flags.size&&!symbols.size)return;
  const register=/(?:[.$@]|\b)(?:on|connect|attach|listen(?:To)?|subscribe|register|observe|watch|add(?:Event)?Listener|bind)\b\s*[( @]|@(?:[a-z]*listener|receiver|subscriber)\b|(?:监听|订阅|注册)\s*\(/iu.test(text);
  const callable=/[\p{L}_]\w*\s*(?:\(|[:=]\s*(?:async\s+)?(?:\([^)]*\)\s*)?(?:=>|->|function\b))/u.test(text);
  if(register)flags.add('binding');
  return {flags,symbols,register,callable};
}

// Retain bounded postings for rare callback names and topics, including
// uncited definitions. Do not expose raw symbols or line text as instructions.
function bindings(files:Wiki.Payload[]){
  const index=new Map();
  for(const f of files){
    const lines=f.text.split(/\r\n?|\n/u);
    if(lines.at(-1)==='')lines.pop();
    f.parsed=lines.map(parseLine);
    for(const [i,row] of f.parsed.entries())if(row)for(const name of row.symbols){
      if(!index.has(name))index.set(name,[]);
      const list=index.get(name);
      if(list?.length>=14)index.set(name,null);
      else list?.push({f,i,row});
    }
  }
  for(const [name,list] of index)
    if(!list||list.length<2||!list.some((x:Wiki.Payload)=>x.row.register))index.delete(name);
  return index;
}
function at(f:Wiki.Payload,i:number){
  const start=Math.max(1,i-1);
  return {repo:f.repo,path:f.path,start,end:Math.min(f.parsed.length,start+11)};
}
const indexOf=(f:Wiki.Payload,i:number)=>f.key+'#'+i;
function proposals(f:Wiki.Payload,index:ReturnType<typeof bindings>,roles:Map<string,number>){
  const rows=[];
  for(const [i,row] of f.parsed.entries()){
    if(!row)continue;
    const position=at(f,i),core=(name:string)=>row.flags.has(name);
    const peers=new Map();
    for(const name of row.symbols)for(const hit of index.get(name)??[]){
      if(hit.f===f&&Math.abs(hit.i-i)<10)continue;
      if(row.register===hit.row.register)continue;
      if(!name.startsWith('topic ')&&!(row.register?hit.row:row).callable)continue;
      peers.set(indexOf(hit.f,hit.i),hit);
    }
    const window=f.parsed.slice(position.start-1,position.end);
    const nearby=new Set(window.flatMap((line:Wiki.Payload)=>[...(line?.flags??[])]));
    const has=(...names:string[])=>names.some(n=>nearby.has(n));
    const peer=peers.size>0;
    const hook=(peer||core('binding'))&&has('mutate','event','derive','consume');
    const delta=core('before')&&has('compare','after')&&has('mutate','derive','event');
    const link=core('link')&&has('mutate','derive','after');
    const refresh=(core('derive')&&has('mutate','event','binding','before'))||
      core('event')&&has('consume','derive','binding');
    const retained=core('persist')&&has('mutate')&&has('consume');
    if(!hook&&!delta&&!link&&!refresh&&!retained)continue;
    // One window can show both a callback and a dependent record changing.
    // Keep all perspectives searchable without multiplying the reading cost.
    const kinds=Object.entries({delta,dependency:link,hook,retained,refresh})
      .filter(([,matches])=>matches).map(([key])=>key);
    const kind=kinds[0];
    const evidence=f.spans.filter((x:Wiki.Payload)=>x.start<=position.end&&x.end>=position.start);
    const linked=evidence.some((x:Wiki.Payload)=>[...x.rows.values()].includes('relations'));
    const status=linked?'linked':evidence.length?'other':'unseen';
    const separate=peer&&!row.register;
    const role=Math.min(3,Math.floor(Math.log2(1+(roles.get(f.role)??0))));
    const rank=Number(separate)*8+Number(hook)*2+Number(delta)*4+Number(link)*2+Number(retained)*2+
      role+Number(f.direct)*2+Number(status==='other')*2+Number(row.register&&refresh)*2+
      Number(core('binding')&&row.callable&&!row.register)*3+Number(nearby.has('before')&&has('compare'))*2+
      Number(has('guard'))+Number(has('derive'))+Number(has('event'))+Number(has('mutate'))+
      Number(has('compare'))+Number(has('before'))+Number(has('after'))+Number(has('link'))-
      Number(linked)*2;
    rows.push({i,f,position,kind,kinds,rank,status,peers:[...peers.values()],
      signals:[...nearby].sort(),related:unique(evidence.flatMap((x:Wiki.Payload)=>[...x.rows.keys()]))});
  }
  // Nearby anchors often name the same callback. Prefer a single, reasonably
  // rich source window. Keep non-adjacent sites even inside a reviewed file.
  rows.sort((a,b)=>b.rank-a.rank||a.i-b.i);
  const used=new Set(),keep=[];
  for(const x of rows)if(!used.has(x.i)){
    keep.push(x);
    for(let p=x.i-7;p<=x.i+7;p++)used.add(p);
  }
  return keep;
}

function order(rows:Wiki.Payload[],k:Wiki.Knowledge){
  const sorted=rows.sort((a,b)=>b.rank-a.rank||compare(a.f.key,b.f.key)||a.i-b.i);
  const counts=new Map();
  for(const x of sorted){
    const n=counts.get(x.f.key)??0;
    counts.set(x.f.key,n+1);
    x.rank-=Math.min(n,8)*2;
  }
  return sorted.sort((a,b)=>b.rank-a.rank).map(({f,i,position,kind,kinds,status,peers,signals,related})=>{
    const seen=new Set(),links=[];
    for(const {f:owner,i:line} of peers.sort((a:Wiki.Payload,b:Wiki.Payload)=>Number(a.f.repo===f.repo)-Number(b.f.repo===f.repo))){
      if(seen.has(owner.key))continue;
      seen.add(owner.key);
      links.push(at(owner,line));
    }
    return {id:'P-'+digest([k.snapshot_id,f.key,i]).slice(0,16),kind,kinds,status,...position,line:i+1,
      tasks:unique([ ...f.tasks,...peers.flatMap((x:Wiki.Payload)=>x.f.tasks)]).sort(),signals,links,related};
  });
}
export function propagationIndex(project:Wiki.Project,{knowledge:k,evidence:e}:Pick<Wiki.Bundle,"knowledge"|"evidence">){
  if(!e.product?.plan?.tasks||k.snapshot_id!==project.snapshot.snapshot_id||e.snapshot?.snapshot_id!==k.snapshot_id)
    throw Error('追踪跨功能影响需要同一快照的生产代码与全产品计划');
  const tasks=new Set([...e.product.plan.tasks.map((t:Wiki.Payload)=>t.id),'connections']);
  const files=sourceFiles(project,e.product.plan,k,e);
  const index=bindings(files);
  const roles=new Map();
  for(const f of files)if(f.spans.some(x=>[...x.rows.values()].includes('relations')))
    roles.set(f.role,(roles.get(f.role)??0)+1);
  const rows=order(files.flatMap(f=>proposals(f,index,roles)),k);
  return function get({task,focus,id,start=1,limit=20}:{task?:string;focus?:string;id?:string;start?:number;limit?:number}={}){
    if(task!=null&&!tasks.has(task))throw Error('未知任务');
    if(focus!=null&&!Object.hasOwn(prompts,focus))throw Error('方向须为 '+Object.keys(prompts).join('、'));
    if(!Number.isSafeInteger(start)||start<1||!Number.isSafeInteger(limit)||limit<1||limit>200)
      throw Error('起点须为正整数，单次返回 1 至 200 个片段');
    const found=rows.filter(x=>(task==null||x.tasks.includes(task)||task==='connections'&&x.tasks.length>1)&&
      (focus==null||x.kinds.includes(focus)));
    const header={format:'propagation.v1',build_id:k.build_id,snapshot_id:k.snapshot_id,total:found.length,note,
      counts:Object.fromEntries(Object.keys(prompts).map(key=>[key,found.filter(x=>x.kinds.includes(key)).length]))};
    if(id!=null){
      const row=found.find(x=>x.id===id);
      if(!row)throw Error('线索不在此次查漏范围');
      return structuredClone({...header,question:prompts[focus??row.kind],item:row});
    }
    const items=found.slice(start-1,start-1+limit).map(x=>({...x,links:x.links.slice(0,2),link_count:x.links.length,
      related:x.related.slice(0,5),related_count:x.related.length}));
    return structuredClone({...header,start,items,prompts,next_start:start+limit<=found.length?start+limit:null});
  } as Wiki.PagedReader<{item:Wiki.Payload;question:string}>;
}
