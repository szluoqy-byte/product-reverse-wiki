import type * as Wiki from '../shared/knowledge.ts';
// Run pnpm run demo:general and pnpm run demo:host once to obtain the pinned
// objects. Mutations are purely in-memory and never written to a published wiki.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {analyze,build,loadBuild} from '../src/build.ts';
import {dimensions,readProject,newBundle} from '../src/source.ts';
import {inventory} from '../src/inventory.ts';
import {deriveGeneral} from '../src/general.ts';
import {query} from '../src/views.ts';

const web='examples/conduit/project.json';
const source=readProject(web);
const base=await analyze(source,'acceptance');
const route=(r:Wiki.Payload,path:string)=>r.coverage.portal.traced.find((row:Wiki.Payload)=>row.route===path);
const journeyNames=(k:Wiki.Knowledge)=>k.journeys.map(j=>j.goal.split(' · ')[0]).sort();
const service='src/app/features/article/services/articles.service.ts';
const editor='src/app/features/article/pages/editor/editor.component.ts';
const layout='src/app/app.component.html';

async function variant(change:(x:Wiki.Project)=>void) {
  const p=structuredClone(source);
  change(p);
  const b=newBundle(p,'in-memory-only');
  const {result,coverage}=await inventory(p,b);
  deriveGeneral(b,result,coverage);
  return {...b.finish(),coverage};
}
function edit(path:string,before:string,after:string) {
  return variant(({sources})=>{
    const files=sources.portal.files;
    const text=files.get(path)!;
    assert.ok(text.includes(before),before);
    files.set(path,text.replace(before,after));
  });
}

