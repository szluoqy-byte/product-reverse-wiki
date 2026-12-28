import type {z} from 'zod';
import type {Dimension,Library,Version} from '../shared/domain.ts';
import type {Workspace} from './workspace.ts';
import type {Evidence,Knowledge,Index,IndexedFact,Lookup,Story} from './engine.ts';
import type {ToolInput} from './wiki-tools.ts';
import type {Paging,Page,Hit} from './wiki-catalog.ts';
import type {ViewParams} from './wiki-consumer.ts';
import {readBuild as loadBuild,queries} from './engine.ts';
import {matchStatements} from '../src/statements.ts';
import {contract} from '../src/boundary.ts';
import {dimensions} from '../src/source.ts';
import {searchTerms} from '../src/views.ts';
import {ensure,readJSON} from './util.ts';
import {tools,legacyTools} from './wiki-tools.ts';
import {catalog as makeCatalog,normalize,page,citation} from './wiki-catalog.ts';
import {readEntry,neighbors} from './wiki-consumer.ts';
import type {Discovery} from './wiki-discovery.ts';
import {jointSearch} from './wiki-joint.ts';
import exampleTerms from '../examples/wiki-terms.json' with {type:'json'};

type Glossary=Map<string,Map<string,string>>;
type Get=(id:string)=>IndexedFact;
type LinkRow={id?:string;behavior_id?:string;reader?:string;readers?:string[];reader_count?:number};

const matchRank=['id','exact','title','title_terms','condition','text','all_terms'];
const linkable=new Set(['behaviors','capabilities','objects','journeys']);

// Only presentation aliases. They may locate a record, never create a fact.
export function glossary(file?:string) {
  const extra=file?readJSON<Record<string,unknown>>(file):{};
  const result:Glossary=new Map();
  for(const groups of [exampleTerms,extra]) {
    ensure(groups&&typeof groups==='object'&&!Array.isArray(groups),'术语表应按知识库分组');
    for(const [key,entries] of Object.entries(groups)) {
      ensure(entries&&typeof entries==='object'&&!Array.isArray(entries),'每个库的术语应为键值对');
      const map=result.get(key)??new Map<string,string>();
      for(const [term,alias] of Object.entries(entries)) {
        ensure(term.trim()&&typeof alias==='string'&&alias.trim()&&alias.length<=180,'术语需对应一个查询词');
        map.set(normalize(term),alias.trim());
      }
      result.set(key,map);
    }
  }
  return result;
}

function openPublished(db:Workspace,lib:Library,v:Version) {
  const {knowledge:k,evidence:e,manifest}=loadBuild(db.dir(lib),v.id);
  ensure(k.snapshot_id===v.snapshot&&e.snapshot.snapshot_id===v.snapshot&&e.build_id===v.id&&
    e.snapshot.product===lib.product,'构建与知识库不匹配，请联系维护者',422);
  const meta={
    library_id:lib.id,library:lib.name,build_id:k.build_id,snapshot_id:k.snapshot_id,
    version:v.label,scope:k.scope,origin:e.origin,runtime_observed:e.snapshot.runtime_observed,
    release_verified:e.snapshot.release_verified===true,...contract(k)
  };
  return {k,e,meta,manifest};
}

function baselines(db:Workspace,opts:ToolInput<'wiki_list_baselines'>) {
  const list=[];
  for(const lib of db.state.libraries) {
    if(lib.archived||!lib.current||(opts.library_id&&lib.id!==opts.library_id))continue;
    if(opts.product&&![lib.name,lib.product,lib.id].some(x=>normalize(x).includes(normalize(opts.product!))))continue;
    for(const v of lib.versions)if(v.label&&(opts.history||v.id===lib.current))list.push({lib,v});
  }
  list.sort((a,b)=>Number(b.lib.current===b.v.id)-Number(a.lib.current===a.v.id)||b.v.releasedAt!.localeCompare(a.v.releasedAt!));
  return page(list,opts,({lib,v})=>{
    const {meta,e,manifest}=openPublished(db,lib,v);
    return {...meta,current:v.id===lib.current,published_at:v.releasedAt,
      repos:Object.entries(e.snapshot.repos).map(([id,r])=>({id,commit:r.commit,selected:manifest.coverage[id]?.selected,
        include_count:r.include.length,exclude_count:r.exclude?.length??0})),
      gap_count:v.gapCount,counts:v.counts};
  });
}

