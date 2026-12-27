import type * as Wiki from '../shared/knowledge.ts';
// Analyze only the pinned, pre-filtered source map. Do not load tsconfig, plugins,
// installed declarations or the target's filesystem during module resolution.
import ts from 'typescript';
import {parseTemplate} from '@angular/compiler';
import {posix as paths} from 'node:path';

type Syntax=ts.Node & Wiki.Payload;
function is<T extends ts.Node>(node:unknown,predicate:(node:ts.Node)=>node is T):node is T {
  return !!node && predicate(node as ts.Node);
}
type Gap=(node:ts.Node,reason:string)=>void;
const text = (node:ts.Node|undefined) => node?.getText();
const literal = (node:unknown) => is(node, ts.isStringLiteralLike) ? node.text : null;
const name = (node:unknown):string|undefined => (node as {name?:{text?:string}})?.name?.text;
const member = (cls:ts.ClassDeclaration, key:string):Syntax|undefined => cls.members.find(m => name(m) === key);
const property = (node:Wiki.Payload|undefined, key:string) => node?.properties?.find((p:Syntax) => name(p) === key)?.initializer;
const namedCall = (node:unknown, key:string):node is ts.CallExpression => is(node, ts.isCallExpression) && text(node.expression) === key;
const unwrap = (node:ts.Node|null|undefined):Syntax => {
  while (node && (ts.isAsExpression(node) || ts.isParenthesizedExpression(node) || ts.isSatisfiesExpression(node))) {
    node = node.expression;
  }
  return node as Syntax;
};

function ref(node:ts.Node, anchor?:string) {
  const source = node.getSourceFile();
  const line = (offset:number) => source.getLineAndCharacterOfPosition(offset).line + 1;
  return {path:source.fileName.slice(1), start:line(node.getStart()), end:line(node.end-1), anchor};
}

function programFor(files:ReadonlyMap<string,string>) {
  const options = {noEmit:true, noLib:true, types:[], target:ts.ScriptTarget.Latest,
    moduleResolution:ts.ModuleResolutionKind.Node10};
  const sources = new Map();
  for (const [path, source] of files) {
    if (!path.endsWith('.ts') || path.endsWith('.d.ts')) continue;
    sources.set('/'+path, ts.createSourceFile('/'+path, source, options.target, true));
  }
  const host = {
    fileExists: (path:string) => sources.has(path),
    readFile: (path:string) => sources.get(path)?.text,
    getSourceFile: (path:string) => sources.get(path),
    getDefaultLibFileName: () => '',
    getCurrentDirectory: () => '/',
    getCanonicalFileName: (path:string) => path,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => '\n',
    writeFile: () => {throw Error('分析器禁止写入目标仓');},
  };
  return ts.createProgram([...sources.keys()], options, host);
}

function declaration(checker:ts.TypeChecker, node:ts.Node) {
  let symbol = checker.getSymbolAtLocation(node);
  if ((symbol?.flags ?? 0) & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol!);
  return symbol?.valueDeclaration as Syntax | undefined;
}

// Dependencies are not installed in the target workspace. The import specifier
// is sufficient to recognize a direct framework call, even after local renaming.
function imported(checker:ts.TypeChecker, node:ts.Node, module:string) {
  const origin = checker.getSymbolAtLocation(node)?.declarations?.[0];
  if (!is(origin,ts.isImportSpecifier) || origin.isTypeOnly) return null;
  const clause = origin.parent.parent;
  if (clause.isTypeOnly || literal(clause.parent.moduleSpecifier)!==module) return null;
  return (origin.propertyName ?? origin.name).text;
}
const formsImport = (checker:ts.TypeChecker,node:ts.Node) => imported(checker,node,'@angular/forms/signals');

function returned(fn:Wiki.Payload|undefined) {
  if (!fn?.body) return null;
  if (!ts.isBlock(fn.body)) return unwrap(fn.body);
  const steps = fn.body.statements;
  const last = steps.at(-1);
  if (is(last,ts.isReturnStatement) && steps.slice(0,-1).every(ts.isVariableStatement))
    return unwrap(last.expression);
  return null;
}

