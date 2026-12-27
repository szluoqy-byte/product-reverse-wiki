import type * as Wiki from '../shared/knowledge.ts';
// Angular reactive forms. Only evaluate syntax in the supplied source map.
// One matched form can have multiple alternative submissions. The router layer
// must check their guards before choosing an action for a particular entry.
import ts from 'typescript';
import {parseTemplate} from '@angular/compiler';
import {posix as path} from 'node:path';

type Syntax=ts.Node & Wiki.Payload;
function is<T extends ts.Node>(node:unknown,predicate:(node:ts.Node)=>node is T):node is T {
  return !!node && predicate(node as ts.Node);
}
const str = (node:unknown) => is(node,ts.isStringLiteralLike) ? node.text : null;
const name = (node:unknown):string|undefined => (node as {name?:{text?:string}})?.name?.text;
type Gap=(node:ts.Node,detail:string)=>void;
const one = (xs:Wiki.Payload[]) => xs.length===1 ? xs[0] : null;
const prop = (obj:Wiki.Payload,key:string) => obj?.properties?.find((p:Syntax)=>name(p)===key)?.initializer;
const receiver = (node:Wiki.Payload) => is(node,ts.isPropertyAccessExpression) ? node.expression : null;
const thisKey = (node:Wiki.Payload) => receiver(node)?.kind===ts.SyntaxKind.ThisKeyword ? name(node) : null;
const call = (node:Wiki.Payload,key:string) => is(node,ts.isCallExpression) && name(node.expression)===key;
const statements = (fn:Wiki.Payload) => fn?.body?.statements ?? [];
const expressions = (fn:Wiki.Payload) => statements(fn).filter(ts.isExpressionStatement).map((s:Wiki.Payload)=>s.expression);
const assignment = (node:Wiki.Payload) => is(node,ts.isBinaryExpression) && node.operatorToken.kind===ts.SyntaxKind.EqualsToken;
function unwrap(n:ts.Node|null|undefined):Syntax {
  while (n && (ts.isAsExpression(n)||ts.isParenthesizedExpression(n)||ts.isNonNullExpression(n))) n=n.expression;
  return n as Syntax;
}

function ref(n:ts.Node,anchor?:string) {
  const s=n.getSourceFile();
  const line=(i:number)=>s.getLineAndCharacterOfPosition(i).line+1;
  return {path:s.fileName,start:line(n.getStart()),end:line(n.end-1),anchor};
}

function importsFor(source:ts.SourceFile) {
  const imports=new Map();
  for(const statement of source.statements.filter(ts.isImportDeclaration)){
    const clause=statement.importClause;
    if(!clause || clause.isTypeOnly) continue;
    for(const item of (clause.namedBindings as Syntax)?.elements??[]) if(!item.isTypeOnly)
      imports.set(name(item),{key:item.propertyName?.text??name(item),from:str(statement.moduleSpecifier)});
  }
  return (n:Wiki.Payload,from:string)=>{
    if(!is(n,ts.isIdentifier)) return null;
    const item=imports.get(n.text);
    return from ? (item?.from===from ? item.key : null) : (item?.key??n.text);
  };
}

function classInfo(cls:ts.ClassDeclaration, imported:ReturnType<typeof importsFor>, gap:Gap) {
  const dependencies=new Map(),values=new Map();
  const remember=(key:string,node:ts.Expression|undefined)=>{
    if(!key || !node) return;
    values.set(key,values.has(key)?null:unwrap(node));
  };
  for (const member of cls.members){
    if(ts.isPropertyDeclaration(member)) {
      const init=member.initializer;
      remember(name(member)!,init);
      if (is(init,ts.isCallExpression) && imported(init.expression,'@angular/core')==='inject')
        dependencies.set(name(member),init.arguments[0]);
    }
    if(ts.isConstructorDeclaration(member)) for(const p of member.parameters){
      if(ts.isParameterPropertyDeclaration(p,member) && is(p.type,ts.isTypeReferenceNode))
        dependencies.set(name(p),p.type.typeName);
    }
    if(ts.isConstructorDeclaration(member)||name(member)==='ngOnInit'){
      for(const e of expressions(member)) if(assignment(e)){
        const key=thisKey(e.left);
        // A literal placeholder may be initialized in the lifecycle method.
        if(str(values.get(key))!==null) values.delete(key);
        remember(key!,e.right);
      }
    }
  }
  const dependency=(expr:Wiki.Payload,from:string)=>imported(dependencies.get(thisKey(expr)),from);
  return {cls,values,dependency,forms:(n:Wiki.Payload)=>imported(n,'@angular/forms'),gap};
}

