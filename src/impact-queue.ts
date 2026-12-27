import type * as Wiki from '../shared/knowledge.ts';
// Historical definitions can reveal a constraint, but cannot by themselves
// establish its current behavior. This hint never filters source files.
import {digest} from './source.ts';
export const versionedSource=(path:string)=>/(?:^|\/)(?:migrations?|schema[_-]?changes|changesets?|changelogs?|upgrades?)(?:\/|$)|(?:^|\/)(?:v?\d{3,}[_-]|v\d+(?:\.\d+)*__)/iu.test(path);

const guidance='两路候选按来源交替。evolution 只说明文件可能记录历史变更，必须检查后续变更和本版处理逻辑。其他位置同样需要回源。只定位，不自动增加产品事实。';
const historyQuestion='这条历史变更影响哪些现有对象？在后续迁移、当前模型声明和读写代码中核对是否仍生效。';
const ordinary='查明变更触发点、受影响的对象及实际处理方式，核对有无例外、回退或仅完成局部更新。';

function pull(list:(options:Wiki.Payload)=>Wiki.Payload,options:Wiki.Payload){
  const all=[];
  for(let start=1;;start+=200){
    const page=list({...options,start,limit:200});
    all.push(...page.items);
    if(all.length>=page.total||!page.items.length)return all;
  }
}

function combine(k:Wiki.Knowledge,propagation:(options:Wiki.Payload)=>Wiki.Payload,uncovered:(options:Wiki.Payload)=>Wiki.Payload,task:string){
  const leads=pull(propagation,{task});
  const changes=pull(uncovered,{task,focus:'impacts'}).map(({repo,path,start,end,tasks,terms})=>({
    id:'U-'+digest([k.snapshot_id,repo,path,start,end]).slice(0,16),repo,path,start,end,tasks,terms,
    kind:'uncovered',status:'unseen',links:[]
  }));
  const pools:Wiki.Payload={propagation:[],uncovered:[],evolution:[]};
  for(const row of [...leads,...changes]){
    const method=row.kind==='uncovered'?'uncovered':'propagation';
    const track=versionedSource(row.path)?'evolution':method;
    pools[track].push({...row,method,track});
  }
  // Do not let hundreds of near-identical older definitions consume the
  // whole first page. If a lane runs out, all other entries remain available.
  const used:Wiki.Payload={},items=[],seen=new Set();
  const cycle=['propagation','uncovered','propagation','evolution','propagation','uncovered'];
  let remaining=leads.length+changes.length;
  while(remaining>0)for(const lane of cycle){
    const i=used[lane]??0;
    const row=pools[lane][i];
    if(!row)continue;
    used[lane]=i+1;
    remaining--;
    const key=JSON.stringify([row.repo,row.path,row.start,row.end]);
    if(seen.has(key))continue;
    seen.add(key);
    items.push(row);
  }
  return items;
}

export function impactQueue(k:Wiki.Knowledge,propagation:(options:Wiki.Payload)=>Wiki.Payload,uncovered:(options:Wiki.Payload)=>Wiki.Payload){
  const cached=new Map();
  return function combined({task,id,start=1,limit=20}:{task?:string;id?:string;start?:number;limit?:number}={}){
    if(!Number.isSafeInteger(start)||start<1||!Number.isSafeInteger(limit)||limit<1||limit>200)
      throw Error('起点须为正整数，单次返回 1 至 200 个片段');
    if(!cached.has(task))cached.set(task,combine(k,propagation,uncovered,task!));
    const rows=cached.get(task);
    const header={format:'impact-queue.v1',build_id:k.build_id,snapshot_id:k.snapshot_id,
      total:rows.length,note:guidance,counts:Object.fromEntries(
        Object.entries(Object.groupBy(rows as Wiki.Payload[],x=>x.track)).map(([name,a])=>[name,a!.length]))};
    if(id!=null){
      const row=rows.find((x:Wiki.Payload)=>x.id===id);
      if(!row)throw Error('线索不在此次查漏范围');
      const more=row.method==='propagation'?propagation({task,id}):null;
      return structuredClone({...header,item:{...row,...more?.item},question:row.track==='evolution'
        ?historyQuestion:more?.question??ordinary});
    }
    return structuredClone({...header,start,next_start:start+limit<=rows.length?start+limit:null,
      items:rows.slice(start-1,start-1+limit)});
  } as Wiki.PagedReader<{item:Wiki.Payload;question:string}>;
}
