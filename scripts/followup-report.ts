import type * as Wiki from '../shared/knowledge.ts';
// The same-axis evaluation stays frozen. Expose costs, disagreement and
// secondary analyses separately from the product and primary blind report.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {digest} from '../src/source.ts';
import {versionedSource} from '../src/impact-queue.ts';
import {matchesReplayDigest} from './replay-digest.ts';
import {navigation,sourceURL} from './reports.ts';
import {freshSample,checkSignals} from './support-audit.ts';
import {acquisition,compareLocations,maskedLocations,checkReading} from './propagation-audit.ts';

const labels:Record<string,string>={link:'影响线索',technical:'技术或文案',uncertain:'信息不足',local:'局部',uncovered:'未引片段',propagation:'影响追踪',combined:'混合队列（追加）',
  supported:'充分',partial:'部分',unsupported:'无支持',goals:'目标',conditions:'条件',lifecycle:'状态',causes:'影响'};
const safe=(s:string)=>String(s).replace(/[|\n\r\[\]\x60<>]/gu,' ');
const table=(headers:string[],rows:unknown[][])=>[headers,headers.map(()=>'---'),...rows].map(a=>'| '+a.join(' | ')+' |').join('\n');
const markdown=(rows:string[])=>rows.join('\n\n')+'\n';
function check(condition:unknown,why:string){if(!condition)throw Error(why)}

function compareReading(project:Wiki.Project,acquired:Wiki.Payload,before:Wiki.Payload,repeat:Wiki.Payload){
  const b=new Map<string,Wiki.Payload>(repeat.positions.map((x:Wiki.Payload)=>[x.id,x]));
  const results:Wiki.Payload={},details=[];
  for(const [method,which] of Object.entries<Wiki.Payload>(before.results)){
    const positions=before.positions.filter((x:Wiki.Payload)=>which.ids.includes(x.id));
    const same=positions.filter((x:Wiki.Payload)=>x.status===b.get(x.id)!.status);
    const both=same.filter((x:Wiki.Payload)=>x.status==='link');
    const history=both.filter((x:Wiki.Payload)=>versionedSource(x.path));
    results[method]={total:positions.length,first:which.link,second:repeat.results[method].link,
      both:both.length,matching:same.length,versioned:history.length,other:both.length-history.length,
      files:new Set(both.map((x:Wiki.Payload)=>JSON.stringify([x.repo,x.path]))).size};
    const verdict=(x:Wiki.Payload)=>labels[x.status]+' · '+safe(x.note);
    for(const x of positions){
      const key=which.ids.indexOf(x.id)+1;
      const url=sourceURL(project,x);
      const location=x.repo+'/'+safe(x.path)+' '+x.start+'–'+x.end;
      details.push({key,method,id:x.id,versioned:versionedSource(x.path),url,location,first:x,second:b.get(x.id)!,
        row:[labels[method],key,url?'['+location+']('+url+')':location,verdict(x),verdict(b.get(x.id)!)]});
    }
  }
  return {build_id:acquired.build_id,results,details:details.sort((a,b)=>a.key-b.key)};
}

