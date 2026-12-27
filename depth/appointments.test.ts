import type * as Wiki from '../shared/knowledge.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync} from 'node:fs';
import {join} from 'node:path';
import {dimensions,digest} from '../src/source.ts';
import {survey} from '../src/survey.ts';
import {dispatch} from '../src/product.ts';
import {inspector} from '../src/leads.ts';
import {contractHints} from '../src/contracts.ts';
import {query} from '../src/views.ts';
import {progress} from '../src/progress.ts';
import {experiment,checkArtifacts,read,json} from '../blind/harness.ts';

const dataset=experiment('appointments','ea');
const {dir,out,doc,config,run,evaluation,rejectChange:check}=dataset;

test('空目录重放仅依赖生产快照和宿主的逐轮提交。所有文件有归属，所有来源都在范围内',()=>{
  const {project,trial,report,stages,seal}=dataset;
  assert.ok(report.preview&&report.verified);
  assert.equal(project.sources.app.meta.adapter,'source');
  assert.deepEqual(Object.keys(json(config)).sort(),['product','repos']);
  const d=json(join(dir,'discovery.json'));
  assert.equal(digest(d),seal.discovery_digest);
  const files=project.sources.app.files;
  assert.equal(d.groups.length,1002);
  assert.deepEqual(new Set(d.groups.map((x:Wiki.Payload)=>x.path)),new Set(files.keys()));
  assert.ok(d.groups.every((x:Wiki.Payload)=>x.tasks.length>0));
  assert.deepEqual(survey(project).chunks.map(c=>c.id),d.chunks);
  assert.equal(d.chunks.length,73);
  assert.deepEqual(dispatch(project,join(dir,'first')).unassigned,[]);
  assert.deepEqual(trial.trial,seal.trial);
  assert.equal(stages.length,4);
  assert.ok(trial.rounds.every((r:Wiki.Payload)=>r.responses.tasks.length===16));
  for(const {evidence:e,knowledge:k} of stages){
    assert.equal(e.product.plan.format,'discovery.v2');
    assert.equal(e.product.report.tasks.length,15);
    for(const s of [...e.evidence,...Object.values(e.product.plan.sources)]){
      assert.ok(s.repo==='app'&&files.has(s.path),s.path);
      assert.doesNotMatch(s.path,/(^|\/)(tests?|docs?|examples?|evaluation)\//i);
    }
    for(const d of dimensions)assert.ok(k[d].length&&k[d].every((x:Wiki.Payload)=>x.id.startsWith('host.')));
  }
  for(const f of readdirSync('src').filter(x=>/\.ts$/.test(x)))
    assert.doesNotMatch(read(join('src',f)),/easyappointments|host\.booking\.|host\.calendar\.|host\.timeoff\./i);
});

test('重排源码、去除全部路径语义后，同一套提交的三类嵌套引证和八维内容均不丢失',t=>{
  const {split,trial}=dataset;
  t.diagnostic(JSON.stringify(split));
  assert.deepEqual(split.count,{left:897,right:105});
  assert.equal(split.paths,trial.profiles.at(-1).readbacks);
  assert.ok(split.capabilities>0&&split.interactions>0);
});

test('比对本地声明，检查传播候选截断后仍能翻页，并核对增量的独立统计',async()=>{
  const {project,first,last,trial,seal}=dataset;
  const hints=await contractHints(project,last);
  assert.equal(hints.operations.length,59);
  assert.ok(hints.operations.every(x=>x.declaration.path==='openapi.yml'));
  assert.ok(hints.operations.every(x=>x.candidates.length>0));
  assert.deepEqual(hints.totals,{candidate:58,ambiguous:1});
  const entry=hints.operations.find(x=>x.status==='ambiguous')!;
  assert.equal(entry.operation,'GET /appointments');
  assert.deepEqual(new Set(entry.relative_candidates),new Set(['host.calendar.x.redirect','host.exchange.x.appointments_list']));
  assert.ok(entry.servers.every((s:Wiki.Payload)=>s.path==='/index.php/api/v1/appointments'));
  const check=inspector(project,first);
  const item=first.evidence.product.report.inspection.items.find((x:Wiki.Payload)=>x.focus==='causes'&&x.omitted>0);
  assert.ok(item);
  const rest=check.readers(item.id,{start:9,limit:1});
  assert.equal(rest.total,item.total);
  assert.equal(rest.items.length,1);
  assert.ok(!item.candidates.some((x:string)=>digest(x)===digest(rest.items[0])));
  const p=doc('progress');
  assert.deepEqual(p,progress(first,last));
  const [base,round1,round2,final]=trial.profiles.map((x:Wiki.Payload)=>x.depth);
  assert.equal(base.impacts+base.transitions+base.conditions,0);
  assert.ok(round1.transitions&&round1.retentions&&round1.with_alternative);
  assert.ok(round2.impacts&&round2.with_exception);
  assert.deepEqual(p.revised.depth,final);
  const selection=doc('sample');
  assert.equal(selection.format,'sample.v2');
  assert.equal(digest(selection),seal.sample.digest);
  assert.deepEqual(Object.keys(selection.groups),['conditions','lifecycle','causes']);
  assert.deepEqual(Object.values<Wiki.Payload>(selection.groups).map(g=>g.items.length),[12,12,12]);
});

test('测试人员可以从邮件回查或服务分配进入跨域旅程，Agent 只取当前动作的生效条件与消费证据',()=>{
  const {last:{knowledge:k,evidence:e}}=dataset;
  for(const id of ['host.connections.customer_mail','host.connections.service_public']){
    const journey=query(k,e,'journey',id).results[0];
    assert.ok(journey.check);
    assert.ok(journey.steps.some((s:Wiki.Step)=>s.next.some((edge:Wiki.Payload)=>edge.exception)));
  }
  const named=k.relations.filter((r:Wiki.Rows["relations"])=>r.impact&&r.impact.write.behavior_id.split('.')[1]!==r.impact.read.behavior_id.split('.')[1]);
  assert.ok(named.length>0);
  for(const r of named.slice(0,5)){
    const w=r.impact.write.behavior_id,reader=r.impact.read.behavior_id;
    const [a]=query(k,e,'explain',w).results,[b]=query(k,e,'explain',reader).results;
    assert.ok(a.outgoing.some((x:Wiki.Payload)=>x.id===r.id));
    assert.ok(b.incoming.some((x:Wiki.Payload)=>x.id===r.id));
    for(const row of [a,b]){
      for(const c of row.context.conditions??[])assert.equal(c.behavior_id,row.id);
      for(const t of row.changes)assert.deepEqual(t.observed,row.observations[t.observation]);
    }
  }
  const data=run('cli.ts','explain','out/appointments','host.booking.b.save','--build',k.build_id);
  assert.equal(data.results.length,1);
  assert.ok(data.results[0].context.conditions.length>0);
  assert.ok(data.results[0].changes.length>0);
  const subject='host.booking.o.appointment';
  const page=run('cli.ts','explain','out/appointments',subject,'--build',k.build_id,
    '--focus','causes','--start','2','--limit','4');
  assert.deepEqual(page.results,query(k,e,'explain',subject,{focus:'causes',start:2,limit:4}).results);
  assert.equal(page.start,2);
  assert.equal(new Set(page.results.map((r:Wiki.Payload)=>r.id)).size,4);
  assert.ok(page.results.every((r:Wiki.Payload)=>r.matched.length===2&&r.refs.link.length));
  for(const filename of ['conditions.md','lifecycle.md','causes.md'])assert.ok(dataset.last.manifest.pages[filename]);
});

test('改动独立片段、预登记口径、修订或样本时评分拒绝通过，既有报告不被重写',()=>{
  const {seal}=dataset;
  const path=join(out,'audit.md'),original=read(path);
  check(join(dir,'protocol.json'),(x:Wiki.Payload)=>x.sampling.per_group++,/事先登记/);
  check(join(dir,'round2/connections.json'),(x:Wiki.Payload)=>x.notes.pop(),/封存记录/);
  for(const name of Object.keys(seal.reference.fragments))
    check(join(evaluation,name+'.json'),(x:Wiki.Payload)=>x.items.pop(),/参照摘要/);
  check(join(evaluation,'reference.json'),(x:Wiki.Payload)=>x.items.pop(),/合并参照/);
  check(join(evaluation,'groups.json'),(x:Wiki.Payload[])=>x[0].first++,/交互分组/);
  check(join(out,'sample.json'),(x:Wiki.Payload)=>x.groups.causes.items.pop(),/增量样本/);
  check(join(evaluation,'review.json'),(x:Wiki.Payload)=>x.knowledge_digest='unbound',/评审版本/);
  assert.equal(read(path),original);
});

test('四轮 Wiki 全部链接、证据锚点和离线评审报告两版条目同源',()=>{
  const data=checkArtifacts(dataset);
  assert.equal(data.samples.length,36);
  assert.ok(data.points.every((x:Wiki.Payload)=>x.first.status!=='unreviewed'&&x.last.status!=='unreviewed'));
});

test('盲评完整核验 687 个检查点，限定入站清单和外部抽查分别统计，结论不写回',()=>{
  const score=doc('scores'),sample=doc('sampling');
  assert.equal(score.inventory.total,382);
  assert.equal(score.probes.total,305);
  assert.deepEqual(Object.values<Wiki.Payload>(score.interaction_groups).map(g=>[g.total,g.initial.hit,g.revised.hit,g.inventory]),
    [[59,59,59,true],[110,110,110,true],[35,26,29,false]]);
  assert.deepEqual(Object.values<Wiki.Payload>(score.by_dimension).map(g=>[g.total,g.initial.hit,g.revised.hit]),[
    [213,99,99],[45,24,41],[45,31,37],[45,37,37],[45,35,39],[45,13,32],[204,195,198],[45,32,34]]);
  assert.deepEqual(score.total.revised,{hit:517,partial:106,missing:64});
  assert.equal(score.total.new_hits.length,51);
  assert.equal(score.total.regressed.length,0);
  assert.deepEqual(Object.values<Wiki.Payload>(sample.counts).map(x=>[x.supported,x.partial,x.unsupported]),[[10,2,0],[2,10,0],[8,4,0]]);
  const {project,stages,last}=dataset;
  const before=inspector(project,stages[2]).branches();
  assert.equal(before.items.filter(x=>x.reason!=='guard_conflict').length,3);
  const guards=before.items.filter(x=>x.reason==='guard_conflict');
  assert.equal(guards.length,1);
  assert.equal(guards[0].incoming![0].subject,'关键词');
  assert.match(guards[0].incoming![0].when,/非空/);
  assert.match(guards[0].observed.when,/为空/);
  assert.equal(before.total,4);
  assert.equal(inspector(project,last).branches().total,0);
  const {total,linked}=inspector(project,last).goals();
  assert.equal(linked,0);
  assert.equal(total,last.knowledge.behaviors.length);
  assert.equal(inspector(project,last).goals({subject:'host.settings.client'}).total,5);
  const findings=inspector(project,last).support({limit:1});
  assert.deepEqual(findings.totals,{conditions:2661,lifecycle:1937,causes:1260,observations:2061});
  const reader=read(join(out,'reader-'+last.knowledge.build_id+'.html'));
  assert.doesNotMatch(reader,/reference_digest|first-review\.json|review\.v1|sample-review/);
  assert.ok(reader.includes('host.connections.service_public'));
});
