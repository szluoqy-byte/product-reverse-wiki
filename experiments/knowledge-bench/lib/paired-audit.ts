import type * as B from './types.ts';
import type {Bundle} from '../../../shared/knowledge.ts';
import {join} from 'node:path';
import {loadBuild} from '../../../src/build.ts';
import {dimensions} from '../../../src/source.ts';
import {directedReview} from '../../../src/note-author.ts';
import {requestPrefix,verifyTransport} from './transport.ts';
import {readNote,type Receipt,type NoteInput} from '../../../src/notes.ts';
import {check,sha,text,home,list,json,exists,sums} from './core.ts';
import {carried} from './carry.ts';
import {openRun,aggregate} from './runner.ts';
import {reviewLines,revise} from './adapters.ts';
import {blind} from './blind.ts';

// Reverse the rendering using the actual saved wiki, not the in-memory
// candidate. References are matched on source coordinates AND blob.
export function roundTrip(ctx:B.Run,b:Bundle,input:NoteInput,receipt:Receipt){
  const k=b.knowledge,e=b.evidence;
  const all=new Map<string,B.Payload>(dimensions.flatMap(d=>k[d].map(row=>[row.id,row] as const)));
  const [a,c,op]=receipt.ids.map(id=>all.get(id)!);
  const find=(id:string)=>all.get(id)!;
  const refs=receipt.refs.map(loc=>{
    const {repo,path,start,end,blob}=ctx.src.range(loc);
    const hit=e.evidence.find(x=>x.repo===repo&&x.path===path&&x.blob===blob&&x.lines[0]===start&&x.lines[1]===end);
    check(hit,'Unbound evidence '+loc);
    return hit.id;
  });
  const cites=(ids:string[])=>refs.every(key=>ids.includes(key));
  const {type,n}=receipt;
  const display=(s:string)=>type==='J'?s.replace(/\s*\{/gu,'{'):s;
  const matches=(v:string[])=>display(readNote([type,...v,receipt.refs.join(' ')].join('|')))===display(receipt.text);
  check(readNote(input.lines[n-1])===receipt.text,'Modified source statement');
  const proof=e.product?.statements?.find(x=>x.type===type&&sha(x.record_ids)===sha(receipt.ids)&&cites(x.evidence_ids)&&
    x.body+' '+receipt.refs.join(' ')===receipt.text);
  if(!proof)return false;
  if(receipt.mode==='statement')return !receipt.ids.length;
  const path=()=>[a.domain,...a.feature_path].join('/');
  const paths=()=>[path(),...(a.feature_path.length===1&&a.feature_path[0]===a.name?[a.domain]:[])];
  switch(type){
    case 'A':case 'B':
      return c.id===op.context_id&&op.capability_id===a.id&&cites(op.evidence_ids)&&cites(c.evidence_ids)&&
        (type==='A'?paths():[a.name]).some(key=>{
          const index=find(op.object_id).name;
          const literal=input.lines[n-1].split('|')[4].trim();
          const prefix='涉及对象（按原文）'+literal+'。';
          const multi=op.input.startsWith(prefix)&&literal.split('、')[0].trim()===index;
          return matches([key,op.action,c.actor,multi?literal:index,op.entry,op.before,
            multi?op.input.slice(prefix.length):op.input,op.after]);
        });
    case 'K':
      return cites(a.evidence_ids)&&paths().some(p=>a.entries.some((entry:string)=>matches([p,a.name,entry])));
    case 'O':
      return cites(a.evidence_ids)&&matches([a.name,a.identity.join('、'),a.states.join('、')||'-',a.attributes?.join('、')??'-']);
    case 'R':
      return cites(a.evidence_ids)&&(!c||c.rule_ids.includes(a.id))&&matches([c?.action??'-',a.subject,a.layer,a.when,a.effect]);
    case 'F':
      return a.observations.some((x:B.Payload)=>cites(x.refs)&&matches([a.action,x.outcome,x.where,x.when,x.what]));
    case 'D':
      return a.data_dependencies.some((x:B.Payload)=>cites(x.refs)&&matches([find(x.behavior_id).action,x.kind,x.data,x.source]));
    case 'E':
      return cites(a.evidence_ids)&&a.effects.some((x:B.Payload)=>matches([a.action,x.access,find(x.object_id).name,x.detail]));
    case 'I':
      return cites(a.evidence_ids)&&matches([find(a.behavior_id).action,a.sender,a.receiver,a.operation,a.mode,a.mapping.join('、'),a.result]);
    case 'L':
      return cites(a.evidence_ids)&&matches([find(a.from_id).action,find(a.to_id).action,a.reason]);
    case 'J': {
      const proof=e.semantic!.flows.find((flow:B.Payload)=>flow.id===a.id);
      const fields=[a.goal,a.start];
      for(const [i,step] of a.steps.entries()){
        fields.push(find(step.behavior_id).action);
        if(step.next.length){
          if(!cites(proof.steps[i].edges[0]))return false;
          const needs=proof.steps[i+1].needs;
          fields.push(step.next[0].when+(needs.length?'{'+needs.join('、')+'}':''));
        }
      }
      fields.push(a.end);
      return matches(fields);
    }
  }
}
function nativeCheck(ctx:B.Run,key:string,meta:B.Payload){
  const folder=join(home,'out/comparison',ctx.run,key);
  const bundle=loadBuild(folder,meta.build,{project:ctx.src.project,checkPages:true});
  const read=<T>(file:string)=>ctx.read<T>('artifacts/'+key+'/'+file+'.json');
  const all=read<Receipt[]>('receipts'),input=read<NoteInput>('input');
  const receipts=key==='indexed'?all.filter(x=>x.ids.length):all;
  const rows=read<B.Row[]>('rows');
  const issues=read<B.Payload>('final-check').errors;
  check(receipts.length===rows.length&&all.length+issues.length===input.lines.length&&
    new Set([...all,...issues].map(r=>r.n)).size===input.lines.length,'Receipt partition');
  const unconfirmed=receipts.flatMap((r,i)=>rows[i].value===r.text&&roundTrip(ctx,bundle,input,r)?[]:[r.n]);
  const {knowledge:k,evidence:e}=bundle;
  return {key,build:meta.build,submitted:input.lines.length,accepted:rows.length,quarantined:issues.length,
    indexed:all.filter(x=>x.ids.length).length,independent:all.filter(x=>!x.ids.length).length,
    unconfirmed,counts:meta.counts,distinctEvidence:e.evidence.length,files:new Set(e.evidence.map(x=>x.repo+'/'+x.path)).size,
    actionSequences:new Set(k.journeys.map(j=>JSON.stringify(j.steps.map(s=>s.behavior_id)))).size,
    steps:k.journeys.reduce((s,j)=>s+j.steps.length,0),feedback:k.behaviors.flatMap(b=>b.observations).length,
    dependencies:k.contexts.flatMap(c=>c.data_dependencies??[]).length,
    effects:k.behaviors.flatMap(b=>b.effects??[]).length,review:read<B.Payload>('boundary').review?.length??0};
}
function archive(ctx:B.Run,supplement:boolean,placement=false){
  const path=join(ctx.dir,supplement?'changes/calls':'calls');
  const reg=ctx.p.paired!;
  const source=openRun(reg.prior);
  const lineage=[source.run,...(exists(join(source.dir,'sharing.json'))?[source.read('sharing.json').prior]:[])];
  const gold=ctx.read<B.Reference[]>('reference.json'),files=placement&&!exists(path)?[]:list(path).filter(f=>f.endsWith('.meter.json'));
  const ids=new Set(),prompts=new Map<string,string>(),meters=[];
  let matches=0;
  const transport=[],clockOffsets=[];
  for(const f of files){
    const m=json<B.Meter&B.Payload>(join(path,f));
    check(m.request&&!ids.has(m.request)&&!m.tools.length&&m.model===ctx.p.model&&m.effort===ctx.p.effort&&
      m.cli===ctx.seal.cli&&m.done>=m.at&&m.phase+'/'+m.job+'.meter.json'===f,'Bad meter '+f);
    ids.add(m.request);
    if(m.phase==='reference')check(m.done<=ctx.seal.at,'Late reference');
    else check(m.at>=ctx.seal.at||carried(ctx,m),'Prior session incorrectly billed');
    meters.push(m);
    const name=m.phase+'/'+m.job,reply=text(join(path,name+'.txt'));
    const roots=m.phase==='reference'?lineage:carried(ctx,m)?[reg.carry!.source]:[ctx.run+(supplement?'-changes':'')];
    const base=roots.map(run=>requestPrefix(run,m)).find(Boolean);
    if(base&&!base.endsWith('-'+Date.parse(m.at)))clockOffsets.push({phase:m.phase,job:m.job,ms:1});
    check(base&&sha(reply)===m.response,'Missing local event or changed answer '+name);
    const prompt=text(base+'.prompt');
    prompts.set(name,prompt);
    check(sha(prompt)===m.prompt,'Prompt changed '+name);
    const stream=text(base+'.events').trim().split(/\r?\n/).map(line=>JSON.parse(line));
    const starts=stream.filter(x=>x.type==='thread.started'),ends=stream.filter(x=>x.type==='turn.completed');
    const items=stream.filter(x=>x.type==='item.completed').map(x=>x.item);
    if(m.transport)transport.push(verifyTransport(ctx,m,supplement,reply));
    check(starts.length===1&&starts[0].thread_id===m.request&&ends.length===1&&sha(ends[0].usage)===sha(m.usage)&&
      items.every(x=>['reasoning','agent_message'].includes(x.type)||(m.transport&&x.type==='error'))&&items.filter(x=>x.type==='agent_message').at(-1)?.text===reply,
      'Unconfirmed event '+name);
    if(m.phase.startsWith('author-')){
      check(prompt.includes(ctx.src.packet)&&m.done<=ctx.read('outputs-seal.json').at,'Invalid author time or scope');
      matches+=gold.filter(([,label])=>prompt.includes(label)).length;
    }
  }
  if(!supplement&&!placement){
    const hints=directedReview(exists(join(ctx.dir,'artifacts/structure/leads.json'))?ctx.read('artifacts/structure/leads.json'):null);
    const control=prompts.get('author-ordinary/review')!,target=prompts.get('author-product/review')!;
    check(!control.includes(hints)&&target.includes(hints)&&target.replace('\n'+hints,'')===control,
      'Review prompts differ beyond diagnostics');
  }
  const counts={transport,clockOffsets,matchedEvents:files.length,verbatimReferencesInPrompts:matches,
    calls:aggregate(meters),newCalls:aggregate(meters.filter(m=>m.phase!=='reference'))};
  return {counts,ids};
}
export function auditPair(ctx:B.Run,includeChanges:boolean,placement=false){
  const spec=ctx.p.paired!,previous=openRun(spec.prior);
  const gold=ctx.read('gold-seal.json');
  check(sha(previous.read('gold-seal.json'))===gold.priorSeal&&sha(previous.read('scope.json'))===spec.scope&&
    sha(sums(join(previous.dir,'calls/reference')))===sha(gold.files),'Prior registration drift');
  const roster=blind(ctx);
  for(const rec of roster.filter(r=>!Object.hasOwn(spec.branches,r.arm.key))){
    const get=(job:string)=>text(join(ctx.dir,'calls','author-'+rec.arm.key,job+'.txt'));
    const initial=[1,2,3].flatMap(i=>reviewLines(get('part-'+i)).map(value=>({value,task:'part'+i})));
    check(sha(revise(initial,get('review'),'part3'))===sha(rec.rows),'Modified control '+rec.arm.key);
  }
  const native=roster.filter(r=>r.meta.build).map(r=>nativeCheck(ctx,r.arm.key,r.meta));
  const core=archive(ctx,false),extra=includeChanges?archive(ctx,true):null;
  if(extra)check(![...extra.ids].some(i=>core.ids.has(i)),'Session reused by change analysis');
  const layout=placement?archive({...ctx,run:ctx.run+'-placement',dir:join(ctx.dir,'placement')},false,true):null;
  if(layout)check(![...layout.ids].some(i=>core.ids.has(i)||extra?.ids.has(i)),'Session reused by layout analysis');
  return {native,primary:core.counts,supplement:extra?.counts??null,placement:layout?.counts??null,isolatedReviewPrompts:true};
}
