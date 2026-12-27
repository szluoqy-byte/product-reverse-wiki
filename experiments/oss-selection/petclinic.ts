// Reads public Petclinic snapshots. Does not load project plugins or execute application code.
import { parseTemplate, TmplAstElement, TmplAstText, type TmplAstNode } from "@angular/compiler";
import ts from "typescript";
import SwaggerParser from "@apidevtools/swagger-parser";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, resolve, relative } from "node:path";
import assert from "node:assert/strict";

const [webDir, apiDir] = process.argv.slice(2);
assert(webDir && apiDir, "node petclinic.ts <web> <api>");
const web = resolve(webDir), api = resolve(apiDir);
function snapshot(dir:string, expected:string) {
  const git = (...args:string[]) => execFileSync("git", ["-C",dir,...args],{encoding:"utf8"}).trim();
  assert.equal(git("rev-parse","HEAD"), expected);
  assert.equal(git("status","--porcelain"), "");
  return expected;
}
const commits = {
  web:snapshot(web,"ca185ae6221dbe365f683bf5f339e8e949eb7000"),
  api:snapshot(api,"226abcdc12baa65f2f1cf4f49f2733d4319b7324")
};

const visits = join(web, "src/app/visits");
const file = join(visits, "visit-add/visit-add.component.html");
const tpl = parseTemplate(readFileSync(file, "utf8"), file);
assert.equal(tpl.errors, null);
const buttons:{label:string;line:number;inputs:(string|null)[][];outputs:(string|null)[][]}[] = [];
function inspect(n:TmplAstNode) {
  if (n instanceof TmplAstElement && n.name==="button") buttons.push({
    label: n.children.map(c => c instanceof TmplAstText ? c.value : "").join("").trim(),
    line: n.sourceSpan.start.line + 1,
    inputs: n.inputs.map(i => [i.name,"source" in i.value ? String(i.value.source) : null]),
    outputs: n.outputs.map(o => [o.name,"source" in o.handler ? String(o.handler.source) : null])
  });
  const nested=n as Partial<Record<'children'|'branches'|'cases',TmplAstNode[]>>;
  for (const key of ['children','branches','cases'] as const) for (const c of nested[key] ?? []) inspect(c);
}
tpl.nodes.forEach(inspect);
assert(buttons.some(b => b.label==="Add Visit" && b.inputs.some(([key]) => key==="disabled")));


const files = ["visit-form.ts","visit-add/visit-add.component.ts","visit-edit/visit-edit.component.ts"].map(f => join(visits,f));
const program = ts.createProgram(files, {
  noEmit:true, noLib:true, types:[], moduleResolution:ts.ModuleResolutionKind.Node10
});
const check = program.getTypeChecker();
const formUses:{file:string;line:number;declaration:string;definedAt:number}[]=[];
for(const f of files) {
  const src = program.getSourceFile(f);
  assert(src);
  ts.forEachChild(src, function visit(n) {
    if(ts.isIdentifier(n) && n.text==="visitSchema" && ts.isCallExpression(n.parent)) {
      let sym = check.getSymbolAtLocation(n);
      if(sym && sym.flags & ts.SymbolFlags.Alias) sym = check.getAliasedSymbol(sym);
      const decl = sym?.valueDeclaration;
      assert(decl && decl.getSourceFile().fileName===files[0]);
      formUses.push({
        file: relative(web,f), line:src.getLineAndCharacterOfPosition(n.getStart()).line+1,
        declaration:relative(web,decl.getSourceFile().fileName),
        definedAt:decl.getSourceFile().getLineAndCharacterOfPosition(decl.getStart()).line+1
      });
    }
    ts.forEachChild(n,visit);
  });
}
assert.equal(formUses.length,2);

