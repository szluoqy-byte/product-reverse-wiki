import type * as Wiki from '../shared/knowledge.ts';
// Secondary analyses only, after both the product and same-axis judgments
// have been sealed. No reverse dependency from the extraction/inspection path.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {digest,dimensions} from '../src/source.ts';
import {intentReview,screenIntents,intentGuide} from '../src/intent.ts';
import {intentBatches} from '../src/intent-batches.ts';
import {maskIntents,evaluateIntents} from '../src/intent-eval.ts';
import {intentCounts,classifyIntents} from '../src/assurance.ts';
import {branchCheck} from '../src/branch-check.ts';
import {matchesReplayDigest} from './replay-digest.ts';
import {confirmReplay,rebindPass} from './rebind-review.ts';
import {navigation} from './reports.ts';

const assert=(value:unknown,message:string)=>{if(!value)throw Error(message)};
const safe=(s:string)=>String(s).replace(/[|\r\n\[\]<>\x60]/g,' ');
const table=(keys:string[],rows:unknown[][])=>[keys,keys.map(()=>'---'),...rows].map(a=>'| '+a.join(' | ')+' |').join('\n');
const dimension=(d:Wiki.Dimension)=>['能力与入口','条件与数据','对象与状态','字段与规则','行为与反馈','跨功能关系','系统交互','端到端旅程'][dimensions.indexOf(d)]??d;

