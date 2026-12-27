import type * as Wiki from '../shared/knowledge.ts';
// Product-independent assembly. Only facts supplied by source adapters may create
// joins. Names help retrieval, but never select a provider or bridge a journey.
import {digest,unique} from './source.ts';
import {relation} from './inventory.ts';
import {matchOperation} from './openapi.ts';

const only=<T=Wiki.Payload>(rows:T[])=>rows.length===1?rows[0]:null;
const key=(...xs:unknown[])=>digest(xs).slice(0,12);
const ids=(rows:Wiki.Payload[])=>rows.map(r=>r.id);
const refs=(rows:Wiki.Payload[])=>unique(rows.flatMap(r=>r.evidence_ids));
const cite=(b:Wiki.Builder,repo:string,...values:(Wiki.SourceRef|Wiki.SourceRef[]|undefined|null|false)[])=>values.flat().filter(Boolean).map(ref=>b.cite(repo,ref as Wiki.SourceRef));
const routeShape=(path:string)=>path.replace(/\/:[^/]+/g,'/:');
const params=(path:string)=>path.split('/').filter(s=>s.startsWith(':')).map(s=>s.slice(1));
const baseUrl=(url:string)=>url.replace(/\/+$/,'');
const slots=(path:string)=>[...path.matchAll(/\{([^}/]+)\}/g)].map(m=>m[1]);
const clean=(values:string[])=>unique(values.filter(Boolean));

function selectAction(route:Wiki.Payload,form:Wiki.Payload) {
  if(!form.actions) return form.call?form:null;
  return only(form.actions.filter(({condition:c}:Wiki.Payload)=>{
    if(!c) return true;
    if(c.param) return c.present===params(route.path).includes(c.param);
    if(c.segment) {
      const end=route.path.split('/').at(-1);
      return !end.startsWith(':') && c.present===(end===c.segment);
    }
    return false;
  }));
}

function contractFor(site:Wiki.Payload,call:Wiki.Payload) {
  const {facts,contracts,b,repo}=site;
  const client=only(facts.calls.filter((c:Wiki.Payload)=>c.service===call.service && c.method===call.method));
  if(!client?.path) return {gap:'客户端方法或请求路径未唯一解析。'};
  const base=only(facts.bases.filter((x:Wiki.Payload)=>x.key===client.baseKey));
  if(!base) return {gap:'服务基址无法唯一确定，仅保留客户端动作。'};
  const candidates=contracts.filter((x:Wiki.Payload)=>x.op.servers.some((s:Wiki.Payload)=>baseUrl(s.url)===baseUrl(base.url)));
  const op=matchOperation(candidates.map((x:Wiki.Payload)=>x.op),client.verb,client.path);
  if(!op) return {gap:'同基址、方法和路径模板下没有唯一的契约提供方。'};
  const binding=candidates.find((c:Wiki.Payload)=>c.op===op);
  const server=op.servers.find((s:Wiki.Payload)=>baseUrl(s.url)===baseUrl(base.url));
  const pathParams=op.parameters.filter((p:Wiki.Payload)=>p.in==='path');
  const keys=slots(op.path);
  if(pathParams.length!==keys.length || keys.some(k=>!pathParams.some((p:Wiki.Payload)=>p.name===k)))
    return {gap:'路径参数与契约声明不完整，交接待确认。'};
  const prefix=client.bodyKey?client.bodyKey+'.':'';
  if(prefix && !binding.byField.has(client.bodyKey)) return {gap:'实际请求外层字段与可解析的契约不一致。'};
  return {client,op,binding,prefix,
    refs:clean([...binding.cap.evidence_ids,...cite(b,repo,base.ref,base.registrationRef,
      client.ref,client.baseRef,client.unwrapRef,call.ref),
      ...cite(b,binding.repo,server.ref,pathParams.map((p:Wiki.Payload)=>p.ref))])};
}

function componentLinks({entries,facts}:Wiki.Payload,route:Wiki.Payload) {
  const choices=entries.filter((e:Wiki.Payload)=>routeShape(e.route.path)===routeShape(route.path));
  if(choices.length!==1) return [];
  return facts.links.filter((l:Wiki.Payload)=>l.reachable && l.label && routeShape(l.target)===routeShape(route.path));
}

