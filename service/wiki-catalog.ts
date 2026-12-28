import type {Id,Kind} from '../shared/domain.ts';
import type {Metadata,Behavior,Knowledge,Index,IndexedFact} from './engine.ts';
import type {ToolInput} from './wiki-tools.ts';
import {ensure} from './util.ts';

export type Paging={start?:number;limit?:number};
export interface Page<T> {
  total:number; start:number; results:T[]; truncated:boolean; next_start?:number;
  filtered_out?:number; interpretation?:string; missing_ids?:string[]
}
export interface RelatedPreview {id:string;by:string;via?:string;title?:string;body:string}
export interface Hit extends Id,Partial<Omit<Metadata,"id">> {
  title:string;type:string;actor?:string;entry?:string;rank:number;position:number;matches:{term:string;by:string}[]
  quote?:{id:string;body:string};
  refs?:{from_id:string;to_id:string}|{behavior_id:string};
  preview?:{summary?:string;nearby:RelatedPreview[]};
}

const types={feature:'capabilities',object:'objects',journey:'journeys'} as const;
const titles={feature:'功能',object:'对象',journey:'旅程'};
type Primary=keyof typeof types;
const kinds=Object.keys(types) as Primary[];
const byType=new Map<string,Primary>(kinds.map(kind=>[types[kind],kind]));
const distinct=<T>(items:T[])=>[...new Set(items)];
export const normalize=(s:string)=>s.normalize('NFKC').trim().toLowerCase();

// Page between facts only. A rule, a step with all outgoing edges or a causal path stays intact.
export function page<T>(rows:readonly T[],params:Paging):Page<T>;
export function page<T,U>(rows:readonly T[],params:Paging,project:(row:T)=>U):Page<U>;
export function page<T,U>(rows:readonly T[],{start=1,limit=5}:Paging,project?:(row:T)=>U):Page<T|U> {
  const results=[];
  let size=0;
  for(const row of rows.slice(start-1,start-1+limit)) {
    const item=project?project(row):row;
    size+=JSON.stringify(item).length;
    if(results.length&&size>14000)break;
    results.push(item);
  }
  const next=start+results.length,truncated=next<=rows.length;
  return {total:rows.length,start,truncated,...(truncated&&{next_start:next}),results};
}

export function citation<T extends object>({evidence_ids=[],...item}:T & {evidence_ids?:string[]}) {
  return {...item,evidence_ids:evidence_ids.slice(0,2),evidence_count:evidence_ids.length};
}

