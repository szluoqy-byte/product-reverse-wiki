// Optional qualitative cross-check, independent of the formal adjudication.
// Take the first masked draw per formal arm and dimension. Reproduce the
// anonymization without looking at any coverage, accuracy or support vote.
import {join} from 'node:path';
import type {Run,Reference,Frames,Payload,Report,AuditNote} from './types.ts';
import {check,sha,exists,save,json} from './core.ts';
import {blind} from './blind.ts';
import {independentFiles} from './independent.ts';

export function spotSelection(ctx:Run){
  const cfg=json(ctx.config);
  const files=ctx.src.manifest.files.map(x=>({...x,repository:cfg.repos[x.repo].repository,commit:cfg.repos[x.repo].commit}));
  const kit=independentFiles({seed:[ctx.seal.snapshot_id,ctx.p.assessment.seed],roster:blind(ctx),
    reference:ctx.read<Reference[]>('reference.json'),frames:ctx.read<Frames>('assessment/classify.json'),files});
  const formal=ctx.read('protocol.json').paired.comparison as string[];
  const selected=new Set<string>();
  const items=kit.keys.accuracy.filter(row=>{
    const key=row.method+'/'+row.dim;
    if(!formal.includes(row.method)||selected.has(key))return false;
    selected.add(key);
    return true;
  });
  const sample={basis:'paired-audit.saved-frame-first.v1',mode:'按正式组与维度取固定匿名抽查表首项。只作额外回源检查，不改变评分。',
    source:sha(kit.accuracy['ballot.csv']),order:items.map(x=>x.id)};
  const file=join(ctx.dir,'spot-sample.json');
  if(!exists(file)){
    check(!ctx.offline&&!exists(join(ctx.dir,'calls/accuracy')),'Must select before the first accuracy call');
    save(file,sample);
  }
  check(sha(ctx.read('spot-sample.json'))===sha(sample),'Changed source-check sample');
  return {sample,items,cfg};
}

interface Review {
  at:string;sample:string;notes:{id:string;status:'S'|'Q'|'X';sources:string[];note:string}[]
}
export function spotMarkdown(ctx:Run,data:Report){
  const {sample,items,cfg}=spotSelection(ctx);
  const review=ctx.read<Review>('spot-review.json');
  const first=data.summary.costs.ledger.filter((m:Payload)=>m.phase==='accuracy').map((m:Payload)=>m.at).sort()[0];
  check(review.at>=ctx.read('assessment-protocol.json').at&&review.at<first&&review.sample===sha(sample)&&
    sha(review.notes.map(x=>x.id))===sha(sample.order),'Spot review timing, completeness or sample mismatch');
  const link=(ref:string)=>{
    const {path,start,end,repo}=ctx.src.range(ref);
    const {repository,commit}=cfg.repos[repo];
    const url='https://github.com/'+repository+'/blob/'+commit+'/'+path.split('/').map(encodeURIComponent).join('/')+'#L'+start+'-L'+end;
    return /^[\w.-]+\/[\w.-]+$/.test(repository)?'['+ref+']('+url+')':ref;
  };
  const tags={S:'可支持',Q:'保留限定',X:'与源码冲突'};
  const audit:AuditNote[]=[];
  const rows=items.map(({method,dim,n},i)=>{
    const {sources,status,note}=review.notes[i],doc=data.detail.find(d=>d.key===method)!;
    const judge=doc.accuracy.find(x=>x.n===n)!;
    check(judge?.dim===dim&&Object.hasOwn(tags,status)&&note.length&&sources.length,'Unknown or invalid reviewed statement');
    const refs=sources.map(link).join(' ');
    if(status!=='S')audit.push({method,n,refs:sources,note:tags[status]+'。'+note});
    return '| '+[i+1,method+' · '+n,data.summary.methodology.dimensions[dim-1][0],judge.status,
      tags[status],note.replaceAll('|','\\|'),refs].join(' | ')+' |';
  });
  const markdown=[
    '# 额外回源检查',
    '在正式准确性判读开始前，按匿名准确性问卷的既定顺序，取正式组各维度第一条可用样本，共 '+items.length+
      ' 条。顺序和问卷摘要见 [取样](spot-sample.json)，回源意见完成于 '+review.at+'，见 [检查记录](spot-review.json)。表中补入正式判读与计分文档行号，便于定位。',
    '由实施本轮的助手阅读固定源码和匿名片段完成，未另请人工签署。文体可能暴露方法。这里只核对表述和重要限定，不算第二套准确率，不修订任何主分、引文或参照答案。',
    '“可支持”表示相应语境下能找到依据。“保留限定”提示把话说得更精确可避免误读，未必是错误。“与源码冲突”说明至少一个实质细节不成立。正式判读 C 为整条正确，P 为部分正确，X 为错误，U 为无法核实。新找的出处不归入参赛者的原始引文。',
    ['| 序号 | 方法与行号 | 主维度 | 正式 | 复核 | 理由与限制 | 核对位置 |','| --- | --- | --- | --- | --- | --- | --- |',...rows].join('\n')
  ].join('\n\n')+'\n';
  return {audit,markdown};
}