export function followupReport({root,folder,project,final,assessment,selection,review,extended,originalId}:Wiki.Payload){
  const read=(f:string)=>JSON.parse(readFileSync(join(folder,f+'.json'),'utf8'));
  const pre=read('locations'),study=read('support-study'),seal=read('experiments');
  const paths=['locations','reading-first','reading-second','support-study','support-judgments'];
  check(paths.every(x=>digest(read(x))===seal.hashes[x]),'追加实验选集或判读已变化');
  const acquired=acquisition(project,final,{combined:true});
  // Check the original pair in isolation. The post-hoc queue has no model
  // votes and cannot change either the selection or the earlier scores.
  const {combined,...blinded}=acquired.lists;
  const recorded={...acquired,lists:blinded,build_id:originalId};
  const same=pre.source_digest===digest(recorded)&&pre.selection_digest===digest(maskedLocations(recorded,pre.limit));
  check(same,'定位次序或复核包发生变化');
  const changed=Object.entries(pre.algorithms).filter(([p,hash])=>
    !['src/propagation.mjs','src/uncovered.mjs','scripts/propagation-audit.mjs'].includes(p)||
    !matchesReplayDigest(root,p,hash)).map(([p])=>p);
  const first=checkReading(recorded,read('reading-first'),pre.limit);
  const second=checkReading(recorded,read('reading-second'),pre.limit);
  const {results,details}=compareReading(project,acquired,first,second);
  const loc=compareLocations(acquired,assessment);
  const raw=Object.entries(results).map(([method,x])=>[labels[method],x.total,x.first,x.second,x.both,x.files,x.versioned,x.other,x.matching]);
  const page=markdown([
    '# 源码反查能带来哪些线索',
    '[原始八维评审](audit.md) · [声明抽样](proof.md) · [定位数据](locations.json)',
    pre.scope,
    '## 不显示检索来源的两次判读',
    '每路最多取 '+pre.limit+' 个 12 行窗口。打乱次序，保留仓库和路径，只看窗口内原文。完全相同的位置只审一次。判定为影响线索要求能说出触发、条件、另一个操作或对象以及具体变化。二次判读采用相同准则。'+first.interpretation,
    table(['来源','窗口','第一次','第二次','都认为有线索','涉及文件','其中疑似变更脚本','其中其他来源','四类判断相同'],raw),
    '疑似变更脚本按路径和版本化文件名识别，这层拆分是在观察差异后追加的。旧定义可能已被覆盖，其他路径也不一定仍生效。不同路径的总量、重复情况与代码类型都会影响比例。模型来自同一家族，前序工作中已接触部分代码。窗口判读没有重新提供产品参照和 Wiki。',
    '## 关系参照的源码位置',
    '按相同窗口数上限比较，文件结尾可能不足 12 行。不计次级链接，重复定位仍消耗预算。'+loc.interpretation,
    table(['窗口预算','算法','窗口数','实际行数','触及首行 / 全部','相交 / 全部','相交 / 部分或遗漏','相交 / 遗漏'],
      loc.stats.map(v=>[v.budget,labels[v.method],v.candidates,v.lines,v.all.anchor+' / '+v.all.of,v.all.overlap+' / '+v.all.of,
        v.unresolved.overlap+' / '+v.unresolved.of,v.missing.overlap+' / '+v.missing.of])),
    '混合队列在两轮判读完成后追加，只比较回源位置。它把部分窗口留给未引片段和疑似历史变更，因此可能少读某些当前处理位置。只追查跨功能影响时可单用影响追踪。需要同时查找存量定义与后续变更时可选混合队列。三种方法都没有据此改写封存知识或重算八维命中。',
    changed.length?'选样后变更过 '+changed.map(safe).join('、')+'。复算已确认入选窗口、顺序和盲判载荷摘要完全一致。':'选样代码与选集摘要均已核对。',
    '## 窗口逐项判读',
    table(['来源','排名','引文','第一次','第二次'],details.map(x=>x.row))
  ]);
  const code=['src/statement-checks.mjs','src/support.mjs','src/impact-queue.mjs','scripts/support-audit.mjs'];
  const flags=read('proof-flags');
  check(flags.before===digest(study.algorithms)&&flags.sample_digest===study.selection,'声明检查版本与选样不匹配');
  const changes=code.filter(p=>!matchesReplayDigest(root,p,study.algorithms[p]));
  const fresh=freshSample(final,selection,extended,study.limit);
  check(study.selection===digest({...fresh,build_id:originalId}),'追加的声明混入已回源记录，或选集不一致');
  const newReview=read('support-judgments');
  check(newReview.selection_digest===study.selection,'追加证据裁决与原始选集不符');
  newReview.selection_digest=digest(fresh);
  const base=checkSignals(project,final,selection,review);
  const extra=checkSignals(project,final,fresh,newReview);
  const projections=Object.fromEntries(Object.entries({base,extra}).map(([group,run])=>
    [group,run.results.map(({statement_id,...row})=>row)]));
  check(flags.digest===digest(projections),'复算提示与核对记录不一致，须分开报告');
  const matrix=(name:string,v:Wiki.Payload)=>[name,v.total,v.attention,v.limited,v.reached,v.unprompted,v.supported];
  const {link}=navigation(final);
  const item=(x:Wiki.Payload)=>[link(x.record),labels[x.focus],labels[x.status],x.checks.join(' · ')||'—',safe(newReview.decisions[x.key].note)];
  const listed=extra.results.toSorted((a,b)=>Number(a.status==='supported')-Number(b.status==='supported'));
  const proof=markdown([
    '# 声明依据与提示的有效范围',
    '[原抽样](sampling.md) · [整条记录](issues.md) · [追加抽样与提示](proof.json)',
    study.procedure,
    changes.length?'选样后更新了 '+changes.map(safe).join('、')+'。剔除随构建号变化的声明定位 ID 后，全部原抽样与追加样本的记录、声明键、裁决和逐条提示与更新前一致。':'选样版本和提示已经核对。',
    '按原有组内抽取规则，每条记录保留一个声明。排除此前抽查记录后，用新的固定摘要选样。不同任务的非作者仅查看该声明及其直接引用的代码，不显示提示。缺少限定条件、部分结果或关键依据均降为部分支持。原抽样曾用于设计检查项，不能把两组混合计算。',
    table(['追加组','数量','充分支持','部分支持','无支持'],Object.entries(extra.counts).map(([name,v])=>
      [labels[name],v.total,v.supported,v.partial,v.unsupported])),
    '## 提示效果',
    '窄口径排除只在引文外相邻位置出现的条件标记。宽口径把这种标记也列为要读的线索。受限包括部分支持和无支持。看见提示仍需重新判断，不能以无提示推断正确。',
    table(['范围','声明','有提示','受限','提示覆盖受限','遗漏受限','有提示且充分支持'],[
      matrix('原抽样 · 窄',base.focused),matrix('原抽样 · 宽',base.all),
      matrix('追加 · 窄',extra.focused),matrix('追加 · 宽',extra.all)]),
    '## 追加声明逐项回源',
    table(['记录','维度','依据','提示','说明'],listed.map(item))
  ]);
  return {page,proof,locations:{...loc,reading_source_digest:pre.source_digest,combined_after_reading:true,combined_windows:combined,results,changed,details:details.map(({row,...detail})=>detail)},
    evidence:{selection:fresh,review:newReview,base,extra}};
}
