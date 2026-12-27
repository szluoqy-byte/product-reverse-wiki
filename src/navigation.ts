import type * as Wiki from '../shared/knowledge.ts';
// Pure Angular evidence collector. Navigation and reload are independent facts:
// only a route parameter -> service argument -> matching observer slot -> rendered
// field proves that the target page has a read path for the requested object.
import ts from 'typescript';
import {posix as paths} from 'node:path';
import {
  parseTemplate, BindingPipe, Call, ImplicitReceiver, Interpolation, LiteralArray,
  LiteralPrimitive, PropertyRead, SafePropertyRead,
} from '@angular/compiler';

type Syntax=ts.Node & Wiki.Payload;
function is<T extends ts.Node>(node:unknown,predicate:(node:ts.Node)=>node is T):node is T {
  return !!node && predicate(node as ts.Node);
}
const name = (node:unknown):string|undefined => (node as {name?:{text?:string}})?.name?.text;
const literal = (node:unknown) => is(node, ts.isStringLiteralLike) ? node.text : null;
const member = (node:Wiki.Payload|undefined, key:string) => node?.properties?.find((p:Syntax) => name(p)===key);
const props = (expr:Wiki.Payload) => expr instanceof PropertyRead || expr instanceof SafePropertyRead;
const simple = (expr:Wiki.Payload) => props(expr) && expr.receiver instanceof ImplicitReceiver;
function tsRef(node:ts.Node, anchor?:string) {
  const src=node.getSourceFile();
  const line=(pos:number)=>src.getLineAndCharacterOfPosition(pos).line+1;
  return {path:src.fileName, start:line(node.getStart()), end:line(node.end-1), anchor};
}

function componentConfig(cls:ts.ClassDeclaration) {
  const decorator=ts.getDecorators(cls)?.find(d=>(d.expression as Syntax).expression?.text==='Component');
  return (decorator?.expression as ts.CallExpression|undefined)?.arguments?.[0];
}
function componentTemplate(cls:ts.ClassDeclaration, files:ReadonlyMap<string,string>, obj:Wiki.Payload|undefined) {
  const url=literal(member(obj,'templateUrl')?.initializer);
  const src=cls.getSourceFile();
  if (url) {
    const path=paths.join(paths.dirname(src.fileName),url);
    return {path,offset:0,body:files.get(path)};
  }
  const inline=member(obj,'template')?.initializer;
  if (literal(inline)!==null && !inline.getText().includes('\\n')) {
    return {path:src.fileName,offset:tsRef(inline,'').start-1,body:inline.text};
  }
  return null;
}

