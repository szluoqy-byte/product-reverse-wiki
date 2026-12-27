import type * as Wiki from '../shared/knowledge.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { digest, newBundle } from '../src/source.ts';
import { validateBundle } from '../src/validate.ts';

const example = (name:string) => JSON.parse(readFileSync(new URL('../examples/petclinic/' + name + '.json', import.meta.url)).toString());
const manual:[Wiki.Knowledge,Wiki.Evidence] = [example('knowledge'), example('evidence')];
function bad(change:(k:Wiki.Payload,e:Wiki.Payload)=>unknown, expected:RegExp) {
  const [k, e] = structuredClone(manual);
  change(k, e);
  assert.throws(() => validateBundle(k, e), expected);
}

test('manual reference bundle passes and unknown knowledge attributes fail the JSON Schema', () => {
  validateBundle(...manual);
  bad(k => { k.history = []; }, /结构校验失败/);
  bad(k => { delete k.behaviors[0].observations; }, /结构校验失败/);
  bad(k => { k.capabilities[0].depth = 'invented'; }, /结构校验失败/);
});

test('IDs are unique across dimensions, and references must point to the right type', () => {
  bad(k => { k.contexts[0].id = k.capabilities[0].id; }, /ID 重复/);
  bad(k => { k.behaviors[0].context_id = k.rules[0].id; }, /类型不符/);
  bad(k => { k.behaviors[0].rule_ids = [k.objects[0].id]; }, /类型不符/);
  bad(k => { k.interactions[0].behavior_id = 'missing'; }, /引用缺失/);
  bad(k => { k.relations[0].from_id = 'missing'; }, /引用缺失/);
  bad(k => { k.relations[0].kind = 'uses_rule'; }, /类型不符/);
  bad(k => { k.capabilities.find((c:Wiki.Rows["capabilities"]) => c.depth === 'inventory').depth = 'detailed'; }, /没有关联行为/);
});

test('state transitions reference the behavior’s object, not another object’s state names', () => {
  const [k, e] = structuredClone(manual);
  const action = k.behaviors[0];
  const object = k.objects.find((o:Wiki.Rows["objects"]) => o.id === action.object_id)!;
  object.states = ['待审', '通过'];
  action.transition = { from_state: '待审', to_state: '通过' };
  validateBundle(k, e);
  k.objects.find((o:Wiki.Rows["objects"]) => o.id !== action.object_id)!.states = ['撤销'];
  action.transition.to_state = '撤销';
  assert.throws(() => validateBundle(k, e), /未定义的业务状态/);
});

test('journey steps have valid behaviors, unique IDs, reachable branches and reachable exits', () => {
  bad(k => { k.journeys[0].steps[0].behavior_id = 'missing'; }, /引用缺失/);
  bad(k => { k.journeys[0].steps[0].step_id = 'S2'; }, /步骤 ID 重复/);
  bad(k => { k.journeys[0].steps[0].next[0].to_step = 'missing'; }, /断边/);
  bad(k => { k.journeys[0].steps[0].next = []; }, /不可达/);
  const [k, e] = structuredClone(manual);
  const retry = k.journeys[0].steps.find((step:Wiki.Step) => step.step_id === 'S4')!;
  const loop = { when: '修改后仍为空', to_step: retry.step_id };
  retry.next.push(loop);
  validateBundle(k, e);
  retry.next = [loop];
  assert.throws(() => validateBundle(k, e), /没有出口/);
});

test('read mode rejects cross-build evidence, wrong URLs, malformed ranges and missing provenance', () => {
  bad((_k, e) => { e.build_id = 'other'; }, /构建版本/);
  bad((_k, e) => { e.snapshot.snapshot_id = 'other'; }, /快照/);
  bad((_k, e) => { e.snapshot.repos.web.commit = 'main'; }, /仓库版本/);
  bad(k => { k.rules[0].evidence_ids = ['missing']; }, /未知证据/);
  bad((_k, e) => { e.claims[0].counter_evidence_ids = ['missing']; }, /引用缺失/);
  bad((_k, e) => { e.issues[0].related_claims = ['missing']; }, /引用缺失/);
  bad((_k, e) => { e.evidence.push(e.evidence[0]); }, /证据 ID/);
  bad((_k, e) => { e.evidence[0].repo = 'extra'; }, /未知仓库/);
  bad((_k, e) => { e.evidence[0].path = '../secret'; }, /证据路径/);
  bad((_k, e) => { e.evidence[0].lines = [12, 0]; }, /行范围/);
  bad((_k, e) => { e.evidence[0].url += 'wrong'; }, /证据链接/);
});

test('build mode checks files and blobs and does not count a trailing newline as evidence', () => {
  const file = 'src/routes.ts';
  const blob = 'b'.repeat(40);
  const meta = { repository: 'app', commit: 'a'.repeat(40), adapter: 'angular', include: ['src'], github: false };
  const files = new Map([[file, 'first\r\nsecond\r\n']]);
  const blobs = new Map([[file, blob]]);
  const input = { product: 'sample', profile: 'inventory', repos: { web: meta } };
  const snapshot = { ...input, snapshot_id: 'S-' + digest(input).slice(0, 20) };
  const project = { snapshot, sources: { web: { meta, files, blobs } } } as unknown as Wiki.Project;
  const bundle = newBundle(project, 'sample-build');
  const citation = bundle.cite('web', { path: file, start: 1, end: 2, anchor: 'route' });
  bundle.add('capabilities', 'ui.sample', {
    name: '查询', domain: '记录', feature_path: ['记录'], entries: ['/items'], aliases: [], depth: 'inventory'
  }, [citation]);
  const { knowledge: k, evidence: e } = bundle.finish();
  validateBundle(k, e, project);
  validateBundle(k, e);
  const changed = structuredClone(e);
  changed.snapshot.repos.web.commit = 'f'.repeat(40);
  assert.throws(() => validateBundle(k, changed, project), /输入快照/);
  assert.throws(() => validateBundle(k, changed), /快照标识/);
  files.set(file, 'first\r\n');
  assert.throws(() => validateBundle(k, e, project), /行号越界/);
  blobs.set(file, 'c'.repeat(40));
  assert.throws(() => validateBundle(k, e, project), /blob 不匹配/);
  files.delete(file);
  assert.throws(() => validateBundle(k, e, project), /证据文件缺失/);
});