function decorate(site:Wiki.Payload,entry:Wiki.Payload,action:Wiki.Payload) {
  const {cap,form,route}=entry;
  const links=componentLinks(site,route);
  const labels=clean(links.map((l:Wiki.Payload)=>l.label));
  const button=action?.label??form?.submit?.label;
  const original=cap.name;
  const title=only(labels);
  cap.name=title || (button ? original+' · '+button : original);
  cap.aliases=clean([...cap.aliases,original,button,...labels]).filter(x=>x!==cap.name);
  cap.entries=clean([...labels.map(label=>label+' → '+route.path),route.path]);
  cap.evidence_ids=clean([...cap.evidence_ids,...cite(site.b,site.repo,links.map((l:Wiki.Payload)=>l.ref),
    ...links.map((l:Wiki.Payload)=>l.reachRefs??[]),action?.labelRef,form?.submit?.ref)]);
  return {links,button,title};
}

const isForwarded=(client:Wiki.Payload,action:Wiki.Payload)=>!!action?.groupValueRef && Number.isInteger(client.payloadIndex)
  && client.payloadIndex===action.groupValueIndex;

function routeSources(match:Wiki.Payload,action:Wiki.Payload,path:string) {
  return slots(match.op.path).map((_slot,i)=>only((action?.routeArguments??[]).filter((a:Wiki.Payload)=>
    a.index===match.client.pathParamIndexes?.[i] && a.field===match.client.pathParamFields?.[i]
      && params(path).includes(a.param))));
}

function materializeInteraction(site:Wiki.Payload,behavior:Wiki.Payload,match:Wiki.Payload,form?:Wiki.Payload,action?:Wiki.Payload) {
  const {b,repo}=site;
  const {binding,op,client,prefix}=match;
  const fields=prefix ? op.fields.filter((f:Wiki.Payload)=>f.within===client.bodyKey) : op.fields.filter((f:Wiki.Payload)=>!f.within);
  const mapping=[];
  const evidence=[...match.refs];
  const notes=['静态匹配到契约，服务实现、真实响应及最终写入均未核实。'];
  if (prefix) mapping.push('请求外层字段 '+client.bodyKey);
  for(const f of fields) {
    const input=f.name.slice(prefix.length);
    const control=form?.fields.find((x:Wiki.Payload)=>x.field===input && x.grouped!==false);
    if(!control || !isForwarded(client,action!)) continue;
    const rule=binding.byField.get(f.name);
    mapping.push((control.label||input)+' → '+f.name);
    evidence.push(...cite(b,repo,control.ref,action!.groupValueRef),...rule.evidence_ids);
  }
  if (form && !isForwarded(client,action!)) notes.push('未证明表单值如何转换到请求体，同名字段不自动对应。');
  const statuses=op.responses.map((r:Wiki.Payload)=>r.status);
  const correlation=slots(op.path).map((s,i)=>'路径参数 '+slots(client.path)[i]+' → '+s);
  if(action) routeSources(match,action,behavior.entry).forEach((arg,i)=>{
    if(!arg) notes.push('未确认请求路径中 '+slots(op.path)[i]+' 与入口数据的关系。');
    else {
      evidence.push(...cite(b,repo,arg.ref));
      correlation[i]='入口参数 '+arg.param+' → 请求路径 '+slots(op.path)[i];
    }
  });
  if(!correlation.length && !action?.success?.carry) notes.push('未追到响应与后续操作共用的业务标识。');
  if(action?.success?.carry) correlation.push('导航取值 '+action.success.carry);
  const item=b.add('interactions','X.'+key(behavior.id,op.verb,op.path),{
    behavior_id:behavior.id,sender:site.b.k.capabilities.find((c:Wiki.Rows["capabilities"])=>c.id===behavior.capability_id).name,
    receiver:binding.repo+' 所声明的接口',operation:op.verb+' '+op.path+' · '+op.id,
    mode:'sync',correlation,mapping:clean(mapping),rule_ids:ids(binding.rules),
    result:statuses.length?'契约列出 HTTP '+statuses.join('、')+'，未运行确认。':'未识别响应声明。'
  },[...evidence,...cite(b,repo,action?.success?.ref),...cite(b,binding.repo,op.responses.map((r:Wiki.Payload)=>r.ref))],notes);
  relation(b,behavior.capability_id,binding.cap.id,'calls_contract',
    '按服务基址、方法和路径模板关联到 '+op.id,match.refs,notes);
  return item;
}

