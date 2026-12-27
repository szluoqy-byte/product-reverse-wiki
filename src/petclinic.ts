import type * as Wiki from '../shared/knowledge.ts';
// Petclinic-specific vocabulary and binding checks. A label alone never creates a behavior.
import {unique} from './source.ts';
import {relation} from './inventory.ts';
import {matchOperation} from './openapi.ts';

const fieldNames:Record<string,string> = {date:'日期',description:'描述',lastName:'姓氏'};
export const fieldLabel = (name:string) => Object.hasOwn(fieldNames,name) ? fieldNames[name]+'（'+name+'）' : name;

export const labels = [
  ['owner.find','/owners','OwnerListComponent','查找主人','主人管理',['搜索主人']],
  ['owner.view','/owners/:id','OwnerDetailComponent','查看主人详情','主人管理',[]],
  ['visit.create','/pets/:id/visits/add','VisitAddComponent','新增就诊','就诊管理',['新增就诊记录','登记就诊']],
  ['visit.edit','/visits/:id/edit','VisitEditComponent','编辑就诊','就诊管理',['修改就诊']]
].map(([id,path,component,name,domain,aliases])=>({id,path,component,name,domain,aliases}));

const app='src/app/';
const component = (dir:string,ext:string='html')=>app+dir+'/'+dir.split('/').at(-1)+'.component.'+ext;
const search=component('owners/owner-list'), detail=component('owners/owner-detail');
const pets=component('pets/pet-list'), list=component('visits/visit-list');
const tsFile=(html:string)=>html.replace(/\.html$/,'.ts');
const ids=(rows:Wiki.Payload[])=>rows.map(row=>row.id);
const refs=(rows:Wiki.Payload[])=>unique(rows.flatMap(row=>row.evidence_ids));
const one=(items:Wiki.Payload[])=>items.length===1?items[0]:null;

// These three identities are shared across the scope of the selected Petclinic
// flow. Keep the business key separate from the page or transient UI state.
function objectFor(bundle:Wiki.Builder,kind:string,identity:string[],evidence:string[]) {
  const id='O.'+kind;
  const existing=bundle.k.objects.find(o=>o.id===id);
  if(existing){
    existing.identity=unique([...existing.identity,...identity]);
    existing.evidence_ids=unique([...existing.evidence_ids,...evidence]);
    return existing;
  }
  return bundle.add('objects',id,{name:{owner:'主人',pet:'宠物',visit:'就诊记录'}[kind]!,identity,states:[]},
    evidence,['已定位业务标识，未确认完整业务状态迁移。']);
}

// Narrow source checks complement the AST adapters. Match only the selected files,
// strip comments while preserving line offsets, and report unsupported variants as gaps.
function probe(project:Wiki.Project,bundle:Wiki.Builder,repo:string) {
  const cache=new Map();
  return (path:string,anchor:string,pattern:RegExp)=>{
    const raw=project.sources[repo].files.get(path);
    if (!raw) return null;
    if (!cache.has(path)) {
      const comments=path.endsWith('.html')?/<!--[\s\S]*?-->/g:/\/\*[\s\S]*?\*\/|^\s*\/\/[^\n]*/gm;
      cache.set(path,raw.replace(comments,m=>m.replace(/[^\r\n]/g,' ')));
    }
    const text=cache.get(path), match=pattern.exec(text);
    if (!match) return null;
    const start=text.slice(0,match.index).split('\n').length;
    const end=start+match[0].trimEnd().split('\n').length-1;
    return {id:bundle.cite(repo,{path,start,end,anchor}),match};
  };
}