// Resolve exports from the TypeScript in-memory symbol table, never import the module.
function lazyTarget(loader:Wiki.Payload, sources:readonly ts.SourceFile[], checker:ts.TypeChecker) {
  let call=returned(loader), key='default';
  if (is(call,ts.isCallExpression) && (call.expression as Syntax).name?.text==='then') {
    const select=call.arguments[0], result=returned(select);
    const param=(select as Syntax)?.parameters?.[0];
    if (is(result,ts.isPropertyAccessExpression) && is(result.expression,ts.isIdentifier)
        && text(result.expression)===name(param)) key=result.name.text;
    else if (is(result,ts.isIdentifier) && is(param?.name,ts.isObjectBindingPattern)) {
      const binding=param.name.elements.find((e:Wiki.Payload)=>name(e)===result.text);
      if (!binding || binding.initializer || binding.dotDotDotToken) return null;
      key=binding.propertyName?.text ?? name(binding);
    } else return null;
    call=(call.expression as Syntax).expression;
  }
  if (!is(call,ts.isCallExpression) || call.expression.kind!==ts.SyntaxKind.ImportKeyword) return null;
  const request=literal(call.arguments[0]);
  if (!request?.startsWith('.')) return null;
  const resolved=paths.resolve(paths.dirname(call.getSourceFile().fileName),request);
  const file=sources.find(s=>s.fileName===resolved+'.ts' || s.fileName===resolved+'/index.ts' || s.fileName===resolved);
  const mod=file && checker.getSymbolAtLocation(file);
  let symbol=mod && checker.getExportsOfModule(mod).find(s=>s.name===key);
  if ((symbol?.flags ?? 0) & ts.SymbolFlags.Alias) symbol=checker.getAliasedSymbol(symbol!);
  const def=symbol?.valueDeclaration;
  if (!def || !sources.includes(def.getSourceFile())) return null;
  if (ts.isExportAssignment(def)) return unwrap(def.expression);
  return ts.isVariableDeclaration(def) ? unwrap(def.initializer) : def;
}

function guardDetails(route:Wiki.Payload, sources:readonly ts.SourceFile[], checker:ts.TypeChecker, gap:Gap, kinds:string[]) {
  const conditions=[], guardRefs=[], guardRedirects:(string|null)[]=[];
  for (const kind of kinds) {
    const group=unwrap(property(route,kind));
    if (!group) continue;
    const items=ts.isArrayLiteralExpression(group) ? group.elements : [group];
    for (const item of items) {
      const decl=ts.isIdentifier(item) ? declaration(checker,item) : item;
      const known=decl && sources.includes(decl.getSourceFile());
      const fn=known && (ts.isClassDeclaration(decl) ? member(decl,kind) : unwrap((decl as Syntax).initializer ?? decl));
      const value=returned(fn || undefined);
      if (!value) {
        conditions.push('['+text(item)+']');
        guardRefs.push(ref(item,kind));
        gap(item,'路由守卫条件未展开');
        continue;
      }
      guardRefs.push(ref(decl!,kind));
      conditions.push(kind+' · '+text(value)!.replace(/\s+/g,' '));
      function visit(node:ts.Node) {
        if (ts.isCallExpression(node)) {
          const [first]=node.arguments;
          const method=(node.expression as Syntax).name?.text;
          if (method==='parseUrl' && literal(first)) guardRedirects.push(literal(first));
          if (method==='createUrlTree' && is(first,ts.isArrayLiteralExpression)
              && first.elements.length && first.elements.every(e=>literal(e)!==null)) {
            guardRedirects.push(first.elements.map(literal).join('/').replace(/\/+/g,'/'));
          }
        }
        ts.forEachChild(node,visit);
      }
      visit(value);
    }
  }
  return {conditions,guardRefs,guardRedirects} as Record<string,unknown[]>;
}

