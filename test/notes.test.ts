import {test} from 'node:test';
import {mkdirSync,mkdtempSync,rmSync,writeFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import type {Project} from '../shared/knowledge.ts';
import {editNotes} from '../scripts/notes-host.ts';
import {analyze} from '../src/build.ts';
import {compileNotes,noteIndex,readNote} from '../src/notes.ts';
import {directedReview} from '../src/note-author.ts';
import {examineNotes,reviewNotes} from '../src/note-review.ts';
import {query,renderWiki} from '../src/views.ts';
import {validateBundle} from '../src/validate.ts';
import {readWiki} from '../service/wiki-reader.ts';
import {tools} from '../service/wiki-tools.ts';
import type {Workspace} from '../service/workspace.ts';
import {boundaryReport} from '../src/boundary.ts';

function fixture():Project{
  const source=(name:string,path:string,code:string,hash:string)=>({
    meta:{commit:hash.repeat(40),repository:name,adapter:'source' as const,include:['src'],github:false},
    blobs:new Map([[path,hash.repeat(40)]]),files:new Map([[path,code]]),
    coverage:{tracked:1,selected:1,unmatched:[]}
  });
  const sources={
    ui:source('web','src/view.js','form.submit(title)\nload(reply.number)\ndisplay(item.title)\nif (invalid) error("required")\n','b'),
    api:source('data','src/entry.java','require(title);\nint number = save(title);\nreturn get(number);\n// unique, conflict, disabled\n','c')
  };
  return {sources,snapshot:{product:'清单',profile:'general',snapshot_id:'synthetic',
    kind:'git',release_verified:false,configuration:'unknown',runtime_observed:false,
    repos:{ui:sources.ui.meta,api:sources.api.meta}}};
}
const notes=(lines:string[])=>({format:'notes.v1' as const,snapshot_id:'synthetic',lines});
const data=[
  'J|新建并打开|录入标题|保存|成功取得并沿用编号{编号}|查看|详情显示标题|F1:1-3 F2:1-3',
  'F|保存|invalid|表单|输入不合法|提示 required|F1:4',
  'D|查看|response|编号|保存响应中的编号|F1:2',
  'R|保存|标题|接收端|提交|标题必填|F2:1',
  'E|保存|create|条目|保存标题并分配编号|F2:2',
  'E|查看|read|条目|读取同一编号的条目|F2:3',
  'L|保存|查看|保存后用返回的编号打开对应条目|F1:2 F2:2-3',
  'I|查看|页面|数据服务|load|sync|编号映射 number|展示返回条目的标题|F1:2-3 F2:3',
  'A|记录/条目|查看|用户|条目|详情|已获编号|传入编号|显示标题|F1:2-3 F2:3',
  'A|记录/条目|保存|用户|条目|表单|已填写标题|提交标题|返回编号|F1:1 F2:1-2',
  'O|条目|编号|-|标题|F2:2-3'
];
test('跨仓跨批编译并进入正式校验、交接证明和诊断，名称不依赖语言与顺序',async()=>{
  const project=fixture(),p=compileNotes(project,notes(data));
  assert.deepEqual(noteIndex(project).files.map(x=>x.lines),[4,4]);
  assert.deepEqual(p.issues,[]);
  assert.deepEqual(p.accepted.map(x=>x.text),data.map(readNote));
  const {knowledge:k,evidence:e}=await analyze(project,'B-notes',p.suite!);
  assert.deepEqual([k.capabilities,k.contexts,k.objects,k.rules,k.behaviors,k.relations,k.interactions,k.journeys].map(x=>x.length),[2,2,1,1,2,1,1,1]);
  assert.equal(k.behaviors.find(b=>b.action==='保存')?.rule_ids[0],k.rules[0].id);
  assert.deepEqual(k.journeys[0].steps[0].carry,['编号']);
  assert.deepEqual(e.semantic?.flows[0].steps[1].needs,['编号']);
  assert.ok(e.product?.report.inspection.items.length);
  assert.ok(boundaryReport(k,e));
  const reverse=compileNotes(project,notes(data.toReversed()));
  assert.deepEqual(p.accepted.map(x=>x.ids),reverse.accepted.toReversed().map(x=>x.ids));
});
test('对错证据、错类型引用和坏子项逐行隔离，不裁剪或挪用依据，不丢健康记录',async()=>{
  const project=fixture(),p=compileNotes(project,notes([...data,
    'D|查看|bad|标识|响应|F1:3','F|查看|success|详情|加载后|已显示|F1:3-5',
    'L|保存|条目|缺失|F2:1','R|保存|字段|输入|提交|建议在SIT阶段覆盖异常|F1:1',
    'F|保存|failed|详情|提交|失败|F2:2','K|记录/条目|校验|入口|F3:2',
    'I|查看|页面|后台|拉取|sync|编号|详情|F1:1-3 与 F2:2','R|保存|标题|页面|输入|规则|F1:1 F2:4-8'
  ]));
  assert.deepEqual(p.issues.map(x=>x.n),[12,13,14,15,16,17,18,19]);
  assert.match(p.issues[3].reason,/边界/);
  assert.equal(p.accepted.length,data.length);
  assert.deepEqual(p.suite,compileNotes(project,notes(data)).suite);
  await analyze(project,'B-ok',p.suite!);
});
test('同名冲突会隔离歧义链，错快照拒收，无能力不发空壳',async()=>{
  const project=fixture();
  assert.throws(()=>compileNotes(project,{...notes(data),snapshot_id:'other'}),/快照/);
  const p=compileNotes(project,notes([...data,'O|条目|外部编号|-|-|F2:1']));
  assert.equal(p.suite,null);
  assert.equal(p.issues.length,data.length+1);
  const q=compileNotes(project,notes(['K|记录/条目|详情|清单|F1:2',data.at(-1)!,
    'B|详情|打开详情|用户|条目|详情|已有编号|提交编号|展示详情|F1:2-3']));
  assert.deepEqual(q.issues,[]);
  const b=await analyze(project,'B-ready',q.suite!);
  assert.equal(b.knowledge.capabilities[0].depth,'detailed');
  assert.equal(b.knowledge.behaviors[0].capability_id,b.knowledge.capabilities[0].id);
});

test('查漏仅使用同一批的构建，保留信号并与事实隔离',async()=>{
  const project=fixture(),input=notes(data),before=compileNotes(project,input);
  const {compiled,leads,bundle}=await examineNotes(project,input);
  assert.deepEqual(compiled,before);
  assert.match(directedReview(leads),/F2:4/);
  assert.ok(leads?.questions.length);
  const other=compileNotes(project,notes(data.slice(1)));
  assert.throws(()=>reviewNotes(project,other,bundle!),/同一批次/);
  assert.deepEqual((await examineNotes(project,notes(data.slice(0,4)))).leads,null);
});
test('同一物理区间的等价写法不会引入重复的子项',async()=>{
  const p=fixture();
  const result=await examineNotes(p,notes([...data,data[1]+'-4']));
  assert.equal(result.compiled.issues.length,1);
  assert.equal(result.bundle?.knowledge.behaviors.flatMap(b=>b.observations).length,1);
});

test('CLI 支持多仓清单、含隔离项的预览、再次构建和原始快照校验',t=>{
  const root=mkdtempSync(join(tmpdir(),'flat-source-'));
  t.after(()=>rmSync(root,{force:true,recursive:true}));
  const config=join(root,'project.json'),out=join(root,'out'),input=join(root,'lines.json');
  const cli=(...args:string[])=>JSON.parse(execFileSync(process.execPath,['--experimental-strip-types','cli.ts',...args],
    {encoding:'utf8',stdio:'pipe'}));
  const repos=Object.fromEntries(Object.entries(fixture().sources).map(([k,s])=>{
    const path=join(root,k);
    mkdirSync(join(path,'src'),{recursive:true});
    const git=(...args:string[])=>execFileSync('git',['-C',path,'-c','core.hooksPath=/dev/null',
      '-c','commit.gpgsign=false','-c','user.name=Fixture','-c','user.email=fixture@example.invalid',...args],{encoding:'utf8'}).trim();
    for(const [filename,value] of s.files)writeFileSync(join(path,filename),value);
    git('init','-q');git('add','src');git('commit','-qm','example');
    return [k,{path:k,repository:k,commit:git('rev-parse','HEAD'),include:['src']}];
  }));
  writeFileSync(config,JSON.stringify({product:'合成双仓',repos}));
  const index=cli('notes',config);
  const order=index.files[0].repo==='ui'?(line:string)=>line:(line:string)=>line.replace(/F[12]:/g,t=>t==='F1:'?'F2:':'F1:');
  writeFileSync(input,JSON.stringify({...notes([...data.map(order),'K|记录/操作|坏行|入口|F4:3']),snapshot_id:index.snapshot_id}));
  const check=cli('notes',config,input);
  assert.ok(check.buildable&&check.review&&check.issues.length===1);
  const preview=cli('build',config,out,'--notes',input);
  assert.equal(preview.quarantined,1);
  assert.ok(preview.preview&&!existsSync(join(out,'current.json')));
  assert.equal(preview.counts.journeys,1);
  assert.equal(cli('build',config,out,'--notes',input).reused,true);
  assert.ok(cli('verify',out,'--build',preview.build_id,'--project',config).source_checked);
  assert.throws(()=>cli('build',config,out,'--notes',input,'--suite',root),/同时使用/);
  const mixed=join(root,'mixed.json');
  writeFileSync(mixed,JSON.stringify({...notes([...data,
    'A|同步|分发|系统|外部副本|提交配额|等待入队|F2:1',
    'F|分发|pending|页面|尚未收到|显示等待入队|F1:4'
  ].map(order)),snapshot_id:index.snapshot_id}));
  const alt=cli('build',config,out,'--notes',mixed);
  const ref={library_id:'sample',build_id:alt.build_id},version={id:alt.build_id,label:'fixture',snapshot:index.snapshot_id};
  const db={state:{libraries:[{id:ref.library_id,product:'合成双仓',current:alt.build_id,versions:[version]}]},dir:()=>out} as unknown as Workspace;
  const search=(params:object)=>tools.wiki_search.outputSchema.parse(
    readWiki(db,'wiki_search',{...ref,terms:['等待入队'],limit:1,...params},new Map(),''));
  const first=search({}),second=search({start:2});
  assert.equal(first.status,'statements_only');
  assert.equal(first.total,0);
  assert.equal(first.independent_statements!.total,2);
  assert.equal(first.independent_statements!.next_start,2);
  const hit=first.independent_statements!.results[0];
  assert.equal(hit.indexed,false);
  assert.equal(hit.sources[0].commit,repos.api.commit);
  assert.notEqual(second.independent_statements!.results[0].id,hit.id);
  assert.equal(search({start:3}).status,'page_out_of_range');
  assert.equal(search({kind:'detail'}).independent_statements!.total,2);
  for(const filter of [{actor:'系统'},{kind:'feature'},{kind:'object'},{kind:'journey'}]){
    assert.equal(search(filter).independent_statements,undefined);
  }
  assert.ok(!existsSync(join(out,'current.json')));
  const host=join(root,'host.ts'),workspace=join(root,'run');
  writeFileSync(host,`export default async function run(job,tools){
    if(!tools.packet('F1').lines.length||!job.index.snapshot_id)throw Error('missing tools');
    if(job.phase==='plan')return '分批归纳，按对象汇总';
    if(job.phase==='write'){
      const chunk=`+JSON.stringify(data.map(order))+`;
      if(job.batch===1)return chunk.slice(0,7).join('\\n');
      return chunk.slice(7).join('\\n')+'\\nK|记录/操作|超界|示例|F3:7';
    }
    if(!job.prompt.includes('F3:7')||job.lines.length!==12)throw Error('missing review data');
    return '-12';
  }`);
  const workflow=cli('run-notes',config,workspace,out,'--agent',host,'--batches','2');
  assert.deepEqual(workflow.history.map((x:{quarantined:number})=>x.quarantined),[1,0]);
  assert.equal(workflow.final.preview.build_id,preview.build_id);
  assert.ok(!existsSync(join(out,'current.json')));
  assert.ok(existsSync(join(workspace,'final.json')));
  assert.throws(()=>cli('run-notes',config,workspace,out,'--agent',host),/EEXIST/);
});

test('复查按原稿行号原子应用，错补丁不覆盖原文',()=>{
  const source=['a','b','c'];
  for(const raw of ['','-4','-2\n=2 d','OK\n-3','+','2 删除'])
    assert.throws(()=>editNotes(source,raw));
  assert.deepEqual(editNotes(source,'+ d\n-2\n=3 z'),['a','z','d']);
  assert.deepEqual(editNotes(source,'OK'),['a','b','c']);
  assert.deepEqual(source,['a','b','c']);
});

test('单层分类、共同入口与多对象不抹掉已有层级、范围和逐条依据',async()=>{
  const p=fixture();
  const input=notes(['K|归档|保存|快捷操作|F1:2',
    'A|归档|保存|经办人|条目、报表|表单|已填标题|提交并生成编号|F1:1 F2:2',data.at(-1)!,
    'E|保存|create|条目|标题|保存|F2:2']);
  const {compiled,bundle}=await examineNotes(p,input);
  assert.deepEqual(compiled.issues,[]);
  const k=bundle!.knowledge;
  assert.deepEqual(k.capabilities.map(c=>[c.name,c.feature_path,c.entries,c.depth]),[['保存',['保存'],['快捷操作','表单'],'detailed']]);
  assert.match(k.behaviors[0].input,/条目、报表/);
  assert.equal(k.behaviors[0].effects?.length,1);
  assert.ok(k.behaviors[0].gaps.length);
  assert.equal(bundle!.evidence.product!.statements![0].evidence_ids.length,1);
  assert.equal(compileNotes(p,notes([...input.lines,'K|统计/汇总|保存|另一个入口|F2:1'])).suite,null);
});
test('独立陈述出现在事实页和查询中，不生成未知对象、交接、状态或因果',async()=>{
  const p=fixture(),input=notes([...data,'A|扩展/同步|归档|系统|外部副本|收到编号后归档|受理不表示完成|F2:4',
    'F|归档|pending|页面|尚未完成|显示正在处理|F1:4',
    'J|再次归档|开始|归档|已提交|保存|完成|F1:1',
    'F|归档|invalid|表单|标题为空|建议在SIT阶段覆盖空值|F1:2',
    'J|重复提交|开始|保存|收到结果|保存|完成|F1:1']);
  const {compiled,bundle}=await examineNotes(p,input);
  const {knowledge:k,evidence:e}=bundle!;
  assert.equal(compiled.issues.length,3);
  assert.equal(compiled.accepted.filter(x=>x.mode==='statement').length,2);
  assert.equal(k.objects.length,1);assert.equal(k.behaviors.length,2);
  const result=query(k,e,'facts','归档');
  assert.ok(result.total===2&&result.results.every(x=>!x.indexed&&x.sources.length));
  assert.equal(k.journeys.length,1);
  assert.match(renderWiki(k,e).get('facts.md'),/受理不表示完成/);
  const bad=structuredClone(e);
  bad.product!.statements!.at(-1)!.body='改写的内容';
  assert.throws(()=>validateBundle(k,bad,p),/事实标识/);
  const source=structuredClone(compiled.suite!);
  source.statements.at(-1).sources[0].anchor='not in the file';
  await assert.rejects(analyze(p,'B-no',source),/锚点/);
});
test('证据替换须由宿主明确给出整条新定位，不改变正文，不默改越界',()=>{
  const fixed=editNotes(['K|清单|查看|入口|F1:9'],'@1 F1:1 F2:2-3');
  assert.equal(fixed[0],'K|清单|查看|入口|F1:1 F2:2-3');
  assert.throws(()=>editNotes(fixed,'@1 F1:1\n-1'));
  assert.throws(()=>editNotes(fixed,'@1 F1:1 新知识'));
  assert.equal(compileNotes(fixture(),notes(editNotes(fixed,'@1 F1:1-9'))).suite,null);
});

test('事实页多处定位使用逐行证据，避免把事实卡片当成能力查标题',async()=>{
  const p=fixture();
  const input=notes([...data,'A|异步/通知|发送通知|系统|消息|读取提交结果|受理后由接收端决定|F1:1 F1:2 F2:1 F2:3']);
  const {bundle}=await examineNotes(p,input);
  const pages=renderWiki(bundle!.knowledge,bundle!.evidence);
  const row=pages.get('facts.md').split('\n').find((line:string)=>line.includes('发送通知'));
  assert.match(row,/独立陈述/);
  assert.equal(row.match(/evidence\.md#ev-/g).length,4);
  assert.match(pages.get('index.md'),/\[逐条事实\]\(facts.md\)/);
});