function visitAPI(c:Wiki.Payload,entry:Wiki.Payload) {
  const {form,cap}=entry;
  const client=form.call && one(c.web.facts.calls.filter((x:Wiki.Payload)=>
    x.service===form.call.service && x.method===form.call.method));
  const base=c.w('src/environments/environment.ts','REST_API_URL',/\bREST_API_URL\s*:\s*['"]([^'"]+)['"]/);
  const gap=(reason:string)=>{cap.gaps.push(reason);return null};
  if(!client?.path || !base || client.service!=='VisitService')
    return gap('客户端或服务基址无法唯一还原，未连接接口。');
  const candidates=c.api.entries.filter(({op}:Wiki.Payload)=>op.servers?.some((s:Wiki.Payload)=>
    s.url.replace(/\/+$/,'')===base.match[1].replace(/\/+$/,'')));
  const op=matchOperation(candidates.map((x:Wiki.Payload)=>x.op),client.verb,client.path);
  if(!op) return gap('未找到同基址、同方法、同路径模板的唯一契约，未连接接口。');
  const target=candidates.find((v:Wiki.Payload)=>v.op===op);
  const server=op.servers.find((s:Wiki.Payload)=>s.url.replace(/\/+$/,'')===base.match[1].replace(/\/+$/,''));
  const params=op.parameters.filter((p:Wiki.Payload)=>p.in==='path');
  const keys=[...client.path.matchAll(/\{(\w+)\}/g)].map(m=>m[1]);
  if (keys.length!==params.length || keys.some(k=>!params.some((p:Wiki.Payload)=>p.name===k)))
    return gap('请求标识与契约路径参数不一致，无法确认关联。');
  const cite=[base.id,c.aRef(server.ref),c.wRef(client.ref),c.wRef(form.call.ref),
    ...target.cap.evidence_ids,...params.map((p:Wiki.Payload)=>c.aRef(p.ref))];
  const add=cap.id==='visit.create';
  const fieldFlow=add
    ? keys.join('/')==='ownerId/petId' && c.w(client.ref.path,'路径标识',/const ownerId = visit\.pet\.ownerId;\s*const petId = visit\.pet\.id;/)
    : keys.join('/')==='visitId' && c.w(form.ref.path,'就诊标识',/id:\s*this\.loadedVisit\(\)\.id,[\s\S]{0,450}updateVisit\(visit\.id,\s*visit\)/);
  const mapping=[];
  const correlation=keys.map(k=>'路径参数 '+k);
  if(fieldFlow){
    cite.push(fieldFlow.id);
    mapping.push(add?'选中宠物的 ownerId、id 分别作为主人和宠物标识':'以载入记录的 id 定位就诊');
  }
  const date=c.w(form.ref.path,'日期序列化',/const \{\s*date,\s*description\s*\} = this\.visit\(\);\s*const visit = \{[^}]{0,450}date:\s*moment\(date\)\.format\(['"]([^'"]+)['"]\),\s*description\s*\}/);
  if(date){
    mapping.push('日期按 '+date.match[1]+' 格式化，描述随请求传递');
    cite.push(date.id);
  }
  const controller=add?'Owner':'Visit';
  const java='src/main/java/org/springframework/samples/petclinic/rest/controller/v1/'+controller+'RestControllerV1.java';
  const signature=add?'addVisitToOwner':'updateVisit';
  const handler=op.id===signature && c.a(java,signature,new RegExp(
    '(?:@PreAuthorize\\("hasRole\\(@roles\\.(\\w+)\\)"\\)\\s*)?@Override\\s*public ResponseEntity<VisitDto> '+
    signature+'\\([^)]*VisitFieldsDto[^)]*\\)\\s*\\{[\\s\\S]*?\\n    \\}'));
  const saved=handler && /clinicService\.saveVisit\(/.test(handler.match[0]);
  const role=saved && handler.match[1];
  const missing=['按版本内示例基址匹配，实际网关和部署未核实。'];
  if(!saved) missing.push('未定位到对应服务保存分支，只确认请求与契约。');
  if(!fieldFlow || !date) missing.push('部分提交字段来源未还原，标识和转换依据缺失。');
  if(handler) cite.push(handler.id);
  const statuses=op.responses.map((r:Wiki.Payload)=>r.status);
  const codes:Record<string,string>={CREATED:'201',NO_CONTENT:'204',OK:'200'};
  const success=handler && codes[handler.match[0].match(/saveVisit\([\s\S]*?HttpStatus\.(\w+)\)/)?.[1]];
  const result=(statuses.length?'契约列出 '+statuses.join('、')+'。':'契约未列出响应。')+
    (saved?'对应服务方法含保存调用'+(success?'，该分支返回 '+success:'')+'，实际写入结果未知。':'未核对接收端结果。');
  if(success && !statuses.includes(success) && !statuses.includes('2XX') && !statuses.includes('default'))
    missing.push('契约和实现存在差异。服务保存分支的 '+success+' 未在该操作的响应中列出，适用版本与客户端处理未知。');
  return {target,op,cite,role,missing,complete:!!(fieldFlow&&date&&saved),
    data:{sender:cap.name+'页面',receiver:'Petclinic REST',operation:op.verb+' '+op.path+' · '+op.id,
      mode:'sync',correlation,mapping,rule_ids:ids(target.rules),result}};
}

