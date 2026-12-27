import type * as Wiki from '../shared/knowledge.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync,mkdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {checkProtocol,paths,sha256} from '../scripts/experiment.ts';
import {readReference} from '../scripts/reference.ts';
import {digest} from '../src/source.ts';
import {matchesReplayDigest} from '../scripts/replay-digest.ts';
import policy from '../examples/taiga/protocol.json' with {type:'json'};

test('盲测无需参照即可核对预登记方案。开封时复查每位贡献者的原始字节、范围与顺序', t=>{
  const dir=mkdtempSync(join(tmpdir(),'wiki-protocol-'));
  t.after(()=>rmSync(dir,{force:true,recursive:true}));
  const at=(n:number)=>'2026-12-26T10:00:0'+n+'Z';
  const fragments:Wiki.Payload={},snapshot_id='S-current',entries=[];
  const selection={format:'sample.v2',snapshot_id,limit:12,groups:{conditions:{},lifecycle:{},causes:{}}};
  const policy=JSON.stringify({format:'trial-policy.v1',created_at:at(0),snapshot_id,stages:['a','b','c'],
    sampling:{groups:Object.keys(selection.groups),per_group:selection.limit}});
  const write=(file:string,data:string|Uint8Array)=>writeFileSync(join(dir,file),data);
  write('protocol.json',policy);
  for(const id of ['a','b']){
    const bytes=JSON.stringify({format:'audit.v1',snapshot_id,items:[{id}]});
    entries.push([id,bytes]);
    fragments[id]={sha256:sha256(bytes),scope_sha256:sha256('范围'+id),sealed_at:at(1)};
  }
  const reference={sha256:digest(fragments),fragments};
  const seal={reference,protocol_sha256:sha256(policy),trial:{builds:[1,2,3],revisions:[1,2]},
    first_at:at(2),round1_at:at(3),completed_at:at(4)};
  checkProtocol(dir,seal,selection); // no reference bytes exist
  assert.throws(()=>checkProtocol(dir,seal,{...selection,limit:13}),/登记/);
  assert.throws(()=>checkProtocol(dir,{...seal,first_at:at(1)},selection),/封存/);
  assert.throws(()=>checkProtocol(dir,{...seal,round1_at:at(4)},selection),/顺序/);
  for(const [id,bytes]of entries){
    write(id+'.json',bytes);write(id+'.scope.md','范围'+id);
  }
  assert.deepEqual(readReference(dir,reference,snapshot_id).items,[{id:'a'},{id:'b'}]);
  assert.throws(()=>readReference(dir,reference,'S-other'),/快照/);
  assert.throws(()=>readReference(dir,{...reference,fragments:{b:fragments.b,a:fragments.a}},snapshot_id),/次序/);
  write('b.scope.md','范围');
  assert.throws(()=>readReference(dir,reference,snapshot_id),/摘要/);
  write('a.json',entries[0][1]+'\n');
  assert.throws(()=>readReference(dir,reference,snapshot_id),/a.json/);
  write('protocol.json',policy+'\n');
  assert.throws(()=>checkProtocol(dir,seal,selection),/登记/);
  assert.throws(()=>paths('../../arbitrary'),/样本/);
});