function model(ctx:Wiki.Payload,group:Wiki.Payload,controls:Wiki.Payload[]) {
  const {forms,dependency,values,gap}=ctx;
  const rules:Wiki.Payload[]=[], initial:Wiki.Payload[]=[];
  const init=values.get(group);
  const built=call(init,'group') && ['FormBuilder','NonNullableFormBuilder'].includes(dependency(receiver(init.expression),'@angular/forms'));
  const constructed=is(init,ts.isNewExpression) && ['FormGroup','UntypedFormGroup'].includes(forms(init.expression));
  const fields=(constructed||built)?init.arguments?.[0]:null;
  if(group && (!is(fields,ts.isObjectLiteralExpression)||fields.properties.some(ts.isSpreadAssignment))) {
    gap(ctx.cls,'表单组的控件定义无法静态展开');
    return {rules,initial};
  }
  for(const {field,grouped} of controls){
    const entry=grouped ? prop(fields,field) : values.get(field);
    if(!entry) continue;
    let args;
    if(ts.isNewExpression(entry) && ['FormControl','UntypedFormControl'].includes(forms(entry.expression)))
      args=entry.arguments??[];
    else if(grouped && built) args=is(entry,ts.isArrayLiteralExpression)?entry.elements:[entry];
    else {gap(entry,'未知的控件构造方式');continue;}
    const [seed,options]=args;
    if(seed){
      let value;
      if(ts.isStringLiteralLike(seed)) value=seed.text;
      if(ts.isNumericLiteral(seed)) value=Number(seed.text);
      if(seed.kind===ts.SyntaxKind.NullKeyword) value=null;
      if(seed.kind===ts.SyntaxKind.FalseKeyword || seed.kind===ts.SyntaxKind.TrueKeyword) value=seed.kind===ts.SyntaxKind.TrueKeyword;
      if(value!==undefined) initial.push({field,value,ref:ref(seed,field)});
    }
    const checks=is(options,ts.isObjectLiteralExpression)?prop(options,'validators'):options;
    if(!checks) continue;
    for(const validator of ts.isArrayLiteralExpression(checks)?checks.elements:[checks]){
      const invoked=ts.isCallExpression(validator);
      const expr=invoked?validator.expression:validator;
      const kind=name(expr);
      const arg=invoked?validator.arguments[0]:null;
      if(forms(receiver(expr))==='Validators'){
        if(kind==='required'&&!invoked) {
          rules.push({field,kind,value:true,ref:ref(validator,field+'.'+kind)});
          continue;
        }
        if(['minLength','maxLength'].includes(kind!) && is(arg,ts.isNumericLiteral) && Number.isSafeInteger(+arg.text)){
          rules.push({field,kind,value:+arg.text,ref:ref(validator,field+'.'+kind)});
          continue;
        }
      }
      gap(validator,'未归纳的控件校验 '+field);
    }
  }
  return {initial,rules};
}

function routeGuard(ctx:Wiki.Payload,test:Syntax,resolve:(expr:Syntax)=>Syntax) {
  const condition=ref(test,'condition');
  let n=unwrap(test),present=true;
  if(ts.isPrefixUnaryExpression(n) && n.operator===ts.SyntaxKind.ExclamationToken){
    n=unwrap(n.operand); present=false;
  }
  function snapshot(node:Wiki.Payload) {
    return name(node)==='snapshot' && ctx.dependency(receiver(node),'@angular/router')==='ActivatedRoute';
  }
  const source=resolve(n);
  if(source && snapshot(source.expression?.expression) && name(source.expression)==='params'){
    const param=ts.isElementAccessExpression(source)?str(source.argumentExpression):name(source);
    if(param) return {param,present,ref:condition,sourceRef:ref(source,param)};
  }
  if(call(source,'get') && name(receiver(source.expression))==='paramMap' && snapshot(receiver(receiver(source.expression)!)!)){
    const param=str(source.arguments[0]);
    if(param) return {param,present,ref:condition,sourceRef:ref(source,param)};
  }
  if(ts.isBinaryExpression(n) && str(n.right) && ['===','!=='].includes(n.operatorToken.getText())){
    const origin=ctx.values.get(thisKey(n.left));
    const last=unwrap(receiver(origin));
    const url=receiver(last?.expression);
    if(name(origin)==='path' && call(last,'at') && last.arguments[0]?.getText()==='-1' && name(url)==='url' && snapshot(receiver(url!)!)) {
      return {segment:str(n.right),present:n.operatorToken.getText()==='==='?present:!present,
        ref:condition,sourceRef:ref(origin,'route segment')};
    }
  }
  return null;
}

