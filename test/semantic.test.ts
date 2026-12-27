import type * as Wiki from '../shared/knowledge.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {analyze} from '../src/build.ts';
import {validateBundle} from '../src/validate.ts';

const edge=(to_step:string,when:string,ref:string)=>({to_step,when,refs:[ref]});

function fixture() {
  const path='src/notes.py', blob='b'.repeat(40);
  const code={form:'draft = edit()',save:'key = save(draft.title)',link:'open_detail(key)',
    fetch:'note = load(key)',display:'show(note.title)'};
  const meta={commit:'a'.repeat(40),repository:'notes',adapter:'source',include:['src']};
  const snapshot={snapshot_id:'fixture',product:'便笺',profile:'general',repos:{app:meta}};
  const project={snapshot,sources:{app:{meta,blobs:new Map([[path,blob]]),
    files:new Map([[path,Object.values(code).join('\n')]])}}} as unknown as Wiki.Project;
  const sources=Object.fromEntries(Object.entries(code).map(([name,anchor],i)=>
    [name,{repo:'app',path,start:i+1,end:i+1,anchor}]));

  const record=(dimension:string,id:string,fields:Wiki.Payload,ref:string)=>({dimension,id:'host.'+id,fields,refs:[ref],gaps:[]});
  const behavior=(id:string,action:string,before:string,input:string,after:string,ref:string)=>record('behaviors',id,{
    capability_id:'host.notes',context_id:'host.user',object_id:'host.note',entry:'便笺页',
    before,input,action,after,rule_ids:[],observations:[{where:'便笺页',when:action+'后',what:after}]
  },ref);
  const interaction=(id:string,operation:string,result:string,ref:string)=>record('interactions',id+'.request',{
    behavior_id:'host.'+id,sender:'便笺页',receiver:'存储服务',operation,mode:'sync',
    correlation:['编号'],mapping:[],rule_ids:[],result
  },ref);
  const records=[
    record('capabilities','notes',{domain:'记录',feature_path:['便笺'],name:'新建便笺',
      aliases:[],entries:['便笺页'],depth:'detailed'},'form'),
    record('contexts','user',{actor:'用户',configuration:[],prerequisites:[],preparation:[]},'form'),
    record('objects','note',{name:'便笺',identity:['编号'],states:[]},'save'),
    behavior('edit','填写','已打开表单','标题','草稿待提交','form'),
    behavior('save','保存','已有草稿','草稿','取得编号','save'),
    behavior('load','读取','已保存','编号','详情已载入','link'),
    behavior('show','核对','已载入','详情','显示标题','display'),
    interaction('save','新建便笺','编号','save'),
    interaction('load','查询便笺','详情','fetch')
  ];
  const step=(step_id:string,needs:string[],provides:string[],next:Wiki.Payload[])=>({step_id,behavior_id:'host.'+step_id,needs,provides,next});
  const steps=[
    step('edit',[],['草稿'],[edge('save','填写完毕','form')]),
    step('save',['草稿'],['编号','提交标题'],[edge('load','取得编号','link')]),
    step('load',['编号'],['详情'],[edge('show','读取成功','display')]),
    step('show',['编号','提交标题','详情'],[],[])
  ];
  const check={method:'direct',write:'save',read:'load',observe:'show',scope:['编号'],compare:['提交标题'],
    link:'用保存返回的编号打开详情',ambiguity:'标题可能重复，先核对编号',
    refs:{write:['save'],read:['fetch'],observe:['display'],link:['link']}};
  const flow={id:'host.verify',goal:'核对新建便笺',start:'填写便笺',end:'核对标题',gaps:[],steps,check};
  const input={format:'semantic.v1',snapshot_id:snapshot.snapshot_id,sources,records,flows:[flow]};
  const run=()=>analyze(project,'build',input);
  const row=(id:string)=>records.find(r=>r.id==='host.'+id);
  return {run,project,blob,input,sources,row,flow,check,steps};
}

test('按提交返回的编号直接回查，保存沿用数据、交接与各角色的独立证据',async()=>{
  const {run,blob,flow,check}=fixture();
  const {knowledge,evidence,coverage}=await run();
  const [journey]=knowledge.journeys, [proof]=evidence.semantic!.flows;
  assert.equal(evidence.semantic!.format,'semantic.v1');
  assert.equal(journey.id,flow.id);
  assert.equal(proof.id,journey.id);
  assert.equal(journey.basis,'inferred');
  assert.equal(coverage.app.cited_files,1);
  assert.equal(evidence.evidence.length,5);
  assert.ok(evidence.evidence.every(e=>e.blob===blob && journey.evidence_ids.includes(e.id)));
  const idAt=(line:number)=>evidence.evidence.find(e=>e.lines[0]===line)!.id;
  assert.deepEqual(proof.check,{...check,refs:{
    write:[idAt(2)],read:[idAt(4)],observe:[idAt(5)],link:[idAt(3)]}});
  assert.deepEqual(journey.steps[1],{step_id:'save',behavior_id:'host.save',
    carry:['编号','提交标题'],next:[{to_step:'load',when:'取得编号'}]});
  assert.deepEqual(proof.steps[1],{step_id:'save',needs:['草稿'],edges:[[idAt(3)]]});
});

