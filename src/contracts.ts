import type * as Wiki from '../shared/knowledge.ts';
// A read-only supplement for the source host. The contract is a declaration.
// Never assign its behavior to a receiving service based on a path alone.
import {analyzeOpenAPI} from './openapi.ts';

const key=(verb:string,path:string)=>verb.toUpperCase()+' '+path.replace(/\{[^/{}]+\}/g,'{}');
const operation=(row:Wiki.Payload)=>{
  const parts=/^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|TRACE)\s+(\/[^\s?#]*)$/iu.exec(row.operation.trim());
  return parts?key(parts[1],parts[2]):null;
};

// Never resolve a server over the network, inject a variable, or guess a
// deployment prefix. Keep the source range, not the authority or query.
function serverRoute(repo:string,{url,ref}:Wiki.Payload,path:string) {
  const declaration={repo,path:ref.path,start:ref.start,end:ref.end};
  const literal=url.trim().replace(/^(?:https?:)?\/\/[^/?#]+/i,'');
  const prefix=literal.split(/[?#]/,1)[0];
  if((prefix&&!prefix.startsWith('/'))||/[{}\\\s]|(?:^|\/)\.{1,2}(?:\/|$)/.test(prefix))
    return {declaration,path:null};
  return {declaration,path:prefix.replace(/\/$/,'')+path};
}

export async function contractHints(project:Wiki.Project,data?:{knowledge:Pick<Wiki.Knowledge,"snapshot_id"|"interactions"|"build_id">}) {
  const {snapshot_id}=project.snapshot;
  if(data&&snapshot_id!==data.knowledge.snapshot_id)throw Error('契约与知识快照不一致');
  const operations:Wiki.Payload[]=[],gaps=[];
  for(const [repo,source] of Object.entries(project.sources)){
    const parsed=await analyzeOpenAPI(source.files,{detailed:true});
    gaps.push(...parsed.gaps.map(message=>({repo,message})));
    for(const x of parsed.operations) operations.push({
      repo,operation:x.verb+' '+x.path,method:x.verb,path:x.path,
      declaration:{repo,path:x.ref.path,start:x.ref.start,end:x.ref.end},
      servers:x.servers.map(s=>serverRoute(repo,s,x.path)),
      parameters:x.parameters.map(p=>p.in+'.'+p.name),
      fields:x.fields.map(({name,required,within})=>({name,required,...(within&&{within})})),
      responses:x.responses.map(r=>r.status)
    });
  }
  const routes=(item:Wiki.Payload)=>new Set([item.path,...item.servers.map((s:Wiki.Payload)=>s.path).filter(Boolean)].map(p=>key(item.method,p)));
  const declared=new Map();
  for(const item of operations)for(const route of routes(item))
    declared.set(route,(declared.get(route)??0)+1);
  const implementations=Map.groupBy(data?.knowledge.interactions??[],operation);
  for(const item of operations) {
    const ids=(path:string)=>(implementations.get(key(item.method,path))??[]).map(x=>x.id);
    item.relative_candidates=ids(item.path);
    for(const s of item.servers)s.candidates=s.path?ids(s.path):[];
    item.candidates=[...new Set([...item.relative_candidates,...item.servers.flatMap((s:Wiki.Payload)=>s.candidates)])];
    const shared=[...routes(item)].some(route=>implementations.has(route)&&declared.get(route)>1);
    item.status=!data?'declaration':!item.candidates.length?'unmatched':
      item.candidates.length>1||shared?'ambiguous':'candidate';
  }
  const additional=data?data.knowledge.interactions.filter(x=>operation(x)&&!declared.has(operation(x))).map(x=>x.id):[];
  return {format:'contract-hints.v1',snapshot_id,build_id:data?.knowledge.build_id,
    scope:'按方法分别比对契约相对路径与含静态服务前缀的路径。未确定的服务路径标为 null。重复候选、网关、服务、作用域和具体行为须另行回源。',
    totals:Object.fromEntries(Object.entries(Object.groupBy(operations,x=>x.status)).map(([v,xs])=>[v,xs!.length])),
    operations,additional,gaps};
}