function navigation(ctx:Wiki.Payload,fn:Wiki.Payload) {
  if(!fn?.body) return null;
  if(ts.isBlock(fn.body) && statements(fn).some((s:ts.Statement)=>!ts.isExpressionStatement(s))) return null;
  const expr=ts.isBlock(fn.body)?one(expressions(fn)):fn.body;
  const n=is(expr,ts.isVoidExpression)?expr.expression:expr;
  if(!call(n,'navigate') || ctx.dependency(receiver(n.expression),'@angular/router')!=='Router') return null;
  const array=n.arguments[0];
  if(!is(array,ts.isArrayLiteralExpression) || !str(array.elements[0])?.startsWith('/')) return null;
  const param=fn.parameters[0]?.name;
  const names=is(param,ts.isIdentifier)?[param.text] : is(param,ts.isObjectBindingPattern)?param.elements.map(name):[];
  const segments=[], keys=[];
  for(const el of array.elements){
    if(str(el)!==null) segments.push(str(el));
    else if(ts.isPropertyAccessExpression(el) && names.includes(el.expression.getText())){
      segments.push(':'+name(el));
      keys.push(el.getText());
    } else return null;
  }
  const target=segments.join('/').replace(/\/+/g,'/').replace(/\/$/,'')||'/';
  return {target,expression:n.getText(),ref:ref(n,'navigate'),...(keys.length?{carry:keys.join(', ')}:{})};
}

// Trace only a direct group value or a transparent object spread. A wrapper,
// computed property, shadowed field or later mutation needs its own analysis.
function payloadValue(node:Syntax,group:string,fields:Set<string>,locals:Map<string,Syntax>,depth:number=0){
  const n=unwrap(node);
  if(!n || !group || depth>10) return null;
  if(ts.isIdentifier(n)) return payloadValue(locals.get(n.text)!,group,fields,locals,depth+1);
  if(thisKey(receiver(n)!)===group && name(n)==='value') return ref(n,group+'.value');
  if(!ts.isObjectLiteralExpression(n)) return null;
  const spread=one(n.properties.filter(ts.isSpreadAssignment));
  if(!spread || n.properties.some(p=>p!==spread&&(!name(p)||fields.has(name(p)!)))) return null;
  return payloadValue(spread.expression,group,fields,locals,depth+1);
}

// A route condition is not proof of which object is written. Follow the actual
// call argument (or an explicit property that no later spread can overwrite).
function routeArguments(ctx:Wiki.Payload,args:readonly Syntax[],resolve:(expr:Syntax)=>Syntax) {
  const values:Wiki.Payload[]=[];
  args.forEach((arg:Syntax,index:number)=>{
    function accept(n:Syntax,field?:string|null) {
      if(!n || !(ts.isIdentifier(n) || ts.isPropertyAccessExpression(n) ||
        ts.isElementAccessExpression(n) || ts.isCallExpression(n))) return;
      const route=routeGuard(ctx,n,resolve);
      if(route?.param) values.push({index,field,param:route.param,ref:route.sourceRef});
    }
    const node=resolve(unwrap(arg));
    if(!is(node,ts.isObjectLiteralExpression)) return accept(unwrap(arg),null);
    const seen=new Set();
    for(const p of [...node.properties].reverse()) {
      if(!name(p)) break;
      if(seen.has(name(p))) continue;
      seen.add(name(p));
      if(ts.isShorthandPropertyAssignment(p)) accept(p.name,name(p));
      else if(ts.isPropertyAssignment(p)) accept(unwrap(p.initializer),name(p));
    }
  });
  return values;
}