test('一般流程可以只到保存结束，不推断已完成回查',async()=>{
  const {run,flow,steps}=fixture();
  delete (flow as Wiki.Payload).check;
  flow.goal='新建便笺';
  flow.end='取得编号';
  steps.splice(2);
  steps[1].next=[];
  const {knowledge,evidence}=await run();
  assert.equal(knowledge.journeys[0].steps.length,2);
  assert.ok(!Object.hasOwn(evidence.semantic!.flows[0],'check'));
  steps[1].needs.push('详情');
  await assert.rejects(run(),/输入.*详情/);
});

test('读取与展示可在同一步完成，但仍须分别引用读取和展示的证据',async()=>{
  const {run,steps,check,row}=fixture();
  steps.pop();
  steps[2].next=[];
  steps[2].needs.push('提交标题');
  row('load')!.refs.push('display');
  check.observe='load';
  const {evidence}=await run();
  assert.equal(evidence.semantic!.flows[0].check.observe,'load');
  check.refs.observe=['fetch'];
  await assert.rejects(run(),/可区分的来源位置/);
});

test('允许可退出的重试，不可依赖重试后才取得的值，也不可困在无出口分支',async()=>{
  const {run,steps}=fixture();
  steps[2].next.push(edge('load','读取超时后重试','fetch'));
  const {evidence}=await run();
  assert.equal(evidence.semantic!.flows[0].steps[2].edges.length,2);
  steps[2].needs.push('详情');
  await assert.rejects(run(),/输入.*详情/);
  steps[2].needs.pop();
  steps[2].next.shift();
  steps[1].next.push(edge('show','仅预览','display'));
  await assert.rejects(run(),/没有出口/);
});

test('合流处不得使用只有部分路径取得的值，跨步骤不可重复定义同名值',async()=>{
  const {run,steps}=fixture();
  steps[1].next.push(edge('show','查看本地预览','display'));
  await assert.rejects(run(),/show.*输入.*详情/);
  steps[1].next.pop();
  steps[2].provides.push('编号');
  await assert.rejects(run(),/重复定义.*编号/);
});

test('删减输入声明也不能让绕过写入或重新读取的分支成为成功回查路径',async()=>{
  const {run,steps:[edit,save,load,show]}=fixture();
  edit.next.push(edge('load','打开已有便笺','link'));
  load.needs=[];
  show.needs=['详情'];
  await assert.rejects(run(),/绕过提交或重新读取/);
  edit.next.pop();
  load.needs=['编号'];
  save.next.push(edge('show','使用本地缓存','display'));
  show.needs=['编号','提交标题'];
  await assert.rejects(run(),/绕过提交或重新读取/);
});

test('回查必须沿用编号、核对本次输入，并消费重新读取的结果',async()=>{
  for (const [change,error] of [
    [({check}:Wiki.Payload)=>check.scope=['草稿'],/直接回查标识/],
    [({check}:Wiki.Payload)=>check.method='indirect',/间接回查范围/],
    [({steps}:Wiki.Payload)=>steps[2].needs=[],/相同的回查范围/],
    [({check}:Wiki.Payload)=>check.compare=['编号'],/定位标识/],
    [({steps}:Wiki.Payload)=>steps[3].needs=['编号','详情'],/观察值/],
    [({steps}:Wiki.Payload)=>steps[3].needs=['编号','提交标题'],/未消费重新读取的结果/]
  ] as const) {
    const data=fixture();
    change(data);
    await assert.rejects(data.run(),error);
  }
});

test('写入与回查必须分别绑定对应行为、交互和事件证据',async()=>{
  for (const [change,error] of [
    [({check}:Wiki.Payload)=>check.read='missing',/绕过提交或重新读取/],
    [({steps}:Wiki.Payload)=>steps[2].behavior_id='host.save',/复用同一个行为/],
    [({row}:Wiki.Payload)=>row('save.request').fields.behavior_id='host.edit',/缺少对应的交互 write/],
    [({row}:Wiki.Payload)=>row('load.request').fields.behavior_id='host.show',/缺少对应的交互 read/],
    [({row}:Wiki.Payload)=>row('load.request').fields.behavior_id='host.note',/引用缺失或类型不符/],
    [({check}:Wiki.Payload)=>check.refs.read=['save'],/read 的证据不属于/],
    [({steps}:Wiki.Payload)=>steps[1].next[0].refs=['unknown'],/未定义证据 unknown/],
    [({check}:Wiki.Payload)=>check.refs.link=[],/业务归纳格式错误.*link/]
  ] as const) {
    const data=fixture();
    change(data);
    await assert.rejects(data.run(),error);
  }
});

