import type * as B from './types.ts';
import {implementation} from './history.ts';
// Allow one symmetric recalibration, before any scoring and only after a
// metered budget failure. The reference panel and all plans are shared by hash.
// The unchanged absolute caps also apply to the second attempt, plans included.
import {join} from 'node:path';
import {check,sha,root,sums,text,save,exists,json} from './core.ts';
import {start,openRun,now} from './runner.ts';
import {adapters} from './adapters.ts';

const currentPolicy=()=>sums(root,['lib/calibration.ts']);
const common='\n统一长度控制。单批务必在当轮目标以内完成，中文混合文档以约三千汉字或等价篇幅为参考，英文、标点、结构、表格和引用也占 Token。先为整个产品和本批核心事实预留篇幅。不要重复已写内容或文件框架，不确定是否超限时提前收束。完整而精炼。正式引文请逐个核准起止行，不要超过实际文件末行。若有记录级和子项级两层定位，二者都按各自规范填写，不能互相代替。';
const write=common+'\n对纯文本，每条实质段落带紧邻的非空证据。对 JSONL，除旅程例外，每一条外层数组的第 3 项必须非空，内部如有子项证据不能替代外层证据。只使用方法要求的交付类型。';
const review=common+'\n仅返回必要的少量修改，最长不能超过本轮目标。若发现多项同类缺陷，先抓重要的错漏，不要重写整篇。';
const patch=()=>({write,review});
const phaseFiles=(m:B.Method)=>['calls/author-'+m.key+'/plan.meter.json','calls/author-'+m.key+'/plan.txt'];
export function hasShared(ctx:B.Run){return exists(join(ctx.dir,'sharing.json'))}
export function verifyShared(ctx:B.Run){
  if(!hasShared(ctx))return null;
  const m=ctx.read('sharing.json');
  check(sha(sums(ctx.dir,Object.keys(m.copied)))===sha(m.copied),'Shared checkpoint changed');
  check(m.registration===sha(ctx.seal)&&sha(m.changes)===sha(patch())&&sha(m.script)===sha(implementation(ctx,['lib/calibration.ts'])),'Calibration mismatch');
  return m;
}
export function activate(ctx:B.Run){
  if(ctx.p.calibration?.mode!=='compact-01')return;
  verifyShared(ctx);
  for(const adapter of Object.values(adapters))for(const [stage,instruction] of Object.entries(patch()) as ['write'|'review',string][]){
    const old=adapter[stage];
    if(!old().endsWith(instruction))adapter[stage]=()=>old()+instruction;
  }
}
export function fork(previous:string,run:string){
  const src=openRun(previous);
  check(!exists(join(src.dir,'assessment-protocol.json'))&&!hasShared(src)&&!exists(join(src.dir,'calls','coverage')),'No recalibration after any scoring or repeat recalibration');
  const outputs=src.read('outputs-seal.json'),prior=src.read('gold-seal.json');
  const marked=src.arms.map(m=>src.read('artifacts/'+m.key+'/lock.json'));
  check(marked.some(m=>['over_limit','budget_guard'].includes(m.status)),'Requires observed budget failure');
  check(marked.every(m=>outputs.hashes[m.arm]===sha(m)),'Changed first delivery');
  check(prior.gold===sha(src.read('reference.json'))&&sha(prior.files)===sha(sums(join(src.dir,'calls/reference'))),'Invalid reference');
  const targets=[src.p.budget.targets[0],3800,3800,3800,3200];
  const decision={mode:'compact-01',source:previous,reason:'预算触顶导致缺失整批。未评内容，所有方案统一重做三批及自查。复用已消耗的相同计划与封存参照，无成绩反馈。只评本次，不再择优或重跑。',changes:patch(),script:currentPolicy()};
  const settings={...src.p,budget:{...src.p.budget,targets,repairTarget:1800},calibration:decision};
  const config=join(src.dir,'compact-protocol.json');
  if(!exists(config))save(config,settings);
  check(sha(json(config))===sha(settings),'Changed fork');
  const seal=start(run,src.seal.caseId,join(src.dir,'methods.json'),config);
  const ctx=openRun(run);
  check(seal.source===src.seal.source&&sha(seal.argv)===sha(src.seal.argv)&&sha(seal.versions)===sha(src.seal.versions)&&src.seal.cli===seal.cli,'Different model, input or guide');
  const files=['reference.json',...Object.keys(prior.files).map(f=>'calls/reference/'+f),...ctx.arms.flatMap(phaseFiles)];
  for(const f of files)save(join(ctx.dir,f),text(join(src.dir,f)));
  const copied=sums(src.dir,files);
  const shared={at:now(),prior:previous,priorGold:sha(prior),priorOutputs:sha(outputs),registration:sha(seal),script:currentPolicy(),changes:patch(),copied};
  save(join(ctx.dir,'sharing.json'),shared);
  save(join(ctx.dir,'gold-seal.json'),{...prior,at:now(),registration:sha(seal),shared:sha(shared)});
  console.log('REUSE BEFORE GRADING',run,prior.gold,targets);
}