function search(k:Knowledge,e:Evidence,opts:ToolInput<'wiki_search'> & {type?:string},
  aliases:Map<string,string>|undefined,get:Get,catalog:ReturnType<typeof makeCatalog>|null,index:Index,rank:Discovery) {
  const terms=new Set(opts.terms);
  for(const term of opts.terms) {
    const alternative=aliases?.get(normalize(term));
    if(alternative)terms.add(alternative);
  }
  const names=[...terms],matches=new Map<string,Hit>();
  const counts=[];
  for(const [i,rows] of searchTerms(k,e,names).entries()) {
    let count=0;
    for(const [position,record] of rows.entries()) {
      if(opts.type&&opts.type!==record.type)continue;
      const row=get(record.id);
      const context=row.context_id?get(row.context_id):row;
      if(opts.actor&&!(catalog?catalog.hasActor(record.id,opts.actor):normalize(context.actor??'').includes(normalize(opts.actor))))continue;
      count++;
      // Prefer the action itself over a setting or an alias that mentions it.
      const title=normalize(record.title),term=normalize(names[i]);
      const rank=matchRank.indexOf(record.match)*100+(record.depth==='detailed'?0:5)+
        (title.startsWith(term)?0:title.includes(term)?1:2);
      const best=matches.get(record.id);
      const hit={term:names[i],by:record.match};
      if(best)best.matches.push(hit);
      if(!best||rank<best.rank) {
        const {match,...summary}=record;
        matches.set(record.id,{...summary,entry:row.entry??row.entries?.[0],actor:context.actor,
          matches:best?.matches??[hit],rank,position});
      }
    }
    counts.push({term:names[i],expanded:!opts.terms.includes(names[i]),count});
  }
  const ordered=[...matches.values()].sort((a,b)=>a.rank-b.rank||b.matches.length-a.matches.length||a.position-b.position);
  if(catalog) {
    const hits=rank({ordered,index,terms:names,limit:opts.limit,sources:e.evidence,statements:e.product?.statements??[],
      allowed:id=>!opts.actor||catalog.hasActor(id,opts.actor)});
    for(const h of hits)if(!matches.has(h.id))for(const m of h.matches){
      const count=counts.find(c=>c.term===m.term);
      if(count)count.count++;
    }
    return {terms:counts,...catalog.matches(hits,opts)};
  }
  return {terms:counts,...page(ordered,opts,({rank,position,...entry})=>citation(entry))};
}

function behavior(opts:ViewParams,lookup:Lookup,get:Get) {
  const view=opts.view??'actions';
  ensure(!opts.field||view==='rules','field 仅适用于 rules 视图');
  if(['conditions','data','lifecycle'].includes(view)) {
    const result=lookup('explain',view);
    return {interpretation:result.interpretation,...page(result.results,opts)};
  }
  if(view==='record') {
    const {preparation,check,...record}=get(opts.id) as IndexedFact & {preparation?:unknown;check?:unknown};
    return page([citation(record)],opts);
  }
  const {sections:s}=lookup('describe').results[0];
  const interfaces=s.interactions??[],actions=s.behaviors??[];
  if(view==='interfaces')return page(interfaces,opts,citation);
  if(view==='rules') {
    const all=s.rules??[];
    const rules=all.filter(r=>!opts.field||[r.subject,r.field?.field_id,r.when,r.effect].some(x=>x&&normalize(x).includes(normalize(opts.field!))));
    const output=page(rules,opts,r=>({
      ...citation(r),behavior_ids:actions.filter(b=>b.rule_ids.includes(r.id)).map(b=>b.id),
      interaction_ids:interfaces.filter(x=>x.rule_ids.includes(r.id)).map(x=>x.id)
    }));
    if(rules.length<all.length) {
      output.filtered_out=all.length-rules.length;
      output.interpretation='按字段文本筛选，可能遗漏组合约束。去掉 field 可查该入口的完整规则。';
    }
    return output;
  }
  return page(actions,opts,b=>{
    const c=get(b.context_id),obj=get(b.object_id);
    return {...citation(b),capability:get(b.capability_id).name,
      actor:c.actor,prerequisites:c.prerequisites,configuration:c.configuration,
      conditions:c.conditions?.filter(t=>t.behavior_id===b.id),context_gaps:c.gaps,
      object:obj.name,identity:obj.identity,
      interfaces:interfaces.filter(x=>x.behavior_id===b.id).map(x=>({id:x.id,operation:x.operation})),
      journeys:(s.journeys??[]).filter(j=>j.steps.some(step=>step.behavior_id===b.id)).map(j=>j.id)};
  });
}

function impact(opts:ViewParams,lookup:Lookup) {
  if(opts.view==='causes'){
    const {interpretation,results}=lookup('explain','causes');
    return {interpretation,...page(results,opts)};
  }
  if(opts.view==='objects') {
    const {interpretation,results}=lookup('impact');
    const rows=results.flatMap(({object,operations})=>operations.map(op=>({
      object_id:object.id,object:object.title,...citation(op)
    })));
    return {interpretation,...page(rows,opts)};
  }
  const related=lookup('related').results;
  return {interpretation:'路径保留原始方向。共用表单、规则或对象是关联线索，因果证据另查 causes。',
    ...page(related,opts,r=>({...citation(r),paths:r.paths.map(citation)}))};
}

