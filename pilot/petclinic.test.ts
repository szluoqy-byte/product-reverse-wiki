import type * as Wiki from '../shared/knowledge.ts';
// Run after scripts/demo.ts. Changes here are isolated artificial commit fixtures,
// never read by the demo builder and never written into either original repository.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build,loadBuild} from '../src/build.ts';
import {diffBundles} from '../src/diff.ts';
import {readProject,dimensions} from '../src/source.ts';
import {query} from '../src/views.ts';

const config=fileURLToPath(new URL('../examples/petclinic/project.json',import.meta.url));
const project=readProject(config);

function scratch(t:import('node:test').TestContext) {
  const work=mkdtempSync(join(tmpdir(),'wiki-pilot-'));
  t.after(()=>rmSync(work,{recursive:true,force:true}));
  return work;
}

test('指定公开基线的八个维度均有依据，明确区分界面、契约、服务和待验证终点',async t=>{
  const out=scratch(t);
  await build(config,out);
  const {knowledge:k,evidence:e,manifest}=loadBuild(out,undefined,{project,checkPages:true});
  assert.ok(dimensions.every(d=>k[d].length>0));
  assert.deepEqual(k.objects.map(o=>o.id),['O.owner','O.pet','O.visit']);
  assert.ok(k.objects.every(o=>!o.states.length && o.gaps.length));
  assert.equal(manifest.coverage.api.operations,37);
  assert.equal(manifest.coverage.web.entries,22);
  const field=k.rules.filter(r=>r.field?.field_id==='visit.date');
  assert.equal(field.length,3);
  assert.deepEqual(new Set(field.map(r=>r.layer)),new Set(['界面','接口契约']));
  assert.ok(field.some(r=>r.field!.initial_value===null));
  assert.equal(query(k,e,'search','visit.date').total,3);
  assert.equal(query(k,e,'search','新增就诊时日期可以为空吗').results[0].id,'B.empty');
  assert.equal(query(k,e,'search','新增住院').total,0);
  const edit=query(k,e,'related','visit.create').results.find(x=>x.id==='visit.edit');
  assert.ok(edit);
  assert.ok(edit.paths.some((x:Wiki.Payload)=>x.kind==='shared_rule'));
  assert.ok(edit.paths.some((x:Wiki.Payload)=>x.kind==='shared_contract'));
  assert.ok(k.interactions.find(x=>x.id==='X.edit')!.gaps.some(x=>x.includes('204')));
  const add=k.interactions.find(x=>x.id==='X.create')!;
  assert.match(add.operation,/POST \/owners\/\{ownerId\}\/pets\/\{petId\}\/visits · addVisitToOwner/);
  const evidence=query(k,e,'trace',add.id,{limit:100}).results;
  assert.deepEqual(new Set(evidence.map(r=>r.repo)),new Set(['api','web']));
  assert.ok(evidence.some(r=>r.path.endsWith('OwnerRestControllerV1.java')));
  const journey=query(k,e,'journey','visit.create').results[0];
  assert.deepEqual(journey.steps.slice(0,5).map((step:Wiki.Payload)=>step.behavior.id),['B.search','B.owner','B.open','B.submit','B.read']);
  assert.deepEqual(journey.steps.find((s:Wiki.Step)=>s.step_id==='open').next.map((n:Wiki.Payload)=>n.to_step),['submit','invalid']);
  assert.deepEqual(journey.steps.find((s:Wiki.Step)=>s.step_id==='submit').next.map((n:Wiki.Payload)=>n.to_step),['read','error']);
  assert.ok(journey.steps.find((s:Wiki.Step)=>s.step_id==='read').behavior.gaps.length);
});

function replay(t:import('node:test').TestContext) {
  const dir=scratch(t),path=join(dir,'project.json'),web=join(dir,'web'),out=join(dir,'out');
  const data=JSON.parse(readFileSync(config,'utf8'));
  data.repos.web={...data.repos.web,path:web,github:false,repository:'synthetic-replay'};
  data.repos.api.path=resolve(dirname(config),data.repos.api.path);
  const git=(...args:string[])=>execFileSync('git',['-C',web,'-c','core.hooksPath=/dev/null','-c','commit.gpgsign=false',
    '-c','user.email=sample@example.invalid','-c','user.name=Fixture',...args],{encoding:'utf8'}).trim();
  mkdirSync(web);
  git('init','-q');
  return async (file?:string,from?:string|RegExp,to?:string)=>{
    let changed=false;
    for (const [name,source] of project.sources.web.files) {
      const dest=join(web,name);
      mkdirSync(dirname(dest),{recursive:true});
      const body=name===file?source.replace(from!,to!):source;
      if (body!==source) changed=true;
      writeFileSync(dest,body);
    }
    if(file) assert.ok(changed,'指定的样本片段没有被更改');
    git('add','src');
    git('commit','-qm','synthetic change');
    data.repos.web.commit=git('rev-parse','HEAD');
    writeFileSync(path,JSON.stringify(data));
    await build(path,out);
    return loadBuild(out);
  };
}

test('移位、删除必填、失去绑定或基址时，重建不残留旧陈述',async t=>{
  const version=replay(t);
  const v0=await version();
  const rules='src/app/visits/visit-form.ts';
  const shifted=await version(rules,/^/,'\n');
  const move=diffBundles(v0,shifted);
  assert.deepEqual([move.added,move.changed,move.removed],[[],[],[]]);
  assert.ok(move.relocated.length>0);
  const without=await version(rules,'required(path.date);','');
  const change=diffBundles(v0,without);
  assert.ok(change.removed.includes('B.empty') && change.removed.includes('B.edit.empty'));
  assert.ok(change.affected.includes('visit.edit') || change.changed.includes('visit.edit'));
  assert.ok(without.knowledge.rules.some(r=>r.subject==='VisitFields · 日期（date）' && r.field!.required));
  assert.ok(!without.knowledge.journeys[0].steps.some(s=>s.behavior_id==='B.empty'));
  const broken=await version('src/app/pets/pet-list/pet-list.component.html',
    '[visits]="pet().visits"','[visits]="differentSource()"');
  assert.deepEqual(broken.knowledge.journeys,[]);
  assert.ok(!broken.knowledge.behaviors.some(b=>b.id==='B.read'));
  assert.ok(!broken.knowledge.relations.some(r=>r.kind==='data_consumer'));
  const base=await version('src/environments/environment.ts','/petclinic/api/','/other/api/');
  assert.deepEqual(base.knowledge.interactions,[]);
  assert.deepEqual(base.knowledge.journeys,[]);
  assert.ok(!base.knowledge.relations.some(r=>r.kind==='maps_field'));
  const button=await version('src/app/pets/pet-list/pet-list.component.html',
    '(click)="addVisit(pet())"','(click)="someOtherAction(pet())"');
  assert.equal(button.knowledge.journeys.length,0);
  assert.ok(button.knowledge.behaviors.some(b=>b.id==='B.submit'));
  assert.ok(!button.knowledge.behaviors.some(b=>b.id==='B.open'));
});
