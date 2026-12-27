import type * as Wiki from '../shared/knowledge.ts';
import {digest,unique} from './source.ts';
import {analyzeAngular} from './angular.ts';
import {analyzeOpenAPI} from './openapi.ts';
import {analyzeNavigation} from './navigation.ts';
import {analyzeReactive} from './reactive.ts';

const short = (value:unknown) => digest(value).slice(0,12);

function angularRule(row:Wiki.Payload):[string,Wiki.Payload]|null {
  const n=row.value;
  switch(row.kind) {
    case 'required': return ['必填',{required:true}];
    case 'notBlank': return ['不能只填空白字符',{allow_blank:false}];
    case 'minLength': return ['最少 '+n+' 个字符',{min_length:n}];
    case 'maxLength': return ['最多 '+n+' 个字符',{max_length:n}];
    default: return null;
  }
}

function contractRule(field:Wiki.Payload):[string,Wiki.Payload] {
  const data:Wiki.Payload = {required:field.required};
  const text = [field.required ? '请求体中必填' : '未列入请求体必填字段'];
  for (const [key,prop,title] of [['type','value_type','类型'],['format','format','格式'],
    ['minLength','min_length','最短长度'],['maxLength','max_length','最长长度']]) {
    if(field[key]===undefined) continue;
    text.push(title+' '+field[key]);
    data[prop]=field[key];
  }
  return [text.join('，'),data];
}

export function relation(bundle:Wiki.Builder,from:string,to:string,kind:string,reason:string,refs:string[],gaps:string[]=[]) {
  return bundle.add('relations','L.'+short([from,to,kind]),{
    from_id:from,to_id:to,kind,reason
  },refs,gaps);
}

// Identity of shared rules uses the declaration, never the field name by itself.
function indexRules(bundle:Wiki.Builder) {
  const rules=new Map();
  return (cap:Wiki.Payload,key:unknown[],props:Wiki.Payload,ids:string[],uses:Wiki.Payload)=>{
    const id='R.'+short(key);
    if (!rules.has(id)) rules.set(id,bundle.add('rules',id,props as Omit<Wiki.Rule,keyof Wiki.Metadata>,ids,[],'direct'));
    const rule=rules.get(id);
    if(uses.some((r:Wiki.Payload)=>r.id===id)) return rule;
    uses.push(rule);
    relation(bundle,cap.id,id,'uses_rule',cap.name+' 引用 '+rule.subject+' 的约束',
      [...cap.evidence_ids,...ids]);
    return rule;
  };
}

function webEntries(bundle:Wiki.Builder,repo:string,facts:Wiki.Payload,labels:Wiki.Payload,saveRule:ReturnType<typeof indexRules>,label:(s:string)=>string) {
  const seen=new Set();
  const cite=(ref:Wiki.SourceRef)=>bundle.cite(repo,ref);
  const entries=[];
  for (const route of facts.routes) {
    if (!route.component || route.path.includes('**') || route.redirect) continue;
    const {component,path}=route;
    const key=short([repo,component,path]);
    if(seen.has(key)) {
      bundle.k.gaps.push(repo+' 存在重复路由定义 '+path+'，仅显示一个入口候选');
      continue;
    }
    seen.add(key);
    const specialized=labels.find((l:Wiki.Payload)=>l.component===component && l.path===path);
    const domain=specialized?.domain ?? '界面入口 · '+repo;
    const name=specialized?.name ?? component.replace(/Component$/,'').replace(/([a-z])([A-Z])/g,'$1 $2');
    const evidence=[route.ref,...(route.parents??[]),...(route.guardRefs??[]),route.componentRef].filter(Boolean).map(cite);
    const cap=bundle.add('capabilities',specialized?.id??'ui.'+key,{
      name,domain,feature_path:[domain],aliases:unique([component,...specialized?.aliases??[]]),
      entries:[path],depth:'inventory'
    },evidence,route.conditions?.length?['路由有条件，实际可用性未核实']:[]);
    const forms=facts.forms.filter((f:Wiki.Payload)=>f.component===component);
    const form=forms.length===1?forms[0]:null;
    const rules:string[]=[],byField=new Map();
    const rememberField=(name:string,rule:Wiki.Payload)=>{
      if (!byField.has(name)) byField.set(name,[]);
      byField.get(name).push(rule);
    };
    if(forms.length>1) cap.gaps.push('多个表单，未判定入口和目标表单的关系');
    if(form) {
      for (const row of form.rules) {
        const pair=angularRule(row);
        if (!pair) continue;
        const [effect,props]=pair;
        const origin=[repo,row.ref.path,form.schema??form.component,row.field];
        const refs=[row.ref,row.definitionRef].filter(Boolean).map(cite);
        const field_id='F.'+short(origin);
        const trigger='使用 '+(form.schema??form.component)+' 校验时';
        const rule=saveRule(cap,[...origin,row.kind],{
          subject:label(row.field),when:trigger,layer:'界面',effect,
          field:{field_id,...props}
        },refs,rules);
        rememberField(row.field,rule);
      }
      // Initial values belong to a concrete form, not to all users of its validators.
      for(const initial of form.initial??[]) {
        const rule=saveRule(cap,[repo,form.ref.path,form.name,initial.field,'initial'],{
          subject:label(initial.field),when:'表单模型初始化，尚未载入外部数据',layer:'界面',
          effect:'声明的初值为 '+JSON.stringify(initial.value),field:{
            field_id:'F.'+short([repo,form.ref.path,form.name,initial.field]),initial_value:initial.value
          }
        },[cite(initial.ref)],rules);
        rememberField(initial.field,rule);
      }
      for(const link of bundle.k.relations.filter(l=>l.from_id===cap.id && l.kind==='uses_rule'))
        link.evidence_ids=unique([...link.evidence_ids,cite(form.ref)]);
    }
    entries.push({route,cap,form,rules,byField});
  }
  return entries;
}

