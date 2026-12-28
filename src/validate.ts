import type * as Wiki from '../shared/knowledge.ts';
import { isDeepStrictEqual } from 'node:util';
import {isCurrent,wikiShape} from './schema.ts';
import {assertFacts} from './boundary.ts';
import { digest, dimensions, matchesPath, safePath } from './source.ts';
import {checkSemantics} from './semantic.ts';
import {checkSource} from './host.ts';
import {objectIndex} from './objects.ts';
import {checkStatements} from './statements.ts';
import {checkFacts} from './facts.ts';

const named = (x:unknown) => typeof x === 'string' && !!x.trim();
const objectId = (x:string) => typeof x === 'string' && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(x);

function ensure(ok:unknown, message:string) {
  if (!ok) throw new Error(message);
}

function checkSnapshot(k:Wiki.Knowledge, e:Wiki.Evidence, project?:Wiki.Project) {
  ensure(e?.format === (isCurrent(k)?'product-wiki.evidence.v0.3':'product-wiki.evidence.v0.2') && k.evidence_file === 'evidence.json',
    '证据格式或证据文件名无效');
  const snap = e.snapshot;
  ensure(k.build_id === e.build_id && k.snapshot_id === snap?.snapshot_id,
    '知识与证据的构建版本或快照不一致');
  ensure(snap.repos && typeof snap.repos === 'object' && !Array.isArray(snap.repos) &&
    Object.keys(snap.repos).length > 0, '证据快照缺少仓库版本');
  if (project) ensure(isDeepStrictEqual(snap, project.snapshot), '证据快照与输入快照不一致');
  for (const [key, meta] of Object.entries(snap.repos)) {
    ensure(named(key) && named(meta?.repository) && objectId(meta.commit), '仓库版本无效 ' + key);
    if (project) ensure(isDeepStrictEqual(project.sources?.[key]?.meta, meta), '来源仓库版本不一致 ' + key);
  }
  // The static builder binds the selected commits and scopes to the snapshot ID.
  // Older hand-authored snapshots can have a descriptive ID.
  if (e.origin === 'static_analysis' && /^S-[0-9a-f]{20}$/.test(snap.snapshot_id)) {
    const { product, profile, repos } = snap;
    ensure(snap.snapshot_id === 'S-' + digest({ product, profile, repos }).slice(0, 20),
      '仓库版本或范围与快照标识不一致');
  }
}