// Only use literal route arrays. Recursion guard is per branch so the same
// array may appear in multiple places with different parent paths.
function inventory(sources:readonly ts.SourceFile[], checker:ts.TypeChecker, gap:Gap) {
  const roots = [], registered:ts.Expression[] = [], routes:Wiki.Payload[] = [], active = new Set();
  for (const source of sources) {
    for (const statement of source.statements) {
      if (!ts.isVariableStatement(statement)) continue;
      for (const d of statement.declarationList.declarations) {
        if (text(d.type) === 'Routes' || /(?:^routes|Routes)$/.test(name(d)!)) roots.push(d);
      }
    }
    ts.forEachChild(source, function visit(n) {
      if (namedCall(n,'provideRouter') || namedCall(n,'RouterModule.forRoot')) registered.push(n.arguments[0]);
      ts.forEachChild(n,visit);
    });
  }

  function follow(value:ts.Node, prefix:string, parents:Wiki.Payload[], guards:Record<string,unknown[]>) {
    const node = unwrap(value);
    if (!node || active.has(node) || active.size > 64) return gap(value,'路由数组缺失、嵌套过深或循环引用');
    active.add(node);
    if (ts.isIdentifier(node)) {
      const def = declaration(checker,node);
      if (def?.initializer && sources.includes(def.getSourceFile())) follow(def.initializer, prefix, parents, guards);
      else gap(node,'路由引用不可解析');
    } else if (ts.isArrayLiteralExpression(node)) {
      for (const item of node.elements) {
        if (ts.isSpreadElement(item)) {
          follow(item.expression, prefix, [...parents,ref(item,'route spread')], guards);
          continue;
        }
        const route = unwrap(item);
        const path = literal(property(route,'path'));
        if (path === null || route.properties.some(ts.isSpreadAssignment)) {
          gap(item,'未展开的动态路由');
          continue;
        }
        const fullPath = (prefix + '/' + path).replace(/\/+/g,'/').replace(/\/$/,'') || '/';
        const component=property(route,'component'), loader=property(route,'loadComponent');
        const target=loader ? lazyTarget(loader,sources,checker) : component && declaration(checker,component);
        const definition=is(target,ts.isClassDeclaration) && sources.includes(target.getSourceFile()) ? target : null;
        if (loader && !definition?.name) gap(loader,'懒加载组件导出未定位');
        const origin = ref(item, fullPath);
        const own=guardDetails(route,sources,checker,gap,['canActivate','canMatch','canLoad']);
        const restrictions=Object.fromEntries(Object.keys(own).map(k=>[k,[...(guards[k]??[]),...own[k]]]));
        routes.push({
          path:fullPath, component:name(definition) ?? (is(component,ts.isIdentifier) ? component.text : null),
          componentRef:definition?.name ? ref(definition.name,name(definition)) : null,
          ref:origin, parents, ...restrictions, redirect:literal(property(route,'redirectTo')),
        });
        const child=guardDetails(route,sources,checker,gap,['canActivateChild']);
        const inherited=Object.fromEntries(Object.keys(own).map(k=>[k,[...restrictions[k],...child[k]]]));
        const children = property(route,'children');
        if (children) follow(children,fullPath,[...parents,origin],inherited);
        const lazy=property(route,'loadChildren');
        if (lazy) {
          const array=lazyTarget(lazy,sources,checker);
          if (array) follow(array,fullPath,[...parents,origin],inherited);
          else gap(lazy,'懒加载子路由导出未定位');
        }
      }
    } else gap(node,'路由不是静态数组');
    active.delete(node);
  }

  const app = sources.filter(s => s.fileName.endsWith('/app.routes.ts'));
  const fallback = app.length ? roots.filter(d=>app.includes(d.getSourceFile())) : roots;
  const selected = registered.length ? registered : fallback.map(d => d.initializer);
  for (const root of selected) follow(root!,'',[],{});
  return routes;
}

// Recognize whitespace-only validation by its predicate, not by the helper's name.
function blankCheck(def:Wiki.Payload|undefined, checker:ts.TypeChecker) {
  if (!is(def,ts.isFunctionDeclaration) || def.body?.statements.length !== 1) return false;
  const call = (def.body.statements[0] as Syntax).expression;
  if (!is(call,ts.isCallExpression) || formsImport(checker,call.expression)!=='validate' ||
      text(call.arguments[0])!==name(def.parameters[0])) return false;
  const predicate = call.arguments[1];
  if (!is(predicate,ts.isArrowFunction)) return false;
  const branch = unwrap(predicate.body);
  if (!is(branch,ts.isConditionalExpression) || text(branch.whenFalse)!=='undefined' ||
      !ts.isCallExpression(branch.whenTrue) || formsImport(checker,branch.whenTrue.expression)!=='requiredError') return false;
  const condition = branch.condition;
  if (!ts.isBinaryExpression(condition) || condition.operatorToken.kind!==ts.SyntaxKind.AmpersandAmpersandToken) return false;
  const comparison = condition.right;
  return text(condition.left)!.replace(/\s+/g,'')==='value().length>0' &&
    ts.isBinaryExpression(comparison) && comparison.operatorToken.kind===ts.SyntaxKind.EqualsEqualsEqualsToken &&
    text(comparison.left)==='value().trim()' && literal(comparison.right)==='';
}