// Reverse references refer only to this build. Never join two objects by name.
export function catalog(k:Knowledge,index:Index) {
  const get=(id:string)=>index.get(id)!.row;
  const kindOf=(id:string)=>byType.get(index.get(id)?.type??"")??'detail';
  const actions=new Map<string,Set<Behavior>>();
  function attach(id:string,b:Behavior) {
    if(!actions.has(id))actions.set(id,new Set());
    actions.get(id)!.add(b);
  }
  for(const b of k.behaviors) {
    const dependencies=(get(b.context_id).data_dependencies??[]).filter(d=>d.behavior_id===b.id&&d.object_id);
    for(const id of [b.id,b.capability_id,b.object_id,b.context_id,...b.rule_ids,
      ...(b.effects??[]).map(x=>x.object_id),...dependencies.map(d=>d.object_id!)])attach(id,b);
  }
  for(const item of k.interactions)for(const id of [item.id,...item.rule_ids])attach(id,get(item.behavior_id) as Behavior);
  for(const j of k.journeys)for(const step of j.steps)attach(j.id,get(step.behavior_id) as Behavior);
  const actionsFor=(id:string)=>[...actions.get(id)??[]];
  const hasActor=(id:string,actor:string)=>[get(id).actor,...actionsFor(id).map(b=>get(b.context_id).actor)]
    .some(name=>name&&normalize(name).includes(normalize(actor)));
  const domains=(row:IndexedFact)=>row.domain?[row.domain]:distinct(actionsFor(row.id).map(b=>get(b.capability_id).domain!));
  const counts=Object.fromEntries(kinds.map(kind=>[kind,k[types[kind]].length]));

  function card(row:IndexedFact,{domain,actor}:{domain?:string;actor?:string}={}) {
    const {id,basis,gaps,depth}=row,kind=kindOf(id),type=kind==='detail'?index.get(id)!.type:types[kind];
    const common={id,kind,type,basis,depth,gaps};
    if(kind==='feature'&&row.entries&&row.feature_path)return {...common,title:row.name,domain:row.domain,feature_path:row.feature_path,entry:row.entries[0],
      summary:row.goals?.[0]?.goal??[...row.feature_path,row.entries[0]].filter(Boolean).join(' · ')};
    if(kind==='object'){
      const linked=actionsFor(id).filter(b=>(!domain||get(b.capability_id).domain===domain)&&
        (!actor||normalize(get(b.context_id).actor!).includes(normalize(actor))));
      const features=distinct(linked.map(b=>b.capability_id));
      // Show one identifying entry rather than concatenating overlapping feature names.
      const example=linked.toSorted((a,b)=>Number(!!b.rule_ids.length)-Number(!!a.rule_ids.length)||
        get(a.capability_id).name!.length-get(b.capability_id).name!.length)[0];
      return {...common,title:row.name,entry:example?.entry,feature_id:example?.capability_id,
        summary:example?distinct([get(example.capability_id).name,example.entry]).join(' · '):row.identity!.join(' · '),
        feature_count:features.length};
    }
    if(kind==='journey')return {...common,title:row.goal,summary:row.start+' → '+row.end,step_count:row.steps!.length};
    return {...common,type:index.get(id)!.type,title:row.action??row.operation??row.actor??row.reason??row.subject};
  }

  function browse(opts:ToolInput<'wiki_browse'>) {
    const {kind,domain,group_by}=opts;
    if(group_by) {
      ensure(!kind&&!domain,'group_by=domain 单独使用，选定域后用 domain 和 kind 查询');
      const groups=new Map();
      for(const key of kinds)for(const row of k[types[key]])for(const name of domains(row)) {
        if(!groups.has(name))groups.set(name,{domain:name,feature:0,object:0,journey:0});
        groups.get(name)[key]++;
      }
      return {counts,interpretation:'对象和旅程按关联行为归域，可以跨域。无域记录请从全库分类查找。',...page([...groups.values()],opts)};
    }
    const rows=(key:Primary):IndexedFact[]=>domain?k[types[key]].filter(r=>domains(r).includes(domain)):k[types[key]];
    if(kind) {
      const items=rows(kind);
      const ranked=kind==='feature'?items.toSorted((a,b)=>Number(a.depth==='inventory')-Number(b.depth==='inventory')):items;
      return {counts,kind,domain,...page(ranked,opts,row=>card(row,opts))};
    }
    const entries=kinds.map(key=>{
      const count=rows(key).length;
      return {kind:key,title:titles[key],count,status:!counts[key]?'not_collected':count?'ok':'not_found'};
    });
    return {counts,domain,...page(domain&&entries.every(x=>!x.count)?[]:entries,opts)};
  }

  function matches(ordered:Hit[],opts:Paging & {kind?:Kind;actor?:string}) {
    const classify=(r:Id)=>kindOf(r.id);
    const groups=Object.fromEntries(['feature','object','journey','detail'].map(kind=>[kind,0]));
    for(const r of ordered)groups[classify(r)]++;
    const primary=ordered.filter(r=>classify(r)!=='detail');
    const items=opts.kind?ordered.filter(r=>classify(r)===opts.kind):primary.length?primary:ordered;
    const preview=({id,title,type,matches,actor,entry,quote,refs,preview:focus}:Hit)=>{
      const row=card(get(id),opts);
      if(focus){
        const {basis,depth,gaps,kind}=row;
        const path='feature_path' in row?row.feature_path:undefined;
        return {id,kind,type,title,matches,actor,basis,depth,gaps,refs,
          domain:'domain' in row?row.domain:undefined,
          feature_path:path?.length===1&&path[0]===title?undefined:path,
          entry:entry??('entry' in row?row.entry:undefined),
          summary:focus.summary,...(focus.nearby.length&&{nearby:focus.nearby})};
      }
      return {...row,type,title,actor,entry:('entry' in row?row.entry:undefined)??entry,matches,
        ...(quote&&{quote}),...(refs&&{refs})};
    };
    const extra=!opts.kind&&primary.length&&groups.detail?ordered.find(r=>classify(r)==='detail'):null;
    return {groups,...(extra&&{detail_hint:{id:extra.id,type:extra.type,title:extra.title,
      message:'另有明细命中。以相同检索词和 kind=detail 查询全部规则、行为、接口等记录。'}}),
      ...page(items,opts,preview)};
  }
  return {card,counts,browse,matches,kindOf,hasActor,actionsFor};
}
