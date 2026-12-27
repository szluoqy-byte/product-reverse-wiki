import type * as B from './types.ts';
// Arm-specific transport. It does not see an assessment or invent factual fields.
import {home,check,refs,parseReply,lines,json} from './core.ts';
import {join} from 'node:path';
import {analyze} from '../../../src/build.ts';
import {validatePlan} from '../../../src/product.ts';
import {inputShape,fieldsShape} from '../../../src/schema.ts';
import {diagnosis} from '../../../src/balance.ts';
import {inspector} from '../../../src/leads.ts';

const plainer={
  plan:'先自主发现，给出可独立执行的三批分工和资料索引。可按业务或方法流程拆分。三批合起来须覆盖整个产品。输出供下一轮继续的内部工作计划，不是最终产物。',
  write:'交付本批原生文档正文。各文件可用 Markdown 的标题和路径模拟。不要只写计划、报告工作进度或仅列目录。每条事实尽量自含，原文定位用 F文件号:起始行-结束行 紧附在同一行。允许图、表、列表、自然段、跨页引用。每一行独立成段，每个实质段都要有可读内容。尽量少重复之前的正文，自主补齐未被任何批次分配的入口。',
  review:'重新阅读全部源码和本次成品，使用自己的复查方法。补上遗漏的业务事实、交接与结果，尤其注意原文证据是否真的包含限定条件。发现错误请直接替换原句。'
};
export const textAdapter={
  plan:()=>plainer.plan, decode:(_ctx:B.Run,s:string)=>s,
  write:()=>plainer.write, review:()=>plainer.review,
  async inspect(ctx:B.Run,_plan:unknown,rows:B.Row[]){
    const errors:[number,string][]=[];
    for(const [i,row] of rows.entries())for(const r of refs(row.value)){
      try{ctx.src.range(r)}catch{errors.push([i+1,'invalid location '+r])}
    }
    return {errors,report:{invalidLocations:errors.length}};
  }
};
function locate(src:B.Source,keys:string[]){
  const result:B.Payload={};
  for(const key of new Set(keys)){
    const {repo,path,start,end,excerpt}=src.range(key);
    const anchor=excerpt.find(x=>x.trim())?.trim().slice(0,90);
    check(anchor,'Blank evidence '+key);
    result[key]={repo,path,start,end,anchor};
  }
  return result;
}
export function planInput(ctx:B.Run,s:string){
  const obj=parseReply(s),tasks=Array.isArray(obj)?obj:obj.tasks;
  check(tasks?.length===3,'Expected three task groups');
  const roots=Object.values(ctx.src.files).map(({repo,path})=>({repo,path}));
  const plan={format:'discovery.v3',snapshot_id:ctx.seal.snapshot_id,
    sources:locate(ctx.src,refs(JSON.stringify(tasks))),tasks:tasks.map((t:{id:string})=>({...t,roots}))};
  validatePlan(ctx.src.project,plan);
  return plan;
}
function outline(x:B.Payload):string{
  if(x.enum)return x.enum.join('|');
  if(x.$ref)return x.$ref.split('/').at(-1);
  if(x.items)return '['+outline(x.items)+']';
  if(x.properties)return '{'+Object.entries(x.properties).map(([k,v])=>k+((x.required??[]).includes(k)?'':'?')+':'+outline(v as B.Payload)).join(',')+'}';
  return x.type??'scalar';
}
function fields(){
  const d=json(join(home,'schemas/product-wiki.schema.json')).$defs;
  return Object.entries(d).filter(([k])=>k.endsWith('Fields')||['observation','field','readback'].includes(k))
    .map(([k,v])=>k+' '+outline(v as B.Payload)).join('\n');
}
const transport=()=>`输出线路为 semantic.v2 无损紧凑传输，覆盖上游文件写入说明。只输出 JSONL，每条记录单独一行，无代码围栏、无数组外壳、无行间逗号。
常规行 ["维度英文复数","host.任务键.本地名",["F1:2-7","F2:1-3"],{fields对象本身},[]]，最后一项是 gaps 数组，可省略。维度取 capabilities contexts objects rules behaviors relations interactions。嵌套 refs 也是同样的来源数组，严禁只写文件名。宿主据你选的行号生成证据字典和锚点，不补业务信息。
旅程特殊行 ["journeys","host.任务键.旅程名",[],{"goal":"…","start":"…","end":"…","steps":[{"step_id":"s1","behavior_id":"host.…","needs":[],"provides":["…"],"next":[{"to_step":"s2","when":"…","refs":["F1:1-3"]}]},…]},[]]。按 semantic.v2 用 needs/provides（不用 carry）。终点 next=[]。有证据才写 readback。步骤必须引用本次交付的行为。每一项 needs 都必须由所有上游路径已经实际提供。禁止同名值两次 provides。
ID 只能引用本套已提交或本批创建的实际记录，禁止仅引用计划。除复查替换外 ID 不得重复。已规划的功能和旅程沿用 ID、领域和特性，允许增加记录。能力详细度 detailed 要有 behaviors 引用它，关联 goals 若写则原文区间要和相应动作或交互至少一处完全相同。每个行为需有合法的能力、对象、条件上下文，规则列表引用已存在的规则。只有真实的对象状态才写 changes，状态名先在对象定义。关系自有的 reason 要能读懂条件、两端与结果，impact 如写须引用双方已有读写 effect 和相同依据。
以下为精确字段，? 可选，方括号为数组，非空字符串，未声明字段不允许。观察 refs 必填。名称以 Fields 结尾的是第 4 项字段，不再包一层 fields。旅程 steps 用上面输入格式。
`+fields();
export function decodeRow(row:string){
  const a=parseReply(row);
  check(Array.isArray(a)&&(a.length===4||a.length===5),'Expected 4 or 5 columns');
  const [dimension,id,source,fields,gaps=[]]=a;
  check(typeof id==='string'&&id.startsWith('host.')&&Array.isArray(source)&&fields&&Array.isArray(gaps),'Invalid wire fields');
  return dimension==='journeys'?{id,...fields,gaps}:{id,dimension,fields,refs:source,gaps};
}
export function expand(ctx:B.Run,plan:B.Plan,rows:B.Row[]){
  const errors:[number,string][]=[],parts:Record<string,B.Payload>={},seen=new Set(),taskIds=plan.tasks.map((t:{id:string})=>t.id);
  const errorsAt=(i:number,msg:string)=>errors.push([i+1,msg.slice(0,400)]);
  for(const k of taskIds)parts[k]={format:'semantic.v2',snapshot_id:ctx.seal.snapshot_id,sources:{},records:[],flows:[]};
  for(const [i,row] of rows.entries())try{
    const a=decodeRow(row.value),key=a.id.split('.')[1];
    const part=parts[taskIds.includes(key)?key:row.task??''];
    check(part,'Unknown task');
    check(!seen.has(a.id),'Duplicate '+a.id);seen.add(a.id);
    if(a.dimension){
      const shape=fieldsShape(a.dimension,true);
      if(!shape(a.fields))throw Error(a.id+' '+JSON.stringify(shape.errors[0]));
    }
    const input={...part,records:a.dimension?[a]:[],flows:a.dimension?[]:[a],sources:locate(ctx.src,refs(row.value))};
    const validate=inputShape('semantic.v2');
    check(validate,'Missing semantic input schema');
    if(!validate(input))throw Error(a.id+' '+JSON.stringify(validate.errors?.[0]));
    Object.assign(part.sources,input.sources);
    if(a.dimension)part.records.push(a);else part.flows.push(a);
  }catch(e){errorsAt(i,e instanceof Error?e.message:String(e))}
  return {suite:{format:'product.v1',parts,plan},errors};
}

