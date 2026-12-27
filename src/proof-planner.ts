import type * as Wiki from '../shared/knowledge.ts';
// Host-only evidence review. The same saved snapshot drives the order across
// rounds. Mix unprompted material into the first screen: lexical signals alone
// cannot tell whether a user has the stated role or a receiver acts on a value.
import {digest} from './source.ts';

const targets={
  goals:'角色资格、入口范围、结果是否真正呈现',
  conditions:'触发条件、两条出口及数据是否真的写入',
  lifecycle:'动作前态、实际改变或保留、对应的反馈',
  causes:'写入、交接、消费、例外与时点',
  interactions:'请求值、接收方选值及回退、响应怎样应用',
  objects:'联合标识、可空属性、归属变化和独立表示',
  rules:'字段初值、可选值、适用范围和执行位置',
  observations:'响应与界面显示之间的绑定及触发条件',
  data:'由谁产生、谁实际使用、作用范围',
  readback:'同一标识、真实重读和最终可见内容'
};
const order=(a:Wiki.Payload,b:Wiki.Payload)=>a.key<b.key?-1:a.key>b.key?1:0;
const display=(x:Wiki.Payload)=>({id:x.id,record:x.record,index:x.index,checks:x.checks});
export function proofPlanner(k:Wiki.Knowledge,support:(options:Wiki.Payload)=>Wiki.Payload){
  const plans=new Map();
  function collect(task:string){
    const groups=new Map();
    for(let start=1;;start+=200){
      const page=support({task,start,limit:200});
      for(const x of page.items){
        if(!groups.has(x.focus))groups.set(x.focus,{prompted:[],adjacent:[],unprompted:[]});
        const bin=!x.checks.length?'unprompted':x.checks.every((code:string)=>code==='adjacent_condition')?'adjacent':'prompted';
        const key=digest(['review-source.v1',k.snapshot_id,x.focus,x.record,x.index]);
        groups.get(x.focus)[bin].push({key,item:display(x)});
      }
      if(page.next_start==null)break;
    }
    for(const g of groups.values())for(const a of Object.values<Wiki.Payload[]>(g))a.sort(order);
    plans.set(task,groups);
  }
  return function plan({task,focus,round=1}:{task?:string;focus?:string;round?:number}={}){
    if(!Number.isSafeInteger(round)||round<1)throw Error('复查轮次须为正整数');
    if(focus!=null&&!Object.hasOwn(targets,focus))throw Error('未知分项核对方向');
    if(!plans.has(task))collect(task!);
    const groups=plans.get(task),items=[];
    for(const [name,question] of Object.entries(targets)){
      if(focus!=null&&focus!==name)continue;
      if(!groups.has(name))continue;
      const pair=groups.get(name),n=round-1;
      const entry:Wiki.Payload={focus:name,question};
      for(const [lane,pool] of Object.entries<Wiki.Payload[]>(pair)){
        if(!pool.length)continue;
        entry[lane]={population:pool.length,...pool[n%pool.length].item};
      }
      items.push(entry);
    }
    return structuredClone({format:'review-source.v1',snapshot_id:k.snapshot_id,build_id:k.build_id,round,task,items,
      note:'每组按直接提示、仅相邻位置有条件、无提示分开轮换抽样。用 id 读取直接引文，逐项确认限定条件和结果。邻行只供追踪；证据不足时收窄叙述或保留缺口。'});
  };
}