test('Conduit 的契约来自前端锁定的子模块，两个仓都仅从生产范围取证',()=>{
  assert.equal(source.snapshot.profile,'general');
  const {portal,contract}=source.sources;
  const sub=execFileSync('git',['-C','.local/inputs/conduit','ls-tree',portal.meta.commit,'realworld'],{encoding:'utf8'});
  assert.equal(sub.trim(),'160000 commit '+contract.meta.commit+'\trealworld');
  assert.deepEqual([...contract.files.keys()],['specs/api/openapi.yml']);
  assert.ok(![...portal.files.keys()].some(path=>/\.spec\.|\/e2e\//.test(path)));
  for(const d of dimensions) assert.ok(base.knowledge[d].length>0,d);
  assert.equal(base.evidence.snapshot.runtime_observed,false);
});

test('同一路径组件、按钮和表单，按路由分出新建和编辑，保持各自字段约束和回查',()=>{
  const {knowledge:k,evidence:e}=base;
  const create=route(base,'/editor'),update=route(base,'/editor/:slug');
  assert.equal(create.operation,'CreateArticle');
  assert.equal(update.operation,'UpdateArticle');
  assert.deepEqual(journeyNames(k),['Edit Article','New Article']);
  assert.ok(k.relations.some(r=>r.kind==='shared_form' && [r.from_id,r.to_id].includes(create.id) &&
    [r.from_id,r.to_id].includes(update.id)));
  const checks=[];
  for(const entry of [create,update]){
    assert.equal(entry.readback,'/article/:slug');
    const {sections}=query(k,e,'describe',entry.id,{stage:'SIT'}).results[0];
    assert.equal(Object.keys(sections)[0],'interactions');
    const [x]=sections.interactions;
    assert.equal(x.operation,entry===create?'POST /articles · CreateArticle':'PUT /articles/{slug} · UpdateArticle');
    const rules=sections.rules.filter((r:Wiki.Rows["rules"])=>r.subject.endsWith('article.title'));
    assert.deepEqual(rules.map((r:Wiki.Rows["rules"])=>r.field!.required),[entry===create]);
    assert.ok(x.mapping.includes('Article Title → article.title'));
    assert.ok(!x.mapping.some((m:string)=>/tags/i.test(m)));
    if(entry===update) assert.ok(x.correlation.includes('入口参数 slug → 请求路径 slug'));
    const [journey]=query(k,e,'journey',entry.id).results;
    assert.deepEqual(journey.steps.map((s:Wiki.Step)=>s.step_id),['enter','submit','check','error']);
    const [,submit,check]=journey.steps;
    assert.equal(submit.behavior.action,'点击 Publish Article');
    assert.ok(submit.carry.includes('article.slug'));
    assert.match(check.behavior.action,/slug.*title、favoritesCount、body/);
    assert.ok(!x.mapping.some((m:string)=>m.includes('favoritesCount')));
    assert.ok(check.behavior.observations[0].what.includes('favoritesCount'));
    assert.ok(!JSON.stringify(journey).includes('逐项核对'));
    checks.push(check.behavior_id);
    const proof=query(k,e,'trace',journey.id,{limit:500}).results;
    assert.deepEqual(new Set(proof.map(row=>row.repo)),new Set(['portal','contract']));
    assert.ok(proof.some(row=>row.path===editor));
    assert.ok(proof.some(row=>row.path===service));
  }
  assert.equal(checks[0],checks[1]);
  assert.equal(k.interactions.filter(x=>x.operation.endsWith(' · GetArticle')).length,1);
});

test('同一引擎复跑 Petclinic，保留关联和操作，拒绝凭父对象跳转推断就诊回查',async()=>{
  const p=readProject('examples/petclinic/general.json');
  assert.equal(p.snapshot.profile,'general');
  const {knowledge:k,coverage:c}=await analyze(p,'petclinic-general');
  assert.equal(c.client.traced!.filter((t:Wiki.Payload)=>t.operation).length,13);
  const row=c.client.traced!.find((t:Wiki.Payload)=>t.route==='/pets/:id/visits/add');
  assert.ok(row);
  assert.equal(row.operation,'addVisitToOwner');
  const enter=k.behaviors.find(b=>b.capability_id===row.id && b.action.startsWith('从 Add Visit'))!;
  assert.equal(enter.entry,'/owners/:id');
  const setup=k.contexts.find(x=>x.id===enter.context_id)!;
  assert.match(setup.prerequisites.join(),/owner\(\)\.pets.*目标参数 id 取自 pet\.id/);
  assert.match(row.stopped!,/正常响应/);
  assert.ok(k.relations.some(r=>r.kind==='shared_rule' && [r.from_id,r.to_id].includes(row.id)));
  assert.equal(k.journeys.length,0);
  assert.ok(!k.capabilities.some(c=>c.id==='visit.create'));
});

test('同时替换领域词、标识、页面、字段、文件路径和仓库键，仍从结构恢复两条路径',async()=>{
  const words:Record<string,string>={article:'dispatch',slug:'ticket',editor:'desk',title:'subject'};
  const rename=(s:string)=>s.replace(/article|slug|editor|title/gi,w=>{
    const value=words[w.toLowerCase()];
    return /^[A-Z]/.test(w)?value[0].toUpperCase()+value.slice(1):value;
  });
  const {knowledge:k,coverage:c}=await variant(p=>{
    for(const s of Object.values(p.sources)) {
      s.files=new Map([...s.files].map(([f,body])=>[rename(f),rename(body)]));
      s.blobs=new Map([...s.blobs].map(([f,blob])=>[rename(f),blob]));
    }
    p.sources={console:p.sources.portal,api:p.sources.contract};
  });
  assert.deepEqual(journeyNames(k),['Edit Dispatch','New Dispatch']);
  const traced=c.console.traced.filter((r:Wiki.Payload)=>r.readback);
  assert.equal(traced.find((r:Wiki.Payload)=>r.route==='/desk').operation,'CreateDispatch');
  assert.equal(traced.find((r:Wiki.Payload)=>r.route==='/desk/:ticket').operation,'UpdateDispatch');
  assert.ok(k.journeys.every(j=>/ticket.*subject/.test(j.end)));
});

test('相同外层键下未传递输入值时，不按同名匹配或断言回查',async()=>{
  const {knowledge:k}=await edit(service,'{ article: article }','{ article: {} }');
  assert.deepEqual(journeyNames(k),['Edit Article']);
  const create=k.interactions.find(x=>x.operation.endsWith(' · CreateArticle'))!;
  assert.deepEqual(create.mapping,['请求外层字段 article']);
  assert.ok(create.gaps.some(x=>x.includes('未证明表单值')));
});
test('编辑实际使用固定标识时，不从入口参数推断操作对象',async()=>{
  const {knowledge:k}=await edit(editor,'...articleData, slug }',"...articleData, slug: 'other' }");
  assert.deepEqual(journeyNames(k),['New Article']);
  assert.ok(k.interactions.find(x=>x.operation.endsWith(' · UpdateArticle'))!.gaps.some(g=>g.includes('请求路径')));
});
test('回查参数被同名常量替代时，两条路径同时撤回，局部操作仍保留',async()=>{
  const r=await edit(service,'get(slug: string): Observable<Article> {',
    "get(other: string): Observable<Article> { const slug = 'different';");
  assert.equal(r.knowledge.journeys.length,0);
  assert.equal(route(r,'/editor').operation,'CreateArticle');
  assert.equal(route(r,'/editor/:slug').readback,null);
  assert.match(route(r,'/editor/:slug').stopped,/路径实参/);
});
test('删去页头挂载后，不从孤立模板编造可见菜单',async()=>{
  const r=await edit(layout,'<app-layout-header />','');
  assert.deepEqual(journeyNames(r.knowledge),['Edit Article']);
  assert.equal(route(r,'/editor').operation,'CreateArticle');
  assert.equal(route(r,'/editor').readback,null);
});
test('两份契约同时匹配时，降为本地操作，不能凭仓库名选择提供方',async()=>{
  const r=await variant(p=>{p.sources.another=structuredClone(p.sources.contract);});
  assert.equal(r.knowledge.journeys.length,0);
  assert.equal(r.knowledge.interactions.length,0);
  assert.ok(r.knowledge.behaviors.length>0);
  assert.equal(route(r,'/editor').operation,null);
});

test('非 Angular 仓库按固定证据回放宿主候选，仅生成预览，拒绝错版输入',async t=>{
  const config='examples/oscar/project.json';
  const p=readProject(config);
  const candidates=JSON.parse(readFileSync('examples/oscar/candidates.json','utf8'));
  const dir=mkdtempSync(join(tmpdir(),'reverse-host-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  await assert.rejects(build(config,dir),/未提取到可用入口/);
  const r=await build(config,dir,{candidates});
  assert.equal(r.preview,true);
  const {knowledge:k}=loadBuild(dir,r.build_id,{project:p,checkPages:true});
  assert.equal(k.journeys.length,1);
  for(const d of dimensions) assert.ok(k[d].length && k[d].every(x=>x.basis==='inferred' && x.id.startsWith('host.')));
  await assert.rejects(build(config,dir,{candidates:{...candidates,snapshot_id:'old'}}),/快照不一致/);
  assert.equal(existsSync(join(dir,'current.json')),false);
});
