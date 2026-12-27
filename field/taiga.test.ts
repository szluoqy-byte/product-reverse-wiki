import type * as Wiki from '../shared/knowledge.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {dimensions,digest} from '../src/source.ts';
import {survey} from '../src/survey.ts';
import {dispatch} from '../src/product.ts';
import {intentReview} from '../src/intent.ts';
import {intentBatches} from '../src/intent-batches.ts';
import {inspector} from '../src/leads.ts';
import {experiment,checkArtifacts,read,json} from '../blind/harness.ts';

const trial=experiment('taiga',['taiga-back','taiga-front','taiga-events','taiga-protected']);
const {out,dir,doc,run}=trial;

test('没有评测输入仍完整重放四仓和两轮查漏，迁移到重命名双仓后知识与引文不变',()=>{
  const {project,report,stages,split,seal}=trial;
  assert.ok(report.preview&&report.verified);
  const discovery=json(join(dir,'discovery.json'));
  const s=survey(project);
  assert.equal(digest(s),discovery.survey.digest);
  assert.equal(s.chunks.length,201);
  assert.equal(s.files,2031);
  assert.equal(Object.keys(project.sources).length,4);
  assert.equal(split.count.left+split.count.right,s.files);
  assert.equal(split.paths,60);
  assert.deepEqual(dispatch(project,join(dir,'first')).unassigned,[]);
  assert.equal(stages.length,3);
  assert.deepEqual(trial.trial.trial,seal.trial);
  for(const stage of stages){
    const {knowledge:k,evidence:e}=stage;
    assert.equal(k.purpose,'existing_product_behavior');
    assert.equal(k.format,'product-wiki.v0.3');
    assert.equal(e.product.plan.format,'discovery.v3');
    assert.equal(e.product.report.tasks.length,5);
    assert.deepEqual([...new Set(e.evidence.map((x:Wiki.Citation)=>x.repo))].sort(),Object.keys(project.sources).sort());
    for(const ref of e.evidence)assert.ok(project.sources[ref.repo].files.has(ref.path));
  }
});

test('两版严格同维评估、增量、全部条目、回源与隐藏标签复核按独立分母汇总',()=>{
  const scores=doc('scores'),intent=doc('intent'),proof=doc('proof'),loc=doc('locations');
  assert.deepEqual(scores.total.initial,{hit:200,partial:132,missing:68});
  assert.deepEqual(scores.total.revised,{hit:230,partial:123,missing:47});
  for(const [axis,hits] of Object.entries({breadth:[18,20,15,20,18,4,11,18],depth:[17,20,11,20,12,4,10,12]})){
    assert.deepEqual(dimensions.map(d=>scores.axes[axis][d].revised.hit),hits);
    assert.ok(dimensions.every(d=>scores.axes[axis][d].total===25));
  }
  const pass=intentBatches(trial.last);
  assert.deepEqual(pass.assess(doc('intent-pass-review')),intent.all);
  assert.equal(intent.all.batches,147);
  assert.equal(intent.all.total.total,2522);
  assert.equal(intent.all.metadata.total,1);
  assert.equal(intent.all.total.design,0);
  assert.equal(intent.holdout.screen.design.clear,26);
  assert.equal(intent.holdout.semantic.design.design,60);
  assert.equal(intent.holdout.semantic.product.product,60);
  assert.deepEqual(intentReview(trial.last).assess(doc('extended-review')),intent.assessment);
  const c=intent.assessment.counts;
  assert.deepEqual([c.sampled.total,c.flagged.total,c.overlap,c.unique_records],[96,159,6,249]);
  assert.equal(intent.branches.checked,95);
  assert.equal(intent.branches.items[0].incoming[0].subject,'新增提及');
  assert.equal(proof.extra.all.limited,41);
  assert.equal(proof.extra.all.reached,22);
  const old=new Set([...Object.keys(doc('extended-review').decisions),...proof.base.results.map((x:Wiki.Payload)=>x.record)]);
  assert.ok(proof.extra.results.every((x:Wiki.Payload)=>!old.has(x.record)));
  assert.equal(new Set(proof.extra.results.map((x:Wiki.Payload)=>x.record)).size,80);
  assert.equal(loc.details.length,200);
  assert.equal(loc.combined_after_reading,true);
  assert.deepEqual(loc.stats.filter((x:Wiki.Payload)=>x.budget===200).map((x:Wiki.Payload)=>[x.method,x.missing.overlap]),
    [['uncovered',0],['propagation',5],['combined',4]]);
  assert.equal(loc.combined_windows.length,500);
  assert.ok(loc.combined_windows.every((w:Wiki.Payload)=>w.start>=1&&w.end>=w.start&&w.end-w.start<12));
  assert.ok(!Object.hasOwn(loc.results,'combined'));
  assert.deepEqual([loc.results.uncovered.both,loc.results.propagation.both],[53,30]);
  const check=inspector(trial.project,trial.last);
  const mixed=check.propagation({focus:'combined',limit:20});
  for(const name of ['evolution','propagation','uncovered'])assert.ok(mixed.items.some((x:Wiki.Payload)=>x.track===name));
  assert.equal(check.support({limit:1}).total,5389);
  const plan=check.proofPlan({task:'work'});
  assert.equal(plan.items.length,10);
  const goal=plan.items.find(x=>x.focus==='goals')!;
  assert.ok(goal.prompted&&goal.adjacent&&goal.unprompted);
  assert.deepEqual(goal.adjacent.checks,['adjacent_condition']);
  assert.equal(check.support({id:goal.unprompted.id}).statement.unseen,0);
});

test('浏览页、追加报告与详细知识链接有效，CLI 的整版判定严格匹配选集',()=>{
  const ui=checkArtifacts(trial);
  assert.deepEqual([ui.points.length,ui.samples.length,ui.extra.length,ui.records.length],[400,48,80,249]);
  assert.equal(ui.summary.design,0);
  for(const x of [...ui.records,...ui.extra]){
    assert.ok(x.sources.length>0&&x.sources.every((s:Wiki.Payload)=>s.url?.startsWith('https://github.com/')));
    for(const r of x.last.records)if(r.path)assert.ok(existsSync(join(out,r.path)),r.path);
  }
  for(const name of ['assurance','intent','issues','proof','locations']){
    const body=read(join(out,name+'.md'));
    assert.doesNotMatch(body,/undefined|\[object Object\]/);
    for(const [,target] of body.matchAll(/\]\((?!https:)([^)\n]+)\)/g))assert.ok(existsSync(resolve(out,target)),target);
  }
  const b=trial.last.knowledge.build_id;
  const result=run('cli.ts','intent-pass',out,'--build',b,'--assessment',join(out,'intent-pass-review.json'));
  assert.deepEqual(result,doc('intent').all);
  assert.throws(()=>run('cli.ts','intent-pass',out,'--build',trial.first.knowledge.build_id,
    '--assessment',join(out,'intent-pass-review.json')),/不匹配/);
});
