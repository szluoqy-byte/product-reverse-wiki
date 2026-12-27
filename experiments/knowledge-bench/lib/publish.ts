import type * as B from './types.ts';
import {join} from 'node:path';
import {home,root,save,json,check,exists,sha,sums} from './core.ts';
import {results,containsPivot} from './results.ts';
import {verifyCollection} from './verify.ts';
export const pct=(n:number|null,digits=1)=>n==null?'—':(n*100).toFixed(digits)+'%';
export const number=(x:number|null)=>x==null?'—':Math.round(x).toLocaleString('en-US');
const score=(a:B.Payload,k='H')=>a.n?a[k]+'/'+a.n:'—';
const factMeasures=(a:B.Payload)=>[score(a.breadth),score(a.depth),score(a.accuracy,'C')].join(' · ');
const usage=(a:B.Payload)=>[a.calls,number(a.input),number(a.cached),number(a.output),number(a.reasoning),number(a.gross),number(a.uncached)];
export const statuses:Record<string,string>={delivered:'已交付',citation_warnings:'文本交付，有无效引文',invalid_native_build:'候选可读，未通过原生构建',repair_excluded:'修正隔离，按自查稿计分',over_limit:'超额轮隔离，未完整交付',budget_guard:'余量不足，未完成'};
const table=(labels:string[],rows:unknown[][])=>{
  const row=(cells:unknown[])=>'| '+cells.map(x=>String(x??'—').replaceAll('|','\\|').replace(/\r?\n/g,' ')).join(' | ')+' |';
  return [row(labels),row(labels.map(()=>'---')),...rows.map(row)].join('\n');
};
const tally=(v:B.Payload,keys:string)=>Array.from(keys,k=>v[k]).join(' / ');
const signed=(delta:number|null)=>delta==null?'—':(delta>0?'+':'')+(delta*100).toFixed(2);
const unit=(v:B.Payload)=>score(v)+' ('+pct(v.rate)+')';
const accuracyText=(a:B.Payload)=>score(a,'C')+' ('+pct(a.rate)+')';
const costTable=(rows:[string,B.Payload][])=>table(['范围','调用','输入','含缓存','输出','含推理','毛量','扣除缓存后'],rows.map(([name,t])=>[name,...usage(t)]));
export function markdown(data:B.Report){
  const s=data.summary,{arms,methodology:p,costs:c}=s;
  const h=c.history,anchor=arms.find(a=>a.key==='product')??arms.at(-1)!,dims=p.dimensions.map(([name])=>name);
  const source=s.sources.map(x=>'['+x.repository+' @ '+x.commit.slice(0,8)+'](https://github.com/'+x.repository+'/tree/'+x.commit+')').join('、');
  const parts=['# '+s.product+' 产品知识对照实验',
    '**'+s.run+'**　|　'+s.model+' · '+s.effort+'　|　'+s.cli+'　|　同宿主工作流对照，单产品单次计分',
    '本轮在 '+source+' 的 '+s.input.files+' 个生产文件、'+number(s.input.lines)+' 行编号原文上进行。快照 `'+s.input.snapshot+'`。没有提供业务流程、历史用例、新需求或已生成 Wiki。结论只适用于这版静态源码。',
    '[阅读结论](discussion.md) · [交互报告](../../../../out/comparison/'+s.run+'/report.html) · [运行协议](../../README.md) · [机器结果](results.json) · [逐题对照](facts.csv) · [各组配对](pairings.csv) · [准确性抽样](accuracy.csv) · [用量明细](usage.csv)',
    '## 主要结果',
    '广度与深度按八维等权。只有所有关键限定成立才记命中。准确性核实抽到的整条原文，主列为各维等权。引文列是严格命中且原引文充分支持的题数除以全部参照。四项分别看，不计算综合排名。',
    table(['工作流','广度','深度','严格命中','抽样准确性 · 等权','整条正确 / 样本','可直接追溯','交付状态'],arms.map(a=>[
      a.name,unit(a.breadth),unit(a.depth),unit(a.overall),pct(a.accuracy.macro),accuracyText(a.accuracy),a.overall.support.S+'/'+a.overall.n+' ('+pct(a.overall.traced)+')',statuses[a.status]+(a.status==='repair_excluded'&&a.producerStatus==='invalid_native_build'?'，未通过构建':'')
    ])),
    '各方法在相同独立文本宿主上运行。通用 Agent 自选组织，外部方法读固定版本的工作流和模板，本项目按语义输入交付并尝试原生校验。上游 CLI、联网、脚本、交互和原生多 Agent 调度未执行。本项目名称中的 v0.3 是知识格式版本。候选原文的内容分与成功构建可发布产品 Wiki 分开解释。',
    '## 八维明细',
    '每格依次为 **广度命中 / 题数 · 深度命中 / 题数 · 整条正确 / 抽样数**。缺测表示该类没有可抽样正文。同一维度的广度或深度各自每题占 '+(100/p.references.perAxis).toFixed(1)+' 个百分点。',
    table(['知识维度',...arms.map(a=>a.name)],dims.map((d,i)=>[d,...arms.map(a=>factMeasures(a.byDim[i]))])),
    '### 在相同参照上逐题配对',
    '以下以 '+anchor.name+' 为左侧，差值单位为百分点。仅比较共同题目，不把两组输出的不同抽样行强行配对。',
    table(['右侧','共同命中','仅左','仅右','都未命中','广度差值','深度差值','合并差值'],arms.filter(a=>a.key!==anchor.key).map(a=>{
      const r=s.compare.find(x=>x.left===anchor.key&&x.right===a.key)!;
      return [a.name,r.overall.both,r.overall.leftOnly,r.overall.rightOnly,r.overall.neither,signed(r.breadth.delta),signed(r.depth.delta),signed(r.overall.delta)];
    })),
    '下表仅计同时具备原始充分引文的命中，仍使用全部共同参照为分母。全部方法两两比较及分维度差值见[配对明细](pairings.csv)。',
    table(['右侧','双方可追溯','仅左','仅右','双方均未达到','广度差值','深度差值','合并差值'],arms.filter(a=>a.key!==anchor.key).map(a=>{
      const r=s.compare.find(x=>x.left===anchor.key&&x.right===a.key)!.direct;
      return [a.name,r.overall.both,r.overall.leftOnly,r.overall.rightOnly,r.overall.neither,signed(r.breadth.delta),signed(r.depth.delta),signed(r.overall.delta)];
    })),
    '### 判读稳定性',
    '首轮双评采用独立会话，标签分歧时由另一会话独立裁决。交集与并集保留首轮判断，展示结论对判读口径的敏感度。κ 只区分命中与未命中。评委与作者同模型，不能视作独立专家共识。',
    table(['工作流','全 / 部分 / 缺失 / 矛盾','双评同级','H 的 κ','双评交集','双评并集','裁决后 H','准确性同级'],arms.map(a=>{
      const q=a.overall.agreement;
      return [a.name,tally(a.overall,'HPMX'),pct(q.agreement),q.kappa?.toFixed(3),q.both,q.either,a.overall.H,pct(a.accuracy.agreement.agreement)];
    })),
    '### 输出准确性和长短差异',
    '按主语义重新归类，排除纯标题等，再去除规范化后完全相同的正文。每维按固定种子最多抽 '+p.assessment.accuracyPerDimension+' 条。不等样本量时同时列八维等权、实际样本与按各维抽样池大小加权结果。后者估计的是去重后的原文单元。缺少任一维样本时，不给完整八维等权分。',
    table(['工作流','入池','样本','全 / 部分 / 错 / 不可核','八维等权','按样本','按池加权','中位字符','单项复核','摘录包含落字'],arms.map(a=>[a.name,a.counts.pool,a.accuracy.n,tally(a.accuracy,'CPXU'),pct(a.accuracy.macro),pct(a.accuracy.rate),pct(a.accuracy.weighted),a.counts.medianCharsPerDraw,accuracyText(a.focus),a.focus.pivotInQuote+'/'+a.focus.n])),
    '多事实单元一处出错就不能记全对。附加检查在同一批样本内按固定种子选文字位置，由独立会话只核实附近一项主张。它是单评，长主张的入选概率更高。最右列事后检查摘录能否覆盖指定字符。空白或栏目名允许选邻近主张，摘录未覆盖标记也可能来自同一主张。评委有时选择较远的语句，结果只供诊断。两种口径都不能直接推断所有业务事实的逐条准确率。',
    table(['工作流','少于 100 字符','100 至 199 字符','至少 200 字符'],arms.map(a=>[a.name,...a.lengths.map((x:B.Payload)=>score(x,'C'))])),
    '### 引文和边界',
    '只评严格命中所定位原文自带的有效区间，不拿其他源码补证。越界区间整段无效。命中的多条原文可联合举证。证据跨度较大的方案拥有更多可见上下文。测试设计筛查覆盖匿名化后非空原文，单独列出疑似项，不作覆盖加分。单评筛查未发现不代表绝无混入。',
    table(['工作流','充分 / 部分 / 不足','无有效定位的命中','每命中平均引文行','越界 / 定位','测试设计 / 未决 / 扫描'],arms.map(a=>[
      a.name,tally(a.overall.support,'SPN'),a.counts.withoutCites,a.counts.meanLinesPerHit?.toFixed(1),a.counts.invalid+'/'+a.counts.references,
      [a.intent.design,a.intent.unclear,a.intent.number].join(' / ')])),
    '#### 同一批已命中事实的举证差异',
    '下表是补充检查。只看所有组都答完整的 '+s.commonProof.ids.length+' 题，可以控制事实难度的差异。纳入哪些题取决于本轮输出，换一组方法时这个集合会变。它不能代替以全部参照为分母的直接追溯率。行数为命中原文自带的有效源码范围，重叠处按行去重。',
    table(['工作流','共同题中引文充分','共同题中位行数','所有命中中位行数','所有命中第 90 百分位','所有命中最大行数','超过 100 行'],s.commonProof.rows.map((x:B.Payload,i:number)=>[arms[i].name,score(x.shared.support,'S'),x.shared.median,x.allHits.median,x.allHits.p90,x.allHits.max,x.allHits.over100])),
    '## 实际 Token',
    '每组毛量上限 '+number(p.budget.totalTokens)+'，其中输出不超过 '+number(p.budget.outputTokens)+'。毛量为输入含缓存加输出含推理，不重复累加子项。各组预算相同，实际使用量不同。CLI 在每轮结束返回计量，生成前估算，超额响应整轮隔离。以 Token 衡量资源，不换算货币。',
    costTable(arms.map(a=>[a.name,a.totals])),
    table(['工作流','每百个命中所用毛量','每百个可追溯命中','初稿 / 最后提交校验错误','额外格式修正'],arms.map(a=>[a.name,number(a.per100),number(a.per100Supported),
      (a.initialErrors??'—')+' / '+(a.finalErrors??'—'),!a.repair?'无':a.transport?.apply?'采用':'隔离'])),
    '文字组只检查标准定位。本项目还执行 Schema 与构建约束，校验错误数量不能跨组排名。表中最后提交含被隔离的格式修正，计分正文中的实际越界数量见引文表。',
    '### 参照及评审另计',
    costTable([['参照编制与复核',c.reference],['计分轮提取（含计划）',c.author],...Object.entries({scope:'黑盒范围复核',classify:'匿名归类',coverage:'命中双评与裁决',accuracy:'整条核实与裁决',focus:'单项敏感性复核',evidence:'直接引文'}).filter(([key])=>c.phases[key]).map(([key,name]):[string,B.Payload]=>[name,c.phases[key]]),['评分小计',c.review],['计分轮合计',c.total]])];
  const extra=c.ledger.filter((m:B.Payload)=>m.job.includes('-bounds'));
  if(extra.length)parts.push('评委坐标连续三次不合法时，只对尚无有效票的题目补充文件真实末行。共 '+extra.length+' 次这样的请求，合计 '+number(extra.reduce((a:number,m:B.Payload)=>a+m.input_tokens+m.output_tokens,0))+' Token，已计入各评审阶段。原始参赛引文保持不变。');
  if(c.unmetered.length)parts.push('另有 '+c.unmetered.length+' 次请求没有返回完成计量，不按零消耗处理，均按原提示重试。表内仅汇总可核验完成记录。详见[失败与重试清单](failed-attempts.json)。');
  if(h)parts.push('### 预算校准与已计量总消耗',
    '首轮 '+h.prior+' 有整批超过输出上限。未看分数，停止该轮评分，四组都从各自原始计划重新进行三批写作和自查。只复用预先封存的参照和计划。第二轮每批目标 '+number(p.budget.targets[1])+'，自查目标 '+number(p.budget.targets[4])+'，绝对上限不变。首轮不参与成绩比较。输出超额轮保留计量和原始记录，整轮隔离。',
    table(['首轮工作流','状态','调用','毛量','输出','整轮隔离'],h.priorByArm.map((a:B.Payload)=>[arms.find(x=>x.key===a.key)!.name,statuses[a.status],a.totals.calls,number(a.totals.gross),number(a.totals.output),a.isolated.join(', ')||'无'])),
    costTable([['首轮含参照',h.priorAll],['复用量，已计入首轮',h.shared],['计分轮新增提取',h.newAuthor],['计分轮新增合计，含评分',h.newAll],['跨轮去重合计',h.unique]]));
  const se=s.sensitivity;
  if(se.reviewed)parts.push('## 黑盒范围敏感性',
    '所有方法的输出封存后、首次内容判读前，另行登记两次相互隔离的参照分类。只有两次都认定为对外产品事实才保留。保留 '+se.jointlyExternal+' / '+se.reviewed+' 题。以下是补充检查，原始题目的判定与分数保持不变。条目详见[独立分类](scope.json)。',
    table(['工作流','外部广度','外部深度','外部合计','外部广度等权','外部深度等权','全题同源区间等权'],se.rows.map((r:B.Payload,i:number)=>[arms[i].name,unit(r.breadth),unit(r.depth),unit(r.overall),pct(r.breadth.macro),pct(r.depth.macro),pct(r.grouped)])),
    '只保留外部可用信息后各维题量不同，实际分母与宏平均分开报告。最右列是另一项去相关检查，在全部参照中以完全相同的文件和行号区间集合为一组，先组内平均再对 '+se.groupCount+' 组等权。共享区间不必然等于同一个事实，此值只反映重复加权的敏感度。');
  parts.push('## 审计材料',
    '同一项目只执行一次正式计分。八维各有有限参照，源文件、业务路径和样本之间存在关联。不同批次采用独立会话，但同模型偏好、原文风格、抽样单位和题目选择仍会影响结果。不能据此推断跨产品显著性、外部项目原生能力、已部署行为或测试设计的实际增益。',
    '[版本与输入](registration.json) · [源文件清单](source.json) · [方法配置](methods.json) · [冻结参照](reference.json) · [计分配置](assessment-protocol.json) · [评分原始记录](assessment/) · [判读与提取用量](calls/) · [实际评分正文](reviewed/) · [作者最终输出](artifacts/)',
    '评审封存摘要 `'+s.assessment+'`。');
  return parts.join('\n\n')+'\n';
}