// Accept only literal absolute paths and individual parameter-shaped segments.
function targetFor(binding:Wiki.Payload) {
  const segment=(expr:Wiki.Payload)=>props(expr)?':'+expr.name:null;
  const expr=binding.value?.ast;
  let path;
  if (typeof binding.value==='string') path=binding.value;
  else if (expr instanceof LiteralPrimitive) path=expr.value;
  else if (expr instanceof LiteralArray) {
    const parts=expr.expressions.map(v=>v instanceof LiteralPrimitive ? v.value : segment(v));
    if (!(expr.expressions[0] instanceof LiteralPrimitive) || parts.some(x=>typeof x!=='string')) return null;
    path=parts.join('/');
  } else if (expr instanceof Interpolation) {
    path=expr.strings[0];
    for (const [i,e] of expr.expressions.entries()) {
      const part=segment(e), tail=expr.strings[i+1];
      if (!part || !path.endsWith('/') || (tail && !tail.startsWith('/'))) return null;
      path+=part+tail;
    }
  }
  if (typeof path!=='string' || !path.startsWith('/') || path.startsWith('//') || /[#?()]/.test(path)) return null;
  return path.replace(/\/{2,}/g,'/').replace(/\/$/,'') || '/';
}

// Only follow a single direct navigation call on an injected Angular Router.
// Both the import and the declaration are cited to rule out lookalike methods.
function clickNavigation(cls:ts.ClassDeclaration) {
  const imports=new Map(), routers=new Map();
  for(const s of cls.getSourceFile().statements.filter(ts.isImportDeclaration)){
    if(s.importClause?.isTypeOnly) continue;
    for(const spec of (s.importClause?.namedBindings as ts.NamedImports|undefined)?.elements??[]) {
      const original=spec.propertyName?.text??name(spec);
      const module=literal(s.moduleSpecifier);
      if(!spec.isTypeOnly && ((module==='@angular/router' && original==='Router') ||
          (module==='@angular/core' && original==='inject')))
        imports.set(name(spec),{original,ref:tsRef(spec,original)});
    }
  }
  for(const member of cls.members) {
    if(ts.isConstructorDeclaration(member)){
      for(const p of member.parameters) {
        const token=imports.get((p.type as Syntax)?.typeName?.text);
        if(token?.original==='Router' && ts.isParameterPropertyDeclaration(p,member) && !ts.getDecorators(p)?.length)
          routers.set(name(p),[token.ref,tsRef(p,name(p))]);
      }
    }
    const init=(member as Syntax).initializer;
    if(!is(init,ts.isCallExpression)) continue;
    const factory=imports.get((init.expression as Syntax).text), token=imports.get((init.arguments[0] as Syntax)?.text);
    if(factory?.original==='inject' && token?.original==='Router' && init.arguments.length===1)
      routers.set(name(member),[factory.ref,token.ref,tsRef(member,name(member))]);
  }
  return (handler:Wiki.Payload)=>{
    if(!(handler instanceof Call) || !simple(handler.receiver)) return null;
    const methods=cls.members.filter(m=>ts.isMethodDeclaration(m) && name(m)===(handler.receiver as Wiki.Payload).name);
    if(methods.length!==1) return null;
    const [method]=methods;
    if((method as Syntax).body?.statements.length!==1 || (method as Syntax).parameters.length!==handler.args.length ||
       !handler.args.every(e=>props(e) || (e instanceof Call && simple(e.receiver) && !e.args.length))) return null;
    const [statement]=(method as Syntax).body.statements;
    if(!ts.isReturnStatement(statement) && !ts.isExpressionStatement(statement)) return null;
    let call=statement.expression;
    if(is(call,ts.isVoidExpression) || is(call,ts.isAwaitExpression)) call=call.expression;
    if(!is(call,ts.isCallExpression) || call.arguments.length!==1 || call.questionDotToken) return null;
    const methodName=name(call.expression);
    const refs=routers.get(thisMember((call.expression as Syntax).expression));
    if(!refs || (call.expression as Syntax).questionDotToken) return null;
    const arg=call.arguments[0];
    let value;
    const dynamic=(node:Syntax)=>{
      value=node.getText();
      const receiver=ts.isPropertyAccessExpression(node)?node.expression:node;
      if(ts.isIdentifier(receiver) && (method as Syntax).parameters.some((p:string)=>name(p)===receiver.text))
        return ':'+(name(node)??receiver.text);
      if(thisMember(receiver) || (ts.isCallExpression(receiver) && !receiver.arguments.length &&
          thisMember(receiver.expression))) return ':'+(name(node)??name((receiver as Syntax).expression));
      return null;
    };
    let path;
    if(methodName==='navigate' && ts.isArrayLiteralExpression(arg) && literal(arg.elements[0])) {
      const parts=arg.elements.map(e=>literal(e)??dynamic(e));
      if(parts.includes(null)) return null;
      path=parts.join('/');
    } else if(methodName==='navigateByUrl'){
      path=literal(arg);
      if(ts.isTemplateExpression(arg) && arg.templateSpans.length===1) {
        const [span]=arg.templateSpans, part=dynamic(span.expression);
        if(!part || !arg.head.text.endsWith('/') || (span.literal.text && !span.literal.text.startsWith('/'))) return null;
        path=arg.head.text+part+span.literal.text;
      }
    }
    if(!path?.startsWith('/') || path.startsWith('//') || /[#?()]|(?:^|\/)\.\.?(?:\/|$)/.test(path)) return null;
    const target=path.replace(/\/{2,}/g,'/').replace(/\/$/,'') || '/';
    if(target.split('/').filter(p=>p.startsWith(':')).length>1) return null;
    return {target,value,reachRefs:[...refs,tsRef(method,name(method))]};
  };
}

function templateFacts(cls:ts.ClassDeclaration,template:Wiki.Payload,links:Wiki.Payload[],children:Wiki.Payload[],gap:(message:string)=>void) {
  const component=name(cls), onClick=clickNavigation(cls);
  const {path,offset,body}=template;
  const bindings:Wiki.Payload[]=[];
  if (!body) {
    gap(path+' 模板不可用');
    return bindings;
  }
  const parsed=parseTemplate(body,path);
  if (parsed.errors?.length) {
    gap(path+' 模板语法未解析');
    return bindings;
  }
  function ref(node:Wiki.Payload,anchor:string,full:boolean=false) {
    const span=full?node.sourceSpan:node.startSourceSpan??node.sourceSpan;
    return {path,start:span.start.line+1+offset,end:span.end.line+1+offset,anchor};
  }
  function root(expr:Wiki.Payload,scope:Map<string,Wiki.Payload|null>) {
    if (expr instanceof Call && !expr.args.length && simple(expr.receiver)) return {key:(expr.receiver as Wiki.Payload).name+'()'};
    if (simple(expr)) return scope.has(expr.name)?scope.get(expr.name):{key:expr.name};
  }
  function display(node:Wiki.Payload,expr:Wiki.Payload,scope:Map<string,Wiki.Payload|null>) {
    while(expr instanceof BindingPipe) expr=expr.exp;
    if (expr instanceof Interpolation) {
      for(const x of expr.expressions) display(node,x,scope);
    } else if (props(expr)) {
      const obj=root(expr.receiver,scope);
      if(obj) bindings.push({key:obj.key,field:expr.name,refs:[obj.alias,ref(node,expr.name)].filter(Boolean)});
    }
  }
  function walk(n:Wiki.Payload,scope:Map<string,Wiki.Payload|null>,conditions:string[],conditionRefs:Wiki.SourceRef[]) {
    if (n.branches) {
      const prior=[], tests=[];
      for (const branch of n.branches) {
        const childScope=new Map(scope);
        const expr=branch.expression;
        if (expr) tests.push(ref(branch,'@if'));
        const alias=branch.expressionAlias?.name;
        if (alias) {
          const obj=root(expr?.ast,scope);
          childScope.set(alias,obj?{key:obj.key,alias:ref(branch,alias)}:null);
        }
        for (const child of branch.children) {
          walk(child,childScope,[...conditions,...prior,...(expr?[expr.source]:[])],[...conditionRefs,...tests]);
        }
        if (expr) prior.push('!('+expr.source+')');
      }
      return;
    }
    if (n.item || n.variables?.length) {
      scope=new Map(scope);
      for (const variable of [n.item,...(n.variables??[])]) if (variable) scope.set(variable.name,null);
      if(n.item && n.expression?.source) {
        conditions=[...conditions,n.expression.source+' 中有可选条目'];
        conditionRefs=[...conditionRefs,ref(n,'@for')];
      }
    }
    const guards=(n.templateAttrs??[]).filter((a:Wiki.Payload)=>a.value?.source);
    if(guards.length) {
      conditions=[...conditions,...guards.map((a:Wiki.Payload)=>a.name+' = '+a.value.source)];
      conditionRefs=[...conditionRefs,...guards.map((a:Wiki.Payload)=>ref(a,a.name))];
    }
    if (n.name) children.push({tag:n.name,ref:ref(n,n.name,true),conditions,conditionRefs,
      inputs:(n.inputs??[]).filter((i:Wiki.Payload)=>i.value?.source).map((i:Wiki.Payload)=>i.name)});
    const link=[...n.attributes??[],...n.inputs??[]].find(a=>a.name==='routerLink');
    const clicks=(n.outputs??[]).filter((event:Wiki.Payload)=>event.name==='click');
    const action=clicks.length===1 ? onClick(clicks[0].handler.ast) : null;
    if(link || action) {
      const target=link?targetFor(link):action!.target;
      const content=(n.children??[]).map((c:Wiki.Payload)=>typeof c.value==='string'?c.value:'').join(' ').trim();
      const label=content || n.attributes?.find((a:Wiki.Payload)=>['title','aria-label'].includes(a.name))?.value;
      if(link && action && target!==action.target) gap(path+':'+ref(n,'').start+' 存在不同路由目标');
      else if(target && label) links.push({source:component,target,label,conditions,conditionRefs,
        ...(action?.value?{value:action.value}:{}),
        reachRefs:action?.reachRefs??[],ref:ref(n,link?'routerLink':'click',true)});
      else if(!target) gap(path+':'+ref(n,'').start+' 路由链接不是可静态定位的绝对路径');
    }
    if (n.value?.ast) display(n,n.value.ast,scope);
    for(const input of n.inputs??[]) {
      if(['innerHTML','textContent','innerText'].includes(input.name)) display(input,input.value.ast,scope);
    }
    for(const key of ['children','cases']) for(const child of n[key]??[]) walk(child,scope,conditions,conditionRefs);
  }
  for (const n of parsed.nodes) walk(n,new Map(),[],[]);
  return bindings;
}

const isThis = (n:Wiki.Payload)=>n?.kind===ts.SyntaxKind.ThisKeyword;
const thisMember = (n:Wiki.Payload)=>is(n,ts.isPropertyAccessExpression) && isThis(n.expression) ? name(n) : undefined;
function injections(cls:ts.ClassDeclaration) {
  const services=new Map();
  for (const m of cls.members) {
    if (ts.isConstructorDeclaration(m)) {
      for (const p of m.parameters) {
        if (p.modifiers?.length && is(p.type,ts.isTypeReferenceNode)) services.set(name(p),p.type.typeName.getText());
      }
    } else if ((m as Syntax).initializer?.expression?.text==='inject') {
      const token=(m as Syntax).initializer.arguments?.[0];
      if (is(token,ts.isIdentifier)) services.set(name(m),token.text);
    }
  }
  return services;
}
function routeValue(expr:Syntax,services:Wiki.Payload) {
  let value=expr;
  while (value && (ts.isParenthesizedExpression(value) || ts.isNonNullExpression(value))) value=value.expression;
  let param,holder;
  if (is(value,ts.isCallExpression) && name(value.expression)==='get' && value.arguments.length===1) {
    param=literal(value.arguments[0]);
    holder=(value.expression as Syntax).expression;
    if (name(holder)!=='paramMap') return null;
  } else if (is(value,ts.isElementAccessExpression) || is(value,ts.isPropertyAccessExpression)) {
    param=name(value)??literal((value as Syntax).argumentExpression);
    holder=value.expression;
    if (name(holder)!=='params') return null;
  }
  if(!param || name(holder.expression)!=='snapshot' ||
     services.get(thisMember(holder.expression.expression))!=='ActivatedRoute') return null;
  return {param,ref:tsRef(expr,param)};
}

function observerWrites(callback:Wiki.Payload,symbol:string) {
  const body=callback.body;
  const expressions=ts.isBlock(body)?body.statements.filter(ts.isExpressionStatement).map(s=>s.expression):[body];
  const assignments=new Map();
  function assign(key:string,value:Wiki.Payload,expr:Syntax) {
    // Even a matching slot is not conclusive if another value overwrites it.
    if (assignments.has(key) || !is(value,ts.isIdentifier) || value.text!==symbol) assignments.set(key,null);
    else assignments.set(key,{key,ref:tsRef(expr,key)});
  }
  for (const expr of expressions) {
    if (ts.isCallExpression(expr) && name(expr.expression)==='set' && expr.arguments.length===1) {
      const signal=thisMember((expr.expression as Syntax).expression);
      if (signal) assign(signal+'()',expr.arguments[0],expr);
    }
    if (ts.isBinaryExpression(expr) && expr.operatorToken.kind===ts.SyntaxKind.EqualsToken) {
      if (is(expr.left,ts.isIdentifier) && expr.left.text===symbol) return [];
      const property=thisMember(expr.left);
      if(property) assign(property,expr.right,expr);
    }
  }
  return [...assignments.values()].filter(Boolean);
}
function stripPipe(source:Wiki.Payload) {
  if (!is(source,ts.isCallExpression) || name(source.expression)!=='pipe') return source;
  for (const op of source.arguments) {
    if (!ts.isCallExpression(op)) return null;
    if (['take','takeUntil','takeUntilDestroyed','first','distinctUntilChanged'].includes((op.expression as Syntax).text)) continue;
    // A catch that *only* terminates the stream cannot replace the result value.
    const fn=op.arguments[0];
    if ((op.expression as Syntax).text!=='catchError' || !is(fn,ts.isArrowFunction)) return null;
    const returns=ts.isBlock(fn.body)?fn.body.statements.filter(ts.isReturnStatement):[];
    const literalEmpty=(n:unknown)=>is(n,ts.isIdentifier) && n.text==='EMPTY';
    if (!literalEmpty(fn.body) && !(returns.length===1 && (fn.body as ts.Block).statements.at(-1)===returns[0] &&
      literalEmpty(returns[0].expression) && !(fn.body as ts.Block).statements.slice(0,-1).some((s:ts.Statement)=>!ts.isExpressionStatement(s)))) return null;
  }
  return (source.expression as Syntax).expression;
}

function findReads(cls:ts.ClassDeclaration,bindings:Wiki.Payload,reads:Wiki.Payload[],gap:(message:string)=>void) {
  const services=injections(cls);
  const init=cls.members.find(m=>name(m)==='ngOnInit' && ts.isMethodDeclaration(m));
  if (!(init as Syntax)?.body) return;
  const params=new Map();
  for (const st of (init as Syntax).body.statements) {
    if (ts.isVariableStatement(st) && (st.declarationList.flags & ts.NodeFlags.Const)) {
      for (const v of st.declarationList.declarations) {
        const key=routeValue(v.initializer!,services);
        if (key && ts.isIdentifier(v.name)) params.set(name(v),key);
      }
    }
    if (!ts.isExpressionStatement(st)) continue;
    const sub=st.expression;
    if(!ts.isCallExpression(sub) || name(sub.expression)!=='subscribe') continue;
    const source=stripPipe((sub.expression as Syntax).expression);
    if (!source) {
      gap(cls.getSourceFile().fileName+':'+tsRef(st,'').start+' 订阅包含未跟踪的值变换，未连接回查');
      continue;
    }
    const observer=sub.arguments[0];
    const fn=is(observer,ts.isObjectLiteralExpression)?member(observer,'next')?.initializer:observer;
    if (!is(fn,ts.isArrowFunction) || !fn.parameters.length) continue;
    const pattern=fn.parameters[0].name as Syntax;
    const combined=is(source,ts.isCallExpression) && (source.expression as Syntax).text==='combineLatest';
    if (combined && (!is(source.arguments[0],ts.isArrayLiteralExpression) ||
        !ts.isArrayBindingPattern(pattern) || source.arguments[0].elements.some(ts.isSpreadElement))) continue;
    const inputs=combined?(source.arguments[0] as Syntax).elements:[source];
    for(const [i,call] of inputs.entries()){
      const element=combined?pattern.elements[i]:null;
      const symbol=combined ? (!element?.dotDotDotToken && !element?.initializer && element?.name) : pattern;
      if(!is(call,ts.isCallExpression) || !is(symbol,ts.isIdentifier)) continue;
      const service=services.get(thisMember((call.expression as Syntax).expression));
      const method=name(call.expression);
      if(!service || !method) continue;
      const args=call.arguments.map(arg=>ts.isIdentifier(arg)?params.get(arg.text):routeValue(arg,services));
      const known=args.filter(Boolean);
      if(known.length!==1) continue;
      const [param]=known;
      const index=args.indexOf(param);
      const argIndex=call.arguments.slice(0,index).some(ts.isSpreadElement)?null:index;
      for (const write of observerWrites(fn,symbol.text)) {
        const uses=bindings.filter((b:Wiki.Payload)=>b.key===write.key);
        if (!uses.length) continue;
        const refs=[write.ref,...uses.flatMap((b:Wiki.Payload)=>b.refs)];
        reads.push({component:name(cls),...param,service,method,argIndex,callRef:tsRef(call,method),
          fields:[...new Set(uses.map((b:Wiki.Payload)=>b.field))],viewRefs:[...new Set(refs)]});
      }
    }
  }
}

function bootstrapRoots(src:ts.SourceFile) {
  const roots=[], boot=new Set(), imports=new Map();
  for(const node of src.statements.filter(ts.isImportDeclaration)) {
    const from=literal(node.moduleSpecifier);
    if (node.importClause?.isTypeOnly) continue;
    for(const spec of (node.importClause?.namedBindings as ts.NamedImports|undefined)?.elements??[]) {
      if(spec.isTypeOnly) continue;
      const original=spec.propertyName?.text??name(spec);
      if(from==='@angular/platform-browser' && original==='bootstrapApplication') boot.add(name(spec));
      if(from?.startsWith('.')) imports.set(name(spec),{original,path:paths.join(paths.dirname(src.fileName),from)});
    }
  }
  for (const statement of src.statements.filter(ts.isExpressionStatement)) {
    let expr=statement.expression;
    while(ts.isCallExpression(expr) && ts.isPropertyAccessExpression(expr.expression))
      expr=expr.expression.expression;
    if(!ts.isCallExpression(expr) || !boot.has((expr.expression as Syntax).text)) continue;
    const arg=expr.arguments[0];
    if (!is(arg,ts.isIdentifier)) continue;
    const source=imports.get(arg.text);
    roots.push({component:source?.original??arg.text,path:source?.path??src.fileName,bootstrap:true,refs:[tsRef(expr,'bootstrapApplication')]});
  }
  return roots;
}

function requiredInputs(cls:ts.ClassDeclaration) {
  const factories=new Set();
  for(const s of cls.getSourceFile().statements.filter(ts.isImportDeclaration)) {
    if(literal(s.moduleSpecifier)!=='@angular/core' || s.importClause?.isTypeOnly) continue;
    for(const spec of (s.importClause?.namedBindings as ts.NamedImports|undefined)?.elements??[]) {
      if(!spec.isTypeOnly && (spec.propertyName?.text??name(spec))==='input') factories.add(name(spec));
    }
  }
  return cls.members.flatMap(m=>{
    const call=(m as Syntax).initializer;
    if(!is(call,ts.isCallExpression) || name(call.expression)!=='required' ||
       !factories.has((call.expression as Syntax).expression?.text)) return [];
    const alias=member(call.arguments[0],'alias');
    return [{key:alias?literal(alias.initializer):name(m),ref:tsRef(m,'required')}];
  });
}

// A template's existence does not prove that its controls can be reached.
// Seed only explicitly bootstrapped components and concrete route destinations.
function markReachable(roots:Wiki.Payload[],components:Wiki.Payload[],links:Wiki.Payload[]) {
  const byName=new Map(), byTag=new Map(), reached=new Map();
  for(const c of components) {
    byName.set(c.name,byName.has(c.name)?null:c);
    if(c.tag) byTag.set(c.tag,byTag.has(c.tag)?null:c);
  }
  for(const root of roots) {
    const c=byName.get(root.component);
    // A bare route declaration does not prove router-to-component input binding.
    if(!c || c.required.length || (root.path && ![root.path,root.path+'.ts',root.path+'/index.ts'].includes(c.path))) continue;
    if(!reached.has(c.name)) reached.set(c.name,{refs:[...root.refs,c.ref],conditions:[],conditionRefs:[],
      entry:root.entry??null,bootstrap:!!root.bootstrap});
    else if(reached.get(c.name).entry!==root.entry) reached.get(c.name).entry=null;
  }
  for(const [key,ancestry] of reached) {
    const host=byName.get(key);
    for(const use of host.children) {
      const child=byTag.get(use.tag);
      if(!child || !byName.get(child.name) || reached.has(child.name)) continue;
      if(host.imports && !host.imports.includes(child.name)) continue;
      if(child.required.some((input:Wiki.Payload)=>!use.inputs.includes(input.key))) continue;
      reached.set(child.name,{
        entry:ancestry.entry,bootstrap:ancestry.bootstrap,
        refs:[...ancestry.refs,use.ref,child.ref,child.selectorRef,...child.required.map((r:Wiki.Payload)=>r.ref)],
        conditions:[...ancestry.conditions,...use.conditions],
        conditionRefs:[...ancestry.conditionRefs,...use.conditionRefs],
      });
    }
  }
  for(const link of links) {
    const reachedBy=reached.get(link.source);
    link.reachable=!!reachedBy;
    link.bootstrap=!!reachedBy?.bootstrap;
    link.reachRefs=[...reachedBy?.refs??[],...link.reachRefs];
    if(reachedBy) {
      if(reachedBy.entry) link.sourceRoute=reachedBy.entry;
      link.conditions=[...reachedBy.conditions,...link.conditions];
      link.conditionRefs=[...reachedBy.conditionRefs,...link.conditionRefs];
    }
  }
}

export function analyzeNavigation(files:ReadonlyMap<string,string>,routes:Wiki.Payload[]=[]) {
  const links:Wiki.Payload[]=[],reads:Wiki.Payload[]=[],gaps=new Set<string>();
  const roots:Wiki.Payload[]=routes.filter(r=>r.component && r.ref && r.redirect==null && !r.path?.includes('**'))
    .map(r=>({component:r.component,entry:r.path,path:r.componentRef?.path,refs:[...r.parents??[],r.ref]}));
  const components=[];
  const gap=(message:string)=>gaps.add(message);
  for (const [path,body] of files) {
    if (!path.endsWith('.ts') || path.endsWith('.d.ts')) continue;
    const src=ts.createSourceFile(path,body,ts.ScriptTarget.Latest,true);
    if((src as ts.SourceFile & {parseDiagnostics:readonly ts.Diagnostic[]}).parseDiagnostics.length) continue;
    if(paths.basename(path)==='main.ts') roots.push(...bootstrapRoots(src));
    for(const cls of src.statements.filter(ts.isClassDeclaration)) {
      if (!cls.name) continue;
      const obj=componentConfig(cls)!;
      const template=componentTemplate(cls,files,obj);
      if (!template) continue;
      const selector=member(obj,'selector')?.initializer;
      const imported=member(obj,'imports')?.initializer;
      const tag=literal(selector), children:Wiki.Payload[]=[];
      const imports=imported?.elements?.map((e:Wiki.Payload)=>e.text);
      components.push({name:name(cls),path,tag,imports,children,required:requiredInputs(cls),ref:tsRef(cls.name,name(cls)),
        selectorRef:tag?tsRef(selector,tag):null});
      const fields=templateFacts(cls,template,links,children,gap);
      if (fields.length) findReads(cls,fields,reads,gap);
    }
  }
  markReachable(roots,components,links);
  return {links,reads,gaps:[...gaps]};
}