function apiEntries(bundle:Wiki.Builder,repo:string,facts:Wiki.Payload,saveRule:ReturnType<typeof indexRules>,label:(s:string)=>string) {
  const cite=(ref:Wiki.SourceRef)=>bundle.cite(repo,ref);
  return facts.operations.map((op:Wiki.Payload)=>{
    const key=short([repo,op.ref.path,op.verb,op.path]);
    const title=op.summary?.trim() || op.id;
    const cap=bundle.add('capabilities','api.'+key,{
      name:title,domain:'接口契约 · '+repo,feature_path:[op.tags?.[0]||'未分组'],
      aliases:[op.id],entries:[op.verb+' '+op.path],depth:'inventory'
    },[op.pathRef,op.ref].filter(Boolean).map(cite),[], 'direct');
    const rules:string[]=[],byField=new Map();
    for(const f of op.fields) {
      const origin=[repo,f.ref.path,f.ref.anchor];
      const [effect,props]=contractRule(f);
      const field_id='F.'+short(origin);
      const scope=f.schema || op.id;
      // Required can be imposed by an enclosing allOf branch.
      const requiredAt=f.requiredRef?.anchor.replace(/\/required\/\d+$/,'') ??
        f.ref.anchor.replace(/\/properties\/[^/]+$/,'');
      const rule=saveRule(cap,[...origin,requiredAt],{
        subject:scope+' · '+label(f.name),layer:'接口契约',
        when:f.within?'请求中包含 '+f.within+' 对象时':'提交符合 '+scope+' 的 JSON 请求体时',effect,field:{field_id,...props}
      },[f.ref,f.definitionRef,f.requiredRef,...f.ancestors??[]].filter(Boolean).map(cite),rules);
      byField.set(f.name,rule);
    }
    return {op,cap,rules,byField};
  });
}

export async function inventory(project:Wiki.Project,bundle:Wiki.Builder,legacy?:typeof import('./petclinic.ts')|null) {
  const result:Wiki.Payload={}, coverage:Wiki.Payload={};
  const general=project.snapshot.profile==='general';
  const label=legacy?.fieldLabel??(s=>s);
  const saveRule=indexRules(bundle);
  for(const [repo,source] of Object.entries(project.sources)){
    if(source.meta.adapter==='source') {
      if(!general) throw Error('其他源代码只支持通用模式');
      coverage[repo]={...source.coverage,entries:0,notes:['无框架提取器，供宿主按源码证据归纳']};
      bundle.k.gaps.push(repo+' 只提供宿主可读取的版本化代码，未自动盘点入口。');
      continue;
    }
    const web=source.meta.adapter==='angular';
    const facts:Wiki.Payload=web?analyzeAngular(source.files):await analyzeOpenAPI(source.files,{detailed:general});
    if(web && general){
      const reactive=analyzeReactive(source.files);
      const navigation=analyzeNavigation(source.files,facts.routes);
      facts.forms.push(...reactive.forms);
      facts.links=navigation.links;
      facts.reads=navigation.reads;
      facts.gaps.push(...reactive.gaps,...navigation.gaps);
    }
    const entries=web?webEntries(bundle,repo,facts,repo==='web'?legacy?.labels??[]:[],saveRule,label)
      :apiEntries(bundle,repo,facts,saveRule,label);
    if (!entries.length && !(general&&web)) throw Error('未能从 '+repo+' 提取受支持入口，保留原构建');
    if (!entries.length) facts.gaps.push('未发现支持的路由入口');
    result[repo]={facts,entries};
    const notes=[...facts.gaps,...source.coverage.unmatched.map(p=>'声明的文件范围没有匹配 '+p)];
    coverage[repo]={...source.coverage,entries:entries.length,notes,
      ...(web?{routes:facts.routes.length,forms:facts.forms.length,calls:facts.calls.length}:
        {operations:facts.operations.length,paths:new Set(facts.operations.map((op:Wiki.Payload)=>op.path)).size})};
    if(notes.length) bundle.k.gaps.push(repo+' 有 '+notes.length+' 项解析限制或缺少来源，详见 manifest.json 的 coverage。');
    for(const missing of source.coverage.unmatched) bundle.k.gaps.push(repo+' 未读取到 '+missing);
  }
  return {result,coverage};
}