function failureInfo(fn:Syntax,bindings:Wiki.Payload[]){
  if(!fn?.body) return null;
  const result:Wiki.Payload={expression:fn.body.getText(),ref:ref(fn,'error')};
  const arg=is(fn.parameters?.[0]?.name,ts.isIdentifier)?name(fn.parameters[0]):null;
  if(!arg) return result;
  const writes=ts.isBlock(fn.body)?expressions(fn):[fn.body];
  const write=one(writes.filter((n:Wiki.Payload)=>call(n,'set') && n.arguments.length===1 &&
    n.arguments[0].getText()===arg && thisKey(receiver(n.expression)!)));
  if(write){
    const source=thisKey(receiver(write.expression)!)+'()';
    const target=one(bindings.filter(b=>b.expression===source));
    if(target) result.bindingRef=target.ref;
  }
  return result;
}

function actions(ctx:Wiki.Payload,method:Wiki.Payload,boundTitle:Syntax|undefined,group:string,controls:Wiki.Payload[],bindings:Wiki.Payload[]){
  const sub=one(expressions(method).filter((n:Syntax)=>call(n,'subscribe')));
  if(!sub) {ctx.gap(method,'未定位唯一的直接订阅');return [];}
  const locals=new Map();
  const fields=new Set(controls.filter(c=>c.grouped).map(c=>c.field));
  for(const s of statements(method)){
    if(s.getStart()>=sub.getStart()) break;
    if(ts.isVariableStatement(s)) for(const d of s.declarationList.declarations) locals.set(name(d),unwrap(d.initializer));
    ts.forEachChild(s,function findMutation(n){
      const lhs=ts.isBinaryExpression(n) && (ts as typeof ts & {isAssignmentOperator(kind:ts.SyntaxKind):boolean}).isAssignmentOperator(n.operatorToken.kind) ? n.left :
        ts.isDeleteExpression(n) ? n.expression : null;
      let root=lhs;
      while(is(root,ts.isPropertyAccessExpression)||is(root,ts.isElementAccessExpression)) root=root.expression;
      if(is(root,ts.isIdentifier)) locals.delete(root.text);
      ts.forEachChild(n,findMutation);
    });
  }
  const resolve=(n:Wiki.Payload)=>is(n,ts.isIdentifier)?locals.get(n.text):n;
  let source=receiver(sub.expression);
  // An operator may replace a response or catch failures. Retain the call
  // but do not assign the subscription's output to it across such a boundary.
  const passthrough=['takeUntilDestroyed','takeUntil','take','first','tap','finalize'];
  const altered=call(source!,'pipe') && (source! as Syntax).arguments.some((op:Syntax)=>
    !ts.isCallExpression(op) || !passthrough.includes(op.expression.getText()));
  if(altered) ctx.gap(source,'订阅管道可能转换结果，未连接成功导航或失败反馈');
  if(call(source!,'pipe')) source=receiver((source! as Syntax).expression);
  source=resolve(source!);
  const callbacks=sub.arguments[0];
  const next=is(callbacks,ts.isObjectLiteralExpression)?prop(callbacks,'next'):callbacks;
  const error=prop(callbacks,'error')??sub.arguments[1];
  const success=altered?null:navigation(ctx,next);
  const failure=altered?null:failureInfo(error,bindings);
  const captionGuard=is(boundTitle,ts.isConditionalExpression)
    ? routeGuard(ctx,boundTitle.condition,(n:Syntax)=>n) : null;
  const result:Wiki.Payload[]=[];
  function emit(node:Syntax,condition?:Wiki.Payload){
    const n=resolve(unwrap(node));
    const service=is(n,ts.isCallExpression) && ctx.dependency(receiver(n.expression));
    if(!service) {ctx.gap(node??sub,'无法解析订阅发起方');return;}
    const method=name(n.expression);
    const action:Wiki.Payload={call:{service,method,ref:ref(n,method)},ref:ref(sub! as Syntax,'subscribe'),success,failure};
    action.routeArguments=routeArguments(ctx,n.arguments,resolve);
    const mapped=one(n.arguments.map((arg,index)=>({source:payloadValue(arg,group,fields,locals),index}))
      .filter(m=>m.source));
    if(mapped) {
      action.groupValueRef=mapped.source;
      action.groupValueIndex=mapped.index;
    }
    if(condition) action.condition=condition;
    if(condition?.segment && condition.segment===captionGuard?.segment &&
      condition.sourceRef.start===captionGuard!.sourceRef.start) {
      const branch=condition.present===captionGuard!.present ? boundTitle!.whenTrue : boundTitle!.whenFalse;
      if(str(branch)) {
        action.label=str(branch);
        action.labelRef=ref(boundTitle!,'submit label');
      }
    }
    result.push(action);
  }
  if (is(source,ts.isConditionalExpression)){
    const guard=routeGuard(ctx,source.condition,resolve);
    if(!guard) {ctx.gap(source.condition,'提交分支不是可识别的路由条件'); return [];}
    emit(source.whenTrue,guard);
    emit(source.whenFalse,{...guard,present:!guard.present});
  } else emit(source!);
  return result;
}

