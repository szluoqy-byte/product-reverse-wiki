import type * as Wiki from '../shared/knowledge.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import path from 'node:path/posix';
import rawKnowledge from '../examples/petclinic/knowledge.json' with {type:'json'};
import rawEvidence from '../examples/petclinic/evidence.json' with {type:'json'};
import { query, renderWiki } from '../src/views.ts';
const k=rawKnowledge as unknown as Wiki.Knowledge, e=rawEvidence as unknown as Wiki.Evidence;

test('中文、别名、标识和限定词都能检索，单个动词不足以命中负例', () => {
  const find = (term:string,limit?:number) => query(k,e,'search',term,{limit});
  assert.equal(find('新增就诊').results[0].id,'visit.create');
  assert.equal(find('登记就诊').results[0].id,'visit.create');
  assert.equal(find('visit.create').total,1);
  assert.equal(find('新增住院').status,'not_found');
  assert.equal(find('新增就诊时日期可以为空吗').results[0].id,'B.empty');
  assert.ok(find('日期必填').results.some(r=>r.id==='rule.date.ui'));
  const limited = find('日期',1);
  assert.equal(limited.results.length,1);
  assert.ok(limited.truncated && limited.total>1);
  assert.deepEqual(limited.gaps,k.gaps);
});

test('阶段调整重点，保留条件、异常和操作后的不确定性', () => {
  for (const [stage,first] of Object.entries({SDV:'contexts',SIT:'interactions',SVT:'journeys'})) {
    const {sections} = query(k,e,'describe','visit.create',{stage}).results[0];
    assert.equal(Object.keys(sections)[0],first);
    assert.ok(sections.behaviors.find((b:Wiki.Rows["behaviors"])=>b.id==='B.error').gaps.length);
    assert.match(sections.interactions[0].operation,/^POST .*owners.*pets.*visits$/);
    assert.equal(sections.journeys[0].id,'J.create');
    assert.ok(sections.rules.some((r:Wiki.Rows["rules"])=>r.field?.initial_value===null));
  }
});

test('查关联保留方向、命中理由与证据，规则能反查实际引用', () => {
  const linked = (id:string) => query(k,e,'related',id).results;
  const toEdit = linked('visit.create').find(r=>r.id==='visit.edit')!;
  const fromCreate = linked('visit.edit').find(r=>r.id==='visit.create')!;
  assert.deepEqual(toEdit.paths,fromCreate.paths);
  assert.equal(toEdit.paths[0].kind,'shared_rule');
  assert.equal(query(k,e,'related','visit.create',{limit:1}).results[0].id,'visit.edit');
  assert.match(toEdit.paths[0].reason,/编辑/);
  assert.ok(toEdit.paths[0].evidence_ids.includes('E1'));
  assert.ok(linked('rule.date.ui').some(r=>r.id==='B.empty'));
  assert.equal(query(k,e,'describe','不存在').status,'not_found');
  assert.throws(()=>query(k,e,'describe','visit.create',{stage:'malformed'}));
});

test('共享约束不能压过行为自身的条件，错误文案中的非空不等于输入为空', () => {
  const input = structuredClone(k);
  const error=input.behaviors.find(r=>r.id==='B.error')!;
  error.action='新增就诊并查看错误';
  error.observations[0].when='错误消息非空';
  const target=input.behaviors.find(r=>r.id==='B.empty')!;
  target.input='日期为空，其余字段有效';
  const hits=query(input,e,'search','新增就诊时日期可以为空吗').results;
  assert.ok(hits.some(r=>r.id===error.id));
  assert.equal(hits[0].id,target.id);
});