function rulesFrom(schema:Syntax, checker:ts.TypeChecker, gap:Gap) {
  const rules:Wiki.Payload[] = [];
  const init = unwrap(schema.initializer ?? schema);
  const fn = is(init,ts.isCallExpression) && formsImport(checker,init.expression)==='schema' ? init.arguments[0] : init;
  if (!is(fn,ts.isArrowFunction) || !is(fn.parameters[0]?.name, ts.isIdentifier)) {
    gap(schema,'未识别的表单规则声明');
    return rules;
  }
  const body = ts.isBlock(fn.body) ? fn.body.statements : [fn.body];
  for (const line of body) {
    const call = ts.isExpressionStatement(line) ? line.expression : line;
    const [arg,value] = (call as Syntax).arguments ?? [];
    if (!ts.isCallExpression(call) || !is(arg,ts.isPropertyAccessExpression) ||
        text(arg.expression) !== name(fn.parameters[0])) {
      gap(line,'条件或嵌套校验未归纳');
      continue;
    }
    const def = declaration(checker,call.expression);
    const kind = formsImport(checker,call.expression) ?? (blankCheck(def,checker) ? 'notBlank' : null);
    const rule:Wiki.Payload = {field:arg.name.text, kind, ref:ref(call,text(arg)+'.'+kind)};
    if (kind === 'notBlank' && call.arguments.length === 1) {
      if (!blankCheck(def,checker)) {
        gap(call,'空白校验实现未确认');
        continue;
      }
      rule.definitionRef = ref(def!,name(def)??'validate');
      rule.value = true;
    } else if (kind === 'required' && call.arguments.length === 1) rule.value = true;
    else if (['maxLength','minLength'].includes(kind!) && call.arguments.length === 2 && is(value,ts.isNumericLiteral)) {
      rule.value = Number(value.text);
    } else {
      gap(call,'自定义或条件校验未归纳 · '+text(call.expression));
      continue;
    }
    rules.push(rule);
  }
  return rules;
}

function initialValues(cls:ts.ClassDeclaration, model:Wiki.Payload) {
  const init = member(cls, model?.name?.text)?.initializer;
  const obj = namedCall(init,'signal') && unwrap(init.arguments[0]);
  if (!is(obj,ts.isObjectLiteralExpression) || obj.properties.some(ts.isSpreadAssignment)) return [];
  const initial = [];
  for (const item of obj.properties) {
    const node = (item as Syntax).initializer;
    if (!node || !name(item)) continue;
    let value;
    if (ts.isStringLiteralLike(node)) value = node.text;
    else if (ts.isNumericLiteral(node)) value = Number(node.text);
    else if (node.kind === ts.SyntaxKind.NullKeyword) value = null;
    else if ([ts.SyntaxKind.FalseKeyword,ts.SyntaxKind.TrueKeyword].includes(node.kind)) value = node.kind === ts.SyntaxKind.TrueKeyword;
    else continue;
    initial.push({field:name(item), value, ref:ref(item,name(item))});
  }
  return initial;
}

function controls(files:ReadonlyMap<string,string>,cls:ts.ClassDeclaration,form:string,gap:Gap) {
  const info:Wiki.Payload = {fields:[], submit:null, alert:null, rootRef:null};
  const decorator = ts.getDecorators(cls)?.find(d => namedCall(d.expression,'Component'));
  const url = property((decorator?.expression as ts.CallExpression|undefined)?.arguments[0],'templateUrl');
  const path = literal(url) && paths.join(paths.dirname(cls.getSourceFile().fileName.slice(1)),url.text);
  if (!path || !files.has(path)) {
    gap(cls,'未找到外部表单模板');
    return info;
  }
  const {nodes,errors} = parseTemplate(files.get(path)!,path);
  if (errors?.length) {
    gap(cls,'模板解析失败');
    return info;
  }
  const source = (n:Wiki.Payload,anchor?:string) => ({path,start:n.sourceSpan.start.line+1,end:n.sourceSpan.end.line+1,anchor});
  const attr = (n:Wiki.Payload,key:string) => n.attributes?.find((a:Wiki.Payload) => a.name === key)?.value;
  const binding = (n:Wiki.Payload,key:string) => n.inputs?.find((i:Wiki.Payload) => i.name === key)?.value.source;
  const label = (n:Wiki.Payload) => n.children?.map((c:Wiki.Payload)=>typeof c.value==='string'?c.value:'').join('').trim() || null;
  const labels = new Map(), fields:Wiki.Payload[] = [], buttons:Wiki.Payload[] = [], alerts:Wiki.Payload[] = [], roots:Wiki.Payload[] = [];
  function visit(n:Wiki.Payload, within?:boolean) {
    if (n.name === 'form') {
      within = binding(n,'formRoot') === form;
      if (within) roots.push(n);
    }
    if (within && n.name === 'label' && attr(n,'for')) labels.set(attr(n,'for'), n);
    if (within && n.name === 'button' && attr(n,'type') === 'submit') buttons.push(n);
    if (within && binding(n,'formField')?.startsWith(form+'.')) fields.push(n);
    if (attr(n,'class')?.split(/\s+/).includes('alert')) {
      const message = n.children.find((c:Wiki.Payload)=>c.value?.source)?.value.source.match(/^\{\{\s*(\w+\(\))\s*\}\}$/);
      if (message) alerts.push({expression:message[1],ref:source(n,message[1])});
    }
    for (const key of ['children','branches','cases']) for (const child of n[key] ?? []) visit(child,within);
  }
  for (const node of nodes) visit(node,false);
  if (roots.length !== 1) {
    gap(cls,'未找到唯一的 formRoot 绑定');
    return info;
  }
  const start = roots[0].startSourceSpan;
  info.rootRef = {path,start:start.start.line+1,end:start.end.line+1,anchor:form};
  if (alerts.length === 1) info.alert=alerts[0];
  if (alerts.length > 1) gap(cls,'存在多处警告区域');
  for (const n of fields) {
    const field = binding(n,'formField').slice(form.length+1);
    const tag = labels.get(attr(n,'id'));
    info.fields.push({field, label:tag ? label(tag) : null, ref:source(n,field),
      labelRef:tag ? source(tag,field) : null});
  }
  if (buttons.length===1 && label(buttons[0])) {
    const button = buttons[0];
    info.submit = {label:label(button),disabled:binding(button,'disabled') ?? null,ref:source(button,'submit')};
  } else gap(cls,'提交按钮未唯一定位');
  return info;
}