// An ID links the same business field across layers, not the constraints themselves.
// Require a matched request, explicit payload assignment and a bound form control.
function connectFields(c:Wiki.Payload,entry:Wiki.Payload,api:Wiki.Payload) {
  if(!api.complete) return;
  for(const field of ['date','description']){
    const control=entry.form.fields.find((f:Wiki.Payload)=>f.field===field);
    const contract=api.target.byField.get(field);
    if(!control || !contract) continue;
    const rules=entry.byField.get(field)??[];
    const fieldId='visit.'+field;
    contract.field.field_id=fieldId;
    for(const rule of rules) {
      rule.field.field_id=fieldId;
      if(c.b.k.relations.some((l:Wiki.Rows["relations"])=>l.kind==='maps_field' && l.from_id===rule.id && l.to_id===contract.id)) continue;
      relation(c.b,rule.id,contract.id,'maps_field',
        '通过 '+entry.cap.name+' 的提交对象关联请求字段 '+field+'，分别保留界面和契约约束',
        [c.wRef(control.ref),...api.cite,...rule.evidence_ids,...contract.evidence_ids]);
    }
  }
}

function formBehaviors(c:Wiki.Payload,entry:Wiki.Payload,opening:Wiki.Payload,ownerReady:boolean) {
  const {cap,form,rules}=entry;
  const create=cap.id==='visit.create';
  const key=create?'create':'edit';
  const skip=(message:string)=>{cap.gaps.push(message);return null};
  if (!form?.submit || !form.call || !form.fields.length) return skip('提交入口、控件或处理器缺少依据。');
  const api=visitAPI(c,entry);
  const evidence=[...cap.evidence_ids,c.wRef(form.ref),form.rootRef && c.wRef(form.rootRef),c.wRef(form.submit.ref),
    ...form.fields.flatMap((f:Wiki.Payload)=>[f.ref,f.labelRef].filter(Boolean).map(c.wRef))];
  const load=c.w(form.ref.path,'载入对象',create
    ? /params:\s*\(\) => this\.id\(\),[\s\S]{1,140}getPetById\(params\)[\s\S]{1,350}value\(\)\.ownerId[\s\S]{1,150}getOwnerById\(params\)/
    : /getVisitById\(params\)[\s\S]{1,380}value\(\)\.petId[\s\S]{1,130}getPetById\(params\)/);
  if (!load) return skip('未确认当前表单载入的业务对象。');
  evidence.push(load.id);
  const config=c.a('src/main/resources/application.properties','角色限制开关',/^petclinic\.security\.enable\s*=\s*(true|false)\s*$/m);
  const configuration=[];
  if(api?.role) configuration.push('服务方法声明角色条件 '+api.role+'，是否生效取决于配置');
  if(config) configuration.push('仓内默认 petclinic.security.enable='+config.match[1]);
  const context=c.b.add('contexts','C.'+key,{
    actor:'可访问该入口的操作人员',configuration,
    prerequisites:[create?'已存在可载入的宠物及对应主人':'已存在可载入的就诊及其宠物'],
    data_dependencies:[{behavior_id:create?'B.submit':'B.edit',kind:'input',data:create?'宠物标识':'就诊标识',
      source:'当前页面的路由参数',refs:[load.id]}]
  },[...evidence,...(opening?.evidence_ids??[]),...api?.cite??[],config?.id],
  ['实际账号权限与配置覆盖值未知。']);
  const object=objectFor(c.b,create?'pet':'visit',create?['宠物 id','所属主人 ownerId']:['就诊 id','关联宠物 petId'],
    [load.id,...api?.cite??[]]);
  const controls=form.fields.map((f:Wiki.Payload)=>f.label||f.field).join('、');
  const action='在'+cap.name+'页填写 '+controls+'，点击 '+form.submit.label;
  const shared={capability_id:cap.id,context_id:context.id,object_id:object.id,entry:cap.name+'页 · '+entry.route.path,
    before:context.prerequisites[0],rule_ids:ids(rules)};
  const branch=(id:string,input:string,act:string,when:string,what:string,after:string,extra:string[],gaps:string[]=[])=>c.b.add('behaviors',id,{
    ...shared,input,action:act,observations:[{where:cap.name+'页',when,what,refs:unique(extra.filter(Boolean))}],after
  },[...evidence,...extra],gaps);
  const returns=ownerReady && form.success?.target==='/owners/:id' &&
    form.success.expression.includes('this.currentOwner().id');
  const submit=branch(create?'B.submit':'B.edit','当前表单字段',action,
    '请求正常返回后',returns?'触发返回当前主人详情的导航':'页面后续反馈尚未确认',
    returns?'正常返回后导航到主人详情':'业务结果未知',
    [c.wRef(form.call.ref),...(returns?[c.wRef(form.success.ref),c.wRef(form.success.triggerRef)]:[])],
    ['正常返回不能单独证明数据已经保存。',...(!returns?['缺少返回详情的可靠连接。']:[])]);
  cap.depth='detailed';
  cap.evidence_ids=unique([...cap.evidence_ids,...evidence.filter(Boolean)]);
  cap.aliases=unique([...cap.aliases,form.submit.label]);
  if(opening) cap.entries=unique([opening.entry+' → '+opening.action,entry.route.path]);
  if(api) {
    connectFields(c,entry,api);
    c.b.add('interactions','X.'+key,{behavior_id:submit.id,...api.data},api.cite,api.missing);
    relation(c.b,cap.id,api.target.cap.id,'calls_contract','按服务基址、方法、路径模板和标识匹配 '+api.op.id,
      api.cite,api.missing);
  }
  let empty=null, failure=null;
  const required=form.rules.find((r:Wiki.Payload)=>r.field==='date' && r.kind==='required');
  if(required && form.fields.some((f:Wiki.Payload)=>f.field==='date') && form.submit.disabled===form.name+'().invalid()'){
    const dirty=c.w(form.submit.ref.path,'日期错误显示条件',
      /@if\s*\(visitForm\.date\(\)\.dirty\(\)\)[\s\S]{1,130}visitForm\.date\(\)\.errors\(\)[\s\S]{1,240}@case\s*\('required'\)\s*\{\s*([^}]+)\}/);
    const hint=dirty?'。字段已修改且出现必填错误时显示“'+dirty.match[1].trim()+'”':'';
    empty=branch(create?'B.empty':'B.edit.empty','日期为空','表单根据有效性控制 '+form.submit.label+' 按钮',
      '日期未填写',form.submit.label+' 禁用'+hint,'停留在当前表单',[c.wRef(required.ref),c.wRef(form.submit.ref),dirty?.id]);
  } else cap.gaps.push('未同时确认日期必填、控件及提交禁用条件，不推断空值可提交。');
  const display=c.w(form.ref.path,'提交错误展示',/errorMessage\s*=\s*computed\(\s*\(\)\s*=>\s*this\.submitError\(\)/);
  if (display && form.alert?.expression==='errorMessage()' && form.failure?.expression.includes('this.submitError.set(')) {
    failure=branch(create?'B.error':'B.edit.error','表单有效且提交进入异常处理','页面处理提交异常',
      '提交错误非空','页面警告区显示错误信息','保持可见错误，写入结果未知',
      [c.wRef(form.failure.ref),c.wRef(form.alert.ref),display.id],['不能据此推断一定没有保存。']);
  } else cap.gaps.push('提交错误到用户可见反馈的路径未完全确认。');
  return {submit,empty,failure,api,returns,ruleSet:rules};
}

