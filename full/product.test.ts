import type * as Wiki from '../shared/knowledge.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync,mkdtempSync,rmSync,readFileSync,readdirSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {readProject,dimensions} from '../src/source.ts';
import {dispatch,readSuite} from '../src/product.ts';
import {loadBuild,analyze} from '../src/build.ts';
import {validateBundle} from '../src/validate.ts';
import {runProduct} from '../src/run.ts';
import {query} from '../src/views.ts';
import {survey} from '../src/survey.ts';
import {audit} from '../src/audit.ts';

const config='examples/petclinic/full.json',dir='examples/petclinic/full',out='out/petclinic-full';
const demo=JSON.parse(execFileSync(process.execPath,['--experimental-strip-types','scripts/full.ts'],{encoding:'utf8'}));
const project=readProject(config);
const data=loadBuild(out,demo.build_id,{project,checkPages:true});
const {knowledge:k,evidence:e}=data,report=e.product!.report;
const read=(name:string)=>JSON.parse(readFileSync('examples/petclinic/evaluation/'+name+'.json','utf8'));

test('仅指定两个源码范围，不传流程。发现和派发覆盖快照，每个任务可以跨仓取证',()=>{
  assert.deepEqual(Object.values(project.sources).map(s=>s.meta.adapter),['source','source']);
  const index=survey(project),scan=dispatch(project,dir);
  assert.equal(index.files,212);
  assert.equal(index.lines,index.chunks.reduce((sum,c)=>sum+c.lines,0));
  assert.deepEqual(scan.unassigned,[]);
  assert.equal(scan.files,index.files);
  assert.equal(scan.tasks.length,3);
  for(const t of scan.tasks) {
    const packet=dispatch(project,dir,t.id);
    assert.equal(packet.task.id,t.id);
    assert.equal(packet.plan_digest,report.plan_digest);
    assert.equal(new Set(packet.files.map((f:Wiki.Payload)=>f.repo)).size,2);
  }
  assert.equal(report.domains.length,5);
  assert.equal(report.features,12);
  assert.ok(demo.preview);
  assert.notEqual(demo.first,demo.build_id);
  assert.equal(data.manifest.input.mode,'product');
  assert.ok(readFileSync(join(dirname(demo.wiki),'coverage.md'),'utf8').includes('跨'));
});

test('跨域查找、登记与原宠物就诊回查能逐步读取，契约孤项保持盘点状态',()=>{
  assert.equal(report.dimensions.capabilities.expanded.length,45);
  assert.ok(report.dimensions.relations.cross_task.length>=9);
  assert.ok(report.dimensions.interactions.multi_repo.length>0);
  assert.equal(report.dimensions.journeys.with_readback.length,13);
  assert.deepEqual(report.follow_up.map((x:Wiki.Payload)=>x.id),['host.owners.sample']);
  assert.equal(k.capabilities.find(c=>c.id==='host.owners.sample')!.depth,'inventory');
  assert.ok(report.dimensions.journeys.cross_task.includes('host.care.recordvisit'));
  const j=k.journeys.find(row=>row.id==='host.care.recordvisit')!;
  assert.ok(j.steps[0].behavior_id.startsWith('host.owners.'));
  assert.ok(j.steps.at(-1)!.behavior_id.startsWith('host.care.'));
  assert.ok(j.steps.some(s=>s.next.length>1));
  for(const flow of k.journeys) assert.equal(query(k,e,'journey',flow.id).status,'ok');
  assert.equal(e.semantic!.flows.find((f:Wiki.Payload)=>f.id===j.id).check.method,'indirect');
  assert.ok(report.unplanned.includes('host.care.directvisit'));
});

test('独立初评、补查结果和快照绑定。样本分母与条目数分离',()=>{
  const ref=read('reference'),initial=loadBuild(out,demo.first,{project,checkPages:true});
  const before=audit(project,initial,ref,read('first-review')),after=audit(project,data,ref,read('review'));
  assert.deepEqual(dimensions.map(d=>before.counts[d].total),[42,16,15,22,17,13,37,13]);
  assert.deepEqual(dimensions.map(d=>before.counts[d].hit),[42,11,5,22,15,5,36,13]);
  assert.deepEqual(dimensions.map(d=>after.counts[d].hit),[42,16,15,22,17,13,36,13]);
  assert.deepEqual(after.items.filter((x:Wiki.Payload)=>x.status!=='hit').map((x:Wiki.Payload)=>x.id),['int-failingRequest']);
  assert.throws(()=>audit(project,data,ref,read('first-review')),/重新评审/);
  assert.equal(report.dimensions.objects.with_attributes.length,k.objects.length);
  const changed=structuredClone(k);
  changed.objects.find(o=>o.associations?.length)!.associations![0].target_id=k.behaviors[0].id;
  assert.throws(()=>validateBundle(changed,e,project),/类型不符/);
});

test('任务缩写不能跨文件泄漏，跨域步骤丢失时拒绝连通',async()=>{
  const suite=readSuite(project,dir);
  const flow=suite.parts.care.flows.find((f:Wiki.Payload)=>f.id==='host.care.recordvisit');
  const refs=flow.steps[0].next[0].refs;
  delete suite.parts.care.sources[refs[0]];
  await assert.rejects(analyze(project,'test',suite),/未定义本地来源/);
  const other=readSuite(project,dir);
  other.parts.owners.records=other.parts.owners.records.filter((x:Wiki.Payload)=>x.id!=='host.owners.pick');
  await assert.rejects(analyze(project,'test',other),/引用缺失/);
});

test('任务失败立即停止派发，等待在途工作退出，已有产物保留且不发布',async t=>{
  const root=mkdtempSync(join(tmpdir(),'wiki-full-'));
  t.after(()=>rmSync(root,{force:true,recursive:true}));
  const work=join(root,'work'),output=join(root,'out'),called=[];
  const {plan,parts}=readSuite(project,dir);
  async function agent(job:Wiki.Payload,tools:Wiki.Payload){
    if(job.phase==='discover'){
      assert.ok(tools.chunk(job.survey.chunks[0].id).spans.length);
      return plan;
    }
    called.push(job.task.id);
    if(job.task.id===plan.tasks[0].id) throw Error('模拟故障');
    await new Promise(resolve=>setTimeout(resolve,20));
    return parts[job.task.id];
  }
  await assert.rejects(runProduct(config,work,output,agent,{parallel:2}),/模拟故障/);
  assert.equal(called.length,2);
  assert.deepEqual(readdirSync(work).sort(),[plan.tasks[1].id+'.json','plan.json'].sort());
  assert.equal(existsSync(output),false);
});
