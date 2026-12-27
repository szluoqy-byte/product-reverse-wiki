import type * as Wiki from '../shared/knowledge.ts';
// A structural validator cannot tell an invalid ordinal from a valid ordinal
// pointing at the wrong sibling. Flag contradictory *quoted* outcomes for the
// host to review. Do not rebind or interpret the implementation automatically.
const normalized=(text:string)=>String(text??'').normalize('NFKC').toLowerCase()
  .replace(/[\s，。,:：；;.!！?？]+/gu,'');
const codes=(text:string)=>new Set(String(text).normalize('NFKC').match(
  /(?<![\w.])(?:4|5)\d{2}(?![\w%]|[.]\d|\s*(?:毫秒|秒|分钟|小时|天|字节|字符|条|次|人|元|个|(?:ms|seconds?|minutes?|bytes?)\b))/giu)??[]);
const overlap=(a:Set<string>,b:Set<string>)=>[...a].some(x=>b.has(x));
const denyText=/(?:身份|权限|授权|鉴权|认证|资格)(?:检查|验证|校验|核验)?(?:未通过|不通过|失败|不足|被拒|失效)|(?:未通过|没有|无)(?:相应|对应)?(?:身份验证|身份检查|认证|授权|权限)|\b(?:unauthori[sz]ed|forbidden|access denied|permission denied|authentication failed)\b/iu;

// A valid edge can still be impossible after the immediately preceding
// guard. Match opposite presence statements about a common subject, not
// arbitrary positive/negative words. Only use the observed *condition*, not
// the resulting message, which may intentionally describe a changed state.
const prefixes=/(?:未(?:能)?(?:识别出?|找到|获取到?|选中|包含|发现|匹配到?)|不(?:存在|包含|具备|拥有|支持)|没有|尚无|缺少|缺失|无(?!法)|识别出|查找到|找到|获取到|匹配到|检测到|存在|包含|具备|拥有|已选中|\b(?:has no|do(?:es)? not have|without|missing|no|has|includes?|found|with)\s+)([\p{L}\p{N}_\- ]{2,56})/giu;
const absent=/^(?:未|不|没有|尚无|缺|无|has no |do(?:es)? not |without |missing |no )/iu;
function assertions(text:string) {
  const result=[];
  for(const clause of String(text??'').normalize('NFKC').toLowerCase().split(/[、,;。.!?]|\b(?:and|but|or)\b|并且|且|以及|或者|并|但是|则/gu)){
    if(/是否|有没有|不一定|不确定|\b(?:whether|might|unknown)\b/u.test(clause))continue;
    for(const [whole,value] of clause.matchAll(prefixes)){
      const subject=value.trim().replace(/^(?:(?:当前|任何|对应的?|相应的?|新的|这个|该|有效的)|(?:an?|the|any)\s+)/u,'')
        .replace(/(?:的时候|时|后|之前|之后)$/u,'');
      if(subject&&!/^(?:not |no |未|不|没有)/u.test(subject))result.push({subject,negative:absent.test(whole)});
    }
    const end=clause.trim().match(/([\p{L}\p{N}_\- ]{2,56}?)(不存在|存在|不为空|为空|非空|为空集|缺失|已提供|未提供|\s+is (?:missing|present|empty|not empty|absent))(?:时|后)?$/u);
    if(end)result.push({subject:end[1].trim(),negative:/^(?:不存在|为空集?|缺失|未提供|\s+is (?:empty|absent|missing))$/u.test(end[2])});
  }
  return result;
}

function contrary(a:Wiki.Payload,b:Wiki.Payload){
  if(a.negative===b.negative)return;
  const [short,long]=[a.subject,b.subject].sort((x,y)=>x.length-y.length);
  if(/^\p{Script=Han}/u.test(short)){
    if(short===long&&short.length>=2)return short;
    if(short.length>=3&&long.startsWith(short)&&long.length-short.length<=3)return short;
  } else if(short.length>=4&&(long===short||long.startsWith(short+' ')))return short;
}