function checkSources(e:Wiki.Evidence, project?:Wiki.Project) {
  const evidence = new Set(), files = new Map();
  const scopes = new Map();
  for (const [key,meta] of Object.entries(e.snapshot.repos)) {
    const {include,exclude=[],wholeRepository=false}=meta;
    // Older hand-authored snapshots did not carry a list of included paths.
    ensure((include===undefined || (Array.isArray(include) && include.every(safePath) &&
      wholeRepository===(include.length===0))) && Array.isArray(exclude) && exclude.every(safePath),
      key + ' 快照读取范围无效');
    scopes.set(key,{included:new Set(include),omitted:new Set(exclude)});
  }
  ensure(Array.isArray(e.evidence), '证据索引缺失');
  for (const row of e.evidence) {
    ensure(named(row?.id) && !evidence.has(row.id), '证据 ID 缺失或重复 ' + row?.id);
    const { id, repo, path, lines, anchor, blob, url } = row;
    ensure(named(repo) && Object.hasOwn(e.snapshot.repos, repo), id + ' 引用未知仓库');
    const meta = e.snapshot.repos[repo];
    ensure(named(path) && safePath(path), id + ' 证据路径无效');
    const {included,omitted}=scopes.get(repo);
    ensure((!included.size || matchesPath(path,included)) && !matchesPath(path,omitted),
      id + ' 证据超出快照范围');
    ensure(named(anchor) && objectId(blob) && blob.length === meta.commit.length,
      id + ' 缺少有效的证据锚点或文件 blob');
    ensure(Array.isArray(lines) && lines.length === 2 && lines.every(Number.isSafeInteger) &&
      lines[0] > 0 && lines[0] <= lines[1], id + ' 证据行范围无效');
    const key = repo + '/' + path;
    if (!files.has(key)) {
      const record:Wiki.Payload = { blob };
      if (project) {
        const source = project.sources[repo];
        const body = source.files.get(path)!;
        ensure(typeof body === 'string' && source.blobs.get(path) === blob,
          id + ' 证据文件缺失或 blob 不匹配 ' + key);
        record.count = (body.match(/\r\n?|\n/g)?.length ?? 0) + Number(/[^\r\n]$/.test(body!));
      }
      files.set(key, record);
    }
    const record = files.get(key);
    ensure(record.blob === blob, id + ' 同一文件存在不同 blob ' + key);
    if (project) ensure(lines[1] <= record.count, id + ' 证据行号越界 ' + key);
    if (meta.github || url !== undefined) {
      const expected = 'https://github.com/' + meta.repository + '/blob/' + meta.commit + '/' +
        path.split('/').map(encodeURIComponent).join('/') + '#L' + lines[0] + '-L' + lines[1];
      ensure(url === expected, id + ' 证据链接与仓库版本或行号不一致');
    }
    if (e.origin === 'static_analysis' && /^E\.[0-9a-f]{16}$/.test(id)) {
      ensure(id === 'E.' + digest([repo, path, ...lines, anchor]).slice(0, 16),
        id + ' 证据 ID 与文件或行号不一致');
    }
    evidence.add(id);
  }
  return evidence;
}

function checkClaimLinks({ claims = [], issues = [] }:Wiki.Payload, evidence:Set<unknown>) {
  ensure(Array.isArray(claims) && Array.isArray(issues), '陈述或问题索引格式无效');
  const known = new Set(claims.map((c:Wiki.Payload) => c?.id));
  const seen = new Set();
  for (const row of [...claims, ...issues]) {
    ensure(named(row?.id) && !seen.has(row.id), '陈述或问题 ID 缺失或重复');
    seen.add(row.id);
    for (const key of ['evidence_ids', 'counter_evidence_ids', 'depends_on', 'related_claims']) {
      const values = row[key] ?? [];
      ensure(Array.isArray(values), row.id + ' 引用列表格式无效 ' + key);
      const targets = key.endsWith('evidence_ids') ? evidence : known;
      for (const id of values) ensure(targets.has(id), row.id + ' 引用缺失 ' + id);
    }
  }
}

// Every reachable branch must be able to reach an exit. A retry loop with
// an explicit exit is valid, a trapped loop alongside a happy path is not.
function checkJourney(journey:Wiki.Journey, requireId:(id:string,dimension:Wiki.Dimension,owner:string)=>unknown) {
  const { id, steps } = journey;
  const byId = new Map(steps.map(s => [s.step_id, s]));
  ensure(byId.size === steps.length, id + ' 旅程步骤 ID 重复');
  const reverse = new Map<string,string[]>(steps.map(s => [s.step_id, []]));
  for (const step of steps) {
    requireId(step.behavior_id, 'behaviors', id);
    for (const edge of step.next) {
      ensure(byId.has(edge.to_step), id + ' 旅程存在断边 ' + edge.to_step);
      reverse.get(edge.to_step)!.push(step.step_id);
    }
  }
  const reachable = new Set([steps[0].step_id]);
  for (const key of reachable) {
    for (const edge of byId.get(key)!.next) reachable.add(edge.to_step);
  }
  ensure(reachable.size === steps.length, id + ' 旅程存在从首步不可达的步骤');
  const canFinish = new Set(steps.filter(s => !s.next.length).map(s => s.step_id));
  for (const key of canFinish) {
    for (const predecessor of reverse.get(key)!) canFinish.add(predecessor);
  }
  ensure(canFinish.size === steps.length, id + ' 旅程存在没有出口的分支');
}

