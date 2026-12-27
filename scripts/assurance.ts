import type * as Wiki from '../shared/knowledge.ts';
// Post-freeze only. The diagnostic queues and the selection code have no
// access to this module or to the reference set.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {digest,dimensions} from '../src/source.ts';
import {boundaryReport} from '../src/boundary.ts';
import {intentCounts,checkRecords,classifyIntents,selectRecords} from '../src/assurance.ts';
import {depthProfile,reviewPage} from '../src/balance.ts';
import {matchesReplayDigest} from './replay-digest.ts';

const line=(a:unknown[])=>'| '+a.join(' | ')+' |';
const table=(head:string[],body:unknown[][])=>[line(head),line(head.map(()=>'---')),...body.map(line)].join('\n');
const names=['能力与入口','条件与数据来源','对象与状态','字段与规则','行为与反馈','跨功能关系','接口与系统协作','用户旅程'];
const safe=(s:string)=>s.replace(/[|\r\n\[\]<>\x60]/g,' ');
const scan=({knowledge:k,evidence:e}:Pick<Wiki.Bundle,"knowledge"|"evidence">)=>{
  const {issues,review}=boundaryReport(k,e);
  return {build_id:k.build_id,rows:dimensions.reduce((n,d)=>n+k[d].length,0),issues,review,
    flagged_records:new Set(review.map(x=>x.id)).size};
};
export function scoreOutputs({root,source,out,stages,freeze}:Wiki.Payload){
  const read=(dir:string,file:string)=>JSON.parse(readFileSync(join(dir,file+'.json'),'utf8'));
  const folder=join(source,'evaluation'),policy=read(source,'protocol');
  const final=stages.at(-1),selection=selectRecords(final,freeze.outputs.limit);
  if(digest(selection)!==freeze.outputs.digest||digest(read(out,'record-sample'))!==freeze.outputs.digest||
     digest(policy.assurance.axes)!==digest(dimensions)||policy.assurance.salt!=='record.v1')
    throw Error('整条记录抽查不是封存时的选集');
  const recordReview=read(folder,'record-review');
  const records=checkRecords(selection,recordReview);
  const corpus=read(folder,'boundary'),prior=read(folder,'intent-original');
  const matches=matchesReplayDigest(root,'src/boundary.mjs',policy.intent.current_sha256);
  if(digest(corpus)!==policy.intent.digest||corpus.items.length!==policy.intent.items||
     prior.checker!==policy.intent.previous_sha256||!matches||
     freeze.intent_digest!==policy.intent.digest)
    throw Error('判别规则、对照样本或原始分类版本已变动');
  const now=classifyIntents(corpus);
  const control={before:intentCounts(corpus,prior),after:intentCounts(corpus,now)};
  const scans=stages.map(scan);
  const structure=stages.map(({knowledge:k,evidence:e}:Wiki.Payload)=>({build_id:k.build_id,axes:depthProfile(k,e)}));
  const pages=stages.map(({evidence:e}:Wiki.Payload)=>{
    const {report}=e.product;
    return Object.fromEntries([...report.tasks.map((x:Wiki.Payload)=>x.task),'connections'].map(task=>{
      const items=report.inspection.items.filter((q:Wiki.Payload)=>q.tasks.includes(task)||task==='connections'&&q.tasks.length>1);
      const {items:first}:Wiki.Payload=reviewPage(items,{limit:policy.distribution.limit});
      return [task,{total:items.length,axes:[...new Set(first.map((x:Wiki.Payload)=>x.axis).filter((x:Wiki.Dimension)=>dimensions.includes(x)))].sort()}];
    }));
  });
  const story=(v:Wiki.Payload,name:string)=>[name,v.total,v.product,v.design,v.uncertain,v.supported,v.partial,v.unsupported];
  const collection=(item:Wiki.Payload,i:number)=>{
    const x=recordReview.decisions[item.id];
    const intent=({product:'实现事实',design:'混入设计',uncertain:'不确定'} as Record<string,string>)[x.intent];
    const basis=({supported:'充分',partial:'部分',unsupported:'不足'} as Record<string,string>)[x.support];
    return [i+1,names[dimensions.indexOf(item.dimension)],'`'+safe(item.id)+'`',
      [item.sampled?'分层样本':'',item.warnings.length?'提示':''].filter(Boolean).join(' + '),intent,basis,safe(x.note)];
  };
  const report=[
    '# '+safe(final.knowledge.product??final.evidence.snapshot.product)+' · 知识边界与证据复核',
    '[八维评估](audit.md) · [离线产品知识](reader-'+final.knowledge.build_id+'.html) · [复核记录](assurance.json) · [抽样明细](record-sample.json)',
    '## 真实模型产物',
    '通过结构校验的产物中不应保留被阻止的字段。全量规则扫描只提供线索，不能据此断言所有产品事实都准确或没有混入测试设计。',
    table(['版本','八维记录','明确指令','需回源字段','涉及记录'],scans.map((v:Wiki.Payload,i:number)=>[i?'自查 '+i:'初稿',v.rows,v.issues.length,v.review.length,v.flagged_records])),
    '按末版每个维度的记录标识和快照摘要排序抽取，另复核全部提示所涉及的记录。两个范围重叠 '+records.overlap+' 条，实际共复核 '+records.unique_records+' 条。部分支持通常表示陈述过宽、条件缺失或引用只能证明部分动作，不等同于混入测试设计。',
    table(['范围','条数','产品事实','混入设计','不确定','充分支持','部分支持','支持不足'],[
      ...dimensions.map((d,i)=>story(records.by_dimension[d],names[i])),
      story(records.sampled,'分层抽样合计'),story(records.flagged,'边界提示涉及的记录')]),
    '## 单独的表达对照集',
    '由独立模型在看不到检查器和产物的条件下构造，包含测试设计和合法产品表述。阻止会拒绝写入，提示只要求复核。原始版本沿用固定的逐项分类，当前版本在相同语料上重新计算。这组数据不参与产品覆盖率或产品知识抽样。',
    table(['规则','文字性质','样本','明确阻止','仅提示','无命中'],Object.entries(control).flatMap(([version,duo])=>
      Object.entries(duo).map(([truth,v])=>[version==='before'?'原版':'本轮',truth==='product'?'合法产品表述':'测试设计',v.total,v.blocked,v.review,v.clear]))),
    '## 记录级复核',
    table(['编号','维度','记录','入选方式','性质','依据','说明'],selection.items.map(collection))
  ].join('\n\n')+'\n';
  return {report,data:{scans,records,recordReview,control,decisions:now,structure,pages}};
}
