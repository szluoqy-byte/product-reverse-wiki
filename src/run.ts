import type * as Wiki from '../shared/knowledge.ts';
import {diagnosis} from './balance.ts';
import {intentReview} from './intent.ts';
// Host integration point. No runtime provider, product or language dispatch.
// Only the selected snapshot is exposed to callbacks through read tools.
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {readProject} from './source.ts';
import {brief} from './brief.ts';
import type {Host,Task} from '../shared/host.ts';
import {packet} from './host.ts';
import {locate} from './locate.ts';
import {survey,readChunk} from './survey.ts';
import {dispatch,validatePlan} from './product.ts';
import {build,loadBuild} from './build.ts';
import {inspector} from './leads.ts';
import {revisionRequest,revise,summarizeRevision} from './revise.ts';
import {progress} from './progress.ts';
import {citation,draft} from './draft.ts';

async function pool<T>(jobs:T[],parallel:number,action:(job:T)=>Promise<unknown>) {
  const queue=jobs.slice(),failures:unknown[]=[];
  await Promise.all(Array.from({length:Math.min(parallel,queue.length)},async()=>{
    while(queue.length&&!failures.length) {
      try { await action(queue.shift()!); }
      catch(error) { failures.push(error); }
    }
  }));
  if(failures.length) throw failures[0];
}

export async function runProduct(config:string,work:string,out:string,agent:(job:Task & Wiki.Payload,tools:Host & Wiki.Payload)=>Promise<Wiki.Payload|null|undefined>,{parallel=3,rounds=1,perTask=false}={}) {
  if(typeof agent!=='function' || !Number.isSafeInteger(parallel) || parallel<1 ||
     !Number.isSafeInteger(rounds) || rounds<0) throw Error('宿主函数或并行、复查参数错误');
  const project=readProject(config);
  const instructions=brief(project);
  const contracts=async (data?:Pick<Wiki.Bundle,"knowledge"|"evidence">)=>(await import('./contracts.ts')).contractHints(project,data);
  const tools={
    packet:((...args:[]|Tail<Parameters<typeof packet>>)=>args.length?packet(project,...args):packet(project)) as Host["packet"],
    citation:(...args:Tail<Parameters<typeof citation>>)=>citation(project,...args),
    locate:(...args:Tail<Parameters<typeof locate>>)=>locate(project,...args),
    chunk:(id:string)=>readChunk(project,id),
    contracts:()=>contracts(),
  };
  const ask=(phase:string,input:Wiki.Payload,extra:Wiki.Payload={})=>agent({phase,...input} as Task & Wiki.Payload,{...tools,...extra,brief:()=>structuredClone(instructions)} as Host & Wiki.Payload);
  const save=(dir:string,key:string,data:unknown)=>writeFileSync(join(dir,key+'.json'),JSON.stringify(data,null,2)+'\n',{flag:'wx'});
  mkdirSync(work); // A fresh workspace never overwrites a prior review.
  const plan=(await ask('discover',{survey:survey(project)}))!;
  const scan=validatePlan(project,plan);
  save(work,'plan',plan);
  if(scan.unassigned.length) throw Error('计划未覆盖全部文件，请用 dispatch 查看未分配范围');
  await pool<{id:string}>(scan.tasks,parallel,async({id})=>{
    const part=await ask('extract',dispatch(project,work,id),{draft:()=>draft(project,plan,id)});
    save(work,id,part);
  });
  const names=scan.tasks.map((t:Wiki.Payload)=>t.id);
  const readPart=(dir:string,id:string)=>{
    if(!names.includes(id)) throw Error('未知的任务 '+id);
    return JSON.parse(readFileSync(join(dir,id+'.json'),'utf8'));
  };
  const index=names.map((task:string)=>{
    const {records,flows}=readPart(work,task);
    return {task,records:records.map(({dimension,id,fields:f}:Wiki.Payload)=>({dimension,id,
      title:f.name??f.actor??f.subject??f.action??f.operation??f.reason})),
      journeys:flows.map(({id,goal}:Wiki.Payload)=>({id,goal}))};
  });
  const links=await ask('connect',{index},{part:(id:string)=>readPart(work,id),draft:()=>draft(project,plan,'connections')});
  if(links!=null){ save(work,'connections',links); names.push('connections'); }
  let dir=work,previous:Wiki.Bundle|undefined,edits:Wiki.Payload|undefined;
  const previews:string[]=[],roundsSummary:Wiki.Payload[]=[];
  for(let round=0;;round++) {
    const result=await build(config,out,{suite:dir});
    previews.push(result.build_id);
    const data=loadBuild(out,result.build_id,{project,checkPages:true});
    const {report}=data.evidence.product!;
    if(previous) roundsSummary.push(summarizeRevision(previous,data,edits));
    const finish=()=>({...result,directory:dir,previews,rounds:roundsSummary,follow_up:report.follow_up});
    if(round>=rounds) return finish();
    const check=inspector(project,data);
    // Keep the immediately preceding comparison available while tasks run.
    // A host may use it to recheck apparent omissions without seeing any score.
    const prior=previous;
    let delta;
    const intent=new Map();
    const intents=({all=false,...options}:{all?:boolean;[key:string]:unknown}={})=>{
      if(!intent.has(all))intent.set(all,intentReview(data,{all}));
      return intent.get(all).page(options);
    };
    const extra={part:(id:string)=>readPart(dir,id),questions:check.list,investigate:check.investigate,
      diagnose:(options:Wiki.Payload)=>diagnosis(data,options),intents,propagation:check.propagation,uncovered:check.uncovered,readers:check.readers,branches:check.branches,proofPlan:check.proofPlan,support:check.support,goals:check.goals,handoffs:check.handoffs,
      readLead:check.read,contracts:()=>contracts(data),
      progress:()=>prior?structuredClone(delta??=progress(prior,data)):null};
    let changes:Wiki.Payload|null|undefined;
    if(perTask) {
      changes=Object.create(null);
      edits=Object.create(null);
      const folder=join(work,'review-'+(round+1));
      mkdirSync(folder);
      await pool([...new Set([...names,'connections'])],parallel,async id=>{
        const base=names.includes(id)?readPart(dir,id):undefined;
        const job=revisionRequest(data,id,base,round+1);
        const response=await ask('review',structuredClone(job),
          {...extra,draft:()=>draft(project,plan,id,{base,job})});
        if(response==null) return;
        const part=revise(job,base,response);
        edits![id]=response;
        save(folder,id,response);
        if(part!==base) changes![id]=part;
      });
    } else changes=await ask('review',{round:round+1,report},extra);
    if(changes==null || (typeof changes==='object'&&!Array.isArray(changes)&&!Object.keys(changes).length)){
      if(perTask) roundsSummary.push(summarizeRevision(data,data,edits));
      return finish();
    }
    if(typeof changes!=='object'||Array.isArray(changes)||Object.keys(changes).some(id=>!names.includes(id)&&id!=='connections'))
      throw Error('复查结果只能替换原任务或跨域连接');
    const next=join(work,'revision-'+(round+1));
    mkdirSync(next);
    save(next,'plan',plan);
    if(Object.hasOwn(changes,'connections')&&!names.includes('connections')) names.push('connections');
    for(const id of names) save(next,id,Object.hasOwn(changes,id)?changes[id]:readPart(dir,id));
    previous=data;
    dir=next;
  }
}

type Tail<T extends unknown[]>=T extends [unknown,...infer Rest]?Rest:never;