export function csv(rows:unknown[][]){
  return '\uFEFF'+rows.map(row=>row.map(x=>{
    let value=String(x??'');
    if(typeof x==='string'&&/^[\s]*[=+\-@]/.test(value))value="'"+value;
    return '"'+value.replaceAll('"','""')+'"';
  }).join(',')).join('\r\n')+'\r\n';
}
const sumGrades=(v:B.Payload)=>v.votes.map((x:B.Vote)=>x.status).join(' ');
const references=(v:B.Payload)=>v.cited.join(' ');
export function sheets({summary:s,detail,reference,eligibility=[]}:{
  summary:{compare:B.Payload[];arms:B.Payload[];methodology:{dimensions:string[][]};costs:B.Payload};
  detail:Pick<B.Detail,'key'|'hits'|'proof'|'accuracy'|'focus'|'cards'|'rows'>[];
  reference:B.Reference[];eligibility?:B.Payload[]
}){
  const details=Object.fromEntries(detail.map(x=>[x.key,x]));
  const keep=new Map(eligibility.map(x=>[x.id,x.keep?'保留':'不保留']));
  const pair=[['左侧','右侧','口径','范围','分母','共同命中','仅左','仅右','均未命中','左减右百分点']];
  for(const entry of s.compare){
    if(s.arms.findIndex(x=>x.key===entry.left)>s.arms.findIndex(x=>x.key===entry.right))continue;
    const group=[entry.left,entry.right].map(key=>s.arms.find(a=>a.key===key)!.name);
    for(const [mode,rows] of [['H',entry],['H 且 S',entry.direct]]){
      for(const [scope,x] of [['全部',rows.overall],['广度',rows.breadth],['深度',rows.depth],
        ...rows.byDim.map((v:B.Payload,i:number)=>[s.methodology.dimensions[i][0],v])])
        pair.push([...group,mode,scope,x.n,x.both,x.leftOnly,x.rightOnly,x.neither,x.delta==null?null:+(x.delta*100).toFixed(4)]);
    }
  }
  const fact=[['题号','维度','方向','参照事实','参照定位','方法','严格判读','双评及裁决','关联原文行','理由','引文判读','可用原引文','无效原引文','引文理由','严格命中涉及的有效行数','范围复核','每票理由']];
  const acc=[['方法','主维度','原文行','原文单元','匿名正文','严格判读','双评及裁决','回源定位','理由','抽取的局部主张','局部判读','局部回源','局部理由','双评及裁决逐票理由','每票回源','选取位置从零计数','摘录是否包含落字']];
  const dims=[['方法','维度','广度命中','广度题数','深度命中','深度题数','完全正确','核实样本','部分正确','错误','不可核实','抽样池','单项正确','引文充分','引文判读数']];
  const usage=[['本轮阶段','工作项','模型','推理强度','开始时间','结束时间','毫秒','输入','其中缓存','输出','其中推理','毛量','目标输出','输入SHA256','输出SHA256']];
  for(const [id,factText,evidence] of reference){
    for(const {key,name} of s.arms){
      const r=details[key],v=r.hits.find(x=>x.id===id)!,p=r.proof.find(x=>x.q===id);
      fact.push([id,s.methodology.dimensions[+id[1]-1][0],id[2]==='B'?'广度':'深度',factText,evidence.join(' '),name,v.status,sumGrades(v),references(v),v.note,p?.status,p?.allowed.join(' '),p?.invalid.join(' '),p?.note,p?.lines,keep.get(id),v.votes.map((x:B.Vote)=>x.note).join(' / ')]);
    }
  }
  for(const a of s.arms){
    const r=details[a.key];
    for(const d of a.byDim)dims.push([a.name,d.dimension,d.breadth.H,d.breadth.n,d.depth.H,d.depth.n,d.accuracy.C,d.accuracy.n,d.accuracy.P,d.accuracy.X,d.accuracy.U,d.population,d.focus.C,d.overall.support.S,d.overall.H]);
    for(const v of r.accuracy){
      const f=r.focus.find(x=>x.n===v.n);
      check(f,'Missing focus ballot');
      acc.push([a.name,s.methodology.dimensions[v.dim-1][0],v.n,r.rows[v.n-1],r.cards.find(x=>x.n===v.n)!.body,v.status,sumGrades(v),references(v),v.note,f.quote,f.status,references(f),f.note,v.votes.map((x:B.Vote)=>x.note).join(' / '),v.votes.map(references).join(' / '),f.offset,containsPivot(r.cards.find(x=>x.n===v.n)!.body,{quote:f.quote,offset:f.offset})?'是':'否']);
    }
  }
  for(const x of s.costs.ledger)usage.push([x.phase,x.job,x.model,x.effort,x.at,x.done,x.ms,x.input_tokens,x.cached_input_tokens,x.output_tokens,x.reasoning_output_tokens,x.input_tokens+x.output_tokens,x.target,x.prompt,x.response]);
  return {'pairings.csv':csv(pair),'dimensions.csv':csv(dims),'facts.csv':csv(fact),'accuracy.csv':csv(acc),'usage.csv':csv(usage)};
}
export async function publish(ctx:B.Run){
  verifyCollection(ctx);
  const data=await results(ctx);
  const path=join(home,'out','comparison',ctx.run);
  const notes=join(ctx.dir,'discussion.md');
  if(!exists(notes))save(notes,'# 判断范围\n\n该产品为单次校准，完整结果与局限见[实测表](README.md)。\n');
  const docs:Record<string,string|B.Report['summary']>={'results.json':data.summary,'README.md':markdown(data),...sheets(data)};
  for(const rec of data.detail){
    const arm=ctx.arms.find(a=>a.key===rec.key)!;
    const name='reviewed/'+arm.key+(arm.adapter==='semantic'?'.jsonl':'.md');
    docs[name]=rec.rows.join('\n')+'\n';
  }
  const labels:Record<string,string>={'delivery.md':'构建与交付诊断','spot-checks.md':'共同参照回源复核','accuracy-checks.md':'准确性分歧回源复核'};
  const local=Object.keys(labels).filter(name=>exists(join(ctx.dir,name)));
  if(local.length)docs['README.md']+='\n'+local.map(name=>'['+labels[name]+']('+name+')').join(' · ')+'\n';
  const {report}=await import('./report.ts');
  if(exists(join(ctx.dir,'notes.json')))data.notes=json<string[]>(join(ctx.dir,'notes.json'));
  // Post-study commentary stays in the reader, outside the scored panel.
  if(exists(join(ctx.dir,'audit-notes.json'))){
    data.auditNotes=ctx.read<B.AuditNote[]>('audit-notes.json');
    for(const row of data.auditNotes){
      const hit=row.id&&data.reference.some(([id])=>id===row.id);
      const arm=data.detail.find(x=>x.key===row.method);
      check(row.note&&(!row.method||arm)&&(hit&&!row.n||!row.id&&arm?.accuracy.some(x=>x.n===row.n)),'Invalid audit note');
      for(const r of row.refs)ctx.src.range(r);
    }
  }
  const html=report(data);
  const output=(folder:string,name:string,body:unknown)=>save(join(folder,name),body,{replace:true});
  for(const [key,value] of Object.entries(docs))output(ctx.dir,key,value);
  output(path,'report.html',html);
  output(path,'audit.json',data);
  const notesList=['notes.json','audit-notes.json','reviewer-repair.json','delivery.md','spot-checks.md','accuracy-checks.md','spot-questions.json','unscored-diagnostic.json','delivery-diagnostic.json','scope.json','scope-protocol.json','failed-attempts.json'].filter(f=>exists(join(ctx.dir,f)));
  const manifest={data:sha(data),source:sha(ctx.read('assessment-seal.json')),files:sums(ctx.dir,[...Object.keys(docs),'discussion.md',...notesList]),offline:sums(path,['report.html','audit.json']),
    generator:sums(root,['lib/publish.ts','lib/report.ts','lib/results.ts','lib/verify.ts','lib/scope.ts','lib/failures.ts'])};
  output(ctx.dir,'publication.json',manifest);
  console.log('Report ready',path,sha(manifest));
}