function injected(cls:ts.ClassDeclaration, expression:Wiki.Payload, checker?:ts.TypeChecker) {
  if (!is(expression,ts.isPropertyAccessExpression) || expression.expression.kind!==ts.SyntaxKind.ThisKeyword) return null;
  const init = member(cls,expression.name.text)?.initializer;
  const ctor=cls.members.find((m):m is ts.ConstructorDeclaration=>ts.isConstructorDeclaration(m) && !!m.body);
  const param=ctor?.parameters.find((p:ts.ParameterDeclaration)=>name(p)===expression.name.text && ts.isParameterPropertyDeclaration(p,ctor));
  const token=namedCall(init,'inject') ? init.arguments[0] : is(param?.type,ts.isTypeReferenceNode) && param.type.typeName;
  if (!token) return null;
  if (checker && checker.getSymbolAtLocation(token)?.declarations?.length)
    return imported(checker,token,'@angular/common/http');
  return text(token);
}

function redirect(cls:ts.ClassDeclaration,expression:Wiki.Payload) {
  if (!is(expression,ts.isCallExpression)) return null;
  if ((expression.expression as Syntax).name?.text === 'navigate' && injected(cls,(expression.expression as Syntax).expression)==='Router') {
    const array = expression.arguments[0];
    if (!is(array,ts.isArrayLiteralExpression)) return null;
    const segments = array.elements.map(e => literal(e) ?? (ts.isPropertyAccessExpression(e) ? ':'+e.name.text : null));
    if (!segments[0]?.startsWith('/') || segments.includes(null)) return null;
    return {target:segments.join('/'), expression:text(expression), ref:ref(expression,'navigate')};
  }
  return null;
}

function submission(cls:ts.ClassDeclaration, config:Wiki.Payload, gap:Gap) {
  const result:Wiki.Payload = {call:null, success:null, failure:null};
  const action = property(property(config,'submission'),'action');
  if (!is(action,ts.isArrowFunction) || !is(action.body,ts.isBlock)) return result;
  const attempts = action.body.statements.filter(ts.isTryStatement);
  if (attempts.length !== 1) return result;
  const attempt = attempts[0];
  const steps = attempt.tryBlock.statements;
  const awaited = steps.filter(s => {
    const exp = ts.isVariableStatement(s) ? s.declarationList.declarations[0].initializer : (s as Syntax).expression;
    return is(exp,ts.isAwaitExpression);
  });
  if (awaited.length !== 1) {
    gap(attempt,'无法唯一识别提交请求');
    return result;
  }
  const step = awaited[0];
  const pending = ts.isVariableStatement(step) ? step.declarationList.declarations[0].initializer : (step as Syntax).expression;
  const call = namedCall(pending.expression,'firstValueFrom') ? pending.expression.arguments[0] : pending.expression;
  if (!is(call,ts.isCallExpression) || !ts.isPropertyAccessExpression(call.expression)) return result;
  const service = injected(cls,call.expression.expression);
  if (!service) return result;
  const method = call.expression.name.text;
  result.call = {service, method, ref:ref(call,method)};
  for (const s of steps.slice(steps.indexOf(step)+1)) {
    if (!ts.isExpressionStatement(s) || !ts.isCallExpression(s.expression)) break;
    const fn = s.expression.expression as Syntax;
    let nav = redirect(cls,s.expression);
    if (!nav && fn.expression?.kind === ts.SyntaxKind.ThisKeyword) {
      const helper = member(cls,fn.name.text)?.body?.statements;
      if (helper?.length===1) nav = redirect(cls,helper[0].expression);
    }
    if (nav) {
      result.success = {...nav,triggerRef:ref(s,text(fn))};
      break;
    }
  }
  const errors = attempt.catchClause?.block.statements;
  if (errors?.length === 1 && ts.isExpressionStatement(errors[0])) {
    result.failure = {expression:text(errors[0].expression),ref:ref(errors[0],'catch')};
  }
  return result;
}