test('同一位置换用证据短名和文本锚点不能充当独立展示证据',async()=>{
  const {run,sources,row,check}=fixture();
  sources.alias={...sources.fetch,anchor:'note'};
  row('show')!.refs=['alias'];
  check.refs.observe=['alias'];
  await assert.rejects(run(),/可区分的来源位置/);
});

test('旧快照、越界来源和错误锚点均被拒绝',async()=>{
  const {run,project,input,sources}=fixture();
  input.snapshot_id='old';
  await assert.rejects(run(),/快照不一致/);
  input.snapshot_id=project.snapshot.snapshot_id;
  sources.link.anchor='unrelated';
  await assert.rejects(run(),/证据 link.*锚点/);
  sources.link.path='src/other.py';
  await assert.rejects(run(),/证据 link.*已选源码范围/);
});

test('回读时重验交接证据与原文，行号和 blob 相同也要核对锚点',async()=>{
  const {run,project,sources}=fixture();
  const {knowledge,evidence}=await run();
  const changed=structuredClone(evidence);
  changed.semantic!.flows[0].steps[0].edges[0]=['E.missing'];
  assert.throws(()=>validateBundle(knowledge,changed,project),/步骤交接证据缺失/);
  const {files}=project.sources.app;
  const {path,anchor}=sources.link;
  files.set(path,files.get(path)!.replace(anchor,'open_draft()'));
  assert.throws(()=>validateBundle(knowledge,evidence,project),/锚点/);
});
// Validation failure retries must not inherit a supposedly generated key.
function failedWrite(){
  const f=fixture(),save=f.row('save')!.fields;
  save.effects=[{object_id:'host.note',access:'create',detail:'在保存成功后创建便笺',fields:['title']}];
  save.observations[0].outcome='success';
  save.observations.push({when:'标题为空',where:'编辑器',what:'保留草稿，允许修改',outcome:'invalid'});
  const retry={...edge('edit','标题为空','save'),exception:{observation:1,resolution:'retry'}};
  f.steps[1].next.push(retry);
  return {...f,retry};
}

test('可恢复失败指向本行为的非成功观察，回查成功路径独立保留',async()=>{
  const {run}=failedWrite();
  const {knowledge:k,evidence:e}=await run();
  const branch=k.journeys[0].steps[1].next[1];
  assert.deepEqual(branch.exception,{observation:1,resolution:'retry'});
  assert.equal(k.behaviors.find(x=>x.id==='host.save')!.effects![0].access,'create');
  branch.exception.observation=0;
  assert.throws(()=>validateBundle(k,e),/非成功观察/);
});

test('异常路径需有本步依据和合理去向，不能用未产生的数据，也不能绕到回查成功',async()=>{
  for(const [edit,error] of [
    [(f:Wiki.Payload)=>f.retry.exception.observation=0,/非成功观察/],
    [(f:Wiki.Payload)=>f.retry.exception.observation=5,/非成功观察/],
    [(f:Wiki.Payload)=>f.retry.refs=['form'],/直接依据/],
    [(f:Wiki.Payload)=>f.retry.exception.resolution='stop',/终止分支/],
    [(f:Wiki.Payload)=>f.retry.to_step='load',/成功产物/],
    [(f:Wiki.Payload)=>{f.steps[1].next.shift();f.retry.to_step='load';},/正常回查/],
    [(f:Wiki.Payload)=>{f.steps[1].next[0].exception={observation:1,resolution:'recover'};},/正常回查/],
    [(f:Wiki.Payload)=>{f.steps[1].next[0].refs=['save'];f.retry.to_step='load';f.steps[2].needs=[];
        f.steps[2].provides=[];delete f.flow.check;f.steps[3].needs=[];},/无法回到/],
    [(f:Wiki.Payload)=>{f.steps[2].needs=[];f.steps[3].needs=['详情'];f.retry.to_step='load';f.retry.exception.resolution='recover';},/仍可直接到达/],
    [(f:Wiki.Payload)=>f.row('save').fields.effects[0].object_id='host.notes',/objects/],
    [(f:Wiki.Payload)=>f.row('save').fields.effects[0].access='invent',/枚举|enum|allowed values/],
  ] as const){
    const f=failedWrite();edit(f);
    await assert.rejects(f.run(),error);
  }
});
