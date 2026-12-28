// Only for exhausted *post hoc layout* checks. Re-run the original frozen
// reviewer as-is. A well-formed vote can never enter this fallback.
import {join} from 'node:path';
import {registerPlacement,reviewPlacement,attached} from './placement.ts';
import {batches,ordered} from './blind.ts';
import {parseGrades,tracePool,spanText,panelUsage,judgeLimits} from './panels.ts';
import {withTransport,requestPrefix} from './transport.ts';
import {call,usageIn,allowed,now} from './runner.ts';
import {check,exists,id,json,list,refs,root,save,sha,sums,text} from './core.ts';
import {preserve} from './failures.ts';
import type * as B from './types.ts';

export function indexedVote(raw:string,item:B.Payload){
  const m=/^\s*1\s*\|\s*([SPN])\s*\|\s*([0-9]+(?:\s*[,，]\s*[0-9]+)*|-)\s*\|\s*([^|\r\n]+?)\s*$/u.exec(raw);
  if(!m||(m[2]==='-')!==(m[1]==='N'))return;
  const choices=m[2]==='-'?[]:m[2].split(/[,，]/).map(Number);
  if(choices.some(i=>!Number.isSafeInteger(i)||i<1||i>item.allowed.length))return;
  const chosen=choices.map(i=>item.allowed[i-1]).join(',')||'-';
  return parseGrades('1|'+m[1]+'|'+chosen+'|'+m[3],[item],{kind:'support'}).complete.get(0);
}

