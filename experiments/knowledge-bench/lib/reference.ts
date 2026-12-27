import type * as B from './types.ts';
import {join} from 'node:path';
import {sha,save,check,exists,parseReply,sums,root} from './core.ts';
import {now,call} from './runner.ts';
const group=(p:B.Protocol,b:number)=>p.dimensions.map(([dimension,broad,deep],i)=>[i+1,dimension,broad,deep]).slice(b*4,b*4+4);
export const code=(dim:number|string,axis:string,i:number)=>'Q'+dim+axis+String(i).padStart(2,'0');
const template=(p:B.Protocol,b:number)=>group(p,b).map(([d,label,broad,deep])=>
  d+' '+label+'  广度 '+broad+'。深度 '+deep+'。').join('\n');
const frame=(ctx:B.Run,b:number)=>'你是独立参照编制者。不接触任何提取结果、提取方法或评分。目标是凭同一版生产源码确认产品已有的可核查事实，用于评估匿名文本。仅按静态证据，不假定真实环境。不要写测试点、造数、验收、白盒、安全测试或性能要求。'+'\n'+template(ctx.p,b)+
  '\n每维各有广度 B 与深度 D，各 '+ctx.p.references.perAxis+' 条。题号格式 Q+维度序号+B或D+两位序号，从01开始。'+
  '每条用一句可判定真伪的中文陈述表示一个事实，兼顾业务面、常用与易遗漏情形。广度要能辨识目标或独立事实。深度只选真正能区分粗略和深入理解的条件、范围、回退、例外、对象交接或时序。每条只围绕一个主题，通常不超过两个关键限定。'+
  '只记录原文足以证实的关系。不要把受理写成送达。旅程必须有两个或以上连续步骤、传递或条件及自然结果，关系需有不同功能或实体间真实影响。避免同义重复和过度集中。'+
  '证据 F数字:首行-尾行 使用下方文件号及1起算闭区间，必要时多处。原文素材区\n'+ctx.src.packet;
function validateOne(src:B.Source,label:string,refs:string[]){
  check(typeof label==='string'&&label.length>=6,'Empty fact');
  check(Array.isArray(refs)&&refs.length>0,'No proof');
  for(const r of refs)src.range(r);
}
export function expected(p:B.Protocol,b:number){
  return group(p,b).flatMap(([d])=>['B','D'].flatMap(axis=>Array.from({length:p.references.perAxis},(_,i)=>code(d,axis,i+1))));
}
export function validateGold(ctx:B.Run,data:unknown[],b:number){
  const ids=new Set(expected(ctx.p,b)),labels=new Set();
  for(const a of data){
    check(Array.isArray(a)&&a.length===3&&ids.delete(a[0])&&!labels.has(a[1]),'Duplicate or invalid reference '+(Array.isArray(a)?a[0]:''));labels.add(a[1]);
    validateOne(ctx.src,a[1],a[2]);
  }
  check(!ids.size,'Missing reference '+[...ids].join(' '));
}
export async function prepareGold(ctx:B.Run,b:number){
  const prefix=frame(ctx,b);
  const planned=expected(ctx.p,b);
  const response=await call(ctx,'reference','draft-'+b,prefix+
    '\n材料结束。现在独立编制。只输出合法 JSON 二维数组，每行 [题号,简明完整事实,["F1:1-6",...]]。不要 Markdown。全部题号按此顺序 '+planned.join(','));
  const items:B.Reference[]=parseReply(response);
  const faults=[];
  try{validateGold(ctx,items,b)}catch(e){faults.push((e instanceof Error?e.message:String(e)))}
  for(const [k,label,refs] of items)try{validateOne(ctx.src,label,refs)}catch(e){faults.push(k+' '+(e instanceof Error?e.message:String(e)))}
  const reply=await call(ctx,'reference','review-'+b,prefix+
    '\n材料结束。请作为与起草者隔离的复核员逐条对照下方待定清单与原文。独立检查每条是否单一可判、维度合适、大小适当，覆盖多域，事实及全部限定成立、证据完整、定位正确、不与其他题实质重复，不要把实现细节当作必须出现的代码名。更正不合格项，不能为了降难度删除真实限定。只输出 JSON 对象 {"count":总题数,"replace":[[题号,修改后事实,["F1:1-6",...],理由],...],"summary":"复核范围与局限"}。只列需要替换或补齐的项，其余保持原样。'+
    '\n期望题号 '+planned.join(',')+'\n结构提示 '+JSON.stringify(faults)+'\n待独立复核 '+JSON.stringify(items));
  const result=parseReply(reply);
  check(result.count===planned.length&&Array.isArray(result.replace)&&result.summary,'Review incomplete');
  const byId=new Map(items.map(x=>[x[0],x]));
  for(const [key,label,proof,why] of result.replace){
    check(why&&planned.includes(key),'Invalid revision '+key);
    byId.set(key,[key,label,proof]);
  }
  const rows=planned.map(k=>byId.get(k)!);
  validateGold(ctx,rows,b);
  return rows;
}
export async function freezeGold(ctx:B.Run){
  const path=join(ctx.dir,'gold-seal.json');
  if(exists(path))throw Error('Already sealed');
  const groups=await Promise.all([0,1].map(b=>prepareGold(ctx,b)));
  const rows=groups.flat();
  check(new Set(rows.map(x=>x[1])).size===rows.length,'Duplicate reference');
  save(join(ctx.dir,'reference.json'),rows);
  const meta={at:now(),registration:sha(ctx.seal),files:sums(join(ctx.dir,'calls/reference')),count:rows.length,
    gold:sha(rows),source:ctx.seal.source,compiler:sha(sums(root,['lib/reference.ts','lib/runner.ts','lib/core.ts']))};
  save(path,meta);console.log('sealed',meta.count,meta.gold);
}