function contextFor(site:Wiki.Payload,entry:Wiki.Payload,action:Wiki.Payload,links:Wiki.Payload) {
  const {b,repo}=site,{route,cap}=entry;
  const condition=action.condition;
  const guards=route.conditions??[];
  const protocol=(route.guardRedirects??[]).map((p:string)=>'守卫存在重定向到 '+p+' 的分支');
  const locators=links.map((l:Wiki.Payload)=>(l.sourceRoute?l.sourceRoute+' → ':'')+l.label+' · '+
    (l.conditions.length?'可见条件 '+l.conditions.join(' 且 '):'入口见模板')+
    (l.value && params(route.path).length===1?'，目标参数 '+params(route.path)[0]+' 取自 '+l.value:''));
  const prerequisites=params(route.path).map(p=>'路由包含参数 '+p);
  if (condition?.param) prerequisites.push(condition.param+(condition.present?' 取真值时调用此分支':' 不存在或取假值时调用此分支'));
  if (condition?.segment) prerequisites.push('入口末段'+(condition.present?'等于 ':'不等于 ')+condition.segment);
  const evidence=[...cap.evidence_ids,...cite(b,repo,condition?.sourceRef,condition?.ref,
    ...links.map((l:Wiki.Payload)=>l.conditionRefs??[]))];
  const details=clean([...guards,...protocol]);
  const gap=['实际角色、配置与可见性待核实。'];
  if (!links.length) gap.push('未确认可点击的上游入口，路由声明仅作定位线索。');
  return b.add('contexts','C.'+key(cap.id),{
    actor:'符合该入口条件的操作人员',configuration:details,prerequisites:clean([...prerequisites,...locators])
  },evidence,gap);
}

function objectFor(site:Wiki.Payload,entry:Wiki.Payload,match:Wiki.Payload,action:Wiki.Payload) {
  const {b,repo}=site;
  const {cap,form,route}=entry;
  const name=match.client?.bodyKey || form.schema || form.name;
  const id='O.'+key(repo,form.ref.path,form.name);
  const existing=b.k.objects.find((o:Wiki.Rows["objects"])=>o.id===id);
  const identity=clean([...params(route.path),action.success?.carry]);
  const refs=[...cap.evidence_ids,...cite(b,repo,form.ref,action.success?.ref,match.client?.ref)];
  if(existing){
    if(identity.length) existing.identity=clean([...existing.identity,...identity]);
    existing.evidence_ids=clean([...existing.evidence_ids,...refs]);
    return existing;
  }
  return b.add('objects',id,{name:name+'（表单关联对象）',
    identity:identity.length?identity:['业务主键未确认'],states:[]},refs,
    ['当前只识别同一表单的输入与关联线索，数据主键和业务状态迁移待核实。']);
}

