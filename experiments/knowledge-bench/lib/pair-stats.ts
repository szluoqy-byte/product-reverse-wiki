import type * as B from './types.ts';
import {attached,type reviewPlacement} from './placement.ts';
import type {reviewChanges} from './changes.ts';
import type {auditPair} from './paired-audit.ts';
import {check,sha} from './core.ts';
import {commonProof,compose,sensitivity,ratio} from './results.ts';
import {explainDelivery,diagnoseLeads} from './pair-delivery.ts';
import {csv} from './publish.ts';

type ChangeSet=Awaited<ReturnType<typeof reviewChanges>>;
export interface Effect {
  from:string;to:string;name:string;dimension:number;gain:string[];lost:string[];
  breadth:number;depth:number;accuracy:number|null;direct:number;external:number|null;
  addedHitOnOldText:string[];lostHitOnKeptText:string[];same:boolean
}
export function effect(a:B.Detail,b:B.Detail,external:Set<string>,name:string,dimension=0):Effect{
  const filter=(id:string)=>!dimension||Number(id[1])===dimension;
  const subset=(d:B.Detail)=>d.hits.filter(x=>filter(x.id));
  const hits=(d:B.Detail)=>new Set(subset(d).filter(x=>x.status==='H').map(x=>x.id));
  const before=hits(a),after=hits(b);
  const gain=[...after].filter(id=>!before.has(id)),lost=[...before].filter(id=>!after.has(id));
  const shift=(where:(id:string)=>boolean)=>ratio(gain.filter(where).length-lost.filter(where).length,
    subset(a).filter(x=>where(x.id)).length);
  const direct=(d:B.Detail)=>d.proof.filter(x=>filter(x.q)&&x.status==='S').length;
  const macro=(d:B.Detail)=>{
    const indices=dimension?[dimension]:Array.from({length:8},(_,i)=>i+1);
    const portions=indices.map(i=>{
      const samp=d.accuracy.filter(x=>x.dim===i);
      return ratio(samp.filter(x=>x.status==='C').length,samp.length);
    });
    return portions.every(x=>x!==null)?portions.reduce((acc,v)=>acc+v,0)/portions.length:null;
  };
  const coveredBy=(x:B.Detail,y:B.Detail,ids:string[])=>{
    const card=new Map(x.cards.map(c=>[c.n,c.body]));
    const existing=new Set(y.cards.map(c=>c.body));
    return x.hits.filter(h=>ids.includes(h.id)&&h.cited.length&&h.cited.every((n:number)=>existing.has(card.get(n)!))).map(h=>h.id);
  };
  const ac=macro(a),bc=macro(b);
  return {from:a.key,to:b.key,name,dimension,gain,lost,breadth:shift(id=>id[2]==='B')!,depth:shift(id=>id[2]==='D')!,
    accuracy:ac==null||bc==null?null:bc-ac,direct:(direct(b)-direct(a))/subset(a).length,external:shift(id=>external.has(id)),
    addedHitOnOldText:coveredBy(b,a,gain),lostHitOnKeptText:coveredBy(a,b,lost),same:sha(a.cards)===sha(b.cards)};
}
export function consolidate(ctx:B.Run,panel:B.Panel,extra:ChangeSet,audit:ReturnType<typeof auditPair>,
    placement:Awaited<ReturnType<typeof reviewPlacement>>|null=null){
  const data=compose(ctx,panel);
  const scope=ctx.read('scope.json').result as B.Payload[];
  data.summary.sensitivity=sensitivity(data,scope);
  data.eligibility=scope;
  data.summary.commonProof=commonProof(data.detail);
  const spec=ctx.read('protocol.json').paired;
  const formal=spec.comparison as string[];
  const byKey=new Map(data.detail.map(x=>[x.key,x]));
  const external=new Set<string>(scope.filter(x=>x.keep).map(x=>x.id));
  const effects=(spec.effects as string[][]).flatMap(([a,b,name])=>Array.from({length:9},(_,i)=>
    effect(byKey.get(a)!,byKey.get(b)!,external,name,i)));
  const first=ctx.read('artifacts/structure/lock.json');
  const base=ctx.read('artifacts/draft/input.json');
  check(sha(base)===sha(ctx.read('artifacts/structure/input.json'))&&
    sha(first.totals)===sha(ctx.read('artifacts/draft/lock.json').totals),'Draft inputs or meters differ');
  const previous=ctx.p.paired!.prior;
  const calibration=ctx.p.paired?.carry?.isolated;
  const layout=placement?.costs.gross??0;
  if(placement)check(sha(placement.costs)===sha(audit.placement?.calls),'Layout ledger inconsistent');
  const paired={formal,previous,placement,delivery:explainDelivery(ctx),alignment:diagnoseLeads(ctx,data.detail),calibration,shared:sha(base),effects,changes:extra,audit,formalProof:commonProof(formal.map(key=>byKey.get(key)!)),
    cost:{allNew:audit.primary.newCalls.gross+extra.costs.gross+layout+(calibration?.gross??0),current:audit.primary.newCalls.gross+extra.costs.gross+layout,reference:data.summary.costs.reference.gross,
      author:data.summary.costs.author.gross,primaryReview:data.summary.costs.review.gross,
      supplement:extra.costs.gross,layout,calls:audit.primary.newCalls.calls+extra.costs.calls+(placement?.costs.calls??0)}};
  data.summary.paired=paired;
  return {data,paired};
}
// Descriptive only. Do not align samples by position, dimension, citation
// or semantic guesses. A duplicated body has no unambiguous row pairing.
export function exactText(a:Pick<B.Detail,'cards'|'accuracy'>,b:Pick<B.Detail,'cards'|'accuracy'>){
  const prepare=(x:typeof a)=>({
    docs:Map.groupBy(x.cards,c=>c.body),
    grades:new Map(x.accuracy.map(r=>[r.n,r.status as string]))
  });
  const left=prepare(a),right=prepare(b);
  const shared=[...left.docs.keys()].filter(k=>right.docs.has(k));
  const rows=shared.flatMap(k=>{
    const source=left.docs.get(k)!,dest=right.docs.get(k)!;
    if(source.length!==1||dest.length!==1)return [];
    const i=source[0].n,j=dest[0].n,first=left.grades.get(i),second=right.grades.get(j);
    return first&&second?[{i,j,first,second,different:(first==='C')!==(second==='C')}]:[];
  });
  return {left:left.docs.size,right:right.docs.size,shared:shared.length,rows};
}
export function sharedReadings(data:B.Report,effects:Effect[]){
  const entries=new Map(data.detail.map(x=>[x.key,x]));
  return effects.filter(x=>!x.dimension).map(({from,to})=>({
    from,to,...exactText(entries.get(from)!,entries.get(to)!)
  }));
}
export function extras({data,paired}:ReturnType<typeof consolidate>){
  const s=data.summary;
  const col=(x:number|null)=>x==null?null:+(100*x).toFixed(4);
  const effects:unknown[][]=[['基线','变体','意义','范围','广度差百分点','深度差百分点','准确性差百分点','充分引文差百分点','新命中','失去','净增','新命中题号','失去题号','新命中但只引用旧文','失去但支持文字仍在','输入逐字相同']];
  for(const x of paired.effects){
    effects.push([x.from,x.to,x.name,x.dimension?s.methodology.dimensions[x.dimension-1][0]:'全部',col(x.breadth),
      col(x.depth),col(x.accuracy),col(x.direct),x.gain.length,x.lost.length,x.gain.length-x.lost.length,x.gain.join(' '),
      x.lost.join(' '),x.addedHitOnOldText.join(' '),x.lostHitOnKeptText.join(' '),x.same?'是':'否']);
  }
  const changes:unknown[][]=[['方法','行号','维度','改变后的陈述','整条判读','各票','依据','说明','是否复用既有票']];
  for(const [key,value] of Object.entries(paired.changes.changed)){
    const entry=data.detail.find(x=>x.key===key)!;
    for(const x of value.rows)changes.push([key,x.n,s.methodology.dimensions[x.dim-1][0],entry.rows[x.n-1],x.status,
      x.votes.map((v:B.Vote)=>v.status).join(' '),x.cited.join(' '),x.note,entry.accuracy.some(q=>q.n===x.n)?'是':'否']);
  }
  const robust:unknown[][]=[['基线','变体','题号','事实','第一票','换位第二票','一致','原结论基线','原结论变体']];
  for(const pair of paired.changes.pairs){
    const [a,b]=pair.keys.map(key=>data.detail.find(x=>x.key===key)!);
    for(const x of pair.entries)robust.push([a.key,b.key,x.id,data.reference.find(([q])=>q===x.id)![1],
      '基线'+x.votes[0][0]+' 变体'+x.votes[0][1],'基线'+x.votes[1][0]+' 变体'+x.votes[1][1],x.votes[0]===x.votes[1]?'是':'否',
      a.hits.find(h=>h.id===x.id)!.status,b.hits.find(h=>h.id===x.id)!.status]);
  }
  const lines:unknown[][]=[['阶段','本稿行号','首稿行号','原行类型','首稿交付状态','本稿交付状态','改动','计分文档行号','错误类别','隔离原因']];
  for(const stage of paired.delivery){
    for(const x of stage.rows)lines.push([stage.key,x.n,x.source||'',x.type,x.prior,x.mode,x.edit,x.document||'',x.category,x.reason]);
    for(const n of stage.removed)lines.push([stage.key,'',n,'',paired.delivery[0].rows[n-1].mode,'deleted','delete','','','']);
  }
  const scope:unknown[][]=[['题号','封存参照定位','参照行数','重叠已引证行','重叠信号行','重叠空白区间行','重叠提示去重行','首稿','编译后','普通复查','定向复查']];
  for(const r of paired.alignment?.rows??[])scope.push([r.id,r.locations.join(' '),r.total,r.prior,r.signals,r.spans,
    r.hinted,r.draft,r.structure,r.ordinary,r.product]);
  const overlap:unknown[][]=[['基线','变体','基线文档行号','变体文档行号','基线整条判定','变体整条判定','完全正确与否改变']];
  for(const x of sharedReadings(data,paired.effects))
    for(const r of x.rows)overlap.push([x.from,x.to,r.i,r.j,r.first,r.second,r.different?'是':'否']);
  const layout:unknown[][]=[['方法','题号','原判定','合并明确证据后','正文行号','补充证据所在文档行','原许可定位','新许可定位','本次判读采用的定位','理由']];
  if(paired.placement){
    const reg=paired.placement;
    for(const {key,changed} of reg.rows){
      const entry=data.detail.find(x=>x.key===key)!;
      for(const item of changed){
        const {q,allowed,cited,note,status}=item;
        const prior=entry.proof.find(x=>x.q===q)!;
        const lines=entry.hits.find(x=>x.id===q)!.cited as number[];
        const links=attached(entry.rows);
        layout.push([key,q,prior.status,status,lines.join(' '),lines.filter(n=>links.has(n)).map(n=>n+'→'+links.get(n)).join(' '),
          prior.allowed.join(' '),allowed.join(' '),cited.join(' '),note]);
      }
    }
  }
  const placementFile:Record<string,string>=paired.placement?{'placement.csv':csv(layout)}:{};
  return {...placementFile,'overlap.csv':csv(overlap),'alignment.csv':csv(scope),'delivery.csv':csv(lines),'ablation.csv':csv(effects),'changes.csv':csv(changes),'robustness.csv':csv(robust)};
}