export function intentReport({folder,root,final,selection,review,freeze}:Wiki.Payload){
  const read=(f:string)=>JSON.parse(readFileSync(join(folder,f+'.json'),'utf8'));
  const seal=read('post-review');
  const files=['review','first-review','sample-review','record-review','extra-review','intent-pass','intent-judgments','mask','unblind','followup','holdout'];
  assert(seal.format==='post-review.v1'&&files.every(name=>digest(read(name))===seal.digests[name]),'补充评审摘要不匹配');
  const pre=read('followup'),mask=read('mask'),unblind=read('unblind');
  const corpus=read('holdout'),masked=maskIntents(corpus),judgments=read('intent-judgments'),cal=read('boundary');
  const recorded=confirmReplay(final,pre.build,freeze);
  assert(digest(intentGuide)===pre.guide&&pre.calibration===digest(cal)&&
    ['intent','intent-eval','boundary','assurance'].every(base=>{
      const path='src/'+base+'.mjs';
      return matchesReplayDigest(root,path,pre.hashes[path]);
    }),'用于复核的规则或校准集有变化');
  assert(mask.followup===digest(pre)&&mask.holdout===digest(corpus)&&mask.items===corpus.items.length&&
    mask.batch_digest===digest(masked)&&unblind.mask===digest(mask)&&unblind.review_digest===digest(judgments)&&
    pre.frozen_at<mask.at&&mask.at<unblind.at&&unblind.at<seal.at,'补充表达集与揭盲记录不匹配');
  const expanded=intentReview(final),base=read('record-review'),extra=read('extra-review');
  assert(extra.format==='additional-review.v1'&&extra.selection_digest===pre.selection&&
    Object.keys(extra.decisions).every(id=>!Object.hasOwn(base.decisions,id)),'追加复核与封存样本重复或选集不匹配');
  const extended={format:'record-review.v1',selection_digest:pre.selection,decisions:{...base.decisions,...extra.decisions}};
  intentReview(recorded).assess(extended);
  const current=expanded.selection();
  assert(digest({...current,build_id:pre.build})===pre.selection,'逐条复核的声明或提示已变化');
  extended.selection_digest=digest(current);
  const assessment=expanded.assess(extended);
  const pass=intentBatches(final),original=read('intent-pass'),votes=rebindPass(recorded,pass,original);
  const all=pass.assess(votes);
  const conflicts:Wiki.Payload[]=[];
  for(const {id} of pass.page().batches){
    const {items}=pass.page(id);
    items.forEach((item:Wiki.Payload,index:number)=>{
      const previous=extended.decisions[item.id]?.intent;
      const intent=({p:'product',d:'design',u:'uncertain'} as Record<string,string>)[votes.decisions[id].labels[index]];
      if(previous&&previous!==intent)conflicts.push({id:item.id,previous,intent});
    });
  }
  const holdout=evaluateIntents(corpus,judgments);
  const calibration=intentCounts(cal,classifyIntents(cal,screenIntents));
  const rows=(version:string,v:Wiki.Payload)=>Object.entries(v).map(([key,x])=>[
    version,key==='product'?'产品':'设计',x.total,x.blocked,x.review,x.clear]);
  const semantic=(method:string,v:Wiki.Payload)=>Object.entries(v).map(([key,x])=>[
    method,key==='product'?'产品':'设计',x.total,x.product,x.design,x.uncertain]);
  const {flagged,sampled,overlap,unique_records}=assessment.counts;
  const stats=(name:string,s:Wiki.Payload)=>[name,s.total,s.product,s.design,s.uncertain];
  const guide=[
    '# 产品事实与测试设计的边界',
    '[主评审](audit.md) · [原始抽样和规则](assurance.md) · [需要限制使用的陈述](issues.md) · [数据](intent.json)',
    '本文为封存后的追加分析。产品记录、原始抽样和八维裁决均未改写。判断依据是执行者的目的是使用已有能力，还是为验证质量额外安排条件、重复、对照或验收。保留产品本身的校验、核对、重试和回查。',
    '## 存量知识的全量意图复核',
    '由非撰写该部分的模型上下文分工阅读 '+all.batches+' 包。正文按记录分组，包含缺口和跨步交接，另审全局说明。未先按敏感词删去记录。与选中记录的逐条判定有 '+conflicts.length+' 处不同。'+all.interpretation,
    table(['范围','记录','产品','设计','不确定'],[...Object.entries(all.by_dimension).map(([d,x])=>stats(dimension(d as Wiki.Dimension),x)),
      stats('八维合计',all.total),stats('全局说明',all.metadata)]),
    '## 对照语句和筛查成本',
    '最初的 '+cal.items.length+' 条表达已经用于调规则。之后先固定规则与判读说明，再对另一组 '+corpus.items.length+' 条中英文表达隐藏类别、理由和原编号，重排顺序，逐条提交意图与说明，最后对照标签。两组均为构造样本，不能外推成真实 Wiki 的误差率。',
    table(['规则','真值','总计','明确阻止','仅提示','无命中'],[
      ...rows('调参后看旧表达',calibration),...rows('原规则看新表达',holdout.first),...rows('扩展规则看新表达',holdout.screen)]),
    table(['判断方式','真值','总计','判产品','判设计','不确定'],[
      ...semantic('仅把提示交给模型',holdout.cascade),...semantic('全部交给模型',holdout.semantic)]),
    '第一种方式按规则拦截明确设计，默认放过无命中项，再取同一批盲判中其余语句的模型判定。它是离线模拟。扩展规则仅用于排序，未加入强制拒绝条件。',
    '## 追加回源',
    '沿用原分层的 '+sampled.total+' 条记录，扩大到 '+flagged.total+' 条有提示记录，重合 '+overlap+' 条。去重后共 '+unique_records+' 条，仅新增 '+Object.keys(extra.decisions).length+' 条回源。提示组有 '+flagged.supported+' 条得到充分支持、'+flagged.partial+' 条部分支持、'+flagged.unsupported+' 条无支持。这个组有选择偏差。全量判读没有把其他记录补算为已查证。',
    seal.limit
  ].join('\n\n')+'\n';
  const branches=branchCheck(final.knowledge,final.evidence,{limit:200});
  for(let start=201;start<=branches.total;start+=200)
    branches.items.push(...branchCheck(final.knowledge,final.evidence,{start,limit:200}).items);
  const {link}=navigation(final);
  const sources=new Map<string,Wiki.Citation>(final.evidence.evidence.map((x:Wiki.Citation)=>[x.id,x]));
  const locate=(refs:string[])=>refs.slice(0,3).map(key=>{
    const {path,lines,url}=sources.get(key)!;
    const label=safe(path.split('/').at(-1)!)+' '+lines.join('–');
    return /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/blob\/[\da-f]{40}\/[^\s()]+$/u.test(url!)?'['+label+']('+url+')':label;
  }).join(' · ');
  const claims=Object.entries<Wiki.Payload>(selection.groups).flatMap(([group,{items}])=>items
    .filter((x:Wiki.Payload)=>review.decisions[x.key].status!=='supported')
    .map((x:Wiki.Payload)=>({group,id:x.id,...review.decisions[x.key]})));
  const issues=[
    '# 引用限制和待核对路径',
    '[离线知识](reader-'+final.knowledge.build_id+'.html) · [按声明回源](sampling.md) · [原抽样](assurance.md) · [全量意图复核](intent.md)',
    '此处是封存后的核查意见。请结合具体条件和受限范围理解旧版行为。整条记录和单个声明分别抽取，可能重复。每行最多链接三处引文，完整引用见 JSON。',
    '## 整条记录',
    table(['记录','维度','限制','原位置'],assessment.attention.map(x=>[link(x.id),dimension(x.dimension),safe(x.note),locate(x.refs)])),
    '## 分项声明',
    table(['记录','范围','限制','原位置'],claims.map(x=>[link(x.id),x.group,safe(x.note),locate(x.refs)])),
    '## 相邻条件或指向冲突',
    '检查了 '+branches.checked+' 条带后续的异常边。'+branches.scope,
    table(['旅程','进入条件','分支条件','引用的观察条件','位置'],branches.items.map(x=>[
      link(x.journey_id),safe(x.incoming?.map(y=>y.when).join(' / ')??'—'),safe(x.when),safe(x.observed.when),locate(x.refs)]))
  ].join('\n\n')+'\n';
  return {guide,issues,extended,votes,data:{recorded_build:pre.build,all,conflicts,assessment,calibration,holdout,claims,branches,
    judgments_digest:digest(judgments),full_review_digest:digest(original),replay_review_digest:digest(votes),seal_digest:digest(seal)}};
}