function guardConflicts(j:Wiki.Journey,flow:Wiki.Payload,step:Wiki.Payload,edge:Wiki.Payload,observed:Wiki.Payload){
  const tests=[...assertions(observed.when),...assertions(edge.when)];
  if(!tests.length)return [];
  const conflicts=[];
  for(const [i,s] of j.steps.entries())for(const [at,prev] of s.next.entries()){
    if(prev.to_step!==step.step_id||s===step)continue;
    const subject=assertions(prev.when).flatMap(a=>tests.map(b=>contrary(a,b))).find(Boolean);
    if(subject)conflicts.push({from:s.step_id,when:prev.when,subject,refs:flow?.steps[i]?.edges?.[at]??[]});
  }
  return conflicts;
}

export function branchCheck(k:Wiki.Knowledge,e:Wiki.Evidence,{task,start=1,limit=30}:{task?:string;start?:number;limit?:number}={}){
  const {origin,report}=e.product!;
  if(task!=null&&task!=='connections'&&!report.tasks.some((t:Wiki.Payload)=>t.task===task))throw Error('未知任务');
  if(!Number.isSafeInteger(start)||start<1||!Number.isSafeInteger(limit)||limit<1||limit>200)
    throw Error('起点须为正整数，单次返回 1 至 200 项');
  const behaviors=new Map(k.behaviors.map(x=>[x.id,x]));
  const flows=new Map<string,Wiki.Payload>((e.semantic?.flows??[]).map((x:Wiki.Payload)=>[x.id,x]));
  const warnings=[];
  let checked=0;
  for(const j of k.journeys)for(const [i,step] of j.steps.entries()){
    const b=behaviors.get(step.behavior_id)!;
    const tasks=[...new Set([...origin[j.id],...origin[b.id]])];
    if(task!=null&&!tasks.includes(task)&&!(task==='connections'&&tasks.length>1))continue;
    for(const [at,edge] of step.next.entries()){
      if(!edge.exception)continue;
      checked++;
      const {observation}=edge.exception,observed=b.observations[observation];
      const stated=codes(edge.when),inResult=(o:Wiki.Observation)=>codes([o.when,o.where,o.what].join(' '));
      const actual=inResult(observed),phrase=normalized(edge.when);
      const conflicting=stated.size&&actual.size&&!overlap(stated,actual);
      const denied=observed.outcome==='invalid'&&denyText.test(edge.when);
      const exact=(x:Wiki.Payload)=>phrase.length>=4&&normalized(observed.when)!==phrase&&normalized(x.when)===phrase;
      const alternatives=b.observations.flatMap((x,index)=>{
        if(index===observation||!x.outcome||x.outcome==='success')return [];
        return exact(x)||(denied&&x.outcome==='denied')||(conflicting&&overlap(stated,inResult(x)))?[{index,...x}]:[];
      });
      const incoming=guardConflicts(j,flows.get(j.id)!,step,edge,observed);
      if(!conflicting&&!alternatives.length&&!incoming.length)continue;
      warnings.push({journey_id:j.id,from:step.step_id,to:edge.to_step,edge:at,behavior_id:b.id,tasks,
        reason:conflicting?'status_disagreement':alternatives.some(exact)?'sibling_condition':
          alternatives.length?'denied_as_invalid':'guard_conflict',
        ...(incoming.length&&{incoming}),
        when:edge.when,observation,observed,alternatives,
        refs:flows.get(j.id)?.steps[i]?.edges[at]??j.evidence_ids});
    }
  }
  return {format:'branch-check.v1',build_id:k.build_id,snapshot_id:k.snapshot_id,start,
    scope:'比较错误码、权限与参数错误、同动作的兄弟分支及相邻步骤中同一条件的相反表述。不同入口、期间状态变化或不同主体都可能使两句话同时成立。只提示回源，不自动删改分支。',
    checked,total:warnings.length,items:warnings.slice(start-1,start-1+limit)};
}