function deriveForm(site:Wiki.Payload,entry:Wiki.Payload) {
  const {b,repo}=site, {cap,route,form}=entry;
  const action=form && selectAction(route,form);
  const {button,links,title}=decorate(site,entry,action);
  if(!form || !button || !action?.call || !form.submit || !form.fields?.length) {
    if(form) cap.gaps.push('没有唯一可定位的提交动作、输入或条件分支，仅盘点。');
    return null;
  }
  const match=contractFor(site,action.call);
  if(match.gap) cap.gaps.push(match.gap);
  const context=contextFor(site,entry,action,links);
  const object=objectFor(site,entry,match,action);
  const base={capability_id:cap.id,context_id:context.id,object_id:object.id,entry:route.path,
    before:'页面已载入，当前路由分支适用',rule_ids:ids(entry.rules)};
  const proof=clean([...context.evidence_ids,...cite(b,repo,form.ref,form.rootRef,form.submit.ref,
    form.submit.fieldsetRef,action.call.ref,action.ref,form.fields.flatMap((f:Wiki.Payload)=>[f.ref,f.labelRef]))]);
  const branch=(kind:string,fields:Wiki.Payload,when:string,what:string|null,extra:string[]=[],gaps:string[]=[])=>b.add('behaviors','B.'+key(cap.id,kind),{
    ...base,...fields,observations:what?[{where:route.path,when,what,
      refs:clean(extra.length?extra:cite(b,repo,form.submit.ref))}]:[]
  },[...proof,...extra],gaps);
  cap.depth='detailed';
  if(match.op) {
    if(match.op.tags?.length) cap.feature_path=['契约分组 · '+match.op.tags[0]];
    cap.aliases=clean([...cap.aliases,match.op.summary,match.op.id]);
    cap.evidence_ids=clean([...cap.evidence_ids,...match.refs]);
    if(!title && match.op.summary) cap.name=match.op.summary+' · '+button;
  }
  const start=only(clean(links.map((l:Wiki.Payload)=>l.sourceRoute||(l.bootstrap?'应用布局':'上游入口（具体页面待核实）'))));
  const opened=links.length && branch('entry',{
    entry:start||'多个上游入口',rule_ids:[],
    before:'可见 '+clean(links.map((l:Wiki.Payload)=>l.label)).join(' 或 ')+' 入口，符合路由访问条件',
    input:params(route.path).join('、')||'沿用当前页面上下文',
    action:'从 '+clean(links.map((l:Wiki.Payload)=>l.label)).join(' 或 ')+' 进入 '+route.path,
    after:'页面包含表单与 '+button+' 控件'
  },'入口可见、路由条件满足且组件加载后','可定位 '+button+' 及表单控件');
  const visible=clean(form.fields.map((f:Wiki.Payload)=>f.label||f.field));
  const outcome=action.success;
  const fields='表单输入包括 '+visible.join('、');
  const submit=branch('submit',{
    input:fields,action:'点击 '+button,
    after:outcome?'正常返回分支触发导航，目标页面是否可见待核实':'提交后的可见结果未确认'
  },'请求正常返回时',outcome?'触发导航到 '+outcome.target:null,
  cite(b,repo,outcome?.triggerRef,outcome?.ref),['提交动作或跳转不能证明业务结果已保存。',...(!outcome?['未确认用户可见反馈。']:[])]);
  if(match.op) materializeInteraction(site,submit,match,form,action);
  const disabled=form.submit.disabled || form.submit.fieldsetDisabled;
  let blocked,failed;
  if(disabled){
    const invalid=[form.name+'().invalid()',form.name+'.invalid','!'+form.name+'.valid']
      .includes(disabled.replace(/\s+/g,''));
    const required=clean(form.rules.filter((r:Wiki.Payload)=>r.kind==='required').map((r:Wiki.Payload)=>r.field));
    const condition=invalid?'表单无效':disabled+' 为真';
    const input=invalid && required.length?'必填项包括 '+required.join('、'):condition;
    blocked=branch('disabled',{input,action:'表单根据绑定条件禁用 '+button,after:'此控件处于禁用状态'},
      condition,(form.submit.disabled?'按钮':'表单控件组')+'禁用',clean([...cite(b,repo,form.submit.fieldsetRef,form.submit.ref),...refs(entry.rules)]),
      invalid?[]:['尚未确认该绑定取值的全部触发条件。']);
  }
  if(action.failure) {
    const binding=action.failure.bindingRef;
    failed=branch('error',{input:'请求进入异常处理分支',action:'页面处理提交错误',after:'业务结果未确认'},
      '提交失败',binding?'错误值传给页面展示组件，具体文案未确认':null,
      cite(b,repo,action.failure.ref,binding),['不能据此认定服务端一定没有写入。',...(!binding?['未确认用户可见反馈。']:[])]);
  }
  return {entry,match,action,opened,submit,blocked,failed,object,context};
}
function member(match:Wiki.Payload,name:string) {
  const field=[match.client.unwrapKey,name].filter(Boolean).join('.');
  const hits=match.op.responses.flatMap((response:Wiki.Payload)=>
    (response.members??[]).filter((m:Wiki.Payload)=>m.name===field).map((m:Wiki.Payload)=>({...m,response:response.ref})));
  return only(hits);
}

