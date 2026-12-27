import type * as Wiki from '../shared/knowledge.ts';
// Presentation only. Both judgments and the selected sample must have already
// been checked against the exact snapshots before calling these functions.
import {dimensions} from '../src/source.ts';
import {objectIndex} from '../src/objects.ts';
import {compareScores} from '../src/compare.ts';

const names=['能力与入口','适用条件与数据来源','业务对象与状态','字段与规则','行为与反馈','跨功能关系','接口与系统协作','端到端旅程'];
const name=(d:Wiki.Dimension)=>names[dimensions.indexOf(d)];
const status:Record<string,string>={hit:'命中',partial:'部分',missing:'遗漏',supported:'充分支持',unsupported:'无支持'};
const clean=(s:unknown)=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
  .replace(/\|/g,'&#124;').replace(/[[\]\n`]/g,' ').trim();
function table(labels:string[],rows:unknown[][]) {
  const line=(cells:unknown[])=>'| '+cells.join(' | ')+' |';
  return [line(labels),line(labels.map(()=>'---')),...rows.map(line)].join('\n');
}
const wiki=(id:string,path:string='index.md')=>'builds/'+id+'/wiki/'+path;
const rate=(n:number,total:number)=>total?n+' / '+total+' ('+Number((100*n/total).toFixed(1))+'%)':'—';
const joinLines=(lines:string[])=>lines.join('\n\n')+'\n';

export function navigation(data:Wiki.Bundle){
  const {knowledge:k,manifest:m}=data;
  const index=new Map<string,Wiki.IndexedFact>(dimensions.flatMap(d=>k[d].map(x=>[x.id,x])));
  const target=(id:string)=>{
    const x=index.get(id)!;
    const linked=k.behaviors.find(b=>b.context_id===id||b.rule_ids?.includes(id))?.capability_id;
    const cap=x.capability_id??index.get(x.behavior_id!)?.capability_id??linked??id;
    const candidates=['journeys/'+id+'.md','features/'+cap+'.md'];
    if(x.identity||x.subject)candidates.push('objects.md');
    if(x.reason)candidates.push('features/'+x.from_id+'.md','features/'+x.to_id+'.md','impact.md');
    const path=candidates.find(p=>Object.hasOwn(m.pages,p));
    return path?wiki(k.build_id,path):null;
  };
  const link=(id:string,label:string=clean(id))=>target(id)?'['+label+']('+target(id)+')':label;
  return {target,link,title:(id:string)=>clean(index.get(id)?.name??index.get(id)?.goal??index.get(id)?.action??id)};
}

export function sourceURL(project:Wiki.Project,s:Wiki.Payload){
  const {repository,commit,github}=project.snapshot.repos[s.repo];
  if(!github||!/^[-\w.]+\/[-\w.]+$/.test(repository)) return null;
  const path=s.path.split('/').map((p:string)=>encodeURIComponent(p).replace(/\(/g,'%28').replace(/\)/g,'%29')).join('/');
  return 'https://github.com/'+repository+'/blob/'+commit+'/'+path+'#L'+s.start+'-L'+s.end;
}

// The scope is supplied by the assessment only. It cannot change individual
// decisions and it must partition every interaction exactly once.
export function interactionScope(items:Wiki.Payload[],groups:Wiki.Payload[]){
  const remaining=new Set(items.filter(x=>x.dimension==='interactions').map(x=>x.id));
  const index=new Map(),seen=new Set();
  for(const {id,label,first,last,prefix,inventory} of groups){
    if(!/^[a-z][a-z0-9_]*$/.test(id)||dimensions.includes(id)||['normal','exception'].includes(id)||seen.has(id)||
      typeof label!=='string'||!label.trim()||typeof inventory!=='boolean'||!prefix||
      !Number.isSafeInteger(first)||first<1||!Number.isSafeInteger(last)||last<first||last-first+1>remaining.size)
      throw Error('交互分组定义无效');
    seen.add(id);
    for(let i=first;i<=last;i++){
      const key=prefix+String(i).padStart(3,'0');
      if(!remaining.delete(key))throw Error('交互分组有重复或非交互项 '+key);
      index.set(key,{id,label,inventory});
    }
  }
  if(remaining.size)throw Error('交互分组未覆盖全部交互');
  return index;
}
const inventory=(row:Wiki.Payload,groups?:Wiki.Payload)=>row.axis?row.axis==='breadth':row.dimension==='capabilities'||
  (row.dimension==='interactions'&&(groups?.get(row.id)?.inventory??true));
// Both the per-point index and the score summary carry the actual sampling
// policy. Simply having named groups does not imply that any were sampled.
export function scopeLabels(groups:Wiki.Payload|null|undefined,axes?:unknown){
  if(axes)return {inventoryLabel:'广度检查点',sampleLabel:'深度检查点',
    method:'八个维度分别按独立参照检查能力范围和行为细节，部分命中不计入严格命中。'};
  const values=groups instanceof Map?[...groups.values()]:Object.values(groups??{});
  const partial=values.some(g=>!g.inventory),any=!values.length||values.some(g=>g.inventory);
  const inventoryLabel=!any?'能力清单':partial?'能力与部分交互清单':'能力与交互清单';
  const sampleLabel=partial?(any?'部分交互及其余六维抽查':'交互及其余六维抽查'):'其余六维抽查';
  const segment=any?'能力及列为清单的交互按项核对，其他交互和其余六维采用目的抽样。':
    '能力按清单核对，其他七维采用目的抽样。';
  const method=partial?segment:'能力与交互按清单核对，其他六维采用目的抽样。';
  return {inventoryLabel,sampleLabel,method};
}

export function scores(before:Wiki.Payload,after:Wiki.Payload,groups?:Wiki.Payload){
  const compare=(predicate:(item:Wiki.Payload)=>unknown)=>{
    const subset=(doc:Wiki.Payload)=>({...doc,items:doc.items.filter(predicate)});
    return compareScores(subset(before),subset(after)).total;
  };
  const journeys=after.items.filter((x:Wiki.Payload)=>x.dimension==='journeys');
  const journey_groups=Object.fromEntries([...new Set(journeys.map((x:Wiki.Payload)=>x.group).filter(Boolean))].map(group=>
    [group,compare(x=>x.dimension==='journeys'&&x.group===group)]));
  const enumerated=(x:Wiki.Payload)=>inventory(x,groups);
  let axes;
  if(after.items.some((x:Wiki.Payload)=>x.axis!=null)){
    const prior=new Map(before.items.map((x:Wiki.Payload)=>[x.id,x.axis]));
    if(after.items.some((x:Wiki.Payload)=>!['breadth','depth'].includes(x.axis)||prior.get(x.id)!==x.axis))
      throw Error('两次评分的广度深度标注不完整或有变更');
    axes=Object.fromEntries(['breadth','depth'].map(axis=>[axis,Object.fromEntries(
      dimensions.map(d=>[d,compare(x=>x.axis===axis&&x.dimension===d)]))]));
  }
  const uniqueGroups=groups&&new Map([...groups.values()].map(g=>[g.id,g]));
  const interaction_groups=groups&&Object.fromEntries([...uniqueGroups!.values()].map(({id,label,inventory})=>
    [id,{label,inventory,...compare(x=>groups.get(x.id)?.id===id)}]));
  return {...compareScores(before,after),...(axes&&{axes}),journey_groups,...(groups?{interaction_groups}:{}),
    inventory:compare(enumerated),probes:compare(x=>!enumerated(x))};
}

export function auditPage({project,before,after,stages,result,scope}:Wiki.Payload){
  const prior=new Map<string,Wiki.Payload>(before.items.map((x:Wiki.Payload)=>[x.id,x]));
  const a=navigation(stages[0]),b=navigation(stages.at(-1));
  const label=(item:Wiki.Payload,nav:Wiki.Payload)=>status[item.status]+(item.ids.length?'<br>'+item.ids.map((id:string)=>nav.link(id)).join('<br>'):'');
  const point=(row:Wiki.Payload)=>{
    const url=sourceURL(project,row.source),tag=row.id+' · '+(row.axis?(row.axis==='breadth'?'广度 · ':'深度 · '):'')+clean(row.label);
    return url?'['+tag+']('+url+')':tag;
  };
  const groupLabels:Record<string,string>={normal:'其中常规旅程',exception:'其中异常旅程'};
  const sections=[...dimensions.map(d=>[name(d),result.by_dimension[d]]),
    ...Object.entries(result.journey_groups).map(([key,group])=>[groupLabels[key]??key,group]),
    ...Object.values<Wiki.Payload>(result.interaction_groups??{}).map(group=>['交互中 · '+clean(group.label),group]),
    [scopeLabels(result.interaction_groups,result.axes).inventoryLabel,result.inventory],
    [scopeLabels(result.interaction_groups,result.axes).sampleLabel,result.probes],['全部检查点',result.total]];
  const t=result.total;
  const unresolved=after.items.filter((x:Wiki.Payload)=>x.status!=='hit').sort((x:Wiki.Payload,y:Wiki.Payload)=>Number(x.status==='partial')-Number(y.status==='partial'));
  function entries(items:Wiki.Payload[]){
    return table(['参照与主定位','首轮','自查后','复核说明'],items.map(row=>{
      const x=prior.get(row.id)!;
      const note=x.note===row.note?clean(row.note):'首轮 · '+clean(x.note)+'<br>自查后 · '+clean(row.note);
      return [point(row),label(x,a),label(row,b),note];
    }));
  }
  const lines=['# '+clean(project.snapshot.product)+' 盲测逐项核对',
    '[首轮 Wiki]('+wiki(before.build_id)+') · [自查后 Wiki]('+wiki(after.build_id)+') · [输出抽查](sampling.md) · [评测范围]('+scope+')',
    '同一生产快照 `'+before.snapshot_id+'`。参照独立建立。首轮和各轮复查封存后才打开参照，评测结果未写回 Wiki。',
    '只计同维度、文字明确且有实现证据的命中。'+(result.axes?'':'操作按方法及路径模板核对。')+'旅程含该页每一步实际展开的前提、操作、观察与交接。无现成路径时，不按零散事实自行拼接。详表链接指向参照的主定位或 Wiki 对应页，机器记录见 [首轮](first-audit.json) 和 [末轮](audit.json)。',
    table(['维度','首轮命中','自查后命中','自查后部分','自查后遗漏','净增命中'],sections.map(([title,x])=>
      [title,rate(x.initial.hit,x.total),rate(x.revised.hit,x.total),x.revised.partial,x.revised.missing,x.revised.hit-x.initial.hit])),
    ...(result.axes?[table(['维度','广度首轮','广度末轮','深度首轮','深度末轮'],dimensions.map(d=>{
      const cells=(x:Wiki.Payload)=>[rate(x.initial.hit,x.total),rate(x.revised.hit,x.total)];
      return [name(d),...cells(result.axes.breadth[d]),...cells(result.axes.depth[d])];
    }))]:[]),
    result.axes?scopeLabels(null,true).method+'每项等权。这是目的抽样，不能外推为全部产品事实的召回率。':
    scopeLabels(result.interaction_groups,result.axes).method+'分组行不重复计入总数。清单占 '+result.inventory.total+' 项，其余 '+result.probes.total+' 项为跨域定向抽查。合计按检查点计数，每项等权。数值不能外推为全产品的真实召回率。',
    '由部分或遗漏转为命中 '+t.new_hits.length+' 项，等级改善 '+t.gained.length+' 项，降级 '+t.regressed.length+' 项。变化编号见 [对比数据](scores.json)。',
    '## 尚未明确命中的 '+unresolved.length+' 个检查点',
    unresolved.length?table(['维度','参照','状态','末轮限制'],unresolved.map((x:Wiki.Payload)=>[name(x.dimension),point(x),status[x.status],clean(x.note)])):'无。'];
  for(const d of dimensions){
    const items=after.items.filter((x:Wiki.Payload)=>x.dimension===d);
    if(items.length)lines.push('## '+name(d),entries(items));
  }
  return joinLines(lines);
}
const focus:Record<string,string>={goals:'用户目标',objects:'对象属性、标识、状态或关联',impacts:'功能间有向关系',exceptions:'异常观察及其后续步骤',
  conditions:'操作条件与分支',lifecycle:'状态迁移与保留',causes:'有依据的跨功能影响'};
const stages:Record<string,string>={entry:'进入',submit:'提交',receiver:'接收',readback:'回查',background:'后台处理'};
function statement(group:string,row:Wiki.Payload,title:(id:string)=>string){
  if(group==='goals')return title(row.id)+' · '+row.actor+' · '+row.goal+'。'+row.scope+' → '+row.result;
  if(group==='conditions')return title(row.behavior_id)+' · '+stages[row.stage]+'。'+row.when+' → '+row.then+
    (row.otherwise?'。否则，'+row.otherwise:'');
  if(group==='lifecycle')return title(row.object_id)+' · '+row.from_state+' → '+row.to_state+
    '。'+title(row.id)+' · '+row.when+'。'+(row.recorded_failure?row.recorded_failure+'。':'')+
    row.observation.where+' · '+row.observation.what;
  if(group==='causes')return title(row.from_id)+' → '+title(row.to_id)+' · '+row.scope+
    '。'+row.when+'。'+row.timing+'。'+row.result+(row.except?'。例外为'+row.except:'');
}
function claim(group:string,row:Wiki.Payload,{title,link}:Wiki.Payload){
  const scoped=statement(group,row,title);
  if(scoped){
    const ids=group==='causes'?[row.write.behavior_id,row.read.behavior_id]:row.behavior_ids??[row.behavior_id??row.id];
    return clean(scoped)+'<br>'+ids.map((id:string)=>link(id)).join(group==='goals'?' · ':' → ');
  }
  const start=link(row.id,title(row.id))+'<br>';
  if(group==='objects'){
    const value=typeof row.value==='string'?clean(row.value):title(row.value.target_id)+' · '+clean(row.value.description);
    return start+value;
  }
  if(group==='impacts')return link(row.from_id,title(row.from_id))+' → '+link(row.to_id,title(row.to_id))+
    '<br>'+clean(row.kind)+' · '+clean(row.reason);
  const o=row.observation;
  return start+clean(o.when)+' · '+clean(o.what)+'<br>'+clean(row.when)+' → '+title(row.to);
}

export function samplePage({project,selection,review,counts,final}:Wiki.Payload){
  const nav=navigation(final);
  const refs=new Map<string,Wiki.Citation>(final.evidence.evidence.map((x:Wiki.Citation)=>[x.id,x]));
  const rows=Object.entries<Wiki.Payload>(selection.groups);
  const full=selection.format==='sample.v3';
  const lines=['# '+clean(project.snapshot.product)+(full?' 末版知识的证据抽查':' 自查增量的证据抽查'),
    '[八维盲评](audit.md) · [样本及候选证据](sample.json) · [判定与实查证据](sampling.json)',
    (full?'从末版所有已声明的目标、条件、状态和影响中抽取，包括首轮已出现的声明。':
      '从末轮输出中排除首轮已有的相同声明。改变引证位置不算新增声明。')+
    '以快照和声明内容的摘要排序，每类每个记录至多取一项，每类最多 '+selection.limit+' 项。抽选发生在打开参照之前。'+
    (full?'目标按功能、条件按上下文、迁移或保留按行为、影响按有向关系去重。只核对声明所附依据，完整支持要求逐一核对目标关联的操作及状态分支绑定的反馈。':
      selection.format==='sample.v2'?'条件按上下文记录、迁移或保留按行为、影响按有方向的关系去重。每项只使用该声明列出的依据。首轮可能已在其他字段用文字记述。':'对象按事实、影响按功能间的有向关系、异常按旅程边抽取，三类单位不同。'),
    '由实施方沿选中的末轮原始引证复核。充分支持要求限定条件、作用范围、语义和去向均有依据。部分支持涵盖引证不足、边界过宽或指向不明。无支持表示缺少有效证据或证据与说法相反。此小样本用于发现问题，不能推算整个 Wiki 的准确率。',
    table(['抽查对象',full?'末版声明':'变动声明','涉及记录','样本','充分支持','部分支持','无支持'],rows.map(([f,r])=>
      [focus[f],r.claims,r.records,r.items.length,counts[f].supported,counts[f].partial,counts[f].unsupported]))];
  for(const [f,r] of rows){
    lines.push('## '+focus[f],table(['Wiki 中的说法','支持情况','核查依据','引用位置'],r.items.map((item:Wiki.Payload)=>{
      const decision=review.decisions[item.key];
      const cited=decision.refs.map((id:string)=>{
        const s=refs.get(id)!,[start,end]=s.lines;
        const url=sourceURL(project,{...s,start,end}),tag=clean(s.path.split('/').at(-1))+' '+start+'–'+end;
        return url?'['+tag+']('+url+')':tag;
      });
      return [claim(f,item,nav),status[decision.status],clean(decision.note),cited.join('<br>')];
    })));
  }
  return joinLines(lines);
}

export function overview({project,stages,result,counts,summary}:Wiki.Payload){
  const rows=stages.map(({knowledge:k,evidence:e,manifest:m}:Wiki.Payload,i:number)=>{
    const r=e.product.report,s=r.inspection.stats,objects=objectIndex(k);
    const pages=['index.md','goals.md','impact.md','exceptions.md','conditions.md','lifecycle.md','causes.md','coverage.md'];
    const links=pages.filter(p=>m.pages[p]).map(p=>'['+({'index.md':i?'复查 '+i:'首轮','impact.md':'对象影响',
      'exceptions.md':'异常','conditions.md':'条件','lifecycle.md':'状态','causes.md':'影响路径',
      'goals.md':'目标','coverage.md':'查漏'}[p])+']('+wiki(k.build_id,p)+')').join(' · ');
    const files=Object.values<Wiki.Coverage>(m.coverage).reduce((n,v)=>n+v.cited_files!,0);
    return [links,k.capabilities.length,objects.byRoot.size+' + '+objects.representations.length,k.relations.length,
      r.dimensions.relations.cross_task.length,k.journeys.length,s.exception_journeys,
      s.traced_exceptions+' / '+s.observed_exceptions,r.dimensions.journeys.with_readback.length,files];
  });
  const t=result.total,initial=stages[0].knowledge,final=stages.at(-1).knowledge;
  const tests=Object.values<{total:number;supported:number}>(counts);
  const sampleTitle=counts.goals?'末版':'增量';
  return joinLines(['# '+clean(project.snapshot.product)+' · 全产品静态盲测',
    '[离线阅读](reader-'+final.build_id+'.html) · [筛选检查点和证据](report.html) · [阅读末轮 Wiki]('+wiki(final.build_id)+') · [自主查漏](progress.md) · [八维逐项对照](audit.md) · ['+sampleTitle+'结论抽查](sampling.md) · [机器可读知识](builds/'+final.build_id+'/knowledge.json)',
    '固定版本 `'+initial.snapshot_id+'`，只保存预览。严格命中从 '+rate(t.initial.hit,t.total)+' 到 '+rate(t.revised.hit,t.total)+
      '。'+scopeLabels(result.interaction_groups,result.axes).method+sampleTitle+'抽查共 '+tests.reduce((n,x)=>n+x.total,0)+' 条，充分支持 '+tests.reduce((n,x)=>n+x.supported,0)+' 条。',
    ...(summary?[summary]:[]),
    '## 源码驱动的各轮结果',
    table(['查看 Wiki','能力','对象主体 + 表示','关系','跨任务关系','旅程','含异常','有后续的非成功观察 / 已记录','有写入回查','引用文件'],rows),
    '表中各列是输出结构统计。一个对象可以有多种表示，旅程可共享观察或兼有正常与异常分支。有后续只说明已经记录从指定观察继续或结束的路径。引证文件数不代表文件内所有功能均已取证。',
    '[各轮指纹与查漏记录](trial.json) · [两版参照评分变化](scores.json) · [抽查实证](sampling.json)']);
}
// Standalone, post-assessment report. Only allow snapshot source URLs and
// paths in the verified build. No Markdown parsing or external data fetches.
export function interactive({project,before,after,stages,selection,review,groups,template,supplement}:Wiki.Payload){
  const initial=navigation(stages[0]),final=navigation(stages.at(-1));
  const byId=new Map<string,Wiki.Payload>(before.items.map((x:Wiki.Payload)=>[x.id,x]));
  const basis=(s:Wiki.Payload)=>({url:sourceURL(project,s),where:s.path+' · '+s.start+'–'+s.end});
  const mark=({ids,status,note}:Wiki.Payload,nav:Wiki.Payload)=>({status,note,records:ids.map((id:string)=>({id,path:nav.target(id)}))});
  const points=after.items.map((row:Wiki.Payload)=>({
    id:row.id,d:row.dimension,axis:row.axis,group:groups?.get(row.id)?.id??row.group,inventory:inventory(row,groups),
    label:row.label,sources:[basis(row.source)],
    first:mark(byId.get(row.id)!,initial),last:mark(row,final)
  }));
  const full=selection.format==='sample.v3';
  const sampleNames=selection.format!=='sample.v1'?{...(full?{goals:'用户目标'}:{}),conditions:'操作条件',lifecycle:'对象状态',causes:'影响路径'}:
    {objects:'对象事实',impacts:'有向关系',exceptions:'异常去向'};
  const refs=new Map<string,Wiki.Citation>(stages.at(-1).evidence.evidence.map((x:Wiki.Citation)=>[x.id,x]));
  const asSamples=(selection:Wiki.Payload,review:Wiki.Payload)=>Object.entries<Wiki.Payload>(selection.groups).flatMap(([d,group])=>group.items.map((row:Wiki.Payload,index:number)=>{
    const decision=review.decisions[row.key];
    const what=typeof row.value==='object'?final.title(row.value.target_id)+' · '+row.value.description:row.value;
    const label=statement(d,row,final.title)??(d==='objects'?final.title(row.id)+' · '+what:
      d==='impacts'?final.title(row.from_id)+' → '+final.title(row.to_id)+'。'+row.reason:
      final.title(row.id)+' · '+row.observation.when+'，'+row.observation.what+row.when+' → '+final.title(row.to));
    const ids=d==='causes'?[row.write.behavior_id,row.read.behavior_id]:row.behavior_ids??[row.behavior_id??row.id];
    return {id:(d==='causes'?'P':d[0].toUpperCase())+String(index+1).padStart(2,'0'),d,label,
      last:mark({...decision,ids},final),sources:decision.refs.map((id:string)=>{
        const {lines:[start,end],repo,path}=refs.get(id)!;
        return basis({start,end,repo,path});
      })};
  }));
  const samples=asSamples(selection,review);
  const additional:Wiki.Payload={};
  if(supplement){
    const {data,extended,evidence}=supplement;
    const rows=new Map<string,Wiki.Payload>(dimensions.flatMap(d=>stages.at(-1).knowledge[d].map((x:Wiki.Payload)=>[x.id,{x,d}])));
    additional.records=Object.entries<Wiki.Payload>(extended.decisions).map(([id,{intent,support,note,refs:used}])=>{
      const {x,d}=rows.get(id)!;
      const label=x.name??x.action??x.goal??x.operation??x.subject??x.reason??x.actor??id;
      return {id,d,label,intent,last:mark({ids:[id],status:support,note},final),
        sources:used.map((ref:string)=>{
          const {lines:[start,end],repo,path}=refs.get(ref)!;
          return basis({start,end,repo,path});
        })};
    });
    additional.summary={...data.all.total,holdout:data.holdout.screen.design};
    if(evidence)additional.extra=asSamples(evidence.selection,evidence.review);
  }
  const payload={product:project.snapshot.product,snapshot:after.snapshot_id,...additional,
    scope:project.snapshot.repos,home:wiki(after.build_id),reader:'reader-'+after.build_id+'.html',
    ...scopeLabels(groups,points.some((p:Wiki.Payload)=>p.axis)),
    subgroups:Object.fromEntries([...(groups?.values()??[])].map(g=>[g.id,g.label])),
    labels:Object.fromEntries(dimensions.map(d=>[d,name(d)])),sampleNames,points,samples,full};
  if(template.split('<!--DATA-->').length!==2)throw Error('报告模板不完整');
  return template.replace('<!--DATA-->',()=>JSON.stringify(payload).replaceAll('<','\\u003c'));
}
