import type * as Wiki from '../shared/knowledge.ts';
// Some apps have no local API specification. Compare operations that the
// source host actually identified, without assuming route ownership, deployment
// prefixes, endpoint direction or a correspondence between business entities.
import {unique} from './source.ts';

function route(operation:string){
  const match=/^(GET|POST|PUT|PATCH|DELETE|OPTIONS|HEAD|TRACE)[ \t]+(\/(?!\/)[^?#\s]*)(?:[?#]\S*)?$/i.exec(operation.trim());
  if(!match||/[\\]/u.test(match[2]))return null;
  const parts=match[2].split('/');
  // Do not decode or fold case. A concrete id must not be equated to an
  // unconstrained placeholder. Retain variants on the individual record.
  const pieces=parts.map(segment=>
    /^(?:\$\{[\w.-]+\}|\{[\w.-]+\}|:[\w.-]+|<(?:\w+:)?[\w.-]+>)$/u.test(segment)?'{}':segment);
  if(pieces.some(s=>s==='.'||s==='..'||(s!=='{}'&&/[{}<>]/u.test(s))))return null;
  return match[1].toUpperCase()+' '+pieces.join('/').replace(/([^/])\/$/u,'$1');
}

const questions=[
  '对照两端代码，确认请求来源、实际接收方、部署前缀、路径参数及尾斜杠。相似路径也可能分属于不同产品入口。',
  '分别核查调用者、对象标识、参数与默认值，检查响应、消费和失败出口。不能用同一路径推断调用已成功。',
  '回查时是否读了本地缓存？同一写入是否可由不同端消费？未发现匹配项时从生产源码复核另一端。'
];

export function handoffIndex({knowledge:k,evidence:e}:Pick<Wiki.Bundle,"knowledge"|"evidence">){
  if(!e.product||k.build_id!==e.build_id||k.snapshot_id!==e.snapshot.snapshot_id)
    throw Error('交接核查需要同一快照和构建');
  const {origin,report}=e.product;
  const locations=new Map(e.evidence.map(({id,repo,path,lines})=>[id,{evidence_id:id,repo,path,start:lines[0],end:lines[1]}]));
  const actions=new Map(k.behaviors.map(x=>[x.id,x]));
  const all=new Map();
  for(const x of k.interactions){
    const sources=x.evidence_ids.map(id=>locations.get(id));
    const tasks=unique(origin[x.id]??[]),repos=unique(sources.map(s=>s!.repo));
    const key=route(x.operation);
    all.set(x.id,{x,key,tasks,repos,sources});
  }
  const byRoute=Map.groupBy([...all.values()].filter(r=>r.key),r=>r.key);
  const groups=Array.from(byRoute,([key,rows])=>{
    const repos=unique(rows.flatMap(r=>r.repos)),tasks=unique(rows.flatMap(r=>r.tasks));
    const checks=[];
    if(repos.length>1)checks.push('multiple_repos');
    if(tasks.length>1)checks.push('cross_task');
    if(rows.length===1)checks.push('single_operation');
    if(rows.some(r=>r.repos.length>1))checks.push('mixed_sources');
    if(new Set(rows.map(r=>r.x.operation)).size>1)checks.push('variants');
    const summary={route:key,tasks,repos,checks,count:rows.length,example_id:rows[0].x.id};
    return {summary,rows};
  });
  const rank=({summary:s}:Wiki.Payload)=>Number(s.tasks.length>1)*4+Number(s.repos.length>1)*2+Number(s.count>1);
  groups.sort((a,b)=>rank(b)-rank(a)||b.rows.length-a.rows.length);
  const detail=({x,tasks,repos,sources}:Wiki.Payload)=>{
    const {id,behavior_id,operation,sender,receiver,mode,correlation,mapping,result}=x;
    const b=actions.get(behavior_id);
    return {id,behavior_id,action:b?.action,capability_id:b?.capability_id,operation,sender,receiver,mode,
      correlation,mapping,result,tasks,repos,sources};
  };
  return function handoffs({task,subject,start=1,limit=30}:{task?:string;subject?:string;start?:number;limit?:number}={}){
    if(!Number.isSafeInteger(start)||start<1||!Number.isSafeInteger(limit)||limit<1||limit>200)
      throw Error('起点须为正整数，单次返回 1 至 200 项');
    if(task!=null&&task!=='connections'&&!report.tasks.some((t:Wiki.Payload)=>t.task===task))throw Error('未知任务');
    if(subject!=null&&!all.has(subject))throw Error('交接核查需指定本构建的交互');
    const matches=({tasks,repos}:Wiki.Payload)=>task==null||tasks.includes(task)||(task==='connections'&&(tasks.length>1||repos.length>1));
    const selected=groups.filter(g=>matches(g.summary));
    const other=[...all.values()].filter(x=>!x.key&&matches(x));
    const summary={format:'handoffs.v1',snapshot_id:k.snapshot_id,build_id:k.build_id,
      scope:'只比较已建档的 HTTP 方法与根相对路径。忽略查询、片段和单个尾斜杠，合并整段占位符。仓库按证据归属统计。按任务选组后保留其他端。均为线索，不能证明跨仓调用、语义相同或已覆盖。',
      questions,groups:selected.length,cross_task:selected.filter(g=>g.summary.tasks.length>1).length,
      multiple_repos:selected.filter(g=>g.summary.repos.length>1).length,
      skipped:other.length};
    const group=subject==null?null:selected.find(g=>g.summary.route===all.get(subject).key);
    // A non-HTTP operation can be inspected individually but is never paired.
    const rows=subject==null?selected:group?.rows??other.filter(r=>r.x.id===subject);
    const total=rows.length;
    const items=rows.slice(start-1,start-1+limit).map(r=>subject==null?r.summary:detail(r));
    return structuredClone({...summary,selected:group?.summary,total,start,next_start:start+limit<=total?start+limit:null,items});
  };
}