function recall(site:Wiki.Payload,model:Wiki.Payload) {
  const {b,repo,facts,entries}=site, {action,match,entry,opened,object}=model;
  const stop=(reason:string)=>{ model.stopped=reason; };
  const to=action.success;
  if(!opened) return stop('尚未定位上游可见入口');
  if(!match.op) return stop('没有唯一的契约匹配');
  if(!to?.carry) return stop('未追到从正常响应取值的后续导航');
  if(!['POST','PUT','PATCH'].includes(match.op.verb)) return stop('未识别支持的提交方法');
  const writeArgs=routeSources(match,action,entry.route.path);
  if(writeArgs.some(a=>!a)) return stop('未确认提交路径参数来自入口所选对象');
  const target=only(entries.filter((e:Wiki.Payload)=>e.route.path===to.target));
  const id=only(params(to.target));
  // Require a value from the service result, and the same identifier in the
  // receiving route, read call, and both contracts in one service namespace.
  if(!target || !id || to.carry.split('.').at(-1)!==id) return stop('后续页面或接收标识不唯一');
  const read=only(facts.reads.filter((r:Wiki.Payload)=>r.component===target.route.component && r.param===id));
  if(!read) return stop('未能唯一定位按该标识读取并展示结果的操作');
  const get=contractFor(site,{service:read.service,method:read.method,ref:read.callRef});
  if(!get.op || get.op.verb!=='GET' || get.binding.repo!==match.binding.repo ||
    get.op.ref.path!==match.op.ref.path || only(slots(get.op.path))!==id ||
    !Number.isInteger(read.argIndex) || only(get.client.pathParamIndexes??[])!==read.argIndex ||
    only(get.client.pathParamFields??[])) return stop('回查请求的来源、路径实参或契约不匹配');
  const writeIdentifier=member(match,id),readIdentifier=member(get,id);
  if(!writeIdentifier || !readIdentifier ||
      writeIdentifier.definitionRef.anchor!==readIdentifier.definitionRef.anchor)
    return stop('未证明提交与回查响应中的标识来自同一字段声明');
  // Navigation follows the returned key. A detail screen may display
  // server-generated attributes that were never submitted by the user.
  if(!isForwarded(match.client,action))return stop('未确认表单输入传入提交请求');
  const fields=clean(read.fields.filter((name:string)=>member(get,name)));
  if(!fields.length)return stop('未追到读取结果与页面字段绑定');
  const members=[writeIdentifier,readIdentifier,...fields.map(name=>member(get,name))];
  const evidence=clean([...get.refs,...match.refs,...target.cap.evidence_ids,
    ...cite(b,repo,read.ref,read.callRef,read.viewRefs,to.ref,action.groupValueRef,writeArgs.map(a=>a!.ref)),
    ...cite(b,get.binding.repo,...members.map(m=>[m!.ref,m!.definitionRef,m!.response]))]);
  const readKey=key(get.binding.cap.id,target.cap.id,id,fields,'read');
  const readCapId='read.'+readKey;
  const earlier=b.k.behaviors.find((v:Wiki.Rows["behaviors"])=>v.id==='B.'+readKey);
  const shared=b.k.objects.find((o:Wiki.Rows["objects"])=>o.id==='O.'+key(get.binding.cap.id,id));
  const linkRead=(objectId:string)=>{
    relation(b,entry.cap.id,readCapId,'data_consumer',
      '用 '+to.carry+' 导航到 '+to.target+'，按 '+id+' 回查并显示 '+fields.join('、'),evidence);
    if (!b.k.relations.some((r:Wiki.Rows["relations"])=>r.from_id===object.id && r.to_id===objectId && r.kind==='linked_by_identifier'))
      relation(b,object.id,objectId,'linked_by_identifier','提交与回查用 '+id+' 关联',evidence);
  };
  if(earlier) {
    linkRead(earlier.object_id);
    return earlier;
  }
  const readEvidence=clean([...get.refs,...cite(b,repo,target.route.ref,read.ref,read.callRef,read.viewRefs),
    ...cite(b,get.binding.repo,...members.slice(1).map(m=>[m!.ref,m!.definitionRef,m!.response]))]);
  const readCap=b.add('capabilities',readCapId,{name:get.op.summary||get.op.id,
    domain:target.cap.domain,feature_path:get.op.tags?.length?['契约分组 · '+get.op.tags[0]]:target.cap.feature_path,
    entries:[to.target],aliases:[get.op.id],
    depth:'detailed'},readEvidence);
  const value=get.client.unwrapKey||target.cap.name;
  const ctx=b.add('contexts','C.'+readKey,{
    actor:'可访问目标路由的操作人员',configuration:target.route.conditions??[],
    prerequisites:['目标页面按路由参数 '+id+' 加载详情'],
    data_dependencies:[{behavior_id:'B.'+readKey,kind:'input',data:id,source:'详情路由参数 '+id,
      refs:clean(cite(b,repo,target.route.ref,read.ref,read.callRef))}]
  },readEvidence,['实际访问条件和数据加载仍待核实。']);
  const readObject='O.'+key(get.binding.cap.id,id);
  if(!shared) b.add('objects',readObject,
    {name:value+'（回查对象）',identity:[id],states:[]},readEvidence,['读取到对象不能证明业务状态迁移。']);
  const row=b.add('behaviors','B.'+readKey,{
    capability_id:readCap.id,context_id:ctx.id,object_id:readObject,entry:to.target,
    before:ctx.prerequisites[0],input:'路径中的 '+id,rule_ids:[],
    action:'详情页按 '+id+' 读取并展示 '+fields.join('、'),
    observations:[{where:to.target,when:'读取成功且对应内容可见',what:'页面绑定了 '+fields.join('、'),
      outcome:'success',refs:clean(cite(b,repo,read.viewRefs))}],
    after:'读取结果绑定到详情页'
  },readEvidence,['页面字段绑定不能证明实际保存结果。']);
  const check=materializeInteraction(site,row,get);
  check.correlation.push('详情路由提供 '+id);
  check.mapping.push('回查与页面绑定 '+fields.join('、'));
  linkRead(readObject);
  return row;
}

