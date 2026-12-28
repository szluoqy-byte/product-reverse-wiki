import type * as B from './types.ts';
import {join} from 'node:path';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {build,generator,loadBuild} from '../../../src/build.ts';
import {boundaryReport} from '../../../src/boundary.ts';
import {compileNotes,noteIndex,readNote,type NoteInput} from '../../../src/notes.ts';
import {examineNotes} from '../../../src/note-review.ts';
import {noteGuide,directedReview,noteIssues} from '../../../src/note-author.ts';
import {check,exists,guide,home,json,root,save,sha,sums,text} from './core.ts';
import {activate} from './calibration.ts';
import {call,start,openRun,now} from './runner.ts';
import {registerCarry,loadCarry} from './carry.ts';
import {editNotes} from '../../../scripts/notes-host.ts';
import {checkpoint} from './checkpoints.ts';
import {extract,authorInput} from './extract.ts';
import {numbered,reviewLines,textAdapter} from './adapters.ts';
import {blind} from './blind.ts';

const verbs=['plan','part-1','part-2','part-3'];
const plain=verbs.map(v=>'plain/'+v);
const base=['plain/plan',...verbs.slice(1).map(v=>'draft/'+v)];
const branches={free:plain,draft:base,structure:base,ordinary:[...base,'ordinary/review'],product:[...base,'product/review'],indexed:[...base,'product/review']};
const files=['paired','carry','checkpoints','calibration','core','runner','extract','adapters','blind','assessment',
  'panels','reviewer-repair','format-guard','results','limit','failures'].map(f=>'lib/'+f+'.ts');
const design={
  name:'paired-authoring.v1',
  comparison:['plain','reverse','codewiki','product'],
  effects:[
    ['free','draft','同一通用计划下改用轻量作者协议，另一次写作抽样，含提示与采样差异'],
    ['draft','structure','相同短句编译前后，检验编译损失。内容相同的盲评差值仅作评委波动参考'],
    ['free','structure','轻量协议和程序编译的联合差异'],
    ['structure','ordinary','增加普通复查，含额外调用'],
    ['structure','product','增加定向复查，含额外调用'],
    ['ordinary','product','同一首稿、相同追加预算，仅增加源码和首稿触发的定向线索'],
    ['free','plain','自由首稿增加普通复查'],
    ['plain','product','完整工作流之差，不能归于某个组件'],
    ['indexed','product','同一交付额外阅读未建立完整实体关联的独立陈述']
  ],
  scoring:'沿用源实验封存参照、双评及裁决口径。原文按事实逐行盲评，先遮引文，定位另评。程序不补事实，编译后只计可构建的行，交付清单须逐条绑定原生记录和证据。不按结构或条目数量得分。若无可用能力则标记失败，仅另列候选成绩。',
  precision:'每维最多八个实质单元，按预定种子抽样，逐维给分母。另核对复查实际变动的行与共同证据差异，作敏感性分析，主分不变。',
  interpretation:'固定同产品一次样本。沿用题库仅供回归比较。作者及诊断不可读题库、外部判读或其他方法文档，共享仅限登记步骤。报告固定双票交集与并集、共同题独占命中、对外事实子集及评委波动。结果不能直接推广。'
};
const noteMethod=(key:string,name:string):B.Method=>({key,name,adapter:'text',
  strategy:'从源码和内部计划直接写出带证据的简明业务事实。程序处理层级、稳定标识、引用和提交。'});
