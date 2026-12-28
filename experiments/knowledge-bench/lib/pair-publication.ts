import {join} from 'node:path';
import type {Payload,Run} from './types.ts';
import {exists,home,check,sha,root,save,sums,json,text} from './core.ts';
import {openRun} from './runner.ts';
import {sheets} from './publish.ts';
import {report} from './report.ts';
import {exportResults} from '../scripts/export.ts';
import {spotMarkdown} from './pair-spot.ts';
import {extras,sharedReadings,type consolidate} from './pair-stats.ts';

type Study=ReturnType<typeof consolidate>;
const pct=(r:number|null)=>r==null?'—':(100*r).toFixed(2)+'%';
const points=(r:number|null)=>r==null?'—':(r>0?'+':'')+(100*r).toFixed(2);
const fmt=(n:number)=>n.toLocaleString('en-US');
const fraction=(n:number,total:number)=>total?n+'/'+total:'—';
const table=(head:string[],rows:unknown[][])=>[head,head.map(()=> '---'),...rows].map(values=>
  '| '+values.map(v=>String(v??'—').replaceAll('|','\\|').replaceAll('\n',' ')).join(' | ')+' |').join('\n');
const stat=(d:Payload)=>[d.breadth.H,d.depth.H,fraction(d.accuracy.C,d.accuracy.n)].join(' · ');
const score=(m:Payload)=>fraction(m.H,m.n)+' ('+pct(m.rate)+')';
const outcome=(a:Payload)=>[a.name,score(a.breadth),score(a.depth),score(a.overall),
  fraction(a.accuracy.C,a.accuracy.n),pct(a.accuracy.macro),fraction(a.overall.support.S,a.overall.n),
  fmt(a.totals.gross),fmt(a.totals.output)];
