import type * as Wiki from '../shared/knowledge.ts';
// Derived reading questions. A marker outside a quoted span cannot support
// that claim until a host actually reads it and submits a new citation.
import {versionedSource} from './impact-queue.ts';
const visibility=/显示|展示|可见|看见|看到|呈现|回显|提示|弹出|可查看|\b(?:displays?|renders?|shows?|visible|can see)\b/iu;
const renderer=/<[a-z][\w-]*[\s>]|\{\{|(?:\b|_)(?:show|display|render|visible|text|label|toast|alert|dialog|message|title|template|innertext|innerhtml|view|translate)(?:\b|_)/iu;
const quantity=/(?:显示|展示|可见|呈现|查看).{0,18}(?:数量|条数|总数|计数|个数|金额|总额|合计|次数|比例|百分比)|\b(?:show|display|render)s? .{0,24}\b(?:amount|count|quantity|percent|total)\b/iu;
const numberBinding=/(?:\b|_)(?:count|counter|total|length|amount|quantity|sum|size|price|ratio|percent|number)(?:\b|_)/iu;
// A quantity may control visibility without ever appearing on screen.
// Ignore simple guard expressions and visibility attributes. Do not treat
// a second assignment elsewhere on the same physical line as a binding.
function displaysQuantity(line:string){
  const body=line.replace(/\b(?:if|unless|while)\s*\([^()]*\)/giu,' ')
    .replace(/(?:[\w:*-]+[-:])?(?:if|show|hide|hidden|visible|disabled)\s*=\s*(?:"[^"]*"|'[^']*'|\{[^}]*\})/giu,' ')
    .replace(/^[^;]*?(?:&&|\?)(?![?.])/u,' ');
  return body.split(';').some(part=>renderer.test(part)&&numberBinding.test(part));
}
const saved=/(?:保存|持久化|写入|落库|删除|移除|提交修改|存储到)|\b(?:persisted|saved|written|deleted|committed)\b/iu;
const mutator=/(?:\b|_)(?:save|persist|commit|update|create|delete|write|insert|remove|post|patch|put|dispatch|submit|store|set)(?:\b|_)/iu;
const other=/否则|若不|取消|不满足|失败|拒绝|未通过|相反|保持不变|无权|\b(?:otherwise|cancel|reject|fail|denied)\b/iu;
const alternate=/(?:\b|_)(?:else|elif|otherwise|cancel|reject(?:ed)?|catch|except|fallback|deny|denied|disabled|rollback|invalid|fail(?:ed|ure)?|unless|throw)(?:\b|_)|(?:!=|<>|!\w|\?\?)/iu;
const condition=/(?:\b|_)(?:when|unless|if|else|elif|case|except|ignore|skip|return false|filter|only|default|guard|require[ds]?|allowed|optional|fallback|where|distinct|override|nullable)(?:\b|_)|\?\?|\|\|/iu;
const constraints:[string,RegExp,RegExp,string][]=[
  ['identity_scope',/\bunique\b|unique[_ ]?(?:key|together|constraint|index)|primary[_ ]?key/iu,/唯一|主键|复合|组合键|联合|不可重复|\b(?:unique|key)\b/iu,'定位约束覆盖的字段组合，尤其是同一标识在不同归属下能否重复。'],
  ['optional_value',/(?:\b|_)(?:allow[_ ]?null|null|nullable|optional|blank|not[_ ]null)(?:\b|_)/iu,/可空|为空|必填|非空|缺省|可选|允许空|不可空|可省略|\b(?:null|optional|required)\b/iu,'可省略、可为空、仅展示时无值与保存时拒绝有何区别？'],
  ['dependent_state',/cascade|(?:on[_ ]?delete|set[_ ]?null|orphan[_ ]?removal)/iu,/级联|删除|置空|清空|解绑|联动|\b(?:delete|cascade)\b/iu,'查清归属变化后，子记录是一起移除、保持还是仅失去关联。']
];
const plain=(s:string)=>s.replace(/([a-z\d])([A-Z])/gu,'$1 $2');
const usedFields=(x:Wiki.Payload)=>[x.name,...(x.identity??[]),...(x.attributes??[]),...(x.associations??[]).map((a:Wiki.Payload)=>a.description)].join(' ');

export function statementChecks(focus:string,claim:Wiki.Payload,declared:Wiki.Payload[],project:Wiki.Project,files:Wiki.Payload){
  if(!['goals','interactions','objects','rules','conditions','causes'].includes(focus)||!declared.length)return [];
  const checks:Wiki.Payload[]=[];
  const entries=declared.map(({repo,path,start,end})=>{
    const key=JSON.stringify([repo,path]);
    if(!files.has(key))files.set(key,project.sources[repo].files.get(path)!.split(/\r\n?|\n/u));
    const lines=files.get(key);
    return {repo,path,start,end,key,lines,body:plain(lines.slice(start-1,end).join('\n'))};
  });
  const adjacent=(pattern:RegExp)=>{
    const result=new Map();
    for(const {repo,path,start,end,lines,key} of entries){
      for(const [from,to] of [[Math.max(1,start-8),start-1],[end+1,Math.min(end+8,lines.length)]]){
        for(let p=0;p<=to-from;p++){
          const i=to<start?to-p:from+p;
          if(!pattern.test(plain(lines[i-1]))||entries.some(t=>t.key===key&&t.start<=i&&i<=t.end))continue;
          result.set(key+'#'+i,{repo,path,start:i,end:i});
          break;
        }
      }
    }
    return [...result.values()].slice(0,6);
  };
  const add=(code:string,question:string,neighbors:Wiki.Payload[]=[])=>checks.push({code,question,neighbors});
  const history=entries.filter(x=>versionedSource(x.path));
  if(history.length===entries.length)add('evolution_only','仅引了可能属于历史变更的文件。本版的模型声明、后续变更和实际操作是否仍保持该约束？');
  if(focus==='objects'){
    const text=usedFields(claim);
    for(const [code,pattern,stated,question] of constraints)
      if(!stated.test(text)&&entries.some(x=>pattern.test(x.body)))add(code,question);
    return checks;
  }
  const res=[claim.result,claim.effect,claim.then,claim.otherwise].filter(Boolean).join(' ');
  if(visibility.test(res)&&!entries.some(x=>renderer.test(x.body)))
    add('presentation_source','用户看见的是实际字段、入口显隐还是临时反馈？内部赋值、响应含字段和模板显示要分别核对。',adjacent(renderer));
  if(quantity.test(res)&&!entries.some(x=>x.body.split('\n').some(displaysQuantity)))
    add('quantity_binding','定位具体数值的显示绑定。是否只计算数值或借它决定入口显隐？核实看到的数字与依据中的值属于同一范围。',adjacent(numberBinding));
  if(other.test(res)&&!entries.some(x=>alternate.test(x.body)))
    add('alternative_source','取消、条件不成立或异常后的去向由哪条语句决定？核对关联回调和后续刷新是否覆盖前一结果。',adjacent(alternate));
  if(saved.test(res)&&!entries.some(x=>mutator.test(x.body)))
    add('mutation_source','该位置只计算了候选值，还是已传入保存或删除路径？追踪实际写入及可能提前返回的分支。',adjacent(mutator));
  if(focus==='conditions'&&claim.otherwise&&visibility.test(res)){
    const gaps=[];
    const spans=[...entries].sort((a,b)=>a.start-b.start);
    for(const [i,span] of spans.entries()){
      const next=spans.slice(i+1).find(x=>x.key===span.key);
      if(!next||span.end+1>=next.start||next.start-span.end>25)continue;
      const between=plain(span.lines.slice(span.end,next.start-1).join('\n'));
      if(condition.test(between)||alternate.test(between)||renderer.test(between))
        gaps.push({repo:span.repo,path:span.path,start:span.end+1,end:next.start-1});
    }
    if(gaps.length)add('between_branches','相邻引文之间留有未引用区间。检查它是否恰好包含另一角色或另一状态下的显示条件。',gaps.slice(0,6));
  }
  if(focus==='interactions'&&new Set(entries.map(x=>x.key)).size===1)
    add('same_file_handoff','目前引文只有一个文件。接收端采用什么值、回退和返回？如果两端同处此文件也要逐段确认。');
  const distinct=focus==='causes'?claim.except:focus==='conditions'?claim.otherwise:undefined;
  if(!distinct&&['goals','conditions','causes','interactions'].includes(focus)){
    const near=adjacent(condition);
    if(near.length)add('adjacent_condition','引文外相邻位置有分支或筛选。是否属于同一条调用链，改变了适用范围、默认值或失败去向？',near);
  }
  return checks;
}
