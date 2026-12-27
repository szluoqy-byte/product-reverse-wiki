import type * as Wiki from '../shared/knowledge.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync} from 'node:fs';
import {join} from 'node:path';
import {dimensions,digest} from '../src/source.ts';
import {query} from '../src/views.ts';
import {survey} from '../src/survey.ts';
import {dispatch} from '../src/product.ts';
import {inspector} from '../src/leads.ts';
import {progress} from '../src/progress.ts';
import {experiment,checkArtifacts,read,json} from './harness.ts';

const dataset=experiment('fider','fider');
const {dir,out,doc,run,evaluation,config,rejectChange:check}=dataset;

test('同一源码机械拆成两个 Git 仓并去除所有文件后缀，重新绑定引证后八维内容与自查增量不变',t=>{
  const {split}=dataset;
  t.diagnostic(JSON.stringify(split));
  assert.deepEqual(split.count,{left:391,right:370});
  assert.deepEqual([split.capabilities,split.interactions],[200,239]);
  assert.equal(split.paths,93);
  assert.equal(split.now_traced,233);
});

test('只带固定源清单和录制提交重放，未提供独立评审或其他产品知识',()=>{
  const {project,report,trial,stages,seal}=dataset;
  assert.ok(report.preview&&report.verified);
  assert.equal(project.sources.site.meta.adapter,'source');
  assert.deepEqual(Object.keys(json(config)).sort(),['product','repos']);
  const files=json(join(dir,'discovery.json'));
  assert.equal(digest(files),seal.discovery_digest);
  assert.equal(project.sources.site.files.size,761);
  assert.deepEqual(new Set(files.items.map((x:Wiki.Payload)=>x.path)),new Set(project.sources.site.files.keys()));
  assert.equal(files.items.length,761);
  assert.equal(survey(project).chunks.length,32);
  assert.equal(dispatch(project,join(dir,'first')).unassigned.length,0);
  const skip=new Set(files.items.filter((x:Wiki.Payload)=>x.type.includes('测试')).map((x:Wiki.Payload)=>x.path));
  assert.equal(skip.size,6);
  assert.deepEqual(trial.trial,seal.trial);
  assert.equal(stages.length,4);
  for(const stage of stages){
    const {evidence:e}=stage;
    for(const loc of [...e.evidence,...Object.values(e.product.plan.sources)])assert.ok(!skip.has(loc.path),loc.path);
    assert.equal(e.product.report.tasks.length,13);
    assert.equal(e.product.report.excluded.length,14);
    assert.ok(stage.knowledge.journeys.every((j:Wiki.Rows["journeys"])=>j.id.startsWith('host.')));
  }
  assert.ok(trial.rounds.every((r:Wiki.Payload)=>r.responses.tasks.length===14));
  assert.equal(trial.rounds[0].responses.cited,584);
  for(const path of readdirSync('src').filter(x=>/\.ts$/.test(x)))
    assert.doesNotMatch(read(join('src',path)),/getfider|fider|host\.billing\.|host\.signin\./i);
});

test('首末两版按同一对象、功能方向和观察文本比较，排除改写与重复计数',()=>{
  const {report,first,last,seal}=dataset;
  const r=progress(first,last),p=doc('progress');
  assert.deepEqual(p,r);
  assert.deepEqual(p,run('cli.ts','progress','out/fider',r.initial.build_id,r.revised.build_id));
  assert.deepEqual([r.initial.roots,r.revised.roots,r.objects.added.length,r.objects.views.added.length],[95,105,18,8]);
  assert.deepEqual([r.initial.capability_pairs,r.revised.capability_pairs,r.impacts.added.length],[507,783,276]);
  assert.equal(r.revised.cross_task_pairs,320);
  assert.deepEqual(r.exceptions.counts,{now_traced:233,still_untraced:367,retained:74,lost_trace:0,
    new_traced:296,new_untraced:177,removed_or_reworded:139});
  assert.equal(last.evidence.product.report.inspection.branches.length,741);
  assert.ok(read(report.progress).includes('233'));
  assert.equal(digest(doc('sample')),seal.sample.digest);
  assert.deepEqual(Object.values<Wiki.Payload>(doc('sample').groups).map(x=>x.items.length),[12,12,12]);
});