interface Operation {verb:string;path:string;operation:string|null}
interface Contract {
  openapi:string;
  components:{schemas:Record<string,{required?:string[]}>};
  paths:Record<string,Record<string,{operationId:string;requestBody?:{content:Record<string,{schema:object}>}}>>;
}
const parsed:unknown = await SwaggerParser.dereference(join(api,"src/main/resources/openapi.yml"), {resolve:{external:false}});
function isContract(value:unknown):value is Contract {
  if(!value||typeof value!=="object"||!("openapi" in value)||!("paths" in value)||!("components" in value))return false;
  const {components}=value;
  return typeof value.openapi==="string"&&!!value.paths&&typeof value.paths==="object"&&
    !!components&&typeof components==="object"&&"schemas" in components&&!!components.schemas&&
    typeof components.schemas==="object"&&"VisitFields" in components.schemas&&"Visit" in components.schemas;
}
assert(isContract(parsed));
const spec=parsed;
const fields=spec.components.schemas.VisitFields;
const openapi={
  version:spec.openapi, paths:Object.keys(spec.paths).length, required:fields.required,
  operations:[] as (Operation & {schema:string})[]
};
for (const [path, item] of Object.entries(spec.paths)) {
  for (const [verb, op] of Object.entries(item)) {
    const payload=op?.requestBody?.content?.["application/json"]?.schema;
    if (payload===fields || payload===spec.components.schemas.Visit) {
      openapi.operations.push({path,verb,operation:op.operationId, schema:payload===fields?"VisitFields":"Visit"});
    }
  }
}
assert.deepEqual(openapi.operations.filter(x=>x.schema==="VisitFields").map(x=>x.operation).sort(),["addVisitToOwner","updateVisit"]);

// Focused adapter for this service's local const, this.entityUrl and URL expressions.
// Treat the base URL as a configured boundary, never evaluate application expressions.
const client = ts.createSourceFile("visit.service.ts", readFileSync(join(visits, "visit.service.ts"),"utf8"),ts.ScriptTarget.Latest,true);
const cls = client.statements.find((n):n is ts.ClassDeclaration=>ts.isClassDeclaration(n) && n.name?.text==="VisitService");
assert(cls);
const properties = new Map(cls.members.filter(ts.isPropertyDeclaration).map(p=>["this."+p.name.getText(),p.initializer]));
function route(e:ts.Expression|undefined, locals:Map<string,ts.Expression|undefined>, depth=0):string|null {
  if (!e || depth > 12) return null;
  if (ts.isStringLiteralLike(e)) return e.text;
  if (e.getText()==="environment.REST_API_URL") return "/";
  if (locals.has(e.getText())) return route(locals.get(e.getText()), locals, depth+1);
  if (ts.isTemplateExpression(e) && e.templateSpans.every(s=>ts.isIdentifier(s.expression))) {
    return e.head.text + e.templateSpans.map(s=>"{"+s.expression.getText()+"}"+s.literal.text).join("");
  }
  if (ts.isBinaryExpression(e) && e.operatorToken.kind===ts.SyntaxKind.PlusToken) {
    const left=route(e.left,locals,depth+1);
    const right=route(e.right,locals,depth+1);
    return left!==null && right!==null ? left+right : null;
  }
  if (ts.isIdentifier(e) && e.text==="visitId") return "{visitId}";
  return null;
}
const shape = (p:string)=>p.replace(/\{[^/{}]+\}/g,"{}");
function match(verb:string,path:string|null,ops:Operation[]) {
  if (!path) return null;
  const hits=ops.filter(op=>op.verb===verb && shape(op.path)===shape(path));
  return hits.length===1 ? hits[0].operation : null;
}
const ops=Object.entries(spec.paths).flatMap(([path,item])=>
  Object.entries(item).map(([verb,op])=>({verb,path,operation:op?.operationId??null}))
);
const clientCandidates:(Omit<Operation,"path">&{method:string;line:number;path:string|null})[]=[];
for (const method of cls.members.filter(ts.isMethodDeclaration)) {
  if(!method.body) continue;
  const locals = new Map(properties);
  ts.forEachChild(method.body, function walk(n) {
    if (ts.isVariableDeclaration(n)) locals.set(n.name.getText(),n.initializer);
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && /^this\.http\.(post|put)$/.test(n.expression.getText())) {
      const path=route(n.arguments[0],locals);
      const verb=n.expression.name.text;
      clientCandidates.push({
        method:method.name.getText(), line:client.getLineAndCharacterOfPosition(n.getStart()).line+1,
        verb, path, operation:match(verb,path,ops)
      });
    }
    ts.forEachChild(n,walk);
  });
}
assert.deepEqual(clientCandidates.map(x=>x.operation), ["addVisitToOwner","updateVisit"]);
const first=clientCandidates[0];
assert(first.path);
assert.equal(match(first.verb,first.path,[...ops,{verb:first.verb,path:first.path,operation:"otherProvider"}]),null);
assert.equal(match(first.verb,null,ops),null);
const ambiguityCheck="unknown on duplicate providers or missing path";
console.log(JSON.stringify({...commits,buttons,formUses,openapi,clientCandidates,ambiguityCheck},null,2));