import {interactionScope,scores,scopeLabels} from '../scripts/reports.ts';
test('同一维度可有多种分母，分组不得重叠、遗漏或把其他维度算作入站',()=>{
  const items=['io.001','io.002','io.003','cap.001','obj.001'].map((id,i)=>({
    id,dimension:i<3?'interactions':i===3?'capabilities':'objects',status:'hit'}));
  const a={items,reference_digest:'lock',snapshot_id:'same'};
  const one={id:'allapi',prefix:'io.',label:'接收',first:1,last:2,inventory:true};
  const two={id:'outbound',prefix:'io.',label:'外部',first:3,last:3,inventory:false};
  const groups=interactionScope(items,[one,two]);
  const s=scores(a,a,groups);
  assert.equal(s.inventory.total,3);
  assert.equal(s.probes.total,2);
  assert.deepEqual(scopeLabels(s.interaction_groups),scopeLabels(groups));
  assert.equal(scopeLabels(groups).inventoryLabel,'能力与部分交互清单');
  assert.equal(scopeLabels({one}).sampleLabel,'其余六维抽查');
  assert.equal(scopeLabels({two}).inventoryLabel,'能力清单');
  assert.deepEqual(scopeLabels(undefined),scopeLabels({one}));
  assert.deepEqual(Object.keys(s.interaction_groups),['allapi','outbound']);
  for(const fail of [[],[one],[one,{...two,first:2}],[one,{...two,prefix:'cap.',first:1,last:1}],
    [one,{...two,id:'allapi'}],[one,{...two,inventory:'true'}]])
    assert.throws(()=>interactionScope(items,fail),/分组/);
});


test('单独模型的整份参照按稳定 JSON 摘要封存，评分前无须知道各维检查项',t=>{
  const dir=mkdtempSync(join(tmpdir(),'wiki-axes-'));
  t.after(()=>rmSync(dir,{force:true,recursive:true}));
  const at=(n:number)=>'2026-12-26T11:00:0'+n+'Z';
  const snapshot_id='S-x',data={format:'audit.v1',snapshot_id,items:[{id:'one',axis:'depth'}]};
  const reference={algorithm:'sha256-json',sha256:digest(data),items:1};
  const selection={format:'sample.v3',snapshot_id,limit:12,groups:{goals:{}}};
  const p={format:'trial-policy.v2',created_at:at(1),plan_digest:'d',reference,stages:['a','b','c'],
    sampling:{population:'final',groups:['goals'],per_group:12},snapshot_id,
    assurance:{limit:12},intent:{digest:digest(['control'])}};
  const bytes=JSON.stringify(p);
  writeFileSync(join(dir,'protocol.json'),bytes);
  const seal={reference,reference_at:at(0),protocol_sha256:sha256(bytes),intent_digest:p.intent.digest,outputs:{limit:12},
    trial:{builds:[{plan_digest:'d'},2,3],revisions:[1,2]},first_at:at(2),round1_at:at(3),completed_at:at(4)};
  checkProtocol(dir,seal,selection);
  assert.throws(()=>checkProtocol(dir,{...seal,reference_at:at(3)},selection),/封存/);
  assert.throws(()=>checkProtocol(dir,{...seal,outputs:{limit:14}},selection),/封存/);
  assert.throws(()=>checkProtocol(dir,{...seal,intent_digest:digest([])},selection),/封存/);
  writeFileSync(join(dir,'reference.json'),JSON.stringify(data,null,2));
  assert.deepEqual(readReference(dir,reference,snapshot_id),data);
  data.items[0].axis='breadth';
  writeFileSync(join(dir,'reference.json'),JSON.stringify(data));
  assert.throws(()=>readReference(dir,reference,snapshot_id),/摘要/);
});

test('旧盲评只认可逐文件核对过的迁移版本，算法或原始摘要改变即失败',t=>{
  const dir=mkdtempSync(join(tmpdir(),'wiki-protocol-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  mkdirSync(join(dir,'src'));
  const current=readFileSync(new URL('../src/boundary.ts',import.meta.url),'utf8');
  const filename=join(dir,'src','boundary.ts');
  const matches=(expected:string)=>matchesReplayDigest(dir,'src/boundary.mjs',expected);
  writeFileSync(filename,current);
  assert.ok(matches(policy.intent.current_sha256));
  assert.ok(matches(sha256(current)));
  assert.ok(!matches(policy.intent.previous_sha256));
  writeFileSync(filename,current+'\nexport const changed=true;\n');
  assert.ok(!matches(policy.intent.current_sha256));
  assert.ok(!matches(sha256(current)));
});