export const semanticAdapter={
  plan:()=> '先做全量发现，按独立业务目标分成恰好 3 个工作量相近的任务，跨域交接留在最后一批一并检查。任务键用简短英文，功能和旅程 ID 须 host.任务键.本地名。只输出 JSON 对象 {"tasks":[...]}。每个 task 遵循 discovery.v3 的 id,title,scope,features,journeys，不要输出 roots、全局 sources、snapshot_id。所有任务都可读本次全部文件，宿主补入相同 roots 和全局封套。refs 是非空的 ["F1:2-5",...] 精确来源定位，宿主仅按行范围补原文 anchor。不要在 scope 放未确定的需求。',
  decode:planInput, write:()=>transport(),
  review:()=>transport()+'\n结合诊断反查，按优先级更正不足，补齐错漏的产品知识尤其是影响链、跨任务连接和异常出口。仅返回变更行。',
  async inspect(ctx:B.Run,plan:B.Plan|string,rows:B.Row[]){
    check(typeof plan!=='string','Missing semantic plan');
    const {suite,errors}=expand(ctx,plan,rows);
    const report:B.Payload={};
    if(!errors.length)try{
      const data=await analyze(ctx.src.project,'B-000000000000000000000000',suite);
      const inspect=inspector(ctx.src.project,data);
      const diag=diagnosis(data,{limit:16});
      report.questions=diag.queue.items.map((x:B.Payload)=>({focus:x.focus,key:x.key,question:x.question,ids:x.ids?.slice(0,2)}));
      const short=(p:{items:B.Payload[]})=>p.items.map(x=>({id:x.id,kind:x.kind,what:x.statement?.text??x.reason,repo:x.repo,path:x.path,start:x.start,end:x.end}));
      check(data.evidence.product,'Missing product evidence');
      report.gaps=data.evidence.product.report.follow_up.slice(0,6);
      report.propagation=short(inspect.propagation({limit:7,focus:'combined'}));
      report.branch=short(inspect.branches({limit:4}));
      report.support=short(inspect.support({limit:5}));
    }catch(e){errors.push([0,(e instanceof Error?e.message:String(e)).slice(0,550)])}
    return {suite,errors,report};
  }
};
export const adapters={text:textAdapter,semantic:semanticAdapter};
export function reviewLines(value:string){return lines(value).map(x=>x.trimEnd()).filter(x=>x.trim())}
export function numbered(rows:B.Row[]){return rows.map(({value},i)=>(i+1)+'|'+value).join('\n')}
export function revise(rows:B.Row[],changes:string,task:string,repair=false){
  const result:(B.Row|null)[]=rows.slice(),edits:number[]=[];
  for(const line of reviewLines(changes)){
    if(line==='OK'||line.startsWith('```'))continue;
    const m=line.match(/^([+=-])(\d*)[ \t]*(.*)$/);
    check(m&&((m[1]==='+'&&!m[2]&&!repair)||(m[1]!=='+'&&+m[2]>=1&&+m[2]<=rows.length)),'Invalid line patch '+line.slice(0,75));
    const [,op,number,value]=m,i=Number(number)-1;
    check(op==='-'||!!value.trim(),'Blank replacement');
    if(op==='+')result.push({task,value});
    else {
      check(!edits.includes(i),'Two edits to the same row '+number);edits.push(i);
      result[i]=op==='-'?null:{...rows[i],value};
    }
  }
  return result.filter(row=>row!==null);
}