// Record only literal URLs that are actually consumed by an HTTP request.
// Do not publish arbitrary configuration values or credentials.
function publicBase(url:string) {
  if (!url || !/^https?:\/\/[^/?#]+(?:\/[^?#]*)?$/.test(url)) return false;
  try {
    const parsed=new URL(url);
    return !parsed.username && !parsed.password;
  } catch { return false; }
}

function registeredBases(sources:readonly ts.SourceFile[],checker:ts.TypeChecker,gap:Gap) {
  const bases:Wiki.Payload[]=[];
  for(const file of sources) {
    ts.forEachChild(file,function visit(n) {
      if (ts.isCallExpression(n) && imported(checker,n.expression,'@angular/common/http')==='provideHttpClient') {
        for(const feature of n.arguments) {
          if (!ts.isCallExpression(feature) || imported(checker,feature.expression,'@angular/common/http')!=='withInterceptors') continue;
          const list=feature.arguments[0];
          if (!is(list,ts.isArrayLiteralExpression)) { gap(feature,'HTTP 拦截器列表未解析'); continue; }
          for(const item of list.elements) {
            const decl=ts.isIdentifier(item) ? declaration(checker,item) : item;
            if (!decl || !sources.includes(decl.getSourceFile())) continue;
            const fn=(decl as Syntax).initializer ?? decl;
            const [request,next]=fn.parameters??[];
            const result=returned(fn);
            if (!is(result,ts.isCallExpression) || text(result.expression)!==name(next) || !name(request)) continue;
            let clone=result.arguments[0];
            if (is(clone,ts.isIdentifier)) {
              const local=declaration(checker,clone);
              if (!is(local,ts.isVariableDeclaration) || local.parent.parent.parent!==fn.body || !(local.parent.flags & ts.NodeFlags.Const)) continue;
              clone=local.initializer!;
            }
            if (!namedCall(clone,name(request)+'.clone')) continue;
            const options=clone.arguments[0];
            const url=property(options,'url');
            if (!url) continue;
            const original=name(request)+'.url';
            let prefix;
            if (ts.isTemplateExpression(url) && url.templateSpans.length===1 &&
                text(url.templateSpans[0].expression)===original && !url.templateSpans[0].literal.text) prefix=url.head.text;
            if (ts.isBinaryExpression(url) && url.operatorToken.kind===ts.SyntaxKind.PlusToken &&
                text(url.right)===original) prefix=literal(url.left);
            if (!publicBase(prefix!) || (options as Syntax).properties.some(ts.isSpreadAssignment)) {
              gap(url,'拦截器改写地址无法静态还原');
              continue;
            }
            bases.push({key:'relative',url:prefix,ref:ref(fn,'HTTP URL'),registrationRef:ref(feature,'withInterceptors')});
          }
        }
      }
      ts.forEachChild(n,visit);
    });
  }
  return bases;
}

// A parameter's *declaration* must reach the request unchanged. Lose the proof
// on assignment, member write, local alias/escape or use by earlier calls.
function parameterIndex(method:Wiki.Payload,request:Wiki.Payload,checker:ts.TypeChecker,expression:Syntax) {
  const e=unwrap(expression);
  if (!is(e,ts.isIdentifier)) return null;
  const origin=ts.isShorthandPropertyAssignment(e.parent) ?
    checker.getShorthandAssignmentValueSymbol(e.parent)?.valueDeclaration : declaration(checker,e);
  const index=method.parameters.indexOf(origin);
  if (index<0 || (origin as ts.ParameterDeclaration).dotDotDotToken || !ts.isIdentifier((origin as ts.ParameterDeclaration).name)) return null;
  const touched=(node:ts.Node):boolean|undefined=>{
    if (node.getStart()>=request.getStart()) return false;
    if (ts.isIdentifier(node) && declaration(checker,node)===origin) return true;
    return ts.forEachChild(node,touched);
  };
  return touched(method.body) ? null : index;
}

// Keep one source position per template slot. Literal or unresolved local
// values may explain URL shape but must never prove a data hand-off.
function slot(arg:Syntax,resolve:(expr:Syntax)=>number|null) {
  const member=ts.isPropertyAccessExpression(arg);
  const index=resolve(member?arg.expression:arg);
  return {path:'{'+(member?arg.name.text:arg.text)+'}',slots:[{
    index,field:index!==null && member ? arg.name.text : null
  }]};
}

// Reduce a closed set of URL expressions. Dynamic path segments are names
// carried by parameters or explicit local bindings, never evaluated values.
function routeExpression(node:ts.Node|undefined, locals:Map<string,ts.Expression|undefined>, params:Set<string|undefined>, checker:ts.TypeChecker, bases:Wiki.Payload[], resolve:(expr:Syntax)=>number|null, first:boolean=true, depth:number=0):Wiki.Payload|null {
  const e=unwrap(node);
  if (!e || depth>12) return null;
  const part=(next:Syntax,head:boolean)=>routeExpression(next,locals,params,checker,bases,resolve,head,depth+1);
  if (ts.isStringLiteralLike(e)) return {path:e.text};
  const key=text(e);
  if (locals.has(key!)) return part(locals.get(key!)!,first);
  if (first && ts.isPropertyAccessExpression(e) && ts.isIdentifier(e.expression) && !params.has(text(e.expression))) {
    const decl=declaration(checker,e);
    const url=literal(decl?.initializer);
    const baseRef=decl && publicBase(url!) ? ref(decl,key) : null;
    if (baseRef && !bases.some((b:Wiki.Payload)=>b.key===key && b.url===url && b.ref.path===baseRef.path))
      bases.push({key,url,ref:baseRef});
    if (decl && !baseRef) return null;
    return {path:url ? (url.endsWith('/')?'/':'') : '/',baseKey:key,baseRef};
  }
  if (ts.isTemplateExpression(e)) {
    const result:Wiki.Payload={path:e.head.text,slots:[]};
    for (const span of e.templateSpans) {
      const arg=unwrap(span.expression);
      const field=ts.isIdentifier(arg) ? arg.text : ts.isPropertyAccessExpression(arg) ? arg.name.text : null;
      const source=ts.isPropertyAccessExpression(arg) ? text(arg.expression) : field;
      if (!field) return null;
      if (!result.path && first) {
        const head=part(arg,true);
        if (!head?.baseKey) return null;
        Object.assign(result,head);
      } else if (params.has(source!) || locals.has(source!)) {
        const fragment=slot(arg,resolve);
        result.path+=fragment.path;
        result.slots.push(...fragment.slots);
      } else return null;
      result.path+=span.literal.text;
    }
    return result;
  }
  if (ts.isBinaryExpression(e) && e.operatorToken.kind===ts.SyntaxKind.PlusToken) {
    const left=part(e.left,first), right=part(e.right,false);
    return left && right ? {...left,path:left.path+right.path,
      slots:[...(left.slots??[]),...(right.slots??[])]} : null;
  }
  if (!first && ts.isIdentifier(e) && params.has(key)) return slot(e,resolve);
  if (!first && ts.isPropertyAccessExpression(e) && params.has(text(e.expression))) return slot(e,resolve);
  return null;
}

function projection(node:Wiki.Payload,checker:ts.TypeChecker) {
  const pipe=node.parent, call=pipe?.parent;
  if (!is(pipe,ts.isPropertyAccessExpression) || pipe.name.text!=='pipe' ||
      !is(call,ts.isCallExpression) || call.arguments.length!==1 || !ts.isReturnStatement(call.parent)) return null;
  const map=call.arguments[0];
  if (!ts.isCallExpression(map) || !['rxjs','rxjs/operators'].some(module=>imported(checker,map.expression,module)==='map')) return null;
  const fn=map.arguments[0];
  const value=returned(fn);
  if (!is(value,ts.isPropertyAccessExpression) || text(value.expression)!==name((fn as Syntax).parameters[0])) return null;
  return {unwrapKey:value.name.text, unwrapRef:ref(map,'map')};
}

function httpCalls(cls:ts.ClassDeclaration, checker:ts.TypeChecker, bases:Wiki.Payload[], gap:Gap) {
  const calls:Wiki.Payload[] = [];
  const props = cls.members.filter(ts.isPropertyDeclaration).map(p=>['this.'+name(p),p.initializer] as const);
  for (const method of cls.members.filter((m):m is ts.MethodDeclaration & {body:ts.Block}=>ts.isMethodDeclaration(m) && !!m.body)) {
    const params=new Set(method.parameters.map(name));
    const locals = new Map(props);
    for (const s of method.body.statements) {
      if (ts.isVariableStatement(s) && (s.declarationList.flags & ts.NodeFlags.Const)) {
        for (const d of s.declarationList.declarations) locals.set(name(d)!,d.initializer);
      }
      ts.forEachChild(s,function visit(node) {
        if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) &&
            injected(cls,node.expression.expression,checker)==='HttpClient') {
          const verb = node.expression.name.text.toUpperCase();
          if (!['POST','PUT','DELETE','PATCH','GET'].includes(verb)) return;
          const resolve=(e:Syntax)=>parameterIndex(method,node,checker,e);
          const url = routeExpression(node.arguments[0],locals,params,checker,bases,resolve);
          const path = url?.path.startsWith('/') && !url.path.startsWith('//') && !/[?#]/.test(url.path) ? url.path : null;
          if (!path) gap(node,'动态 HTTP 路径未解析');
          const body=unwrap(node.arguments[1]);
          const writes=['POST','PUT','PATCH'].includes(verb);
          const bodyKey=writes && is(body,ts.isObjectLiteralExpression) &&
            body.properties.length===1 ? name(body.properties[0]) ?? null : null;
          const wrapped=bodyKey && body.properties[0];
          const value=wrapped ? (ts.isShorthandPropertyAssignment(wrapped) ? wrapped.name : wrapped.initializer) : body;
          const payloadIndex=writes ? resolve(value) : null;
          const slots=path ? [...path.matchAll(/\{[^}/]+\}/g)] : [];
          const positions=slots.length===url?.slots?.length ? url.slots : slots.map(()=>({index:null,field:null}));
          const pathParamIndexes=positions.map((p:Wiki.Payload)=>p.index);
          const pathParamFields=positions.map((p:Wiki.Payload)=>p.field);
          const baseKey=path ? url!.baseKey??'relative' : null;
          const base=bases.filter((b:Wiki.Payload)=>b.key===baseKey);
          const baseRef=url?.baseRef ?? (baseKey==='relative' && base.length===1 ? base[0].ref : null);
          calls.push({service:name(cls),method:name(method),verb,path,ref:ref(method,name(method)),
            baseKey,baseRef,bodyKey,payloadIndex,pathParamIndexes,pathParamFields,
            unwrapKey:null,unwrapRef:null,...projection(node,checker)});
        }
        ts.forEachChild(node,visit);
      });
    }
  }
  return calls;
}

