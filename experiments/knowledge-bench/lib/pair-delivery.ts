// Descriptive diagnostics after authoring. A line number belongs to one
// snapshot of the draft. Rebuild the mapping after explicit deletes/appends.
// Nothing in this file feeds back into generation, sampling or scoring.
import {join} from 'node:path';
import type {Run,Detail,Payload} from './types.ts';
import type {NoteInput,NoteIssue,Receipt} from '../../../src/notes.ts';
import {editNotes} from '../../../scripts/notes-host.ts';
import {check,sha,text} from './core.ts';

export function lineOrigins(base:string[],patch:string,edited:string[]){
  check(sha(editNotes(base,patch))===sha(edited),'Review differs from recorded input');
  const delta=patch.trim().split(/\r\n?|\n/).map(x=>x.trim()).filter(Boolean);
  const removed=new Set(delta.filter(x=>x.startsWith('-')).map(x=>Number(x.slice(1))));
  const original=base.map((_,i)=>i+1).filter(n=>!removed.has(n));
  const added=delta.filter(x=>x.startsWith('+')).map(()=>0);
  const mapping=[...original,...added];
  check(mapping.length===edited.length,'Wrong number of draft references');
  const business=(s:string)=>s.includes('|')?s.slice(0,s.lastIndexOf('|')):s;
  return {removed:[...removed].sort((a,b)=>a-b),lines:mapping.map((source,i)=>{
    const prior=base[source-1],current=edited[i];
    const edit=!source?'add':current===prior?'unchanged':
      business(current)===business(prior)?'sources':'body';
    return {source,edit};
  })};
}

function reasonCategory(reason:string){
  if(!reason)return '';
  if(reason.includes('超出有效区间'))return 'range';
  if(reason.startsWith('动作 未定义或冲突'))return 'action';
  if(reason.startsWith('连续同名动作'))return 'repeated';
  if(reason.includes('冲突'))return 'conflict';
  return 'other';
}

export function explainDelivery(ctx:Run){
  function read(stage:string){
    const get=<T>(name:string)=>ctx.read<T>('artifacts/'+stage+'/'+name+'.json');
    const {lines}=get<NoteInput>('input');
    const dropped=get<{errors:NoteIssue[]}>('final-check').errors;
    const built=get<Payload>('lock').status!=='invalid_native_build';
    const receipts=built?get<Receipt[]>('receipts'):[];
    const accepted=new Map(receipts.map((r,i)=>[r.n,{mode:r.ids.length?'indexed':'statement',document:i+1}]));
    const failures=new Map(dropped.map(d=>[d.n,d.reason]));
    const entries=lines.map((value,i)=>{
      const n=i+1,ok=accepted.get(n),reason=failures.get(n)??'';
      check(!built||Boolean(ok)!==!!reason,'Missing or duplicate delivery status');
      return {n,type:value.split('|')[0],mode:ok?.mode??(reason?'quarantined':'unpublished'),document:ok?.document??0,
        category:reasonCategory(reason),reason};
    });
    return {lines,entries};
  }
  const initial=read('structure');
  const kept=(mode:string)=>mode==='indexed'||mode==='statement';
  return ['structure','ordinary','product'].map(key=>{
    const {lines,entries}=key==='structure'?initial:read(key);
    const patch=key==='structure'?'OK':text(join(ctx.dir,'calls','author-'+key,'review.txt'));
    const {removed,lines:origins}=lineOrigins(initial.lines,patch,lines);
    const rows=entries.map((e,i)=>{
      const origin=origins[i];
      return {...e,...origin,prior:initial.entries[origin.source-1]?.mode??'added'};
    });
    const lost=removed.filter(n=>kept(initial.entries[n-1].mode));
    const regained=rows.filter(x=>kept(x.mode)&&x.prior==='quarantined');
    const dropped=rows.filter(x=>x.mode==='quarantined');
    const tally=(items:Payload[],field:string)=>Object.fromEntries(Array.from(
      Map.groupBy(items,x=>String(x[field])),([k,v])=>[k,v.length]));
    const metadata={
      edited:tally(rows,'edit'),mode:tally(rows,'mode'),regained:regained.length,
      cascading:regained.filter(r=>r.edit==='unchanged').length,
      newlyLost:lost.length+rows.filter(x=>!kept(x.mode)&&kept(x.prior)).length,
      missed:tally(dropped,'category'),byType:tally(dropped,'type'),
      journeys:rows.filter(x=>x.type==='J').length,
      changedJourneys:rows.filter(x=>x.type==='J'&&x.edit!=='unchanged').length
    };
    return {key,metadata,removed,rows};
  });
}


