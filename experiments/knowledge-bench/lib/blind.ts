import type * as B from './types.ts';
// A document is aligned by explicit assertions, never by matching a field name
// or requiring a project-specific ID. Source spans are withheld until the separate
// support pass. Source links and verbatim original units remain available for audit.
import {join} from 'node:path';
import {sha,check,json,refs,sums,locRE,text} from './core.ts';
import {carried,loadCarry} from './carry.ts';
import {checkpoint} from './checkpoints.ts';
import {allowed,usageIn} from './runner.ts';
import {verifyShared} from './calibration.ts';
import {admissible} from './format-guard.ts';
import {onBudget} from './limit.ts';
import {decodeRow} from './adapters.ts';
export function ordered<T>(seed:unknown,arr:T[],key:(x:T)=>unknown=x=>x){
  return arr.map((x,i)=>({x,i,k:sha([seed,key(x)])})).sort((a,b)=>a.k.localeCompare(b.k)||a.i-b.i).map(x=>x.x);
}
export function batches<T>(arr:T[],n:number){
  const out=[];
  for(let i=0;i<arr.length;i+=n)out.push(arr.slice(i,i+n));
  return out;
}
const names:Record<string,string>={
  actor:'主体',name:'名称',aliases:'别名',entries:'入口',goals:'目标',goal:'目标',scope:'范围',result:'结果',feature_path:'特性',domain:'领域',prerequisites:'前提',conditions:'条件',configuration:'配置',data_dependencies:'数据来源',data:'数据',source:'来源',identity:'标识',states:'状态',attributes:'属性',associations:'关联',subject:'对象',layer:'位置',when:'当',effect:'作用',field:'字段',entry:'入口',before:'之前',input:'输入',action:'动作',observations:'反馈',where:'在',what:'内容',outcome:'结果类型',after:'之后',effects:'读写',changes:'变化',transition:'迁移',from_state:'原状态',to_state:'后状态',access:'方式',detail:'细节',description:'说明',fields:'字段',stage:'阶段',then:'发生',otherwise:'否则',kind:'类型',timing:'时点',except:'例外',write:'写',read:'读',impact:'影响',reason:'原因',operation:'操作',sender:'发起',receiver:'接收',mode:'模式',correlation:'相关标识',mapping:'映射',gaps:'未知',start:'起点',end:'终点',steps:'步骤',next:'后继',to_step:'至',step_id:'步骤号',exception:'异常',resolution:'处置',observation:'反馈序号',needs:'沿用',provides:'传出',readback:'回查',method:'方式',link:'依据',displayed:'显示',limitation:'限制',from_id:'从',to_id:'到',target_id:'目标',object_id:'对象',behavior_id:'操作',behavior_ids:'操作',capability_id:'功能',rule_ids:'关联规则',context_id:'适用条件'
};
function flatten(value:unknown,ids:Map<string,string>):string{
  if(typeof value==='string')return ids.get(value)??value;
  if(Array.isArray(value))return value.map(x=>flatten(x,ids)).filter(Boolean).join('、');
  if(value==null||typeof value!=='object')return JSON.stringify(value);
  const cols=[];
  for(const [k,v] of Object.entries(value)){
    if(['refs','depth','dimension'].includes(k))continue;
    const txt=flatten(v,ids);
    if(!txt)continue;
    const group=Array.isArray(v)&&v.some(x=>typeof x==='object')||!Array.isArray(v)&&typeof v==='object';
    cols.push((names[k]??k)+' '+(group?'〔'+txt+'〕':txt));
  }
  return cols.join('，');
}
// Keep all numbered source identifiers in the sidecar, including an invalid
// range. The grader sees no file names from citation syntax in the first pass.
function redact(s:string){
  return s.replace(locRE,' ').replace(/\[[\s,，;；、|·:]*\]|\([\s,，;；、|·:]*\)|（[\s,，;；、|·:]*）|【[\s,，;；、|·:]*】/gu,' ')
    .replace(/\b(?:codebase-reverse|reverse-new|ekuttan\/codewiki|product-wiki|codewiki|CodeAgent|semantic\.v2)\b/gi,'文档')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g,'$1 ($2)').replace(/^\s*#{1,6}\s+/, '').replace(/\*\*(.+?)\*\*/g,'$1').replace(/`/g,'').replace(/\s*\|+\s*/g,' · ').replace(/\s+/g,' ').trim();
}
export function projectRows(arm:Pick<B.Method,'adapter'>,rows:{value:string}[]){
  const structured=arm.adapter==='semantic';
  const ids=new Map();
  if(structured)for(const [i,row] of rows.entries()){
    try{ids.set(decodeRow(row.value).id,'@'+(i+1))}catch{}
  }
  const out=[];
  for(const [ix,row] of rows.entries()){
    const n=ix+1,raw=row.value;
    let label=raw;
    if(structured){
      try{
        const {id,dimension,fields,gaps,...flow}=decodeRow(raw);
        label=flatten({...fields??flow,gaps},ids);
      }catch{ // Preserve an unparseable line as text. Do not discard it.
        label=raw.replace(/host\.[\w.-]+/g,x=>ids.get(x)??x);
      }
    }
    const body=redact(label);
    if(body&&!/^[-—:=+·\s]+$/.test(body))out.push({n,body,refs:refs(raw)});
  }
  return out;
}
export function inspectRun(ctx:B.Run){
  const gold=ctx.read('gold-seal.json'),protocol=ctx.read('extraction-protocol.json'),lock=ctx.read('outputs-seal.json');
  check(gold.registration===sha(ctx.seal)&&gold.gold===sha(ctx.read('reference.json'))&&
    gold.source===ctx.seal.source&&gold.count===ctx.p.references.perAxis*16,'Gold integrity');
  check(sha(sums(join(ctx.dir,'calls/reference')))===sha(gold.files),'Reference calls changed');
  check(sha(gold)===protocol.referenceSeal&&lock.lock===sha(protocol)&&protocol.registration===sha(ctx.seal),'Extraction logs disconnected');
  check(gold.at>=ctx.seal.at&&protocol.at>=gold.at&&lock.at>=protocol.at,'Invalid seal sequence');
  loadCarry(ctx);
  const shared=verifyShared(ctx);
  check(!shared||sha(shared)===gold.shared,'Unlinked shared reference');
  const enrolled=ctx.arms.map(arm=>{
    const dir=join(ctx.dir,'artifacts',arm.key),calls=join(ctx.dir,'calls','author-'+arm.key);
    const m=json(join(dir,'lock.json'));
    check(sha(m)===lock.hashes[arm.key]&&m.lock===lock.lock&&m.arm===arm.key,'Arm lock does not match '+arm.key);
    check(sha(sums(dir,Object.keys(m.files)))===sha(m.files),'Changed output '+arm.key);
    if(ctx.p.paired&&Object.hasOwn(ctx.p.paired.branches,arm.key)){
      const used=checkpoint(ctx,arm.key,protocol.at,m.at);
      check(sha(used.requests)===sha(m.requests)&&sha(used.totals)===sha(m.totals),'Checkpoint receipt changed');
    }else{
      check(sha(sums(calls))===sha(m.requests),'Changed output '+arm.key);
      const meters=Object.keys(m.requests).filter(f=>f.endsWith('.meter.json')).map(f=>json(join(calls,f)));
      check(meters.every(x=>(x.at>=protocol.at||carried(ctx,x)||shared&&x.job==='plan'&&x.done<=shared.at)&&x.done<=m.at&&x.model===ctx.p.model&&x.effort===ctx.p.effort&&
        x.cli===ctx.seal.cli&&!x.tools.length&&sha(text(join(calls,x.job+'.txt')))===x.response),'Timing, response or model mismatch');
      const totals=usageIn(calls);
      check(sha(totals)===sha(m.totals),'Meter mismatch');
      if(m.status==='budget_guard'||m.status==='over_limit'){
        const {state,rows}=onBudget(ctx,arm);
        check(sha(rows)===sha(json(join(dir,'rows.json')))&&Object.entries(state).every(([k,value])=>sha(value)===sha(m[k])),'Invalid stop');
      }else check(allowed(totals,ctx.p.budget)&&totals.calls>=ctx.p.budget.normalCalls,'Budget mismatch');
    }
    check(m.at<=lock.at,'Post-freeze revision');
    const saved=json<B.Row[]>(join(dir,'rows.json'));
    const {rows,transport}=admissible(ctx,arm,m,saved);
    return {arm,meta:m,rows,transport,saved,cards:projectRows(arm,rows)};
  });
  return enrolled;
}
export function blind(ctx:B.Run){
  const enrolled=inspectRun(ctx);
  const seed=ctx.p.assessment.seed;
  return ordered(seed+'-arm',enrolled,a=>a.meta.files['rows.json']).map((x,i)=>({...x,code:'u'+(i+1)}));
}
export const renderCards=(cards:Pick<B.Card,'n'|'body'>[])=>cards.map(c=>'@'+c.n+' '+c.body).join('\n');
export function sampleCards<T extends Pick<B.Card,'n'|'body'>>(cards:T[],labels:number[],p:B.Protocol){
  const sample=[],population=[],seen=new Set();
  check(labels.length===cards.length&&labels.every(d=>Number.isInteger(d)&&d>=0&&d<=8),'Invalid pool assignment');
  const pool=cards.flatMap((c,i)=>{
    const key=c.body.normalize('NFKC').replace(/\s+/g,'');
    if(!labels[i]||seen.has(key))return [];
    seen.add(key);
    return [{...c,dim:labels[i]}];
  });
  for(let dim=1;dim<=8;dim++){
    const found=pool.filter(v=>v.dim===dim);
    population.push(found.length);
    sample.push(...ordered(p.assessment.seed,found,x=>[dim,x.body,x.n]).slice(0,p.assessment.accuracyPerDimension));
  }
  return {population,sample};
}