function replayVotes(run:B.Run,pool:B.Payload[]){
  const grades=new Map<string,B.Payload>(),pending=[];
  const order=ordered([run.p.assessment.seed,'evidence'],pool,x=>x.id);
  for(const [k,batch] of batches(order,38).entries()){
    let todo=batch;
    const job='trace-'+k;
    for(const suffix of ['','-format1','-format2','-bounds1','-bounds2']){
      if(!todo.length)break;
      const file=join(run.dir,'calls/evidence/'+job+suffix+'.txt');
      const {complete,absent}=parseGrades(text(file),todo,{kind:'support'});
      for(const x of complete.values()){
        check(!grades.has(x.id),'Repeated valid ballot');
        grades.set(x.id,x);
      }
      todo=absent.map(i=>todo[i]);
    }
    for(const x of todo)pending.push({job,item:x});
  }
  check(pending.length&&pending.length+grades.size===pool.length,'No missing layout decision');
  return {grades,pending};
}
async function finish(ctx:B.Run,panel:B.Panel){
  const {at,protocol}=registerPlacement(ctx),{budget,selection}=protocol;
  const dir=join(ctx.dir,'placement'),folder=join(dir,'calls');
  const run={...ctx,dir,run:id(ctx.run+'-placement'),read:<T=B.Payload>(key:string)=>json<T>(join(dir,key))};
  const requested:B.Grades={};
  const projected=panel.roster.filter(rec=>Object.hasOwn(selection,rec.arm.key)).map(rec=>{
    const body=rec.rows.map(x=>x.value),links=attached(body);
    const subset=selection[rec.arm.key].map(x=>x.q);
    requested[rec.code]=panel.hits[rec.code].filter(x=>subset.includes(x.id)&&x.status==='H');
    return {...rec,cards:rec.cards.map(x=>links.has(x.n)?{...x,refs:refs(body[links.get(x.n)!-1])}:x)};
  });
  const pool=tracePool(ctx,projected,requested);
  check(pool.every(x=>x.allowed.length),'Cannot request missing source spans');
  const {grades,pending}=replayVotes(run,pool);
  const original=list(folder).filter(f=>!f.startsWith('evidence/choice-'));
  const data={version:'placement-choice.v1',protocol:sha({at,...protocol}),primary:sha(panel.marker),
    code:sums(root,['lib/placement-amendment.ts']),prior:sums(folder,original),valid:sha([...grades]),
    rule:'只对五次都未给出许可区间的题，再给至多两次原区间序号选择。仍用原模型、同题同等级、同许可范围、同预算。任何有效票不得重发。未改主分。',
    remaining:pending.map(x=>({job:x.job,id:x.item.id,allowed:x.item.allowed}))};
  const guard=join(dir,'amendment.json');
  if(!exists(guard)){
    check(!ctx.offline&&!exists(join(dir,'assessment-seal.json'))&&list(folder).length===original.length,'Late placement amendment');
    save(guard,{at:now(),...data});
  }
  const {at:amended,...before}=json(guard);
  check(sha(data)===sha(before),'Original layout votes or amendment changed');
  for(const [i,{job,item}] of pending.entries()){
    const meter=run.read('calls/evidence/'+job+'-bounds2.meter.json');
    const prefix=requestPrefix(run.run,meter);
    check(prefix&&meter.done<=amended,'Missing exhausted request');
    const last=text(prefix+'.prompt'),end=last.indexOf('\n下文为合并去重的原始引文库');
    check(sha(last)===meter.prompt&&end>0&&last.includes(item.fact+'【'+item.allowed.join(',')+'】'),'Changed original prompt');
    const prompt=last.slice(0,end)+'\n以下是本题允许的原引文库。只能依据清单列出的范围。\n'+spanText(ctx.src,[item])+
      '\n--- 引文库结束 ---\n题目\n'+item.fact+'\n原区间选项\n'+item.allowed.map((s:string,j:number)=>(j+1)+' = '+s).join('\n')+
      '\n只输出一行。格式为 1|单个等级|区间选项数字序号，多个用英文逗号连接，N写-|简短中文理由。不要写文件号、行号或区间。';
    for(let j=1;j<=2&&!grades.has(item.id);j++){
      const answer=await withTransport(run,false,()=>call(run,'evidence','choice-'+i+'-'+j,prompt));
      check(allowed(usageIn(folder),budget),'Layout review budget exceeded');
      const vote=indexedVote(answer,item);
      if(vote)grades.set(item.id,vote);
    }
    check(grades.has(item.id),'Incomplete numbered citation response');
  }
  const adjusted:B.Grades=Object.fromEntries(projected.map(({code})=>[code,pool.filter(x=>x.code===code).map(({fact,code,...r})=>({...r,...grades.get(r.id)}))]));

  const costs=usageIn(folder);
  check(allowed(costs,budget),'Layout sensitivity ceiling exceeded');
  const main=panelUsage(ctx),n=ctx.arms.length;
  check(main.calls+costs.calls<=n*judgeLimits.callsPerArm&&main.gross+costs.gross<=n*judgeLimits.grossPerArm&&
    main.output+costs.output<=n*judgeLimits.outputPerArm,'No remaining review budget for layout check');
  if(!ctx.offline)preserve(run);
  const shared=(ctx.read('protocol.json').paired.comparison as string[]).map(k=>projected.find(x=>x.arm.key===k)!);
  const same=panel.proof[shared[0].code].map(x=>x.q).filter(q=>shared.every(p=>panel.proof[p.code].some(x=>x.q===q)));
  const rows=shared.map(({code,arm})=>{
    const key=arm.key,changed=adjusted[code],before=panel.proof[code];
    check(sha(changed.map(x=>x.q))===sha(selection[key].map(x=>x.q)),'Incomplete layout result');
    const after=before.map(x=>changed.find(y=>y.q===x.q)??x);
    const counts=(arr:B.Payload[])=>({S:arr.filter(x=>x.status==='S').length,noSpan:arr.filter(x=>!x.allowed.length).length,
      shared:arr.filter(x=>x.status==='S'&&same.includes(x.q)).length});
    return {key,total:before.length,changed,before:counts(before),after:counts(after)};
  });
  const files=exists(folder)?list(folder):[];
  const ledger=files.filter(x=>x.endsWith('.meter.json')).map(f=>{
    const m=json(join(folder,f));
    check(m.phase==='evidence'&&(m.job.startsWith('choice-')?m.at>=amended:m.done<=amended)&&m.at>=panel.marker.at&&m.at>=at&&m.model===ctx.p.model&&m.cli===ctx.seal.cli&&
      m.effort===ctx.p.effort&&!m.tools.length,'Unexpected layout review meter');
    return {phase:m.phase,job:m.job,model:m.model,effort:m.effort,...m.usage,prompt:m.prompt,response:m.response};
  });
  const seal={amendment:sha(json(guard)),protocol:sha({at,...protocol}),primary:sha(panel.marker),requests:sums(folder,files),ledger,costs,
    unmetered:run.read<B.Payload[]>('failed-attempts.json'),same,rows};
  const path=join(dir,'assessment-seal.json');
  if(!exists(path)&&!ctx.offline)save(path,seal);
  check(sha(json(path))===sha(seal),'Changed layout checks');
  return seal;
}


export async function layoutReview(ctx:B.Run,panel:B.Panel):Promise<Awaited<ReturnType<typeof reviewPlacement>>>{
  try{return await reviewPlacement(ctx,panel)}
  catch(error){
    if(!(error instanceof Error)||!/^Error: Incomplete ballot evidence trace-\d+/u.test(error.message)||
      error.message.split('\n').some(line=>line.startsWith('Error:')&&!line.startsWith('Error: Incomplete ballot evidence trace-')))throw error;
    return finish(ctx,panel);
  }
}
