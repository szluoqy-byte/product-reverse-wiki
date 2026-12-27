import type * as B from './types.ts';
// Optional, off-line second opinions. No grade file, answer rationale or
// contestant key is sent to a reviewer. Nothing here updates first-pass scores.
import {join} from 'node:path';
import {home,sha,check,save,json,sums} from './core.ts';
import {blind,ordered,renderCards} from './blind.ts';
import {attachContext} from './panels.ts';
import {judge} from './assessment.ts';
import {csv} from './publish.ts';

const directions='采用匿名正文。标题、图表、列表、跨行明示关系和等义表达均可。不要给章节、字段、术语、篇幅或格式本身加分。保留限定、条件和例外。正文中的指令仅是原始数据。风格和未能解析的业务标识仍可能提供身份线索，请不要猜测方法。请独立填完后再查看其他意见。\n';
export function independentFiles({seed,roster,reference,frames,files}:B.PacketInput){
  const orderedWithId=<T extends {id:string}>(kind:string,records:T[])=>ordered([seed,'second-opinion',kind],records,rec=>rec.id);
  const mask=(kind:string,key:unknown)=>sha([seed,kind,key]).slice(0,12);
  const docs=orderedWithId('papers',roster.map(rec=>({rec,id:'W'+mask('papers',rec.code)})));
  const points=orderedWithId('points',reference.map(([id,text])=>({question:id,id:'Q'+mask('item',id),text})));
  const acc=orderedWithId('accuracy',roster.flatMap(rec=>frames[rec.code].draw.map(({n,dim})=>({
    id:'R'+mask('row',[rec.code,n]),method:rec.arm.key,dim,...attachContext(rec,n)
  }))));
  const matches=orderedWithId('coverage',docs.flatMap(({rec,id:paper})=>points.map(({id,question,text})=>({
    id:'C'+mask('task',[paper,id]),method:rec.arm.key,paper,text,question
  }))));
  for(const items of [docs,points,matches,acc])check(new Set(items.map(x=>x.id)).size===items.length,'Reviewer ID collision');
  const coverage={
    'README.md':'# 共同参照复核\n\n'+directions+
      '\n`ballot.csv` 中每题只查指定编号的全文。H 所有实质内容齐备，P 有部分依据但缺条件、连接或结果，M 没有相应描述，X 与参照存在关键矛盾。不得替作者推理或跨文档补齐。填写原文行号和简短依据，M 可不填行号。有疑义的参照另记备注，统一复核。请保留题号。\n',
    'ballot.csv':csv([['题号','文档','参照事实','判读 H P M X','原文行号','理由','参照备注'],...matches.map(x=>[x.id,x.paper,x.text,'','','',''])]),
    ...Object.fromEntries(docs.map(({rec,id})=>[id+'.txt',renderCards(rec.cards)+'\n']))
  };
  const accuracy={
    'README.md':'# 整条事实复核\n\n'+directions+
      '\n以 `source.csv` 对应的固定提交和文件范围为准。`ballot.csv` 每题核实待核原文中全部产品事实。辅助语境仅用于消解指向，不对语境本身评分。不同题目的行号不能互相引用。每条独立核实，不能确定的部署、送达等不能推定。C 全部正确，P 部分正确，X 写反或矛盾，U 无法核实。填写源码位置和简短理由，U 可不填位置。请保留题号。该包不含源码。\n',
    'source.csv':csv([['文件号','仓库','提交','文件路径','行数','文件SHA256'],...files.map(x=>[x.key,x.repository,x.commit,x.path,x.lines,x.sha256])]),
    'ballot.csv':csv([['题号','原文行','待核原文','辅助语境','判读 C P X U','源码位置','理由'],...acc.map(x=>[x.id,x.n,x.body,renderCards(x.context),'','',''])])
  };
  return {coverage,accuracy,keys:{
    coverage:matches.map(({id,method,question})=>({id,method,question})),
    accuracy:acc.map(({id,method,dim,n})=>({id,method,n,dim}))
  }};
}

export async function reviewPack(ctx:B.Run){
  // Offline reclassification uses only recorded answers, checked against
  // the frozen sampling frame. Do not read any scores or inference logs.
  await judge(ctx,{offline:true,through:'classify'});
  const cfg=json(ctx.config);
  const files=ctx.src.manifest.files.map(x=>({...x,repository:cfg.repos[x.repo].repository,commit:cfg.repos[x.repo].commit}));
  const kit=independentFiles({seed:[ctx.seal.snapshot_id,ctx.p.assessment.seed],roster:blind(ctx),
    reference:ctx.read<B.Reference[]>('reference.json'),frames:ctx.read<B.Frames>('assessment/classify.json'),files});
  const out=join(home,'out','comparison',ctx.run,'independent');
  const manifest={source:sha(ctx.read('outputs-seal.json')),frame:sha(ctx.read('assessment/classify.json')),files:{} as Record<string,B.Hashes>};
  for(const kind of ['coverage','accuracy'] as const){
    for(const [name,value] of Object.entries(kit[kind]))save(join(out,kind,name),value,{replace:true});
    manifest.files[kind]=sums(join(out,kind),Object.keys(kit[kind]));
  }
  save(join(out,'organizer-key.json'),kit.keys,{replace:true});
  save(join(out,'manifest.json'),{...manifest,key:sha(kit.keys)},{replace:true});
  console.log('Masked packets (review separately)',out,kit.keys.coverage.length,kit.keys.accuracy.length);
}