// Each edge is conditional on production bindings on both sides of the hand-off.
function browse(c:Wiki.Payload,byID:Wiki.Payload) {
  const w=c.w;
  const find=byID.get('owner.find'), detailPage=byID.get('owner.view');
  const menu=w(app+'app.component.html','主人查询菜单',/>\s*Owners\s*<\/button>[\s\S]{0,160}routerLink="\/owners"[\s\S]{0,155}<span>\s*Search\s*<\/span>/);
  const input=w(search,'姓氏查询表单',/>Last name<\/label>[\s\S]{0,205}searchForm\.lastName[\s\S]{0,250}>Find Owner<\/button>/);
  const lookup=w(tsFile(search),'按姓氏筛选',/searchOwners\(params\)[\s\S]{0,240}this\.searchByLastName\(this\.search\(\)\.lastName\)/);
  const result=w(search,'查询列表与详情入口',/@for \(owner of owners; track owner\.id\)[\s\S]{0,180}routerLink="\/owners\/\{\{owner\.id\}\}"[\s\S]{0,160}owner\.lastName/);
  const owner=w(tsFile(detail),'载入主人',/params:\s*\(\) => this\.id\(\),\s*stream:[^\n]+getOwnerById\(params\)/);
  const panel=w(detail,'主人名下的宠物',/>Pets and Visits<\/h2>[\s\S]{0,110}@for \(pet of owner\(\)\.pets; track pet\.id\)\s*\{\s*<app-pet-list \[pet\]="pet"/);
  const petName=w(pets,'宠物名',/\{\{\s*pet\(\)\.name\s*\}\}/);
  const section=detailPage && owner && panel && petName;
  const flow:Wiki.Payload={section:!!section};
  function step(cap:Wiki.Feature,id:string,object:string,identity:string[],prerequisites:string[],inputs:string[],entry:string,action:string,when:string,what:string,anchors:Wiki.Payload[],rule_ids:string[]=[]) {
    const evidence=unique([...cap.evidence_ids,...anchors.map((a:Wiki.Payload)=>a.id)]);
    const ctx=c.b.add('contexts','C.'+id,{actor:'能访问该页面的操作人员',configuration:[],
      prerequisites},evidence,['账号与实际数据未验证。']);
    const obj=objectFor(c.b,object,identity,evidence);
    cap.depth='detailed';
    cap.entries=unique([entry,...cap.entries]);
    cap.evidence_ids=evidence;
    return c.b.add('behaviors','B.'+id,{
      capability_id:cap.id,context_id:ctx.id,object_id:obj.id,entry,
      before:prerequisites.join('，'),input:inputs.join('，'),action,rule_ids,
      observations:[{where:entry,when,what,refs:unique(anchors.map((a:Wiki.Payload)=>a.id))}],after:what
    },evidence);
  }
  if (find && menu && input && lookup && result){
    flow.search=step(find.cap,'search','owner',['主人 id'],['存在要查询的主人'],['主人姓氏'],
      'Owners → Search','在 Last name 输入姓氏，点击 Find Owner','查询到匹配记录','列表显示主人姓名，可点姓名进入详情',
      [menu,input,lookup,result],ids(find.rules));
  }
  if (section && result && flow.search) {
    flow.owner=step(detailPage.cap,'owner','owner',['主人 id'],['已查到目标主人'],['所选行的主人标识'],
      '主人查询结果','点击主人姓名，进入详情并查看 Pets and Visits','主人名下有宠物','可按宠物名找到对应行',
      [result,owner,panel,petName]);
  }
  if(!section) return flow;
  const button=w(pets,'为选中宠物新增',/\(click\)="addVisit\(pet\(\)\)">([^<>]+)<\/button>/);
  const go=w(tsFile(pets),'携带宠物 ID',/addVisit\(pet:\s*Pet\)\s*\{\s*this\.router\.navigate\(\['\/pets',\s*pet\.id,\s*'visits',\s*'add'\]\)/);
  const add=byID.get('visit.create');
  const target=w(component('visits/visit-add'),'核对主人与宠物',/>New Visit<\/h2>[\s\S]{0,520}currentPet\(\)\.name[\s\S]{0,240}currentOwner\(\)\.lastName/);
  if (button && go && add && target) {
    flow.open=step(add.cap,'open','pet',['宠物 id'],['主人详情已列出目标宠物'],['所选宠物的编号'],
      '主人详情 → Pets and Visits','在目标宠物行点击 '+button.match[1].trim(),'新增页加载出目标数据','New Visit 显示宠物名和主人姓名',
      [owner,panel,petName,button,go,target]);
  }
  const child=w(pets,'就诊列表数据来源',/<app-visit-list\s+\[visits\]="pet\(\)\.visits"/);
  const receive=w(tsFile(list),'就诊输入',/visits\s*=\s*input<Visit\[\][^;]+;[\s\S]{0,180}visitList\s*=\s*linkedSignal\(\(\)\s*=>\s*this\.visits\(\)/);
  const fields=w(list,'同一宠物名下的就诊日期和描述',/>Visit Date<\/th>\s*<th>Description<\/th>[\s\S]{0,220}@for \(visit of visitList\(\); track visit\.id\)[\s\S]{0,115}visit\.date[\s\S]{0,90}visit\.description/);
  if (child && receive && fields) {
    const cap=c.b.add('capabilities','visit.view',{name:'查看宠物就诊列表',domain:'就诊管理',feature_path:['就诊管理'],
      entries:[],depth:'detailed',aliases:['回查就诊','查看就诊记录']},[child.id,fields.id]);
    flow.read=step(cap,'read','visit',['关联宠物 petId','就诊 id'],['已进入主人详情并定位同一只宠物'],['宠物名下的就诊列表'],
      '主人详情 → Pets and Visits → 就诊列表','查看所选宠物的就诊列表',
      '对应列表存在该记录','列表列出 Visit Date 和 Description',[owner,panel,petName,child,receive,fields]);
    flow.read.gaps.push('日期与描述重复时无法仅凭两列区分记录。页面代码不能证明新记录一定可见。');
    const edit=byID.get('visit.edit');
    const editButton=w(list,'编辑已有就诊',/\(click\)="editVisit\(visit\)">([^<>]+)<\/button>/);
    const editNav=w(tsFile(list),'传递就诊标识',/editVisit\(visit:\s*Visit\)\s*\{\s*this\.router\.navigate\(\['\/visits',\s*visit\.id,\s*'edit'\]\)/);
    if (edit && editButton && editNav) {
      flow.edit=step(edit.cap,'openEdit','visit',['就诊 id'],['就诊列表存在目标记录'],['所选就诊行的标识'],
        '目标宠物的就诊列表','点击记录行的 '+editButton.match[1].trim(),'编辑入口被触发','按所选就诊标识导航到编辑页',
        [child,receive,fields,editButton,editNav]);
    }
  }
  return flow;
}

function addJourney(b:Wiki.Builder,flow:Wiki.Payload,creation:Wiki.Payload) {
  const {search,owner,open,read}=flow;
  if (!(search && owner && open && read && creation?.returns && creation.api?.complete)) {
    b.k.gaps.push('新增就诊从查询到回查的证据不完整，仅保留有依据的局部操作。');
    return;
  }
  const {submit,empty,failure,api}=creation;
  const step=(id:string,row:Wiki.Payload,carry:string[]=[],edges:[string,string][]=[])=>({step_id:id,behavior_id:row.id,carry,
    next:edges.map(([when,to_step])=>({when,to_step}))});
  const branches:[string,string][]=[['当前表单有效','submit']];
  const results:[string,string][]=[['请求正常返回，详情重新加载并定位同一只宠物','read']];
  if(empty) branches.push(['日期为空','invalid']);
  if(failure) results.push(['提交进入错误处理','error']);
  const steps=[
    step('search',search,['主人姓名和标识'],[['找到目标主人','owner']]),
    step('owner',owner,['主人标识','目标宠物名和标识'],[['主人名下有目标宠物','open']]),
    step('open',open,['同一宠物及其主人'],branches),
    step('submit',submit,['当前主人编号'],results),
    step('read',read)
  ];
  if(empty) steps.push(step('invalid',empty));
  if(failure) steps.push(step('error',failure));
  const rows=[search,owner,open,submit,read,empty,failure].filter(Boolean);
  b.add('journeys','J.create',{goal:'为已有宠物新增就诊并回查记录',start:'从 Owners → Search 进入主人查询',
    steps,end:'正常返回后进入主人详情，宠物行展示其就诊列表。'+(empty?'提交被禁用时停在表单。':'')+(failure?'请求异常时页面显示错误。':'')},
    [...refs(rows),...api.cite],['静态候选路径，未执行。提交与业务结果可见是不同观察点，未确认同名数据和刷新行为。']);
}

export function enrichPetclinic(project:Wiki.Project,b:Wiki.Builder,result:Wiki.Payload) {
  const {web,api}=result;
  const c={b,web,api,w:probe(project,b,'web'),a:probe(project,b,'api'),
    wRef:(ref:Wiki.SourceRef)=>b.cite('web',ref),aRef:(ref:Wiki.SourceRef)=>b.cite('api',ref)};
  const byID=new Map<string,Wiki.Payload>(web.entries.map((entry:Wiki.Payload)=>[entry.cap.id,entry] as const));
  const flow=browse(c,byID);
  const create=byID.get('visit.create'),edit=byID.get('visit.edit');
  const first=create && formBehaviors(c,create,flow.open,flow.section);
  const second=edit && formBehaviors(c,edit,flow.edit,flow.section);
  if(first && second) {
    const common=first.ruleSet.filter((r:Wiki.Payload)=>second.ruleSet.includes(r));
    if(common.length) relation(b,create.cap.id,edit.cap.id,'shared_rule',
      '新增和编辑引用同一表单校验声明，共用 '+unique(common.map((r:Wiki.Payload)=>r.subject)).join('、')+' 的部分约束',
      [c.wRef(create.form.ref),c.wRef(edit.form.ref),...refs(common)]);
    if(first.api && second.api) {
      const shared=first.api.target.rules.filter((r:Wiki.Payload)=>second.api!.target.rules.includes(r));
      if(shared.length) relation(b,create.cap.id,edit.cap.id,'shared_contract',
        '两个请求共享 '+shared.map((r:Wiki.Payload)=>r.subject).join('、')+' 的契约定义',
        [...first.api.cite,...second.api.cite,...refs(shared)]);
    }
  }
  if(first && flow.owner && flow.open)
    relation(b,'owner.view','visit.create','prerequisite','从主人名下的宠物行传入所选宠物标识',refs([flow.owner,flow.open]));
  if(first?.api?.complete && flow.read && first.returns)
    relation(b,'visit.create','visit.view','data_consumer','提交包含日期和描述，返回详情后列表展示同名字段，未见直接的记录身份关联',
      [...refs([flow.read,first.submit]),...first.api.cite],flow.read.gaps);
  addJourney(b,flow,first!);
}