export function registerPair(prior:string,run:string,calibration?:string){
  const src=openRun(prior),seal=src.read('gold-seal.json');
  const protocol=json<B.Protocol>(join(root,'protocol-compact.json'));
  check(seal.registration===sha(src.seal)&&seal.gold===sha(src.read('reference.json'))&&seal.source===src.seal.source&&
    seal.count===protocol.references.perAxis*16&&sha(seal.files)===sha(sums(join(src.dir,'calls/reference'))),'Unverified reference');
  for(const k of ['dimensions','budget','target','references','assessment','model','effort'] as const)
    check(sha(protocol[k])===sha(src.p[k]),'Different protocol '+k);
  const controls=src.arms.filter(a=>a.key!=='product');
  check(controls.some(a=>a.key==='plain')&&controls.every(a=>a.adapter==='text'&&!Object.hasOwn(branches,a.key)),
    'Need a plain arm and distinct text controls');
  const roster=[...controls,noteMethod('product','本项目 · 轻量结构化与定向查漏'),
    {...controls.find(a=>a.key==='plain')!,key:'free',name:'通用 Agent 自由首稿'},
    noteMethod('draft','轻量事实首稿'),noteMethod('structure','程序结构化'),noteMethod('ordinary','结构化与普通复查'),noteMethod('indexed','定向复查 · 仅关联记录')];
  const scope=src.read('scope.json');
  const carry=calibration?registerCarry(openRun(calibration),controls):undefined;
  const paired={...design,...(carry&&{carry}),host:sha(text(join(home,'scripts/notes-host.ts'))),comparison:[...controls.map(a=>a.key),'product'],prior,branches,implementation:sums(root,files),
    generator:generator().revision,gold:seal.gold,scope:sha(scope),guide:sha(noteGuide)};
  const dir=mkdtempSync(join(tmpdir(),'bench-config-'));
  try{
    save(join(dir,'roster.json'),roster);
    save(join(dir,'protocol.json'),{...protocol,paired});
    start(run,src.seal.caseId,join(dir,'roster.json'),join(dir,'protocol.json'));
  }finally{rmSync(dir,{recursive:true,force:true})}
  const ctx=openRun(run);
  check(ctx.seal.source===src.seal.source&&sha(ctx.seal.argv)===sha(src.seal.argv)&&
    controls.every(a=>sha(ctx.seal.versions[a.key])===sha(src.seal.versions[a.key])),'Different input, method or runtime');
  save(join(ctx.dir,'reference.json'),src.read('reference.json'));
  save(join(ctx.dir,'scope.json'),scope);
  for(const f of Object.keys(seal.files))save(join(ctx.dir,'calls/reference',f),text(join(src.dir,'calls/reference',f)));
  save(join(ctx.dir,'gold-seal.json'),{at:now(),registration:sha(ctx.seal),prior,priorSeal:sha(seal),
    count:seal.count,gold:seal.gold,source:seal.source,files:seal.files});
  loadCarry(ctx,true);
  console.log('REGISTERED',sha(ctx.seal),'reference',seal.gold,'arms',ctx.arms.map(a=>a.key));
}

export function verifyDesign(ctx:B.Run){
  const p=ctx.p.paired;
  check(p&&sha(p.implementation)===sha(sums(root,files))&&sha(p.branches)===sha(branches)&&
    p.gold===sha(ctx.read('reference.json'))&&p.scope===sha(ctx.read('scope.json')),'Pairing or reference changed');
  loadCarry(ctx);
  check(ctx.read('protocol.json').paired.host===sha(text(join(home,'scripts/notes-host.ts'))),'Patch handling changed');
  check(p.generator===generator().revision,'Native generator changed during trial');
  check(sha(noteIndex(ctx.src.project).files)===sha(ctx.src.manifest.files.map(({key,repo,path,lines})=>({key,repo,path,lines}))),
    'Source order differs from authoring protocol');
  for(const arm of ctx.arms)for(const stage of ['plan','write','review'])
    check(ctx.seal.versions[arm.key][stage]===sha(guide(arm,stage)),'Changed method '+arm.key);
  activate(ctx);
  return p;
}

