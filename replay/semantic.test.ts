import type * as Wiki from '../shared/knowledge.ts';
// Public source-only replays. Prepare the pinned commits with pnpm run demo:semantic.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {execFileSync} from 'node:child_process';
import {cpSync,existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {readProject,dimensions} from '../src/source.ts';
import {analyze,loadBuild} from '../src/build.ts';
import {query} from '../src/views.ts';
import {diffBundles} from '../src/diff.ts';
import {brief} from '../src/brief.ts';

function specimen(name:string){
  const file='examples/'+name+'.json', path='examples/'+name+'.candidates.json';
  const project=readProject(file), candidates=JSON.parse(readFileSync(path,'utf8'));
  return {project,candidates,path,file,run:()=>analyze(project,'replay',candidates)};
}
const data=specimen('petclinic/semantic');
const clinic=await data.run();
const basket=await specimen('oscar/basket').run();

function readPath({knowledge:k,evidence:e}:Pick<Wiki.Bundle,"knowledge"|"evidence">,term:string) {
  const [j]=query(k,e,'journey',term).results;
  assert.equal(j.check.method,'indirect');
  const path=j.verification_path.map((id:string)=>j.steps.find((s:Wiki.Step)=>s.step_id===id));
  const refs=(role:string)=>e.evidence.filter(r=>j.check.refs[role].includes(r.id)).map(r=>r.path);
  return {j,path,refs};
}

test('没有任何产品脚本、框架分析器或原有知识库的独立 CLI 可生成并核查预览',t=>{
  mkdirSync('.local',{recursive:true});
  const dir=mkdtempSync(resolve('.local','semantic-test-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const modules=['source','build','host','semantic','views','validate','brief','diff','locate','objects','facts','schema','boundary','statements'];
  for(const f of ['cli.ts','shared/knowledge.ts','tsconfig.json','package.json','pnpm-lock.yaml','schemas/product-wiki.schema.json',
    'schemas/semantic-input.schema.json','schemas/product-wiki.v0.2.schema.json','schemas/semantic-input.v1.schema.json',
    'schemas/revision.schema.json',...modules.map(n=>'src/'+n+'.ts')])
    cpSync(f,join(dir,f));
  const cli=(...args:string[])=>JSON.parse(execFileSync(process.execPath,['--experimental-strip-types','cli.ts',...args],{cwd:dir,encoding:'utf8'}));
  for(const sample of [data,specimen('oscar/basket')]){
    const config=resolve(sample.file), candidate=resolve(sample.path);
    const out=sample.project.snapshot.snapshot_id;
    const result=cli('build',config,out,'--candidates',candidate);
    assert.equal(result.preview,true);
    assert.equal(existsSync(join(dir,out,'current.json')),false);
    assert.equal(cli('verify',out,'--build',result.build_id,'--project',config).source_checked,true);
    const {knowledge:k,evidence:e,manifest:m}=loadBuild(join(dir,out),result.build_id);
    assert.equal(m.input.mode,'source');
    assert.equal(e.snapshot.runtime_observed,false);
    assert.ok(Object.values(e.snapshot.repos).every(r=>r.adapter==='source'));
    for(const d of dimensions) assert.ok(k[d].length && k[d].every(r=>r.basis==='inferred' && r.id.startsWith('host.')));
    const {j}=readPath({knowledge:k,evidence:e},k.journeys[0].id);
    const md=readFileSync(join(result.wiki,'../journeys',j.id+'.md'),'utf8');
    assert.match(md,/间接回查/);
    assert.match(md,/容易误判的情况/);
    assert.equal(cli('build',config,out,'--candidates',candidate).reused,true);
  }
});

test('向其他 CodeAgent 提供统一的指令、Schema 与版本，不内置某个产品的业务答案',()=>{
  const info=brief(data.project);
  assert.equal(info.snapshot_id,data.candidates.snapshot_id);
  assert.ok(info.instructions && info.trace && info.submission);
  assert.equal(info.fields.behaviors.observations,'observation[]');
  assert.equal(info.repos.service.selected,data.project.sources.service.files.size);
  assert.doesNotMatch(info.instructions+info.trace+info.submission,/host\.visitJourney|Petclinic|visit\.service|就诊|购物篮/i);
});

test('Petclinic 从主人搜索、选择宠物、提交到同一宠物内回查，角色与失败出口分离',()=>{
  const {j,path,refs}=readPath(clinic,'新增就诊');
  assert.deepEqual(path.map((s:Wiki.Payload)=>s.step_id),['search','open','pick','pet','parent','form','post','read','verify']);
  const [,,,,,,submit,read,observe]=path;
  assert.equal(submit.interactions[0].operation,'POST /owners/{ownerId}/pets/{petId}/visits');
  assert.equal(read.interactions[0].operation,'GET /owners/{ownerId}');
  assert.deepEqual(j.check.scope,['所选主人编号','宠物编号']);
  assert.deepEqual(j.check.compare,['本次就诊日期','本次就诊描述']);
  assert.ok(observe.needs.includes('原就诊记录'));
  assert.match(j.check.ambiguity,/同日同描述/);
  assert.ok(refs('write').some(p=>p.endsWith('OwnerRestControllerV1.java')));
  assert.ok(refs('write').some(p=>p.endsWith('visit.service.ts')));
  assert.ok(!refs('write').some(p=>p.endsWith('/VisitRestControllerV1.java')));
  assert.ok(refs('read').some(p=>p.endsWith('owner-detail.component.ts')));
  assert.ok(refs('observe').some(p=>p.endsWith('visit-list.component.html')));
  for(const terminal of ['blocked','rejected','failedRead','noParent','back']) {
    assert.deepEqual(j.steps.find((s:Wiki.Step)=>s.step_id===terminal).next,[]);
    assert.ok(!j.verification_path.includes(terminal));
  }
  const rule=clinic.knowledge.rules.find(r=>r.id==='host.binding')!;
  assert.match(rule.effect,/不能保证/);
  assert.ok(clinic.knowledge.contexts.some(c=>c.configuration.some(v=>v.includes('ROLE_OWNER_ADMIN'))));
});

test('Oscar 用同一种协议连接 JS、Python 和模板，校验失败回显不进入有效重读路径',()=>{
  const {j,path,refs}=readPath(basket,'host.basket.updateQuantity');
  assert.deepEqual(path.map((s:Wiki.Payload)=>s.step_id),['select','send','accept','reload','render','compare']);
  assert.deepEqual(j.steps.find((s:Wiki.Step)=>s.step_id==='reject').next,[]);
  assert.match(j.check.ambiguity,/回显/);
  assert.ok(refs('read').some(p=>p.endsWith('views.py')));
  assert.ok(refs('observe').some(p=>p.endsWith('ui.js')));
  assert.ok(refs('observe').some(p=>p.endsWith('basket_content.html')));
  assert.ok(j.gaps.some((g:string)=>g.includes('extra_views')));
});

test('错误沿用主人、隐藏读取步骤、伪造证据均不允许生成可回查结论',async()=>{
  for(const [mutate,error] of [
    [({flows:[f]}:Wiki.Payload)=>{f.steps.find((s:Wiki.Step)=>s.step_id==='read').needs=['宠物编号'];},/回查范围/],
    [({flows:[f]}:Wiki.Payload)=>{f.steps.find((s:Wiki.Step)=>s.step_id==='post').next[0].to_step='verify';},/不可达/],
    [({sources}:Wiki.Payload)=>{sources.create.anchor='definitely an unrelated statement';},/锚点/],
    [({sources}:Wiki.Payload)=>{sources.display.path='out/saved-answer.html';},/范围/],
    [(input:Wiki.Payload)=>{input.snapshot_id='prior';},/快照/],
  ] as const) {
    const input=structuredClone(data.candidates);
    mutate(input);
    await assert.rejects(analyze(data.project,'negative',input),error);
  }
});

test('只有回查判据变化时也能定位到旅程本身',async()=>{
  const input=structuredClone(data.candidates);
  input.flows[0].check.ambiguity+=' 待进一步核实。';
  const next=await analyze(data.project,'changed',input);
  assert.deepEqual(diffBundles(clinic,next).changed,['host.visitJourney']);
});

test('同一 Petclinic 快照按系统知识协议交付，保留间接重读、限制和异常出口，无需测试者记值',async()=>{
  const input=JSON.parse(readFileSync('examples/petclinic/system-knowledge.json','utf8'));
  const {knowledge:k,evidence:e}=await analyze(data.project,'petclinic-facts',input);
  assert.equal(k.snapshot_id,clinic.knowledge.snapshot_id);
  assert.equal(k.format,'product-wiki.v0.3');
  for(const dim of dimensions)assert.ok(k[dim].length,dim);
  const [j]=query(k,e,'journey','host.visits.registration').results;
  assert.equal(j.readback.method,'indirect');
  assert.deepEqual(j.readback.scope,['当前主人编号']);
  assert.deepEqual(j.readback.displayed,['Visit Date','Description']);
  assert.match(j.readback.limitation,/无法唯一识别/);
  assert.equal(j.steps.filter((s:Wiki.Step)=>s.step_id!=='error').length,6);
  const write=j.steps.find((s:Wiki.Step)=>s.step_id===j.readback.write),read=j.steps.find((s:Wiki.Step)=>s.step_id===j.readback.read);
  const show=j.steps.find((s:Wiki.Step)=>s.step_id===j.readback.observe);
  assert.deepEqual(write.provides,[]);
  assert.equal(write.next[1].exception.resolution,'stop');
  assert.deepEqual(read.needs,j.readback.scope);
  assert.deepEqual(show.needs,read.provides);
  assert.equal(show.behavior.observations[j.readback.observation].outcome,'success');
  assert.deepEqual(new Set(write.context.data_dependencies.map((dep:Wiki.Payload)=>dep.kind)),new Set(['input','response']));
  const files=(role:string)=>j.readback.refs[role].map((id:string)=>query(k,e,'trace',id).results[0].path);
  assert.ok(files('write').some((p:string)=>p.endsWith('OwnerRestControllerV1.java')));
  assert.ok(files('read').some((p:string)=>p.endsWith('owner-detail.component.ts')));
  assert.ok(files('observe').some((p:string)=>p.endsWith('visit-list.component.html')));
  assert.doesNotMatch(JSON.stringify(k),/preparation|verification_path|"check"|记下|逐项核对|测试数据|断言|用例/);
  const legacy=query(clinic.knowledge,clinic.evidence,'journey',clinic.knowledge.journeys[0].id);
  assert.match(legacy.warning!,/旧版/);
});
