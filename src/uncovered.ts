import type * as Wiki from '../shared/knowledge.ts';
// Walk from source to the Wiki even when a whole object or failure is absent.
// No product terms, language dispatch or inferred facts. Terms and offsets
// come from the selected snapshot. Only the fixed search vocabulary is shown.
import {unique,dimensions} from './source.ts';

const words=(items:string)=>new Set(items.split(' '));
const signals:Wiki.Payload={
  objects:words('unique cascade references constraint primary identity identifier foreign nullable expiry expires defaults persisted schema relationship required 主键 约束 关联 默认值 必填 唯一'),
  impacts:words('publish subscribe notify enqueue dispatch invalidate refresh rollback remove delete revoke reset destroy clear detach restore synchronize emit cascade expire consume update insert 推送 删除 回滚 更新 失效 清除'),
  exceptions:words('denied forbidden unauthorized invalid conflict disabled expired failure failed reject rejected retry fallback rollback cancel cancelled canceled unavailable aborted duplicate exceeded notfound missing unsupported exception 拒绝 失败 过期 重试 冲突 禁用 回退 取消 不可用 超限 重复')
};
const strong=words('unique cascade foreign constraint primary conflict forbidden rollback denied retry expired revoke rejected unsupported invalidate required 主键 过期 唯一 冲突 失败 回滚');
const phrases=unique(Object.values(signals).flatMap(group=>[...group].filter(w=>/\p{Script=Han}/u.test(w))));
const key=(repo:string,path:string)=>JSON.stringify([repo,path]);

// Keep separate contiguous runs. Crossing a cited line must not hide a gap
// elsewhere in the very same file. The reader may expand a run via packet.
export function uncoveredRegions(project:Wiki.Project,{knowledge:k,evidence:e}:Pick<Wiki.Bundle,"knowledge"|"evidence">,tokenize:(s:string)=>string[]) {
  const used=new Set(dimensions.flatMap(d=>k[d].flatMap(row=>row.evidence_ids)));
  const citations=Map.groupBy(e.evidence.filter(x=>used.has(x.id)),x=>key(x.repo,x.path));
  const roots=new Map();
  for(const task of e.product!.plan.tasks) for(const {repo,path} of task.roots){
    const id=key(repo,path);
    if(!roots.has(id))roots.set(id,new Set());
    roots.get(id).add(task.id);
  }
  const result:Wiki.Payload[]=[];
  for(const [repo,s] of Object.entries(project.sources)) for(const [path,body] of s.files) {
    const refs=citations.get(key(repo,path))??[];
    const segments=path.split('/');
    const tasks=unique(segments.flatMap((_,i)=>[...(roots.get(key(repo,segments.slice(0,i+1).join('/')))??[])])).sort();
    if(!tasks.length)continue;
    const lines=body.split(/\r\n?|\n/);
    const cited=new Uint8Array(lines.length);
    for(const {lines:[start,end]} of refs)cited.fill(1,start-1,end);
    let run:Wiki.Payload|undefined;
    const flush=()=>{
      if(!run)return;
      const terms=[...run.terms].sort();
      const focus=Object.keys(signals).filter(f=>terms.some(t=>signals[f].has(t)));
      const rank=focus.length+Math.min(3,terms.length)+Number(terms.some(t=>strong.has(t)))+Number(!refs.length);
      result.push({repo,path,start:run.start,end:run.end,tasks,focus,terms,uncited_file:!refs.length,rank});
      run=undefined;
    };
    for(const [i,line] of lines.entries()){
      if(cited[i]||line.length>2000){flush();continue;}
      const at=i+1;
      if(run&&(at-run.start>=12||at-run.end>3))flush();
      const tokens=tokenize(line);
      if(/\p{Script=Han}/u.test(line))for(const w of phrases)if(line.includes(w))tokens.push(w);
      for(const name of tokens){
        if(!signals.objects.has(name)&&!signals.impacts.has(name)&&!signals.exceptions.has(name))continue;
        run??={start:at,terms:new Set()};
        run.terms.add(name);
        run.end=at;
      }
    }
    flush();
  }
  result.sort((a,b)=>b.rank-a.rank||a.repo.localeCompare(b.repo,'en')||
    a.path.localeCompare(b.path,'en')||a.start-b.start);
  // A family of repeated message catalogs or generated layouts should not
  // crowd unrelated files off the first page. Never discard the other hits.
  const counts=new Map();
  const take=(id:string)=>{const n=counts.get(id)??0;counts.set(id,n+1);return n;};
  for(const row of result) {
    const sameFile=take(key(row.repo,row.path));
    const samePattern=take(JSON.stringify([row.repo,row.path.split('/').at(-1),row.terms]));
    row.repeat=Math.max(sameFile,samePattern);
  }
  return result.sort((a,b)=>a.repeat-b.repeat);
}

export function listUncovered(rows:Wiki.Payload[],k:Wiki.Knowledge,taskIDs:Wiki.Payload,{task,focus,start=1,limit=30}:{task?:string;focus?:string;start?:number;limit?:number}={}) {
  if(task!=null&&task!=='connections'&&!taskIDs.includes(task))throw Error('未知任务');
  if(focus!=null&&!Object.hasOwn(signals,focus))throw Error('片段查漏只支持 objects、impacts、exceptions');
  if(!Number.isSafeInteger(start)||start<1||!Number.isSafeInteger(limit)||limit<1||limit>200)
    throw Error('起点须为正整数，单次返回 1 至 200 个片段');
  const matches=rows.filter(x=>(!task||x.tasks.includes(task)||(task==='connections'&&x.tasks.length>1))&&
    (!focus||x.focus.includes(focus)));
  return {format:'uncovered.v1',snapshot_id:k.snapshot_id,build_id:k.build_id,start,total:matches.length,
    totals:Object.fromEntries(Object.keys(signals).map(f=>[f,matches.filter(x=>x.focus.includes(f)).length])),
    items:structuredClone(matches.slice(start-1,start-1+limit))};
}