const attr=(n:Wiki.Payload,key:string)=>n.attributes?.find((a:Wiki.Payload)=>a.name===key)?.value;
const input=(n:Wiki.Payload,key:string)=>n.inputs?.find((a:Wiki.Payload)=>a.name===key)?.value?.source;
const output=(n:Wiki.Payload,key:string)=>n.outputs?.find((a:Wiki.Payload)=>a.name===key)?.handler?.source;
const caption=(n:Wiki.Payload)=>n.children?.map((c:Wiki.Payload)=>typeof c.value==='string'?c.value:'').join('').trim();
const methodName=(expr:Wiki.Payload)=>expr?.trim().match(/^(?:this\.)?([$\w]+)\(\s*(?:\$event)?\s*\);?$/)?.[1];
function templates(ctx:Wiki.Payload,metadata:Wiki.Payload,files:ReadonlyMap<string,string>) {
  const src=ctx.cls.getSourceFile();
  const url=str(prop(metadata,'templateUrl')),inline=prop(metadata,'template');
  const file=url?path.join(path.dirname(src.fileName),url):src.fileName;
  const template=url?files.get(file):str(inline);
  if (!template || !/\bform(?:Group|Control)\b/.test(template)) return [];
  if(!url && /\\(?:n|r|u)/.test(inline.getText())) {
    ctx.gap(inline,'模板包含行映射不确定的转义字符');
    return [];
  }
  const offset=url?0:ref(inline,'template').start-1;
  const place=(span:Wiki.Payload,anchor?:string)=>({path:file,start:offset+span.start.line+1,end:offset+span.end.line+1,anchor});
  const {nodes,errors}=parseTemplate(template,file);
  if(errors?.length) {ctx.gap(ctx.cls,'响应式模板解析失败');return [];}
  const forms:Wiki.Payload[]=[],labels=new Map(),bindings:Wiki.Payload[]=[];
  function visit(n:Wiki.Payload,form:Wiki.Payload|null,disabled:Wiki.Payload|null,conditional:boolean=false) {
    const group=input(n,'formGroup');
    if (n.name==='form' && (group||output(n,'ngSubmit'))){
      form={group,root:n,fields:[],buttons:[],onSubmit:output(n,'ngSubmit')};
      forms.push(form);
      conditional=false;
    }
    if(n.name==='label' && attr(n,'for') && caption(n)) labels.set(attr(n,'for'),n);
    if(n.name?.includes('-')) for(const b of n.inputs??[]) {
      bindings.push({expression:b.value.source?.trim(),ref:place(b.sourceSpan,b.name)});
    }
    if(form){
      if(n.name==='fieldset' && input(n,'disabled')) disabled=n;
      const field=attr(n,'formControlName') ?? input(n,'formControl');
      if(field && /^[$\w]+$/.test(field)) {
        if(conditional || input(n,'formGroupName')) ctx.gap(ctx.cls,'条件控件或嵌套控件需核对 '+field);
        else form.fields.push({field,node:n,grouped:!!attr(n,'formControlName')});
      }
      const click=output(n,'click');
      if(n.name==='button' && (click || (attr(n,'type')??'submit')==='submit')) {
        const handler=methodName(click??form.onSubmit);
        const both=click && form.onSubmit && (attr(n,'type')??'submit')==='submit';
        if(both) ctx.gap(ctx.cls,'按钮与表单存在双重提交绑定');
        else if(handler && !conditional) form.buttons.push({node:n,handler,disabled});
      }
    }
    for(const key of ['children','branches','cases'])
      for(const ch of n[key]??[]) visit(ch,form,disabled,conditional||key!=='children'||!!n.templateAttrs||!!attr(n,'formGroupName')||!!input(n,'formGroupName'));
  }
  for(const n of nodes) visit(n,null,null);
  const results=[];
  for(const {group,root,fields,buttons} of forms){
    if(group && !/^[$\w]+$/.test(group)) {ctx.gap(ctx.cls,'动态表单组引用未展开');continue;}
    const controls=fields.map(({field,node,grouped}:Wiki.Payload)=>{
      const tag=labels.get(attr(node,'id'));
      return {field,grouped,label:(tag && caption(tag)) || attr(node,'placeholder') || attr(node,'aria-label') || null,
        ref:place(node.startSourceSpan,field),labelRef:tag?place(tag.sourceSpan,field):null};
    });
    if(!controls.length) continue;
    const button=one(buttons);
    const handler=button && one(ctx.cls.members.filter((m:ts.ClassElement)=>ts.isMethodDeclaration(m)&&name(m)===button.handler));
    const key=group??button?.handler;
    if(!key) continue;
    const definition=ctx.values.get(key)??handler;
    if(!definition) {ctx.gap(ctx.cls,'未能定位表单组或提交方法 '+key);continue;}
    if(!handler) ctx.gap(ctx.cls,'未定位唯一的直接提交处理器 '+key);
    const rootRef=place(root.startSourceSpan,key);
    const component=name(ctx.cls);
    const schema=component+'.'+key;
    const rendered=button && one(button.node.children)?.value?.source;
    const title=rendered?.trim().match(/^\{\{\s*([$\w]+)\s*\}\}$/)?.[1];
    const submission=handler?actions(ctx,handler,ctx.values.get(title),group,controls,bindings):[];
    const submit=button ? {
      label:caption(button.node)||attr(button.node,'aria-label')||null,
      disabled:input(button.node,'disabled')??null,
      ref:place(button.node.sourceSpan,'submit'),
      fieldsetDisabled:input(button.disabled??{},'disabled')??null,
      fieldsetRef:button.disabled?place(button.disabled.startSourceSpan,'fieldset'):null
    }:null;
    if(submit && !submit.label && !submission.some(a=>a.label)) ctx.gap(ctx.cls,'按钮文案需解析动态绑定 '+key);
    results.push({component,name:key,schema,schemaRef:ref(definition,schema),
      ref:ref(handler??definition,key),fields:controls,rootRef,submit,alert:null,
      ...model(ctx,group,controls),actions:submission});
  }
  return results;
}

export function analyzeReactive(files:ReadonlyMap<string,string>) {
  const forms=[],gaps=new Set<string>();
  function gap(n:ts.Node,detail:string) {
    const p=ref(n,'');
    gaps.add(p.path+':'+p.start+' '+detail);
  }
  for(const [file,body] of files) {
    if(!file.endsWith('.ts')||file.endsWith('.d.ts')||!body.includes('@angular/forms')) continue;
    const src=ts.createSourceFile(file,body,ts.ScriptTarget.Latest,true);
    if((src as ts.SourceFile & {parseDiagnostics:readonly ts.Diagnostic[]}).parseDiagnostics.length){gap(src,'TS 解析失败');continue;}
    const imported=importsFor(src);
    for(const cls of src.statements.filter((n):n is ts.ClassDeclaration=>ts.isClassDeclaration(n)&&!!n.name)){
      const decorator=ts.getDecorators(cls)?.find(d=>is(d.expression,ts.isCallExpression)
        && imported(d.expression.expression,'@angular/core')==='Component');
      if(!decorator) continue;
      const ctx=classInfo(cls,imported,gap);
      forms.push(...templates(ctx,(decorator.expression as Syntax).arguments[0],files));
    }
  }
  return {forms,gaps:[...gaps]};
}