test('仅盘点的契约按显式规则关系反查，不捏造界面行为', () => {
  const input=structuredClone(k);
  input.relations.push({id:'L.example',from_id:'visit.edit',to_id:'rule.date.api',
    kind:'uses_rule',reason:'引用定义',basis:'direct',evidence_ids:['E5'],gaps:[]});
  const {sections}=query(input,e,'describe','visit.edit').results[0];
  assert.equal(sections.rules[0].id,'rule.date.api');
  assert.equal(sections.behaviors,undefined);
  const wiki=renderWiki(input,e);
  assert.match(wiki.get('objects.md'),/rule.date.api .*编辑就诊/);
  assert.match(wiki.get('index.md'),/### 就诊管理 · 1 项/);
});

test('旅程读取保留条件分支、沿用对象和最终回查', () => {
  for (const id of ['J.create','visit.create','录入并回查就诊']) {
    const j=query(k,e,'journey',id).results[0];
    assert.equal(j.steps.find((s:Wiki.Step)=>s.step_id==='S3').next.length,3);
    assert.ok(j.steps.find((s:Wiki.Step)=>s.step_id==='S5').carry.includes('目标宠物'));
    assert.equal(j.steps.at(-1).behavior.id,'B.read');
    assert.match(j.steps.at(-1).context.actor,/操作人员/);
  }
});

test('证据追溯保留仓库提交并拒绝混用构建', () => {
  const r = query(k,e,'trace','rule.date.ui').results[0];
  assert.equal(r.id,'E1');
  assert.equal(r.commit,e.snapshot.repos.web.commit);
  assert.deepEqual(r.lines,[14,21]);
  assert.deepEqual(query(k,e,'trace','E1').results,[r]);
  assert.throws(()=>query(k,{...e,build_id:'wrong'},'trace','E1'),/版本/);
  assert.throws(()=>renderWiki(k,{...e,snapshot:{...e.snapshot,snapshot_id:'wrong'}}),/版本/);
});

test('按功能组织 Wiki，入口清单不创建空白页面，内部链接可达', () => {
  const files=renderWiki(k,e);
  assert.match(files.get('index.md'),/仅盘点的入口/);
  assert.ok(!files.has('features/visit.edit.md'));
  assert.match(files.get('features/visit.create.md'),/主人姓氏/);
  assert.match(files.get('features/visit.create.md'),/提交按钮禁用/);
  assert.match(files.get('journeys/J.create.md'),/提交进入错误分支/);
  assert.match(files.get('objects.md'),/初始值 null/);
  assert.match(files.get('objects.md'),/初始值 ""/);
  assert.match(files.get('gaps.md'),/角色名/);
  assert.match(files.get('evidence.md'),/visit-form.ts#L14-L21/);
  for (const [name,text] of files) for (const [,href] of text.matchAll(/\]\(([^)]+)\)/g)) {
    if (!href.startsWith('https://')) {
      const [target,anchor]=href.split('#');
      const content=files.get(path.join(path.dirname(name),target));
      assert.ok(content,href);
      if (anchor) assert.ok(content.includes('name="'+anchor+'"'),href);
    }
  }
});

test('以旅程连接为先，合并长引用且保留每一条代码来源',()=>{
  const input=structuredClone(k);
  input.behaviors.reverse();
  const open=input.behaviors.find(b=>b.id==='B.open')!;
  open.after=open.observations[0].what;
  const files=renderWiki(input,e);
  const feature=files.get('features/visit.create.md');
  const journey=files.get('journeys/J.create.md');
  assert.ok(feature.indexOf('B.open')<feature.indexOf('B.submit'));
  assert.ok(feature.indexOf('B.submit')<feature.indexOf('B.error'));
  assert.match(journey,/\| 步骤 \| 操作 \| 按条件继续 \|/);
  assert.equal(journey.split('适用配置 · ').length,2);
  assert.equal(journey.split(open.after).length,2);
  const j=input.journeys[0];
  const anchor=journey.match(/处来源\]\(\.\.\/evidence.md#(record-\d+)\)/)[1];
  const group=files.get('evidence.md').split('name="'+anchor+'"')[1].split('\n\n')[0];
  assert.ok(group.includes(j.id));
  for(const id of j.evidence_ids) assert.ok(group.includes('#ev-'+(e.evidence.findIndex(r=>r.id===id)+1)+')'));
});

test('不可信文本无法控制 Markdown 链接、表格、图片或输出文件路径', () => {
  const input = structuredClone(k);
  const evidence = structuredClone(e);
  input.journeys[0].id='../../danger';
  input.capabilities[0].name='a|b\n![upload](https://bad.invalid) <img src=x>';
  evidence.evidence[0].url='javascript:alert(1)';
  const files = renderWiki(input,evidence);
  assert.match(files.get('index.md'),/a&#124;b/);
  for (const [file,text] of files) {
    assert.ok(!file.includes('..'));
    assert.doesNotMatch(text,/!\[|<img|\]\(https:\/\/bad|javascript:/);
  }
});
