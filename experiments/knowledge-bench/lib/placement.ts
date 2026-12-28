// Optional post hoc style sensitivity. The main panel, author documents,
// references and original same-line judgments are never rewritten.
import {join} from 'node:path';
import {check,exists,id,json,list,refs,root,save,sha,sums} from './core.ts';
import {now,usageIn,allowed} from './runner.ts';
import {blind} from './blind.ts';
import {evidence,tracePool,panelUsage,judgeLimits} from './panels.ts';
import {preserve} from './failures.ts';
import {withTransport} from './transport.ts';
import type * as B from './types.ts';

const budget={maxCalls:24,totalTokens:500000,outputTokens:48000};
const bullet=/^[-*+]\s+/u;
const label=/^(?:[-*+]\s+)?(?:证据|依据|出处|来源|引用|evidence|sources?|references?)\s*[:：]/iu;
const heading=/^#{1,6}\s/u;
export function attached(rows:string[]){
  const links=new Map<number,number>();
  const lines=rows.map(x=>x.trim());
  for(const [i,text] of lines.entries()){
    if(!i||!label.test(text)||!refs(text).length)continue;
    const free=(n:number)=>n>=0&&lines[n]&&!label.test(lines[n])&&!refs(lines[n]).length;
    if(bullet.test(text)){
      // Require a single flat list under an explicit heading. A table,
      // another list, a prior inline citation, or a heading ends the scope.
      if(bullet.test(lines[i+1]??''))continue;
      let j=i-1;
      while(free(j)&&bullet.test(lines[j]))j--;
      if(j>=0&&heading.test(lines[j]))for(let k=j+1;k<i;k++)links.set(k+1,i+1);
    }else if(free(i-1)&&!heading.test(lines[i-1])&&!/^(?:[-*+]\s|\||```|~~~)/u.test(lines[i-1])){
      links.set(i,i+1);
    }
  }
  return links;
}

const design={
  name:'citation-placement.v1',budget,
  reason:'事后格式敏感性分析。覆盖与准确性已锁定，发现部分方法把证据另起一行。在这次补充判读前固定规则。不改主评分、抽样、原文或任何已核查的原引文票。',
  scope:'对全部正式方法的 H 题应用同一规则。正文无定位时，可读紧随其后的显式证据行，或同一标题下无内嵌引文的连续项目列表末尾的证据项。不跨标题、表格、其他证据块。没有明确标识的下一行不归并。既有坏行号不修复。',
  score:'只对可用原区间集合增加的题，重新检查合并后的原区间。其余沿用原判读。沿用相同模型、单评引文标准与位置校验。只说明引文排版敏感度。总分母仍为所有参照。'
};
function prepare(ctx:B.Run){
  const formal=ctx.read('protocol.json').paired.comparison as string[];
  const roster=blind(ctx).filter(x=>formal.includes(x.arm.key));
  const coverage=ctx.read<B.Grades>('assessment/coverage.json');
  const sources:Record<string,Map<number,number>>={};
  const projected=roster.map(p=>{
    const rows=p.rows.map(x=>x.value);
    const lookup=sources[p.code]=attached(rows);
    const cards=p.cards.map(c=>{
      const from=lookup.get(c.n);
      return from?{...c,refs:refs(rows[from-1])}:c;
    });
    return {...p,cards};
  });
  const previous=new Map(tracePool(ctx,roster,coverage).map(x=>[x.id,x]));
  const pool=tracePool(ctx,projected,coverage);
  const hits:B.Grades={},selection:Record<string,B.Payload[]>={};
  for(const {code,arm} of roster){
    const add=new Set(pool.filter(x=>x.code===code&&x.allowed.length>previous.get(x.id)!.allowed.length).map(x=>x.q));
    hits[code]=coverage[code].filter(h=>h.status==='H'&&add.has(h.id));
    selection[arm.key]=hits[code].map(h=>({q:h.id,links:h.cited.filter((n:number)=>sources[code].has(n))
      .map((n:number)=>[n,sources[code].get(n)!])}));
  }
  return {projected,hits,selection};
}
export const hasPlacement=(ctx:B.Run)=>exists(join(ctx.dir,'placement/protocol.json'));
export function registerPlacement(ctx:B.Run){
  const path=join(ctx.dir,'placement/protocol.json');
  const {selection}=prepare(ctx);
  const protocol={...design,outputs:sha(ctx.read('outputs-seal.json')),hits:sha(ctx.read('assessment/coverage.json')),
    code:sums(root,['lib/placement.ts','lib/blind.ts','lib/core.ts','lib/panels.ts','lib/runner.ts','lib/reviewer-repair.ts']),selection};
  if(!exists(path)){
    check(!ctx.offline&&!exists(join(ctx.dir,'placement/calls'))&&!exists(join(ctx.dir,'publication.json')),'Late layout registration');
    save(path,{at:now(),...protocol});
  }
  const {at,...prior}=json(path);
  check(sha(prior)===sha(protocol),'Citation layout protocol changed');
  return {at,protocol};
}
export async function reviewPlacement(ctx:B.Run,panel:B.Panel){
  const {at,protocol}=registerPlacement(ctx);
  const dir=join(ctx.dir,'placement'),folder=join(dir,'calls');
  const run={...ctx,dir,run:id(ctx.run+'-placement'),reviewerRepair:true,
    read:<T=B.Payload>(key:string)=>key==='reference.json'?ctx.read<T>(key):json<T>(join(dir,key))};
  const {projected,hits,selection}=prepare(ctx);
  const adjusted=await withTransport(run,false,()=>evidence(run,projected,hits));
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
    check(m.phase==='evidence'&&m.at>=panel.marker.at&&m.at>=at&&m.model===ctx.p.model&&m.cli===ctx.seal.cli&&
      m.effort===ctx.p.effort&&!m.tools.length,'Unexpected layout review meter');
    return {phase:m.phase,job:m.job,model:m.model,effort:m.effort,...m.usage,prompt:m.prompt,response:m.response};
  });
  const seal={protocol:sha({at,...protocol}),primary:sha(panel.marker),requests:sums(folder,files),ledger,costs,
    unmetered:run.read<B.Payload[]>('failed-attempts.json'),same,rows};
  const path=join(dir,'assessment-seal.json');
  if(!exists(path)&&!ctx.offline)save(path,seal);
  check(sha(json(path))===sha(seal),'Changed layout checks');
  return seal;
}

