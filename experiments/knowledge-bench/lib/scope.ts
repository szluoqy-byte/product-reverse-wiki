import type * as B from './types.ts';
import {implementation} from './history.ts';
// Independent supplementary scope audit. It can never add, delete, recode or
// supply a question to the author or to either primary panel.
import {join} from 'node:path';
import {check,save,exists,sums,sha,lines} from './core.ts';
import {ordered} from './blind.ts';
import {call,now,usageIn} from './runner.ts';
const system='独立审查以下事实本身是否属于外部可用的产品现状，不判断任何方法或答案。只读事实句，不补充条件。P=该句所有关键限定都属于用户功能、用户可观察行为、业务对象和可核实状态、面向消费者的 API 或系统间协作契约、可配置的启用条件、可操作的异常和时序。I=仅代码实现或白盒细节，例如特定存储结构、内部类库、程序内部计算手法等。M=功能有关但要完整满足该句，还必须知道一项这类内部细节。以实际表述为准，不能推测性地把存储约束当作界面限制。可用的字段边界、接口输入输出、关联系统产生的外部效果、业务状态改变可以属于P。要严格区分对外能力和实现手段。';
const scheme={rule:'保留两次独立判断均为 P 的参照，分别给出样本数和原有 H 比例。按维度和实际剩余分母列出。缺维不计算完整宏平均。仅作黑盒范围敏感性分析，不改变正式分数。',system};
export async function scope(ctx:B.Run,{offline=false}={}){
  const path=join(ctx.dir,'scope-protocol.json'),gold=ctx.read<B.Reference[]>('reference.json');
  const book={reference:sha(gold),scheme,implementation:implementation(ctx,['lib/scope.ts'])};
  if(!exists(path)){
    check(!offline&&!exists(join(ctx.dir,'assessment/coverage.json')),'Register before results');
    save(path,{at:now(),...book});
  }
  const {at,...old}=ctx.read('scope-protocol.json');check(sha(old)===sha(book),'Audit protocol changed');
  const ballots=await Promise.all(['a','b'].map(async mark=>{
    const questions=ordered(ctx.p.assessment.seed+'-scope-'+mark,gold,x=>x[0]);
    const job='boundary-'+mark;
    if(offline)check(exists(join(ctx.dir,'calls/scope',job+'.meter.json')),'Scope replay incomplete');
    const raw=await call(ctx,'scope',job,system+'\n每条一行，输出 数字序号|单个字母P或M或I|不超过14字的简短中文归类理由。完整回复 '+questions.length+' 条，禁止表头或总结。\n'+questions.map((x,i)=>(i+1)+'|'+x[1]).join('\n'));
    const mapping:Record<string,{label:string;reason:string}>={};
    for(const line of lines(raw)){
      const m=line.trim().match(/^(\d+)\s*\|\s*([PMI])\s*\|\s*(.+)$/);
      if(m&&questions[+m[1]-1]){
        const id=questions[+m[1]-1][0];
        check(!mapping[id],'Duplicate vote');mapping[id]={label:m[2],reason:m[3]};
      }
    }
    return mapping;
  }));
  const result=gold.map(([id])=>{
    const votes=ballots.map(v=>v[id]??{label:'?',reason:'无有效判读'});
    return {id,votes,keep:votes.every(v=>v.label==='P')};
  });
  const summary={protocol:sha(ctx.read('scope-protocol.json')),files:sums(join(ctx.dir,'calls/scope')),result};
  const output=join(ctx.dir,'scope.json');
  if(!exists(output)){check(!offline,'Scope artifact missing');save(output,summary)}
  check(sha(ctx.read('scope.json'))===sha(summary),'Scope differs');
  console.log('Scope audit',result.filter(v=>v.keep).length,result.length,usageIn(join(ctx.dir,'calls/scope')).gross);
  return result;
}
