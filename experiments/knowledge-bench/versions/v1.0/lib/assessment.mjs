import {join} from 'node:path';
import {root,check,sums,sha,save,exists,json,list,text} from './core.mjs';
import {now,usageIn} from './runner.mjs';
import {blind} from './blind.mjs';
import {coverage,sampling,precision,focusCheck,evidence,judgeLimits,panelUsage,underJudgeLimits,stages} from './panels.mjs';
const components=['lib/core.mjs','lib/runner.mjs','lib/adapters.mjs','lib/blind.mjs','lib/limit.mjs','lib/calibration.mjs','lib/format-guard.mjs','lib/panels.mjs','lib/assessment.mjs'];

function lockFile(ctx,name,value,stamp=false){
  const dest=join(ctx.dir,name);
  if(!exists(dest)){
    check(!ctx.offline,'Missing sealed file '+name);
    save(dest,stamp?{at:now(),...value}:value);
  }
  const original=json(dest),{at,...content}=original;
  check(sha(value)===sha(stamp?content:original),'Non-deterministic replay or data changed '+name);
  return original;
}
export function enroll(ctx){
  const roster=blind(ctx);
  const rubric={
    registration:sha(ctx.seal),outputs:sha(ctx.read('outputs-seal.json')),protocol:sha(ctx.p.assessment),
    code:sums(root,components),limits:judgeLimits,
    operations:['随机化全文盲评，双评与独立分歧裁决，按所有实质条件齐备记 H。','独立归类与原文分层抽样，冻结抽样再按同版源码双评和裁决。','在原抽样内另以固定种子随机落字，单评最贴近的一条原文主张，用于排查多事实单元的严格口径偏差，不改变主分。','原始引文按支持 H 的判读定位并集取回，限有效区间，另做一次独立判读。'],
    caveats:['样本单元是一条实质原文。全真才得 C，按维度等权、按实际样本和按抽样概率校正同时报告。没有样本的维度列缺测。','风格仍可辨认。检查双评一致、分歧前交集及并集、长度及证据跨度，作为敏感性描述，不改变既定评分。','纯工具或测试设计提示不作产品事实，单独列审阅者标记，仅作为筛查。'],
    units:roster.map(rec=>({code:rec.code,count:rec.cards.length,hash:sha(rec.cards),transport:rec.transport}))
  };
  const plan=lockFile(ctx,'assessment-protocol.json',rubric,true);
  check(plan.at>=ctx.read('outputs-seal.json').at,'Judging began before delivery');
  return {roster,plan};
}

export async function judge(ctx,{offline=false,through='evidence'}={}){
  check(stages.includes(through),'Invalid stage');
  ctx={...ctx,offline};
  const {roster,plan}=enroll(ctx);
  // Scope and scoring configuration cannot be changed after the first request.
  const checkpoint=(phase,data)=>{
    check(underJudgeLimits(ctx),'Evaluation safety budget exceeded');
    const name='assessment/'+phase+'.json';
    lockFile(ctx,name,data);
    console.log('Assessed',phase,sha(data).slice(0,14),panelUsage(ctx));
    return data;
  };
  const frames=checkpoint('classify',await sampling(ctx,roster));
  if(through==='classify')return;
  const hits=checkpoint('coverage',await coverage(ctx,roster));
  if(through==='coverage')return;
  const accuracy=checkpoint('accuracy',await precision(ctx,roster,frames));
  if(through==='accuracy')return;
  const focus=checkpoint('focus',await focusCheck(ctx,roster,frames));
  if(through==='focus')return;
  const proof=checkpoint('evidence',await evidence(ctx,roster,hits));
  const calls=Object.fromEntries(stages.map(phase=>{
    const folder=join(ctx.dir,'calls',phase);
    const records=exists(folder)?sums(folder):{};
    for(const file of Object.keys(records).filter(f=>f.endsWith('.meter.json'))){
      const x=json(join(folder,file));
      check(x.at>=plan.at&&x.done>=x.at&&x.model===ctx.p.model&&x.effort===ctx.p.effort&&x.cli===ctx.seal.cli&&
        !x.tools.length&&x.phase===phase&&x.job+'.meter.json'===file&&sha(text(join(folder,x.job+'.txt')))===x.response,'Invalid evaluation request '+file);
    }
    return [phase,{files:records,totals:usageIn(folder)}];
  }));
  const files=sums(join(ctx.dir,'assessment'));
  const marker=lockFile(ctx,'assessment-seal.json',{plan:sha(plan),files,calls},true);
  for(const rec of roster){
    const code=rec.code;
    check(hits[code].length===ctx.p.references.perAxis*16&&hits[code].filter(v=>v.status==='H').length===proof[code].length,'Coverage shape');
    check(accuracy[code].length===frames[code].draw.length,'Accuracy shape');
  }
  console.log(offline?'REPLAY OK':'ASSESSMENT SEALED',sha(marker));
  return {roster,plan,frames,hits,accuracy,focus,proof,marker};
}
