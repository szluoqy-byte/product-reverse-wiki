import {z} from 'zod';
import type {Builder,Evidence,Knowledge,ProductStatement,Project} from '../shared/knowledge.ts';
import {dimensions} from '../shared/knowledge.ts';
import {assertFacts} from './boundary.ts';
import {checkSource} from './host.ts';
import {digest,unique} from './source.ts';

const nonblank=z.string().trim().min(1);
const keys=z.array(nonblank).refine(x=>unique(x).length===x.length);
const shape={type:z.enum(['A','B','K','O','F','D','E','I','R','L','J']),body:nonblank,
  record_ids:keys};
const source=z.strictObject({repo:z.string(),path:z.string(),start:z.number().int().positive(),
  end:z.number().int().positive(),anchor:z.string()});
const submission=z.array(z.strictObject({...shape,sources:z.array(source).min(1)})).min(1);
const persisted=z.array(z.strictObject({...shape,id:nonblank,evidence_ids:keys})).min(1);
const key=(row:Omit<ProductStatement,'id'>)=>'note.'+digest([row.type,row.body,row.record_ids,row.evidence_ids]).slice(0,24);

export function bindStatements(project:Project,builder:Builder,input:unknown){
  const cache=new Map(),bound=new Map<string,ProductStatement>();
  for(const {sources,...record} of submission.parse(input)){
    assertFacts(record);
    const evidence_ids=unique(sources.map(s=>{
      checkSource(project,{...s,blob:project.sources[s.repo]?.blobs?.get(s.path)},cache);
      return builder.cite(s.repo,s);
    }));
    const row={...record,evidence_ids},id=key(row);
    bound.set(id,{id,...row});
  }
  return [...bound.values()];
}
const targets:Record<string,string[]>={
  A:['capabilities','contexts','behaviors'],B:['capabilities','contexts','behaviors'],
  O:['objects'],K:['capabilities'],D:['contexts'],E:['behaviors'],F:['behaviors'],I:['interactions'],
  R:['rules','behaviors'],L:['relations'],J:['journeys']
};
export function checkStatements(k:Knowledge,e:Evidence,project?:Project){
  const input=e.product?.statements;
  if(input===undefined)return;
  const entities=new Map(dimensions.flatMap(d=>k[d].map(row=>[row.id,{row,d}] as const)));
  const citations=new Map(e.evidence.map(item=>[item.id,item]));
  const seen=new Set<string>(),cache=new Map();
  for(const row of persisted.parse(input)){
    assertFacts(row);
    const {id,record_ids,type,evidence_ids}=row;
    if(!evidence_ids.length||id!==key(row)||seen.has(id))throw Error('事实标识或来源无效 '+id);
    seen.add(id);
    if(record_ids.length){
      const required=targets[type];
      const matches=record_ids.map(x=>entities.get(x));
      const standaloneRule=type==='R'&&matches.length===1;
      if((!standaloneRule&&matches.length!==required.length)||matches.some((x,i)=>x?.d!==required[i]))
        throw Error('事实的记录关联无效 '+id);
      const supplied=new Set(matches.flatMap(x=>x!.row.evidence_ids));
      if(evidence_ids.some(x=>!supplied.has(x)))throw Error('事实超出关联记录的证据 '+id);
    }else if(!['A','R','D','E','F','I'].includes(type))throw Error('关联或旅程不能仅凭独立陈述建立 '+id);
    for(const ref of evidence_ids){
      const item=citations.get(ref);
      if(!item)throw Error('事实引用未知证据 '+id);
      if(project){
        const {repo,path,lines:[start,end],anchor,blob}=item;
        checkSource(project,{repo,path,start,end,anchor,blob},cache);
      }
    }
  }
}
export const statementNames:Record<string,string>={A:'功能操作',K:'能力入口',B:'关联操作',O:'对象',
  E:'对象读写',D:'数据来源',F:'可观察反馈',R:'业务规则',I:'系统协作',L:'跨功能影响',J:'旅程'};

export function matchStatements(e:Evidence,terms:string[],onlyIndependent=false){
  const words=terms.map(s=>s.trim().normalize('NFKC').toLowerCase()).filter(Boolean);
  return (e.product?.statements??[]).filter(s=>{
    if(onlyIndependent&&s.record_ids.length)return false;
    const label=(s.id+' '+statementNames[s.type]+' '+s.body).normalize('NFKC').toLowerCase();
    return words.some(w=>w==='*'||label.includes(w));
  });
}