const noteInput=(ctx:B.Run,rows:B.Row[]):NoteInput=>({format:'notes.v1',snapshot_id:ctx.seal.snapshot_id,lines:rows.map(x=>x.value)});
const targetText=(n:number)=>'\n本次正文目标约 '+n+' 个输出 Token。包括标点、英文、证据和所有结构。确保在限额内完整收束，分配篇幅给全产品重要事实，避免重复和空泛概括。只返本轮正文。';
const edits='逐行修改，不加编号之外的解释。替换第 n 行写 =n 空格 再写该行完整新文本，删除写 -n，新增写 + 空格 再写一行新文本。每行一个指令，编号指原稿且不重复。无需修改只写 OK。';
const readCall=(ctx:B.Run,who:string,job:string)=>text(join(ctx.dir,'calls','author-'+who,job+'.txt'));
function remaining(ctx:B.Run,meters:B.Meter[]){
  return {maxCalls:ctx.p.budget.normalCalls-meters.length,
    totalTokens:ctx.p.budget.totalTokens-meters.reduce((s,m)=>s+m.usage.input_tokens+m.usage.output_tokens,0),
    outputTokens:ctx.p.budget.outputTokens-meters.reduce((s,m)=>s+m.usage.output_tokens,0)};
}
const meterFor=(ctx:B.Run,name:string)=>ctx.read<B.Meter>('calls/author-'+name+'.meter.json');
const asLines=(body:string,task:string)=>reviewLines(body).map(value=>({value,task}));
const armFor=(ctx:B.Run,key:string)=>ctx.arms.find(a=>a.key===key)!;
const fromPlan=(ctx:B.Run)=>'\n已有的通用内部计划。仅用于衔接，所需知识须写进正文。\n'+readCall(ctx,'plain','plan');
async function writeDraft(ctx:B.Run){
  const rows:B.Row[]=[],batchChecks=[];
  const budget=remaining(ctx,[meterFor(ctx,'plain/plan')]);
  for(let i=1;i<=3;i++){
    const target=ctx.p.budget.targets[i];
    const history=rows.length?'\n前序批次正文，用原名衔接，不重复交付。\n'+rows.map(r=>r.value).join('\n'):'';
    const prompt=authorInput(ctx,armFor(ctx,'draft'),'write',fromPlan(ctx)+history+
      '\n交付计划中三批的第 '+i+' 批。'+(i===3?'完成余下范围及跨批影响与交接。':'')+
      '\n'+noteGuide+targetText(target));
    const raw=await call(ctx,'author-draft','part-'+i,prompt,{budget,target});
    rows.push(...asLines(raw,'part'+i));
    const partial=compileNotes(ctx.src.project,noteInput(ctx,rows));
    batchChecks.push({batch:i,input:partial.input_digest,accepted:partial.accepted.length,issues:partial.issues});
  }
  return {rows,batchChecks};
}
type Exam=Awaited<ReturnType<typeof examineNotes>>;
async function review(ctx:B.Run,key:'ordinary'|'product',rows:B.Row[],first:Exam){
  const target=ctx.p.budget.targets[4],budget=remaining(ctx,base.map(name=>meterFor(ctx,name)));
  const extra=key==='product'?'\n'+directedReview(first.leads):'';
  const instruction=fromPlan(ctx)+'\n'+noteGuide+'\n同一份三批首稿，行号后是原始短行。\n'+numbered(rows)+
    '\n'+noteIssues(first.compiled.issues)+extra+'\n'+textAdapter.review()+
    '\n保留已正确内容，优先改影响事实和业务交接的错漏。不要为了补格式写无依据的结果。'+edits+targetText(target);
  const raw=await call(ctx,'author-'+key,'review',authorInput(ctx,armFor(ctx,key),'review',instruction),{budget,target});
  return editNotes(rows.map(r=>r.value),raw).map(value=>({value,task:'part3'}));
}
function freeze(ctx:B.Run,file:string,value:unknown){
  const path=join(ctx.dir,file);
  if(!exists(path)){
    check(!ctx.offline&&!exists(join(ctx.dir,'outputs-seal.json')),'Not allowed to add '+file);
    save(path,value);
  }
  check(typeof value==='string'?value===text(path):sha(json(path))===sha(value),'Changed artifact '+file);
}
async function deliver(ctx:B.Run,key:keyof typeof branches,raw:B.Row[],first?:Exam,exam?:Exam,checks?:unknown){
  const dir='artifacts/'+key+'/',protocol=ctx.read('extraction-protocol.json');
  const store=(name:string,value:unknown)=>freeze(ctx,dir+name,value);
  let rows=raw,info:B.Payload={status:'delivered'};
  const input=noteInput(ctx,raw);
  if(key==='free'){
    const result=await textAdapter.inspect(ctx,'',raw);
    store('first-check.json',result);store('final-check.json',result);
    if(result.errors.length)info.status='citation_warnings';
  }else{
    store('input.json',input);
    if(checks)store('batches.json',checks);
    const facts=exam?.compiled??first!.compiled;
    store('first-check.json',{errors:first!.compiled.issues,content:first!.compiled.input_digest});
    store('final-check.json',{errors:facts.issues,content:facts.input_digest});
    if(key==='draft')rows=raw.map(r=>({...r,value:readNote(r.value)}));
    else if(exam?.bundle&&facts.suite){
      store('suite.json',facts.suite);store('receipts.json',facts.accepted);
      if(key==='structure')store('leads.json',exam.leads);
      const output=join(home,'out','comparison',ctx.run,key);
      const result=await build(ctx.config,output,{candidates:facts.suite,previewOnly:true});
      const {knowledge:k,evidence:e}=loadBuild(output,result.build_id,{project:ctx.src.project,checkPages:true});
      const records=new Map<string,B.Payload>([...k.capabilities,...k.contexts,...k.objects,...k.behaviors,
        ...k.rules,...k.interactions,...k.relations,...k.journeys].map(x=>[x.id,x]));
      const refs=new Map(e.evidence.map(x=>[x.id,x]));
      const visible=key==='indexed'?facts.accepted.filter(r=>r.ids.length):facts.accepted;
      for(const receipt of facts.accepted){
        const bound=receipt.ids.map(id=>records.get(id));
        check(bound.every(Boolean)&&receipt.text===readNote(raw[receipt.n-1].value),'Unbound statement');
        const body=receipt.text.slice(0,-1-receipt.refs.join(' ').length);
        const statement=e.product?.statements?.find(x=>x.body===body&&x.type===receipt.type&&sha(x.record_ids)===sha(receipt.ids)&&
          receipt.refs.every(loc=>{
            const {repo,path,start,end,blob}=ctx.src.range(loc);
            return x.evidence_ids.some(id=>{
              const item=refs.get(id)!;
              return item.repo===repo&&item.path===path&&item.blob===blob&&item.lines[0]===start&&item.lines[1]===end;
            });
          }));
        check(statement,'No published statement for '+receipt.n);
        const spans=statement.evidence_ids.map(id=>refs.get(id)!);
        for(const loc of receipt.refs){
          const {repo,path,start,end,blob}=ctx.src.range(loc);
          check(spans.some(x=>x.repo===repo&&x.path===path&&x.blob===blob&&x.lines[0]===start&&x.lines[1]===end),'Unbound source '+loc);
        }
      }
      const audit=boundaryReport(k,e);
      store('boundary.json',audit);
      info={status:facts.issues.length?'partial_build':'delivered',build:result.build_id,counts:result.counts,
        quarantined:facts.issues.length,acceptedLines:visible.length,submitted:raw.length,
        independent:facts.accepted.filter(x=>!x.ids.length).length,indexOnly:key==='indexed'};
      rows=visible.map(x=>({...raw[x.n-1],value:x.text}));
    }else{
      info.status='invalid_native_build';
      rows=raw.map(r=>({...r,value:readNote(r.value)}));
    }
  }
  store('rows.json',rows);store('document.md',rows.map(x=>x.value).join('\n')+'\n');
  const path=join(ctx.dir,dir),lock=join(path,'lock.json'),at=exists(lock)?json(lock).at:now();
  const used=checkpoint(ctx,key,protocol.at,at);
  const files=sums(path);
  delete files['lock.json'];
  store('lock.json',{arm:key,at,lock:sha(protocol),...used,repaired:false,...info,files});
  console.log('CHECKPOINT',key,info.status,rows.length,info.quarantined??'-',used.totals.gross,used.totals.output);
}
async function own(ctx:B.Run){
  const original=[1,2,3].flatMap(i=>asLines(readCall(ctx,'plain','part-'+i),'part'+i));
  await deliver(ctx,'free',original);
  const {rows,batchChecks}=await writeDraft(ctx);
  const first=await examineNotes(ctx.src.project,noteInput(ctx,rows));
  await deliver(ctx,'draft',rows,first,undefined,batchChecks);
  await deliver(ctx,'structure',rows,first,first);
  await settle((['ordinary','product'] as const).map(async key=>{
    const final=await review(ctx,key,rows,first);
    const result=await examineNotes(ctx.src.project,noteInput(ctx,final));
    await deliver(ctx,key,final,first,result);
    if(key==='product')await deliver(ctx,'indexed',final,first,result);
  }));
}
async function settle(jobs:Promise<unknown>[]){
  const completed=await Promise.allSettled(jobs);
  const failed=completed.filter(x=>x.status==='rejected');
  check(!failed.length,failed.map(x=>x.reason.stack??String(x.reason)).join('\n'));
}
export async function extractPair(ctx:B.Run){
  const p=verifyDesign(ctx);
  const controls=ctx.arms.filter(a=>!Object.hasOwn(p.branches,a.key));
  // Start the ordinary control first. All subsequent branches share only the
  // registered generic plan. Never provide a control's document to other authors.
  await settle(controls.map(async arm=>{
    await extract(ctx,arm.key);
    if(arm.key==='plain')await own(ctx);
  }));
  await extract(ctx,'plain'); // Seal once all branches have delivered.
  return blind(ctx);
}