const headers=['方法','广度','深度','完整命中','整条正确','八维等权准确性','同行引文充分','毛 Token','输出'];
function grid(s:Payload,group:Payload[]){
  return table(['维度',...group.map(x=>x.name)],s.methodology.dimensions.map(([label]:string[],i:number)=>
    [label,...group.map(x=>stat(x.byDim[i]))]));
}
export function pairMarkdown(ctx:Run,{data,paired:p}:Study){
  const s=data.summary,axes=s.methodology.dimensions;
  const arm=(key:string)=>s.arms.find(x=>x.key===key)!;
  const formal=p.formal.map(arm);
  const sequence=['free','draft','structure','ordinary','product','indexed'].map(arm);
  const stage=p.audit.native,headline=p.effects.filter(x=>!x.dimension);
  const names:Record<string,string>={plain:'A',reverse:'B',codewiki:'C',product:'D',free:'A0',draft:'D0',structure:'D1',ordinary:'D2',indexed:'DI'};
  const code=(key:string)=>names[key]??key;
  const line=(a:string,b:string)=>code(a)+' → '+code(b);
  const changes=p.changes.changed,align=p.alignment;
  const scores=data.detail;
  const distribution=(key:string,code:string)=>scores.find(x=>x.key===key)!.hits.filter(x=>x.status===code).length;
  const previous=openRun(p.previous),prev=previous.read('results.json');
  const old=(key:string)=>(prev.summary??prev).arms.find((x:Payload)=>x.key===key);
  const scope=(key:string)=>s.sensitivity.rows.find((x:Payload)=>x.key===key);
  const first=ctx.p.paired?.carry?.source;
  const calibration=first?openRun(first).read('calibration-audit.json'):null;
  const bodies=(run:Run,key:string)=>[1,2,3].map(i=>run.read('calls/author-'+key+'/part-'+i+'.meter.json').usage.output_tokens as number)
    .reduce((n,x)=>n+x,0);
  const early=bodies(previous,'product'),now=bodies(ctx,'draft');
  const additional=p.changes.costs,layout=p.placement;
  const sharedBefore=p.calibration;
  const bad=s.costs.unmetered.length+ctx.read<Payload[]>('changes/failed-attempts.json').length+(layout?.unmetered.length??0);
  const paths=['structure','ordinary','product'];
  const stages=paths.flatMap(k=>stage.filter(x=>x.key===k));
  const failed=paths.filter(k=>!stage.some(x=>x.key===k));
  const oldD=old('product'),newD=arm('product');
  return [
    '# '+s.product+' · 轻量结构化与定向查漏复测',
    '[离线交互报告](../../../../out/comparison/'+ctx.run+'/report.html) · [结果解读](discussion.md) · [运行协议](../../README.md) · [增益明细](ablation.csv) · [变更复核](changes.csv) · [换序复核](robustness.csv)',
    '## 正式四组',
    '统一使用 '+s.input.files+' 个文件、'+fmt(s.input.lines)+' 行生产源码，模型与推理档位为 `'+s.model+'` 和 `'+s.effort+'`。按同一宿主、同一上限比较。此前已封存的 '+s.questions+' 条参照用于回归测量，不以章节、字段数量或格式给分。',
    layout?table([...headers.slice(0,7),'计入相邻出处',...headers.slice(7)],formal.map(a=>{
      const values=outcome(a);
      values.splice(7,0,fraction(layout.rows.find(x=>x.key===a.key)!.after.S,s.questions));
      return values;
    })):table(headers,formal.map(outcome)),
    'A 为通用 CodeAgent，B、C 分别复用 codebase-reverse 与 codewiki 的固定工作流，D 为轻量事实编译加定向复查。各组实际用量均包含计划、写作与复查。B 和 C 在同一文本宿主执行，没有运行各自完整原生框架。',
    ...(layout?[
      '### 引文另起一行会怎样',
      '**同行引文列对排版敏感。** 原协议只读判定依据行自身附带的定位。下表另作事后核验，允许紧跟的显式证据行，或同一标题下一组连续列表末尾的显式证据项。仅对可用区间增加的题按同一标准重新查原文。没有跨段搜索、修复越界或改判产品知识。完整命中、准确性与主引文分均不改动。',
      table(['工作流','原协议无有效区间 / H','归并后无有效区间 / H','补核题','原协议充分','归并后充分','共同命中题归并后充分'],layout.rows.map(x=>[
        arm(x.key).name,fraction(x.before.noSpan,x.total),fraction(x.after.noSpan,x.total),x.changed.length,
        fraction(x.before.S,s.questions),fraction(x.after.S,s.questions),fraction(x.after.shared,layout.same.length)])),
      '见 [规则与所涉文档行](placement/protocol.json) 和 [逐题补核](placement.csv)。列出的数字仍会受证据区间宽度和单次判读影响。'
    ]:[]),
    '### 不完整的事实和准确性抽样',
    'P 表示条件、交接或范围不全，M 表示未找到，X 表示与参照有实质冲突。这三类都没有计入 H。准确性另抽产品陈述。两票均 C 和至少一票 C 取自前两次原始判读，整条正确数还包含裁决。单项只核对同一条中按固定位置选出的一项主张。',
    table(['工作流','H','P','M','X','初评都 C','至少一票 C','整条正确','单项正确'],formal.map(a=>[
      a.name,...['H','P','M','X'].map(label=>distribution(a.key,label)),
      fraction(a.accuracy.agreement.both,a.accuracy.n),fraction(a.accuracy.agreement.either,a.accuracy.n),
      fraction(a.accuracy.C,a.accuracy.n),fraction(a.focus.C,a.focus.n)])),
    '四组同时完整命中 '+p.formalProof.ids.length+' 题。以下采用相同题目查引文。原始引文按同一题去重，过长的引文可能降低定位效率。',
    table(['工作流','共同题引文充分','引文行数中位数','引文行数 P90','超过百行的题'],p.formalProof.rows.map(v=>[
      arm(v.key).name,fraction(v.shared.support.S,p.formalProof.ids.length),v.shared.median,v.shared.p90,v.shared.over100])),
    '## 八个维度',
    '每格依次是广度命中数、深度命中数和整条正确数/抽查数。前两项每维各 '+s.methodology.references.perAxis+' 题。准确性按匿名内容重新归类后抽查，每维最多 '+s.methodology.assessment.accuracyPerDimension+' 条。缺测用 — 表示。所有评分分母详见 [dimensions.csv](dimensions.csv)。',
    grid(s,formal),
    '## 结构化和定向查漏各起什么作用',
    'A0 是自由首稿。D0 从 A 的内部计划独立写出有业务标签的短行。D1 编译同一份 D0。D2 和 D 各从原稿开始复查一次，共用基础诊断，D 额外收到定向线索。DI 仅取 D 中建立了正式记录关联的行，用来观察独立陈述的贡献。',
    table(headers,sequence.map(outcome)),
    grid(s,sequence),
    '下表均为右侧减左侧的百分点。新增和失去按相同题号配对。准确性来自不同陈述抽样，不能逐题归因。将 H 且原始引文充分记为直接追溯，分母仍为全部参照。',
    table(['路径','广度','深度','准确性','直接追溯','新增','失去','净命中数','差异包含什么'],headline.map(x=>[
      line(x.from,x.to),points(x.breadth),points(x.depth),points(x.accuracy),points(x.direct),x.gain.length,x.lost.length,
      x.gain.length-x.lost.length,x.name])),
    '其中部分题虽然判定改变，支持行正文在另一侧也全部出现。下表按逐字正文匹配，不要求行序和上下文一致。这些差异可能来自文档语境或评委波动，不能直接算作新增或删掉的事实。',
    table(['路径','新增中只引用既有文字','失去时支持文字仍在'],headline.map(x=>[
      line(x.from,x.to),x.addedHitOnOldText.join(' ')||'—',x.lostHitOnKeptText.join(' ')||'—'])),
    '### 相同文字在抽样中重合多少',
    '事后诊断按去掉引文和排版后的匿名正文逐字匹配，含标题等非抽样行。只有两边都恰好出现一次且都抽入主准确性样本的文字才比较判读。只看整条是否为 C。措辞不同也可能等义，语境不同也会影响判读。详见 [同文配对](overlap.csv)，不调整主分。',
    table(['路径','基线去重正文','变体去重正文','共有正文','共同抽查','其中判定改变'],sharedReadings(data,p.effects).map(x=>[
      line(x.from,x.to),x.left,x.right,x.shared,x.rows.length,x.rows.length?x.rows.filter(r=>r.different).length:'—'])),
    '### 定向复查相对普通复查',
    table(['维度','广度差','深度差','准确性差','追溯差','新增题号','失去题号'],p.effects.filter(x=>x.from==='ordinary'&&x.to==='product'&&x.dimension)
      .map(x=>[axes[x.dimension-1][0],points(x.breadth),points(x.depth),points(x.accuracy),points(x.direct),x.gain.join(' ')||'—',x.lost.join(' ')||'—'])),
    '### 对调匿名文档顺序核验',
    '仅对原评分中完整命中与非完整命中不同的题做两次对照。两次均判仅右侧完整算稳定新增，均判仅左侧完整算稳定失去。两次均判两侧表现相同的题计为“同判无差”。判读不一致时逐题取两票的最小与最大净差，范围不是统计置信区间，主分未改。完全相同的输入按无变化处理。',
    table(['路径','原分歧题','稳定新增','稳定失去','同判无差','两票不同','稳定净增','逐题净差范围'],p.changes.pairs.map(x=>[
      line(x.keys[0],x.keys[1]),x.discordant,x.gain,x.loss,x.same,x.split,x.net,x.min+' 至 '+x.max])),
    '### 复查新增或改写的陈述',
    '忽略编号、引文和空白变动。仅统计最终以产品事实交付的新正文或改写正文。原抽样命中者复用对应判定，其余同口径双评并裁决。下表不能代表全文。',
    table(['路径','完全正确 / 增改数','复用原抽样','部分正确','错误','不可核实'],Object.keys(changes).sort().map(k=>{
      const a=changes[k];return [arm(k).name,fraction(a.correct,a.changed),a.reused,...['P','X','U'].map(label=>a.rows.filter(r=>r.status===label).length)];
    })),
    '## 原生知识是否交付',
    stages.map(x=>'[打开 '+code(x.key)+' 预览](../../../../out/comparison/'+ctx.run+'/'+x.key+'/builds/'+x.build+'/wiki/index.md)').join(' · '),
    calibration?'未评分的严格编译校准轮为 `'+first+'`。'+calibration.native.map((x:Payload)=>code(x.key)+' 接收 '+x.accepted+'/'+x.submitted+' 行').join('，')+'。因合并后超过半数行被隔离，在任何模型评审开始前固定兼容规则。三个外部对照、计划及 D0 原稿逐字复用，两个复查重新运行，旧复查用量单列。':'本次未使用交付校准。',
    ...(failed.length?['**未交付**　'+failed.map(code).join('、')+' 未生成原生构建。这些路径只能报告候选文本成绩。']:[]),
    table(['阶段','提交','绑定原生记录','独立陈述','隔离','交付','旅程','不同操作顺序','回读不符','构建'],stages.map(x=>[code(x.key),x.submitted,x.indexed,
      x.independent,x.quarantined,x.accepted,x.counts.journeys,x.actionSequences,x.unconfirmed.length,x.build])),
    table(['阶段','能力','上下文','对象','规则','行为','关系','协作','旅程','步骤','反馈','数据来源','明确读写'],stages.map(x=>[
      code(x.key),...['capabilities','contexts','objects','rules','behaviors','relations','interactions','journeys'].map(k=>x.counts[k]),x.steps,x.feedback,x.dependencies,x.effects])),
    '正式预览可以含隔离项。独立陈述在事实页有单独出处，未生成完整实体关联。隔离行只在回执中保留，不参加正式文档计分。不同操作顺序按步骤中的动作 ID 列表去重，相同顺序可以有不同条件。构建与回读验证结构和定位，不证明语义。上述三条路径共享首稿，不能视作三次独立成功率试验。',
    '### 隔离与复查变动',
    table(['阶段','改正文','仅改出处','追加','删除','修复隔离','其中未改原句','原可读变失去','改过的旅程行'],p.delivery.map(t=>{
      const m=t.metadata;
      return [code(t.key),m.edited.body??0,m.edited.sources??0,m.edited.add??0,t.removed.length,m.regained,m.cascading,m.newlyLost,m.changedJourneys];
    })),
    table(['阶段','越界引文','动作缺失或冲突','连续同名动作','其他','隔离影响行','隔离旅程行 / 提交旅程行'],p.delivery.map(t=>{
      const {missed:m,byType,journeys}=t.metadata;
      return [code(t.key),m.range??0,m.action??0,m.repeated??0,(m.conflict??0)+(m.other??0),byType.L??0,fraction(byType.J??0,journeys)];
    })),
    '详见 [逐行去向](delivery.csv)。正文变化按作者短行中除末尾引文外的原字节比较，含仍被隔离的改动。修复隔离按首稿原行追踪，含改好上游定义后无需改写即可恢复的依赖。上面的准确性补充核验按评委看到的最终文档比较，恢复交付的事实也可能进入样本。两处的分母不同。',
    ...(align?[
      '### 定向线索指向哪些缺口',
      '事后只比较源码行号。首稿编译后的事实共引用 '+fmt(align.lines.prior)+' 行。定向复查另外给出 '+align.counts.signals+' 处信号和 '+align.counts.spans+' 处空白区间，合计去重 '+fmt(align.lines.hinted)+' 行。将这些行与每道题事先封存的出处取交集，分子均为题数。',
      table(['范围','题数','旧引文有交集','旧引文已含全部位置','信号有交集','空白区间有交集','两类提示合计去重'],align.subsets.map(v=>[v.label,v.total,v.prior,v.full,v.signals,v.spans,v.touched.length])),
      '详见 [逐题位置表](alignment.csv)。行号重叠不表示题意已写清。参照位置也不是唯一可能依据。这里不衡量 '+align.counts.questions+' 个业务问题、'+align.counts.junctions+' 组共享对象、通用诊断或附近代码的间接作用。参照未用于生成提示。'
    ]:[]),
    '## 跨轮和范围敏感性',
    table(['工作流','上轮完整命中','本轮完整命中','上轮输出','本轮输出','上轮毛量','本轮毛量'],formal.filter(a=>old(a.key)).map(a=>{
      const prev=old(a.key);return [a.name,prev.overall.H,a.overall.H,fmt(prev.totals.output),fmt(a.totals.output),fmt(prev.totals.gross),fmt(a.totals.gross)];
    })),
    '同为三批写作，输出用量从 '+fmt(early)+' 变为 '+fmt(now)+'，变化 '+pct((now-early)/early)+'。完整 D 路径的输出用量变化 '+pct((newD.totals.output-oldD.totals.output)/oldD.totals.output)+'。上轮 D 原生构建失败，仅有候选成绩。本轮与上轮的差别还包括写作采样、内部计划和复查变化。',
    '只看两票都认为面向外部的 '+s.sensitivity.jointlyExternal+' 项用于检查结论是否受内部实现比例影响。下表双票交集和并集仍使用全部题目。',
    table(['方法','对外广度','对外深度','对外合计','两票都 H','至少一票 H','四级票一致率','测试设计 / 存疑行'],s.arms.map(a=>[
      a.name,score(scope(a.key).breadth),score(scope(a.key).depth),score(scope(a.key).overall),a.overall.agreement.both,
      a.overall.agreement.either,pct(a.overall.agreement.agreement),a.intent.design+' / '+a.intent.unclear])),
    '## 成本与复核',
    table(['范围','调用数','毛 Token','输出 Token'],[
      ['作者去重后',s.costs.author],['主判读',s.costs.review],['补充核验',additional],...(layout?[['引文排版补核',layout.costs]]:[]),
      ...(sharedBefore?[['单独隔离的校准复查',sharedBefore]]:[]),['历史参照，仅复用',s.costs.reference]
    ].map(([label,x])=>[label,x.calls,fmt(x.gross),fmt(x.output)])),
    '本轮新增已计量 '+fmt(p.cost.allNew)+' Token，共 '+(p.cost.calls+(sharedBefore?.calls??0))+' 次。排除历史题目和单独隔离的校准复查，正式比较及补充共 '+fmt(p.cost.current)+' Token。未返回计量的失败尝试 '+bad+' 次，未将其假设为零成本。计量包含缓存输入和推理输出，不等于实际账单。',
    'CLI 内部切换 HTTPS 的连接提示共 '+(p.audit.primary.transport.length+(p.audit.supplement?.transport.length??0)+(p.audit.placement?.transport.length??0))+' 次。保留原始事件和计量，按事件类型核实无工具调用。仅对相应的工具标签归类，未重抽或舍弃回复。',
    ...((p.audit.primary.clockOffsets?.length||p.audit.supplement?.clockOffsets?.length||p.audit.placement?.clockOffsets?.length)?[
      '日志文件名与回执的读时相差 1 毫秒，共 '+[p.audit.primary,p.audit.supplement,p.audit.placement].reduce((n,r)=>n+(r?.clockOffsets?.length??0),0)+
      ' 次。按结束时间减计量时长找到唯一原始日志，逐项核实会话、提示、答复与用量。未更改原始计量。'
    ]:[]),
    '参与路径的毛量上限 '+fmt(ctx.p.budget.totalTokens)+'，输出上限 '+fmt(ctx.p.budget.outputTokens)+'。全部原文及投票明细见 [facts.csv](facts.csv)、[accuracy.csv](accuracy.csv)、[pairings.csv](pairings.csv)。源码、提示与响应摘要和去重用量可查 [usage.csv](usage.csv) 及 [补充核验](changes/seal.json)。',
    '单一产品的一次回归比较，作者与评委虽在不同会话中，仍共享同一模型偏好。没有进行人工签署或测量实际新增需求漏测率。'
  ].join('\n\n')+'\n';
}
export function publishPair(ctx:Run,study:Study,verifyOnly:boolean){
  const {data}=study;
  const out=join(home,'out/comparison',ctx.run);
  const read=(f:string)=>text(join(ctx.dir,f));
  const has=(f:string)=>exists(join(ctx.dir,f));
  if(has('notes.json'))data.notes=ctx.read('notes.json');
  if(has('audit-notes.json'))data.auditNotes=ctx.read('audit-notes.json');
  const docs:Record<string,unknown>={'README.md':pairMarkdown(ctx,study),'results.json':data.summary,...sheets(data),...extras(study)};
  if(has('delivery.md'))docs['README.md']=String(docs['README.md']).replace('[结果解读](discussion.md)','[结果解读](discussion.md) · [交付诊断](delivery.md)');
  if(has('spot-review.json')){
    const extra=spotMarkdown(ctx,data);
    data.auditNotes=[...(data.auditNotes??[]),...extra.audit];
    docs['spot-checks.md']=extra.markdown;
    docs['README.md']=String(docs['README.md']).replace('[结果解读](discussion.md)','[结果解读](discussion.md) · [额外回源检查](spot-checks.md)');
  }
  for(const d of data.detail)docs['reviewed/'+d.key+'.md']=d.rows.join('\n')+'\n';
  if(!has('discussion.md'))docs['discussion.md']='# 解释范围\n\n详见[实测表](README.md)。\n';
  const offline:Record<string,unknown>={'report.html':report(data),'audit.json':data};
  const deliver=(dir:string,records:Record<string,unknown>)=>{
    for(const [key,value] of Object.entries(records)){
      const path=join(dir,key);
      if(verifyOnly){
        check(exists(path)&&(typeof value==='string'?text(path)===value:sha(json(path))===sha(value)),'Report mismatch '+key);
      }else save(path,value,{replace:true});
    }
  };
  if(has('results.json'))check(sha(ctx.read('results.json'))===sha(data.summary),'Scored summary changed');
  deliver(ctx.dir,docs);deliver(out,offline);
  const add=['delivery.md','discussion.md','notes.json','audit-notes.json','spot-review.json','spot-sample.json','change-protocol.json','calibration.md','changes/selection.json',
    'artifacts/structure/leads.json',...['structure','ordinary','product'].flatMap(k=>['input','final-check','receipts','boundary','lock'].map(f=>'artifacts/'+k+'/'+f+'.json')),
    'placement/protocol.json','placement/amendment.json','placement/assessment-seal.json','placement/failed-attempts.json',
    'changes/pairs.json','changes/accuracy.json','changes/failed-attempts.json','changes/seal.json','failed-attempts.json'].filter(has);
  // loadBuild(checkPages: true) has already verified these originals. Ship
  // only manifest-listed Markdown pages, never a workspace or raw event log.
  const pages=study.paired.audit.native.filter(x=>['product','ordinary','structure'].includes(x.key)).flatMap(x=>{
    const rel=x.key+'/builds/'+x.build;
    const file=json(join(out,rel,'manifest.json'));
    check(x.build===file.build_id&&file.pages['index.md'],'Missing preview index');
    return Object.keys(file.pages).sort().map(page=>{
      check(/^(?:(?:features|journeys)\/)?[\w.-]+\.md$/.test(page),'Unknown preview page '+page);
      return rel+'/wiki/'+page;
    });
  });
  const manifest={data:sha(data),source:sha(ctx.read('assessment-seal.json')),files:sums(ctx.dir,[...new Set([...Object.keys(docs),...add])].sort()),
    offline:sums(out,[...Object.keys(offline),...pages]),generator:sums(root,['lib/pair-publication.ts','lib/pair-stats.ts','lib/pair-view.ts',
      'lib/paired-audit.ts','lib/placement.ts','lib/placement-amendment.ts','lib/pair-spot.ts','lib/independent.ts','lib/pair-delivery.ts','lib/transport.ts','lib/report.ts','lib/publish.ts','scripts/paired.ts','scripts/check_results.py','scripts/export.ts'])};
  if(verifyOnly){
    check(sha(ctx.read('publication.json'))===sha(manifest),'Publication checksum changed');
    check(read('README.md').includes(ctx.run),'Missing report link');
  }else{
    save(join(ctx.dir,'publication.json'),manifest,{replace:true});
    exportResults(ctx.run);
  }
  if(has('placement/amendment.json'))console.log('Recovered outstanding layout votes by numbered choice',
    ctx.read('placement/amendment.json').remaining.length);
  console.log('PUBLISHED DIGEST',sha(manifest));
}