export function validateBundle(k:Wiki.Knowledge, e:Wiki.Evidence, project?:Wiki.Project) {
  const checkShape=wikiShape(k);
  if (!checkShape(k)) {
    const error = checkShape.errors![0];
    throw new Error(`知识结构校验失败 ${error.instancePath || '/'}（${error.keyword}）`);
  }
  checkSnapshot(k, e, project);
  if(isCurrent(k)) {
    ensure(e.origin==='static_analysis' && e.snapshot.runtime_observed!==true,
      '系统知识仅支持未运行系统的固定源码快照');
    assertFacts(k);
    if(e.semantic)assertFacts(e.semantic,'/evidence/semantic');
    if(e.product?.plan)assertFacts(e.product.plan.tasks,'/plan/tasks');
  }
  const evidence = checkSources(e, project);
  checkClaimLinks(e, evidence);
  const records = new Map();
  for (const dimension of dimensions) {
    for (const row of k[dimension]) {
      ensure(!records.has(row.id) && !evidence.has(row.id), '记录 ID 重复 ' + row.id);
      records.set(row.id, { dimension, row });
      for (const ref of row.evidence_ids) ensure(evidence.has(ref), row.id + ' 引用未知证据 ' + ref);
    }
  }
  function requireId<D extends Wiki.Dimension|null>(id:string, dimension:D, owner:string) {
    const entry = records.get(id);
    ensure(entry && (!dimension || entry.dimension === dimension),
      `${owner} 引用缺失或类型不符 ${id}（${dimension ?? '产品记录'}）`);
    return entry.row as D extends Wiki.Dimension ? Wiki.Rows[D] : Wiki.Fact;
  }
  const detailed = new Set();
  for (const b of k.behaviors) {
    requireId(b.capability_id, 'capabilities', b.id);
    detailed.add(b.capability_id);
    requireId(b.context_id, 'contexts', b.id);
    const obj = requireId(b.object_id, 'objects', b.id);
    for(const x of b.effects??[]) requireId(x.object_id,'objects',b.id);
    for (const id of b.rule_ids) requireId(id, 'rules', b.id);
    if (b.transition) {
      const { from_state, to_state } = b.transition;
      ensure(obj.states.includes(from_state) && obj.states.includes(to_state),
        b.id + ' 引用未定义的业务状态 ' + obj.id);
    }
  }
  for(const obj of k.objects) for(const assoc of obj.associations??[])
    requireId(assoc.target_id,'objects',obj.id);
  for (const cap of k.capabilities) {
    if (cap.depth === 'detailed') ensure(detailed.has(cap.id), cap.id + ' 详细功能没有关联行为');
  }
  for (const rel of k.relations) {
    requireId(rel.from_id, null, rel.id);
    requireId(rel.to_id, rel.kind === 'uses_rule' ? 'rules' : null, rel.id);
  }
  const index=objectIndex(k);
  for (const interaction of k.interactions) {
    requireId(interaction.behavior_id, 'behaviors', interaction.id);
    for (const id of interaction.rule_ids) requireId(id, 'rules', interaction.id);
  }
  checkFacts(k,e,requireId,index);
  for (const journey of k.journeys) checkJourney(journey, requireId);
  checkSemantics(k,e,project);
  if(e.product) {
    checkStatements(k,e,project);
    const {plan,report}=e.product;
    ensure(plan.snapshot_id===k.snapshot_id && report.snapshot_id===k.snapshot_id &&
      digest(plan)===report.plan_digest,'全产品计划版本不匹配');
    if(project) {
      const cache=new Map();
      for(const ref of Object.values<Wiki.Payload>(plan.sources))
        checkSource(project,{...ref,blob:project.sources[ref.repo]?.blobs?.get(ref.path)},cache);
    }
  }
}
