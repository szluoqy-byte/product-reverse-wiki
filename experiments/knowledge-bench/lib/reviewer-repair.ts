import type * as B from './types.ts';
import {implementation} from './history.ts';
// An additive delivery amendment for mechanically missing reviewer votes.
// It cannot be used to edit a valid vote, a contestant citation, or a rubric.
import {join} from 'node:path';
import {check,exists,root,sums,sha,save,list} from './core.ts';
import {now} from './runner.ts';
const previous=['lib/panels.mjs','lib/assessment.mjs'];
const archived=join(root,'versions','v1.0');
export const versionFiles=['lib/panels.ts','lib/assessment.ts','lib/reviewer-repair.ts'];
export function boundaries(ctx:B.Run,kind:string){
  const lines=Object.values(ctx.src.files).map(x=>x.key+'='+x.lines).join(' ');
  const exact=kind==='support'?'引文仅能照抄本题列出的区间，不能换区间或补引用。':'仅选真实存在的行，区间两端都在有效范围内，保持原有判定要求。';
  return '\n补充定位约束。以下每个编号等号后是可用的最后一行，文件编号不能混用。'+lines+
    '\n'+exact+'请省略任何与判定无关的定位，逐个核对区间上限。'+
    (kind==='focus'?'摘录只复制连续原文字符，不含标记或外加标点。':'');
}
const rule='仅在同一评委项目的三次响应均无法机械解析时发出。给出快照每文件真实末行，原内容、严格等级、同版源码、标签规则及模型设置不变。只补缺失的判读，每份最多两次，费用计入同一评审上限。不得修改已有有效票、候选文本、原始引文、抽样、题目、分数或权重。';
export function registerRecovery(ctx:B.Run){
  check(!exists(join(ctx.dir,'assessment-seal.json')),'Completed judgments cannot be replaced');
  const first=ctx.read('assessment-protocol.json');
  const old=sums(archived,previous);
  for(const path of previous)check(first.code[path]===old[path],'Prior code missing '+path);
  const reached=list(join(ctx.dir,'calls')).filter(k=>k.endsWith('-format2.meter.json'));
  check(reached.length,'No exhausted format retry');
  const before=ctx.read('assessment/coverage.json'),sampling=ctx.read('assessment/classify.json');
  const checkpoint={
    at:now(),version:'reviewer-locations.v1.1',prior:sha(first),rule,old,
    code:implementation(ctx,versionFiles),after:{classify:sha(sampling),coverage:sha(before)},existingLastAttempts:reached,
    priorBallots:sums(join(ctx.dir,'calls'),list(join(ctx.dir,'calls')).filter(f=>f.startsWith('accuracy/')||f.startsWith('focus/')||f.startsWith('evidence/')))
  };
  save(join(ctx.dir,'reviewer-repair.json'),checkpoint);
  console.log(checkpoint.version,checkpoint.at,sha(checkpoint));
}
export function readRecovery(ctx:B.Run){
  if(!exists(join(ctx.dir,'reviewer-repair.json')))return null;
  const rec=ctx.read('reviewer-repair.json');
  const prior=ctx.read('assessment-protocol.json');
  check(rec.prior===sha(prior)&&rec.at>=prior.at&&rec.rule===rule&&rec.version==='reviewer-locations.v1.1','Reviewer protocol lineage');
  check(sha(rec.old)===sha(sums(archived,previous))&&sha(rec.code)===sha(implementation(ctx,versionFiles)),'Amendment code changed');
  check(sha(rec.priorBallots)===sha(sums(join(ctx.dir,'calls'),Object.keys(rec.priorBallots))),'Previously recorded votes changed');
  check(sha(ctx.read('assessment/classify.json'))===rec.after.classify&&sha(ctx.read('assessment/coverage.json'))===rec.after.coverage,'Changed frozen selection or coverage');
  for(const path of previous)check(prior.code[path]===rec.old[path],'Missing original code');
  return rec;
}