test('可从自查线索回源，验证新的对象视图、方向关系、异常分支和回查',()=>{
  const {project,stages,last}=dataset;
  const c=inspector(project,stages[2]);
  const uncovered=c.uncovered({limit:8});
  assert.equal(uncovered.total,835);
  assert.ok(uncovered.items.every(x=>x.terms.length&&x.end-x.start<12&&!('text' in x)));
  const {knowledge:k,evidence:e}=last;
  const obj=query(k,e,'impact','host.posts.attachment').results[0];
  assert.equal(obj.object.id,'host.discussion.obj_attachment');
  assert.equal(obj.forms.length,2);
  assert.ok(obj.operations.length>1&&obj.relations.length);
  assert.ok(k.relations.some((r:Wiki.Rows["relations"])=>r.id==='host.connections.after.address'));
  const flow=query(k,e,'journey','host.oauth.email_state').results[0];
  assert.equal(flow.steps.filter((s:Wiki.Step)=>s.next.some((edge:Wiki.Payload)=>edge.exception?.resolution==='retry')).length,1);
  assert.ok(flow.check);
  assert.equal(e.product.report.dimensions.journeys.linked_capabilities.length,238);
  assert.equal(e.product.report.dimensions.journeys.with_readback.length,93);
  assert.deepEqual(e.product.report.follow_up,[]);
});
test('单独交付评测数据后只读核对两版，不修改 Wiki 或用部分覆盖充当命中',()=>{
  const {scored}=dataset;
  const result=scored,scores=doc('scores');
  assert.equal(result.total,460);
  assert.deepEqual(result.initial,{hit:394,partial:56,missing:10});
  assert.deepEqual(result.revised,{hit:400,partial:52,missing:8});
  assert.deepEqual(dimensions.map(d=>scores.by_dimension[d].revised.hit),[138,8,29,33,21,17,127,27]);
  assert.equal(scores.inventory.total,272);
  assert.equal(scores.probes.total,188);
  assert.equal(scores.journey_groups.exception.initial.hit,11);
  assert.equal(scores.journey_groups.exception.revised.hit,12);
  assert.equal(scores.journey_groups.exception.total,15);
  assert.deepEqual(scores.total.regressed,[]);
  assert.equal(scores.total.gained.length,8);
  assert.equal(scores.total.new_hits.length,6);
  assert.deepEqual(Object.values<Wiki.Payload>(result.samples).map(c=>c.supported),[10,9,10]);
  for(const file of ['audit','first-audit']){
    const rows=doc(file).items;
    assert.equal(rows.length,460);
    assert.ok(rows.every((x:Wiki.Payload)=>x.note&&x.status!=='unreviewed'));
  }
});

test('临时目录里的首轮、自查报告、评审或抽查遭修改时，拒绝沿用原评测',()=>{
  const path=join(out,'audit.md'),original=read(path);
  check(join(dir,'first/connections.json'),(r:Wiki.Payload)=>r.records.pop(),/首轮提交/);
  check(join(dir,'round1/connections.json'),(r:Wiki.Payload)=>r.notes.pop(),/封存记录/);
  check(join(out,'progress.json'),(r:Wiki.Payload)=>r.exceptions.counts.now_traced++,/自查统计/);
  check(join(evaluation,'reference.json'),(r:Wiki.Payload)=>r.items.pop(),/参照摘要/);
  check(join(evaluation,'review.json'),(r:Wiki.Payload)=>r.knowledge_digest='old',/评审版本/);
  check(join(evaluation,'sample-review.json'),(r:Wiki.Payload)=>r.selection_digest='stale',/样本已变化/);
  assert.equal(read(path),original);
});

test('报告的检查点、引证链接与预览同版。四版 Wiki 的所有内部页面和证据锚点可达',()=>{
  const data=checkArtifacts(dataset);
  assert.equal(data.samples.length,36);
  assert.equal(data.samples.filter((x:Wiki.Payload)=>x.last.status==='partial').length,7);
});