// Post-score diagnostic only. Ranges are the positions specified by the
// frozen reference, not the universe of positions that could prove the fact.
interface Locations {signals:{at:string}[];spans:{at:string}[];questions:unknown[];junctions:unknown[]}
type Statuses=Map<string,Map<string,string>>;
export function comparePositions(reference:[string,string,string[]][],statuses:Statuses,refs:string[],leads:Locations,
  range:(address:string)=>{key:string;start:number;end:number}){
  const expand=(items:string[])=>{
    const set=new Set<string>();
    for(const address of new Set(items)){
      const {key,start,end}=range(address);
      for(let n=start;n<=end;n++)set.add(key+':'+n);
    }
    return set;
  };
  const prior=expand(refs),signals=expand(leads.signals.map(x=>x.at)),spans=expand(leads.spans.map(x=>x.at));
  const hinted=new Set([...signals,...spans]);
  const rows=reference.map(([id,,locations])=>{
    const focus=expand(locations);
    const overlap=(target:Set<string>)=>[...focus].filter(key=>target.has(key)).length;
    const status=(key:string)=>{
      const vote=statuses.get(key)?.get(id);
      check(vote&&/^[HPMX]$/.test(vote),'No reference decision for '+id);
      return vote;
    };
    return {id,locations,total:focus.size,prior:overlap(prior),signals:overlap(signals),
      spans:overlap(spans),hinted:overlap(hinted),
      draft:status('draft'),structure:status('structure'),ordinary:status('ordinary'),product:status('product')};
  });
  type Row=typeof rows[number];
  const missing=rows.filter(x=>x.structure!=='H');
  const tally=(label:string,items:Row[])=>({label,total:items.length,
    prior:items.filter(x=>x.prior>0).length,full:items.filter(x=>x.total===x.prior).length,
    signals:items.filter(x=>x.signals>0).length,spans:items.filter(x=>x.spans>0).length,
    touched:items.filter(x=>x.hinted>0).map(x=>x.id)});
  return {rows,lines:{prior:prior.size,hinted:hinted.size,signals:signals.size,spans:spans.size},
    counts:{signals:leads.signals.length,spans:leads.spans.length,questions:leads.questions.length,junctions:leads.junctions.length},
    ranges:{signals:leads.signals.map(x=>x.at),spans:leads.spans.map(x=>x.at)},
    subsets:[tally('全部参照',rows),tally('编译后未完整命中',missing),tally('其中首稿已缺',missing.filter(x=>x.draft!=='H')),
      tally('其中只在编译后失去',missing.filter(x=>x.draft==='H')),
      tally('普通复查新增命中',missing.filter(x=>x.ordinary==='H')),
      tally('定向复查新增命中',missing.filter(x=>x.product==='H'))]};
}
export function diagnoseLeads(ctx:Run,documents:Pick<Detail,'key'|'hits'>[]){
  if(!ctx.read('artifacts/structure/lock.json').build)return null;
  const votes=new Map(documents.map(doc=>[doc.key,new Map<string,string>(doc.hits.map(h=>[h.id,h.status]))]));
  return comparePositions(ctx.read('reference.json'),votes,
    ctx.read<Receipt[]>('artifacts/structure/receipts.json').flatMap(x=>x.refs),
    ctx.read('artifacts/structure/leads.json'),ctx.src.range);
}