function assembleJourney(site:Wiki.Payload,model:Wiki.Payload,read:Wiki.Payload) {
  const {entry,action,opened,submit,blocked,failed}=model;
  const {cap}=entry;
  const openNext=[{when:'填妥输入且允许提交',to_step:'submit'}];
  const sendNext=[{when:'收到正常响应并按返回标识进入详情',to_step:'check'}];
  const step=(step_id:string,b:Wiki.Payload,carry:string[]=[],next:Wiki.Payload[]=[])=>({step_id,behavior_id:b.id,carry,next});
  const steps=[step('enter',opened,[],openNext),
    step('submit',submit,[action.success.carry],sendNext),step('check',read)];
  // A fieldset bound to "pending" is not evidence of a pre-submit validation branch.
  if(blocked && entry.form.submit.disabled){
    openNext.push({when:blocked.observations[0].when,to_step:'blocked'});
    steps.push(step('blocked',blocked));
  }
  if(failed) {
    sendNext.push({when:'请求进入异常处理',to_step:'error'});
    steps.push(step('error',failed));
  }
  site.b.add('journeys','J.'+key(cap.id,read.id),{
    goal:cap.name+' · 提交后进入详情',start:opened.action,steps,end:read.action
  },refs([opened,submit,read,failed,blocked].filter(Boolean)),
    ['该路径由入口、事件、响应标识和模板绑定推断，未观察实际运行结果。']);
}

function associate(site:Wiki.Payload,models:Wiki.Payload[]) {
  const {b}=site;
  for (const [n,left] of models.entries()) for (const right of models.slice(n+1)) {
    const a=left.entry,z=right.entry;
    if(a.form.ref.path===z.form.ref.path && a.form.name===z.form.name)
      relation(b,a.cap.id,z.cap.id,'shared_form',
        '两个入口复用同一表单声明，入口条件和请求约束可能不同。',refs([a.cap,z.cap]));
    const common=a.rules.filter((r:Wiki.Rows["rules"])=>z.rules.includes(r) && !Object.hasOwn(r.field!,'initial_value'));
    if(common.length) relation(b,a.cap.id,z.cap.id,'shared_rule',
      '共用同一声明中的校验规则，涉及 '+unique(common.map((r:Wiki.Payload)=>r.subject)).join('、'),
      [...refs([a.cap,z.cap,...common]),...cite(b,site.repo,a.form.ref,z.form.ref)]);
    if(!left.match.op || !right.match.op) continue;
    const shared=left.match.binding.rules.filter((r:Wiki.Rows["rules"])=>right.match.binding.rules.includes(r));
    if(shared.length) relation(b,a.cap.id,z.cap.id,'shared_contract',
      '请求共同引用 '+unique(shared.map((x:Wiki.Payload)=>x.subject)).join('、'),
      [...left.match.refs,...right.match.refs,...refs(shared)]);
  }
}

export function deriveGeneral(bundle:Wiki.Builder,result:Wiki.Payload,coverage:Record<string,Wiki.Coverage>) {
  const contracts=Object.entries(result).flatMap(([repo,r])=>
    r.facts.operations?r.entries.map((entry:Wiki.Payload)=>({...entry,repo})):[]);
  for(const [repo,{facts,entries}] of Object.entries(result)) {
    if(!facts.routes) continue;
    const site={repo,facts,entries,contracts,b:bundle};
    const models=entries.map((entry:Wiki.Payload)=>deriveForm(site,entry)).filter(Boolean);
    associate(site,models);
    const traced=[];
    for(const model of models) {
      const check=recall(site,model);
      if(check) assembleJourney(site,model,check);
      else model.entry.cap.gaps.push(model.stopped+'，仅保留局部操作。');
      traced.push({route:model.entry.route.path,id:model.entry.cap.id,
        operation:model.match.op?.id??null,readback:check?.entry??null,stopped:model.stopped??null});
    }
    coverage[repo].traced=traced;
  }
  if(!bundle.k.journeys.length)
    bundle.k.gaps.push('自动分析未核实完整的操作与回查路径，不能据此推断不存在业务流程。');
}