export function analyzeAngular(files:ReadonlyMap<string,string>) {
  const program = programFor(files);
  const checker = program.getTypeChecker();
  const forms:Wiki.Payload[]=[], calls = [], gaps=new Set<string>();
  function gap(node:ts.Node, reason:string) {
    const place = node && ref(node,'');
    gaps.add((place ? place.path+':'+place.start+' ' : '') + reason);
  }
  const sources = program.getSourceFiles().filter(s => {
    if (!(s as ts.SourceFile & {parseDiagnostics?:readonly ts.Diagnostic[]}).parseDiagnostics?.length) return true;
    gap(s,'TS 文件未通过语法解析');
    return false;
  });
  const routes = inventory(sources, checker, gap);
  const bases = registeredBases(sources,checker,gap);
  for (const source of sources) {
    for (const cls of source.statements.filter((s):s is ts.ClassDeclaration=>ts.isClassDeclaration(s) && !!s.name)) {
      calls.push(...httpCalls(cls,checker,bases,gap));
      for (const p of cls.members) {
        if (!is((p as Syntax).initializer,ts.isCallExpression) || formsImport(checker,(p as Syntax).initializer.expression)!=='form') continue;
        const [model, validator, config] = (p as Syntax).initializer.arguments;
        const schema = is(validator,ts.isArrowFunction) ? validator : validator && declaration(checker,validator);
        if (!schema || !sources.includes(schema.getSourceFile())) {
          gap(p,'表单规则引用未解析');
          continue;
        }
        const id = name(schema) ?? name(cls)+'.'+name(p);
        forms.push({
          component:name(cls), name:name(p), schema:id, ref:ref(p,name(p)), schemaRef:ref(schema,id),
          rules:rulesFrom(schema,checker,gap), initial:initialValues(cls,model),
          ...controls(files,cls,name(p)!,gap), ...submission(cls,config,gap),
        });
      }
    }
  }
  return {routes,forms,calls,bases,gaps:[...gaps]};
}
