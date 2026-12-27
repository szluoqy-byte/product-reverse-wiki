import type * as Wiki from '../shared/knowledge.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {applyCandidates,packet} from '../src/host.ts';
import {dimensions,newBundle} from '../src/source.ts';
import {validateBundle} from '../src/validate.ts';

function fixture() {
  const path='app/service.py', blob='b'.repeat(40);
  const meta={commit:'a'.repeat(40),repository:'service',adapter:'source',include:['app']};
  const sources={alpha:{meta,
    files:new Map([[path,'first\r\ncall(x)\rthird\n'],['app/empty.py','']]),
    blobs:new Map([[path,blob],['app/empty.py','c'.repeat(40)]])}};
  const snapshot={snapshot_id:'fixture',profile:'general',repos:{alpha:meta}};
  const project={sources,snapshot} as unknown as Wiki.Project;
  const bundle=newBundle(project,'build');
  const source={repo:'alpha',path,blob,start:2,end:2,anchor:'call(x)'};
  const record=(dimension:string,id:string,fields:Wiki.Payload)=>({dimension,id:'host.'+id,fields,sources:[source],gaps:[]});
  const cap=record('capabilities','cap',{domain:'示例',feature_path:['表单'],name:'提交',
    aliases:[],entries:['入口'],depth:'inventory'});
  const candidates={snapshot_id:snapshot.snapshot_id,records:[cap]};
  return {project,bundle,source,record,cap,candidates};
}

test('packet 只列选中源码的元数据，指定文件后按一基行号截取，不产生文件尾伪空行',()=>{
  const {project,source:{repo,path,blob}}=fixture();
  const info=packet(project);
  assert.deepEqual(info.files![0],{repo,path,blob,lines:3});
  assert.equal(info.files![1].lines,0);
  assert.ok(!JSON.stringify(info).includes('call(x)'));
  assert.deepEqual(packet(project,repo,path,{start:2,limit:1}),{
    snapshot_id:'fixture',repo,path,blob,start:2,end:2,total:3,lines:[{line:2,text:'call(x)'}]});
  assert.equal(packet(project,repo,path,{start:3}).lines!.length,1);
  assert.deepEqual(packet(project,repo,'app/empty.py').lines,[]);
  for (const opts of [{start:4},{start:0},{limit:-1},{limit:1.5},{start:'1'}])
    assert.throws(()=>packet(project,repo,path,opts as unknown as {start:number;limit:number}),/起始行/);
  for (const args of [[repo],[undefined,path],[repo,'../app/service.py'],['toString',path]])
    assert.throws(()=>packet(project,...args as [string,string]),/范围/);
});

test('宿主可补充全部八维并引用已有记录，自动合并证据，归纳标识与业务缺口分开',()=>{
  const {project,bundle,source,record,cap,candidates}=fixture();
  const e=bundle.cite(source.repo,source);
  bundle.add('capabilities','existing',cap.fields as Omit<Wiki.Feature,keyof Wiki.Metadata>,[e],[],'direct');
  candidates.records.push(
    record('contexts','ctx',{actor:'可操作人员',configuration:[],prerequisites:[]}),
    record('objects','obj',{name:'单据',identity:['序号'],states:[]}),
    record('rules','rule',{subject:'输入',when:'提交时',layer:'页面',effect:'必填'}),
    record('behaviors','act',{capability_id:'existing',context_id:'host.ctx',object_id:'host.obj',
      entry:'页面',before:'已进入',input:'填写',action:'提交',rule_ids:['host.rule'],
      observations:[{where:'页面',when:'提交后',what:'受理提示',refs:[e]}],after:'结果待确认'}),
    record('relations','link',{from_id:'existing',to_id:'host.cap',kind:'related',reason:'共用入口'}),
    record('interactions','request',{behavior_id:'host.act',sender:'页面',receiver:'接收方',operation:'提交',
      mode:'unknown',correlation:[],mapping:[],rule_ids:[],result:'未确认'}),
    record('journeys','flow',{goal:'提交单据',start:'页面',steps:[
      {step_id:'first',behavior_id:'host.act',carry:[],next:[]}],end:'受理提示'})
  );
  assert.equal(applyCandidates(project,bundle,candidates),8);
  cap.fields.aliases.push('改动');
  const {knowledge:k,evidence}=bundle.finish();
  validateBundle(k,evidence,project);
  assert.equal(evidence.evidence.length,1);
  for (const d of dimensions) {
    const row=k[d].find(r=>r.id.startsWith('host.'))!;
    assert.equal(row.basis,'inferred');
    assert.deepEqual(row.gaps,[]);
    assert.deepEqual(row.evidence_ids,[e]);
  }
  assert.equal(k.capabilities.find(c=>c.id==='existing')!.basis,'direct');
  assert.deepEqual(k.capabilities.find(c=>c.id==='host.cap')!.aliases,[]);
  assert.throws(()=>applyCandidates(project,bundle,candidates),/重复/);
});

test('拒绝不匹配的快照、证据范围、锚点和文件版本',()=>{
  for (const [patch,error] of [
    [{path:'other'},/范围/],[{repo:'other'},/范围/],[{blob:'abc'},/blob/],
    [{start:0},/行号/],[{start:3,end:2},/行号/],[{end:4},/行号/],
    [{anchor:'first'},/锚点/],[{anchor:'  '},/锚点/],[{start:1,end:1},/锚点/],
    [{url:'external'},/未声明/]
  ]) {
    const {project,bundle,source,candidates}=fixture();
    Object.assign(source,patch);
    assert.throws(()=>applyCandidates(project,bundle,candidates),error);
  }
  const {project,bundle,candidates}=fixture();
  assert.throws(()=>applyCandidates(project,bundle,{...candidates,snapshot_id:'other'}),/快照/);
  project.snapshot.profile='inventory';
  assert.throws(()=>applyCandidates(project,bundle,candidates),/general/);
});

test('拒绝额外字段、覆盖已有 ID 和自称直接依据，整批检查失败不追加前面的记录',()=>{
  const {project,bundle,candidates,cap}=fixture();
  for (const patch of [
    {id:'existing'},{id:cap.id},{dimension:'unknown'},{basis:'direct'},{sources:[]},{gaps:[null]},
    {fields:{...cap.fields,basis:'direct'}},{fields:{...cap.fields,id:'existing'}},
    {fields:{...cap.fields,test_cases:[]}},{fields:{...cap.fields,depth:'impossible'}}
  ]) {
    const second={...cap,id:'host.extra',...patch};
    assert.throws(()=>applyCandidates(project,bundle,{...candidates,records:[cap,second]}));
    assert.equal(bundle.k.capabilities.length,0);
  }
  assert.throws(()=>applyCandidates(project,bundle,{...candidates,requirements:[]}),/未声明/);
});
