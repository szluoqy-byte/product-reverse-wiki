// Reproduce a completed first pass without any revision, assessment or scoring.
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {sample} from './samples.ts';
import {paths,sha256} from './experiment.ts';
import {readProject,digest} from '../src/source.ts';
import {loadBuild} from '../src/build.ts';
import {profile,fingerprint} from '../src/trial.ts';
import {inspector} from '../src/leads.ts';
import {exportReader} from './reader.ts';

const {source,config,out,name}=paths(process.argv[2]);
const read=(key:string)=>readFileSync(join(source,key+'.json'));
const lock=JSON.parse(read('first-lock').toString()),discovery=JSON.parse(read('discovery').toString());
if(lock.format!=='first-lock.v1'||sha256(read('protocol'))!==lock.protocol_sha256||
   digest(discovery)!==lock.discovery_digest||lock.build.plan_digest!==discovery.plan_digest)
  throw Error('首轮登记、快照或计划不一致');
const result=await sample(name+'/project',name,{suite:'first'});
const project=readProject(config);
const data=loadBuild(out,result.build_id,{project,checkPages:true});
if(digest(fingerprint(data))!==digest(lock.build))throw Error('首轮内容与封存摘要不一致');
const inspect=inspector(project,data);
const {knowledge:k,manifest:m}=data;
const {reader}=exportReader(out,data);
const {total,skipped,cross_task,multiple_repos}=inspect.handoffs();
const entries=k.behaviors.flatMap(b=>b.observations);
const summary={...profile(data),snapshot_id:k.snapshot_id,
  goals:k.capabilities.flatMap(c=>c.goals??[]).length,unbound_actions:inspect.goals().unbound,
  cited_observations:entries.filter(x=>x.refs?.length).length,observations:entries.length,
  handoffs:{total,skipped,cross_task,multiple_repos},branch_warnings:inspect.branches().total,
  files:Object.fromEntries(Object.entries(m.coverage).map(([key,x])=>[key,{selected:x.selected,cited:x.cited_files}]))};
writeFileSync(join(out,'first.json'),JSON.stringify(summary,null,2)+'\n');
const base='builds/'+k.build_id+'/';
writeFileSync(join(out,'README.md'),[
 '# '+project.snapshot.product+' · 首轮预览',
 '[离线阅读](reader-'+k.build_id+'.html) · [Wiki]('+base+'wiki/index.md) · [机器记录]('+base+'knowledge.json) · [统计](first.json)',
 '首轮静态提取已封存，尚未自主修订或打开独立参照。以下是结构统计，不能折算成召回率。',
 summary.domains+' 个业务域，'+summary.features+' 个特性，'+k.capabilities.length+' 项能力，'+summary.goals+' 项用户目标。',
 k.journeys.length+' 条旅程包含 '+summary.cross_task_journeys+' 条跨任务路径。'+summary.readbacks+' 条提供了写入回查依据。',
 '有后继或终点的非成功观察共 '+summary.traced_exceptions+' / '+summary.observed_exceptions+' 项。其余可能在原操作终结，或缺少足够证据。'
].join('\n\n')+'\n');
console.log(JSON.stringify({verified:true,preview:result.preview,reader,wiki:result.wiki,summary},null,2));