function journey(j:Story) {
  const {steps,check,verification_path,...data}=j;
  return {...citation(data),steps:steps.map(s=>({
    step_id:s.step_id,behavior_id:s.behavior_id,actor:s.context.actor,entry:s.behavior.entry,action:s.behavior.action,
    needs:s.needs,carry:s.carry,next:s.next,after:s.behavior.after,basis:s.behavior.basis,gaps:s.behavior.gaps
  }))};
}

function sources(e:Evidence,opts:Paging & {id:string|string[]},get:(key:string)=>IndexedFact|undefined) {
  const requested=new Set([opts.id].flat());
  const refs=new Map<string,string[]>(),found=new Set<string>();
  for(const id of requested) {
    for(const key of get(id)?.evidence_ids??[id]) {
      if(!refs.has(key))refs.set(key,[]);
      refs.get(key)!.push(id);
    }
  }
  // Surface at least one source per requested ID before a long journey consumes the page.
  const first=[],rest=[];
  for(const row of e.evidence) {
    const ids=refs.get(row.id);
    if(!ids)continue;
    if(ids.some(id=>!found.has(id)))first.push(row);
    else rest.push(row);
    for(const id of ids)found.add(id);
  }
  return {missing_ids:[...requested].filter(id=>!found.has(id)),
    ...page([...first,...rest],{limit:10,...opts},({id,repo,path,lines,anchor,url})=>({
      id,for_ids:refs.get(id),repo,path,commit:e.snapshot.repos[repo].commit,lines,anchor,
      ...(/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/blob\/[0-9a-f]{40}\//.test(url??'')&&{url})
    }))};
}

type Definitions=Record<string,{inputSchema:z.ZodObject}>;
type RequestOf<T extends Definitions>={
  [N in keyof T]:{tool:N; opts:z.output<T[N]['inputSchema']>}
}[keyof T];
type WikiRequest=RequestOf<typeof tools>|RequestOf<typeof legacyTools>;

function parseRequest(tool:string,input:object,legacy:boolean):WikiRequest {
  const definitions:Record<string,{inputSchema:z.ZodObject}>=legacy?legacyTools:tools;
  ensure(Object.hasOwn(definitions,tool),'未找到查询工具',404);
  const parsed=definitions[tool].inputSchema.safeParse(input);
  if(!parsed.success) {
    const issue=parsed.error.issues[0];
    ensure(false,'请检查查询参数 '+issue.path.join('.')+' '+issue.message);
  }
  // The selected schema establishes the discriminated tool / payload pair.
  return {tool,opts:parsed.data} as WikiRequest;
}

export function readWiki(db:Workspace,name:string,input:unknown,terms:Glossary,base:string,legacy=false,rank:Discovery=jointSearch) {
  ensure(input && typeof input==='object'&&!Array.isArray(input),'请提交 JSON 对象');
  // Preserve the original HTTP names and explicit type filters for older clients.
  legacy=legacy||!Object.hasOwn(tools,name)||(name==='wiki_search'&&Object.hasOwn(input,'type'));
  const {tool,opts}=parseRequest(name,input,legacy);
  if(tool==='wiki_list_baselines') {
    const data=baselines(db,opts);
    return {tool,status:data.total?(data.results.length?'ok':'page_out_of_range'):'no_published_baseline',...data};
  }

  const lib=db.state.libraries.find(item=>item.id===opts.library_id&&!item.archived);
  const v=lib?.versions.find(item=>item.id===opts.build_id&&item.label);
  ensure(lib?.current&&v,'无可读的已发布版本，请重新查询 wiki_list_baselines',404);
  const {k,e,meta}=openPublished(db,lib,v);
  const index:Index=new Map();
  for(const type of dimensions as Dimension[])for(const row of k[type])index.set(row.id,{row,type});
  const get:Get=id=>{
    const entry=index.get(id);
    ensure(entry,'知识条目引用无效',422);
    return entry.row;
  };
  const reader=(id:string)=>base+'/read/'+lib.id+'/'+v.id+'#'+encodeURIComponent(id);
  const id='id' in opts&&typeof opts.id==='string'?opts.id:'';
  const lookup=queries(k,e,id);
  const entry=index.get(id),record=entry?.row;
  const directory=legacy?null:makeCatalog(k,index);
  const ctx=()=>{ensure(directory&&record,'未找到知识条目',404);return {catalog:directory,get,lookup,record,describe:()=>lookup('describe').results[0].sections};};
  const result:Record<string,unknown>={tool,...meta,gaps:k.gaps};
  if(record) {
    const type=entry.type;
    result.subject=citation({id:record.id,type,basis:record.basis,depth:record.depth,gaps:record.gaps,evidence_ids:record.evidence_ids,
      ...(linkable.has(type)&&{reader:reader(record.id)})});
  }
  if('view' in opts&&opts.view)result.view=opts.view;
  let data:Page<object>,empty='no_links';
  let statementHits=0;
  if(tool==='wiki_browse'||tool==='wiki_search') {
    data=tool==='wiki_browse'?directory!.browse(opts):search(k,e,opts,terms.get(lib.id),get,directory,index,rank);
    // A freestanding statement has neither a verified actor link nor
    // membership in the feature/object/journey catalog. Respect filters.
    if(tool==='wiki_search'&&!legacy&&!opts.actor&&(!('kind' in opts)||!opts.kind||opts.kind==='detail')&&e.product?.statements?.length){
      const extra=matchStatements(e,opts.terms,true);
      if(extra.length){
        const evidence=new Map(e.evidence.map(x=>[x.id,x]));
        const section=page(extra,opts,row=>({
          id:row.id,body:row.body,indexed:false,evidence_ids:row.evidence_ids,
          sources:row.evidence_ids.map(id=>{
            const {repo,path,lines}=evidence.get(id)!;
            return {repo,path,commit:e.snapshot.repos[repo].commit,lines};
          })
        }));
        result.independent_statements=section;
        statementHits=section.results.length;
        if(!section.results.length)empty='page_out_of_range';
      }
    }
    if(empty!=='page_out_of_range')empty='kind' in opts&&opts.kind&&directory?.counts[opts.kind]===0?'not_collected':'not_found';
  } else if(tool==='wiki_trace') {
    data=sources(e,opts,key=>index.get(key)?.row);
    if(Array.isArray(opts.id))result.subject={type:'batch',ids:opts.id};
    else if(!record&&data.total)result.subject={type:'evidence',id:opts.id};
    if(!record)empty='not_found';
  } else if(!record) {
    data=page([],opts);
    empty='not_found';
  } else if(tool==='wiki_read') {
    data=readEntry(ctx(),opts,o=>behavior(o,lookup,get),()=>journey(lookup('journey').results[0]));
    empty=opts.step_id?'not_found':record.depth==='inventory'?'inventory_only':'no_facts';
  } else if(tool==='wiki_related') {
    data=neighbors(ctx(),opts,o=>impact(o,lookup));
    const kinds:Record<string,string>={features:'feature',objects:'object',journeys:'journey'};
    const kind=kinds[opts.relation??''];
    if(directory!.counts[kind]===0)empty='not_collected';
    else if(['operations','causes'].includes(opts.relation??''))empty='no_facts';
  } else if(tool==='wiki_get_behavior') {
    data=behavior(opts,lookup,get);
    empty=record.depth==='inventory'?'inventory_only':'no_facts';
  } else if(tool==='wiki_get_impact')data=impact(opts,lookup);
  else if(tool==='wiki_get_journey')data=page(lookup('journey').results,opts,journey);
  else ensure(false,'未找到查询工具',404);
  for(const row of data.results as LinkRow[]) {
    const entry=row.id?index.get(row.id):undefined;
    const type=entry?.type,item=entry?.row;
    let links:string[]=[];
    if(type&&item&&linkable.has(type))links=[reader(item.id)];
    else if(type==='interactions'&&item?.behavior_id)links=[reader(item.behavior_id)+'/api'];
    else if(type==='rules'&&item) {
      links=k.interactions.filter(x=>x.rule_ids.includes(item.id)).map(x=>reader(x.behavior_id)+'/api');
      if(!links.length)links=k.behaviors.filter(b=>b.rule_ids.includes(item.id)).map(b=>reader(b.id));
      if(!links.length&&!legacy)links=k.relations.filter(r=>r.kind==='uses_rule'&&r.to_id===item.id&&
        linkable.has(index.get(r.from_id)?.type??'')).map(r=>reader(r.from_id));
    } else if(!legacy&&type==='relations'&&item?.from_id&&item.to_id) {
      links=[item.from_id,item.to_id].filter(id=>linkable.has(index.get(id)?.type??'')).map(id=>reader(id)+'/impact');
    } else if(!legacy&&type==='contexts'&&item)links=directory!.actionsFor(item.id).map(b=>reader(b.id));
    else if(row.behavior_id&&index.get(row.behavior_id)?.type==='behaviors')links=[reader(row.behavior_id)];
    // Do not pick an arbitrary entry for a shared rule.
    links=[...new Set(links)];
    if(links.length===1)row.reader=links[0];
    else if(!legacy&&links.length>1) {
      row.readers=links.slice(0,3);
      row.reader_count=links.length;
    }
  }
  const status=!data.results.length&&statementHits?'statements_only':!data.total?empty:!data.results.length?'page_out_of_range':data.missing_ids?.length?'partial':'ok';
  return {...result,status,...data};
}
