import type * as Wiki from '../shared/knowledge.ts';
// Explicit, post-freeze scoring. Deliberately no import of the host runner.
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {paths,checkProtocol,sampleTrial} from './experiment.ts';
import {scoreOutputs} from './assurance.ts';
import {readReference} from './reference.ts';
import {join} from 'node:path';
import {digest,readProject} from '../src/source.ts';
import {loadBuild} from '../src/build.ts';
import {verifyFreeze,comparison,profile} from '../src/trial.ts';
import {readSuite} from '../src/product.ts';
import {summarizeRevision} from '../src/revise.ts';
import {progressFiles} from './progress.ts';
import {exportReader} from './reader.ts';
import {audit} from '../src/audit.ts';
import {checkSample} from '../src/sampling.ts';
import {scores,auditPage,samplePage,overview,interactive,interactionScope} from './reports.ts';

const {root,source,out,name}=paths(process.argv[2]);
const read=(folder:string,name:string)=>JSON.parse(readFileSync(join(folder,name+'.json'),'utf8'));
const write=(name:string,obj:unknown)=>writeFileSync(join(out,name+'.json'),JSON.stringify(obj,null,2)+'\n');
const project=readProject(join(source,'project.json'));
const freeze=read(source,'freeze'),summary=read(out,'trial');
const stages=summary.profiles.map((x:Wiki.Payload)=>loadBuild(out,x.build_id,{project,checkPages:true}));
const {plan,parts}=readSuite(project,join(source,'first'));
const first=freeze.trial.builds[0];
if(digest(plan)!==first.plan_digest ||
  digest(Object.fromEntries(Object.entries(parts).map(([key,part])=>[key,digest(part)])))!==digest(first.part_digests))
  throw Error('首轮提交已改变，不能沿用评测');
const revisions=freeze.trial.revisions.map((edits:Wiki.Payload,i:number)=>Object.fromEntries(
  Object.keys(edits).map(id=>[id,read(join(source,'round'+(i+1)),id)])));
verifyFreeze(freeze,summary.trial);
verifyFreeze(freeze,comparison(stages,revisions));
const rounds=revisions.map((edits:Wiki.Payload,i:number)=>summarizeRevision(stages[i],stages[i+1],edits));
const changes=progressFiles(stages,rounds);
if(digest(stages.map(profile))!==digest(summary.profiles)||digest(rounds)!==digest(summary.rounds)||
   digest(changes.data)!==digest(read(out,'progress'))||changes.text!==readFileSync(join(out,'progress.md'),'utf8'))
  throw Error('自查统计与本次构建不匹配，请重放封存的各轮提交');

const selection=sampleTrial(stages,freeze.sample);
if(digest(read(source,'discovery'))!==freeze.discovery_digest||digest(selection)!==freeze.sample.digest||
  digest(read(out,'sample'))!==freeze.sample.digest)
  throw Error('来源普查记录或增量样本与封存记录不一致');
checkProtocol(source,freeze,selection);
const folder=join(source,'evaluation');
const reference=readReference(folder,freeze.reference,project.snapshot.snapshot_id);
if(freeze.reference.fragments&&digest(reference)!==digest(read(folder,'reference')))
  throw Error('合并参照与已封存的片段不一致');
const before=audit(project,stages[0],reference,read(folder,'first-review'));
const after=audit(project,stages.at(-1),reference,read(folder,'review'));
if([before,after].some(x=>x.items.some((row:Wiki.Payload)=>!row.note?.trim())))throw Error('每个盲评检查点都要有说明');
const groups=freeze.reference.fragments||existsSync(join(folder,'groups.json'))?
  interactionScope(reference.items,read(folder,'groups')):undefined;
const result=scores(before,after,groups);
const review=read(folder,'sample-review'),counts=checkSample(selection,review);
let supplement:Wiki.Payload|undefined,caution;
const reports:Wiki.Payload={
  'audit.md':auditPage({project,before,after,stages,result,scope:'../../examples/'+name+'/evaluation/scope.md'}),
  'sampling.md':samplePage({project,selection,review,counts,final:stages.at(-1)}),
  'README.md':''
};
if(freeze.outputs){
  const {report,data}=scoreOutputs({root,source,out,stages,freeze});
  write('assurance',data);
  reports['assurance.md']=report;
  reports['README.md']+='\n[知识边界、整条记录抽样与独立表达对照](assurance.md) · [逐条复核结果](assurance.json)\n';
}
if(existsSync(join(folder,'followup.json'))){
  const {intentReport}=await import('./intent-report.ts');
  const {guide,issues,data,extended,votes}=intentReport({folder,root,final:stages.at(-1),selection,review,freeze});
  write('intent-pass-review',votes);
  write('intent',data);
  supplement={data,extended};
  write('extended-review',extended);
  reports['intent.md']=guide;
  reports['issues.md']=issues;
  reports['README.md']+='\n[全量意图复核](intent.md) · [引用限制及待核对路径](issues.md)\n';
}
if(existsSync(join(folder,'experiments.json'))){
  const {followupReport}=await import('./followup-report.ts');
  const analysis=followupReport({root,folder,project,final:stages.at(-1),assessment:after,
    selection,review,originalId:supplement!.data.recorded_build,extended:supplement!.extended});
  write('locations',analysis.locations);
  write('proof',analysis.evidence);
  supplement!.evidence=analysis.evidence;
  reports['proof.md']=analysis.proof;
  reports['locations.md']=analysis.page;
  reports['issues.md']+='\n[追加声明中需核实的范围和支持依据](proof.md)\n';
  reports['README.md']+='\n[追加原文复查](proof.md) · [影响检索对照](locations.md)\n';
  const {total,design,uncertain}=supplement!.data.all.total,extra=analysis.evidence.extra.all;
  caution=[
    '## 使用前请先看证据限制',
    '全量审阅了 '+total+' 条记录的表述意图，发现混入设计 '+design+' 条，不确定 '+uncertain+' 条。这项复核没有逐句验证全部引文。',
    '另抽 '+extra.total+' 条未回源过的声明，只看直接引文，充分支持 '+(extra.total-extra.limited)+' 条。该组与初抽的范围和取证口径不同，应分开阅读。查看[追加抽查](proof.md)、[引用限制](issues.md)和[整版边界](intent.md)。'
  ].join('\n\n');
}
reports['README.md']=overview({project,stages,result,counts,summary:caution})+reports['README.md'];
reports['report.html']=interactive({project,before,after,stages,selection,review,groups,supplement,
  template:readFileSync(join(root,'scripts/assessment.html'),'utf8')});
exportReader(out,stages.at(-1));
write('first-audit',before);write('audit',after);write('scores',result);
write('sampling',{...review,counts});
for(const [file,contents] of Object.entries(reports))writeFileSync(join(out,file),contents);
console.log(JSON.stringify({first:before.build_id,build_id:after.build_id,report:join(out,'audit.md'),
  total:result.total.total,initial:result.total.initial,revised:result.total.revised,
  delta_points:result.total.delta_points,counts:after.counts,journeys:result.journey_groups,
  samples:counts},null,2));
