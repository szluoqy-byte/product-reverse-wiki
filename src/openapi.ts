import type * as Wiki from '../shared/knowledge.ts';
import SwaggerParser from '@apidevtools/swagger-parser';
import { isMap, isSeq, LineCounter, parseDocument } from 'yaml';

const verbs = new Set(['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'trace']);
const list = (x:unknown) => Array.isArray(x) ? x : [];
const text = (x:unknown) => typeof x === 'string' ? x : '';
const shape = (path:string) => path.replace(/\{[^/{}]+\}/g, '{}');

// A path alone never selects a provider. The caller must scope the operation
// list by service/configuration before using a unique template as a candidate.
export function matchOperation(operations:Wiki.Payload[], verb:string, path:string) {
  if (!text(path).startsWith('/') || !text(verb)) return null;
  const matches = operations.filter(op =>
    op.verb === verb.toUpperCase() && shape(op.path) === shape(path));
  return matches.length === 1 ? matches[0] : null;
}

// Index the original YAML object identities *before* in-memory dereferencing.
// References then lead back to the defining node, even under an allOf branch.
function indexLocations(doc:Wiki.Payload, root:Wiki.Payload, path:string, counter:Wiki.Payload, gap:(message:string)=>void) {
  const positions = new WeakMap();
  function span(node:unknown, key?:unknown, parts?:(string|number)[]) {
    return {
      path, start: counter.linePos(((key ?? node) as Wiki.Payload).range[0]).line,
      end: counter.linePos((node as Wiki.Payload).range[1] - 1).line,
      anchor: '#/' + parts!.map(p => String(p).replaceAll('~', '~0').replaceAll('/', '~1')).join('/')
    };
  }
  function index(node:unknown, value:Wiki.Payload, parts:(string|number)[], key?:unknown) {
    if (!value || typeof value !== 'object') return;
    positions.set(value, { node, parts, ref: span(node, key, parts) });
    if (isMap(node)) {
      for (const pair of node.items) {
        const name = String((pair.key as Wiki.Payload).value);
        if (name === '$ref' && !text(value[name]).startsWith('#/')) {
          gap(`第 ${counter.linePos((pair.key as Wiki.Payload).range[0]).line} 行含非本地引用，未读取`);
        }
        index(pair.value, value[name], [...parts, name], pair.key);
      }
    } else if (isSeq(node)) {
      node.items.forEach((item, i) => index(item, value[i], [...parts, i]));
    }
  }
  index(doc.contents, root, []);
  return {
    ref: (obj:Wiki.Payload) => positions.get(obj)?.ref,
    memberRef: (obj:Wiki.Payload, name:string, keyOnly:boolean = false) => {
      const { node, parts } = positions.get(obj);
      const pair = node.items.find((p:Wiki.Payload) => String(p.key.value) === name);
      if (pair) return span(keyOnly ? pair.key : pair.value, pair.key, [...parts, name]);
    },
    definition: (obj:Wiki.Payload) => {
      const parts = positions.get(obj)?.parts ?? [];
      return parts[0] === 'components' && parts[1] === 'schemas' ? parts[2] : undefined;
    },
    requiredRef: (items:unknown[], i:number) => {
      const { node, parts } = positions.get(items);
      return span(node.items[i], null, [...parts, i]);
    }
  };
}

function requestFields(op:Wiki.Payload, id:string, loc:Wiki.Payload, gap:(message:string)=>void, nested=false) {
  if (!op.requestBody) return [];
  const schema = op.requestBody.content?.['application/json']?.schema;
  const properties = new Map();
  const required = new Map();
  const active = new Set();
  const visited = new Set();

  // allOf can put the field and its required clause in different definitions.
  // Do not report an optional field when an unknown branch could require it.
  function collect(part:Wiki.Payload) {
    if (!loc.ref(part) || part.$ref || active.has(part) || part.oneOf || part.anyOf ||
        part.not || part.if || part.dependentRequired || part.dependentSchemas) return false;
    if (Object.hasOwn(part, 'required') &&
        (!Array.isArray(part.required) || !part.required.every(name => typeof name === 'string'))) return false;
    if (Object.hasOwn(part, 'allOf') && !Array.isArray(part.allOf)) return false;
    if (visited.has(part)) return true;
    active.add(part);
    for (const child of list(part.allOf)) if (!collect(child)) return false;
    active.delete(part);
    visited.add(part);
    list(part.required).forEach((name, i) => {
      if (!required.has(name)) required.set(name, loc.requiredRef(part.required, i));
    });
    for (const [name, field] of Object.entries(part.properties ?? {})) {
      // Multiple definitions require constraint intersection, not last-write-wins.
      if (properties.has(name)) {
        gap(`${id} 的请求字段 ${name} 有多处定义，约束交集待核验`);
        properties.set(name, null);
      } else {
        const ref = loc.memberRef(part.properties, name);
        properties.set(name, { field, ref, schema: loc.definition(part) ?? id });
      }
    }
    return true;
  }
  if (!collect(schema)) {
    gap(`${id} 的 JSON 请求模型缺失、引用未解析或存在未支持的条件组合，未归纳字段`);
    return [];
  }
  const fields = [];
  for (const [name, entry] of properties) {
    if (!entry) continue;
    const { field, schema, ref } = entry;
    const definitionRef = loc.ref(field);
    if (!ref || !definitionRef || field.$ref) {
      gap(`${id} 的请求字段 ${name} 定义未解析`);
      continue;
    }
    if (field.readOnly === true) continue;
    const result:Wiki.Payload = { name, schema, required: required.has(name), ref };
    if (ref.anchor !== definitionRef.anchor) result.definitionRef = definitionRef;
    if (result.required) result.requiredRef = required.get(name);
    if (field.allOf || field.oneOf || field.anyOf || field.if || field.not) {
      gap(`${id} 的请求字段 ${name} 仅记录顶层声明，未展开内部组合约束`);
    } else {
      for (const key of ['type', 'format']) if (text(field[key])) result[key] = field[key];
      for (const key of ['minLength', 'maxLength']) {
        if (Number.isInteger(field[key]) && field[key] >= 0) result[key] = field[key];
      }
    }
    fields.push(result);
  }
  if (!nested) return fields;
  // Preserve the object envelope. A required member applies only within its
  // own parent. Never flatten arrays, unions, recursive references or maps.
  const expanded:Wiki.Payload[]=[];
  function descend(field:Wiki.Payload, prefix:string, nodes:Wiki.Payload[], chain:Set<Wiki.Payload>) {
    if (!field?.properties || field.type==='array' || chain.has(field)) return;
    if (chain.size>=4 || expanded.length>=200) {
      gap(id+' 请求体已达到嵌套展开上限');
      return;
    }
    const members=requestFields({requestBody:{content:{'application/json':{schema:field}}}},id,loc,gap);
    for (const member of members) {
      if (expanded.length>=200) {gap(id+' 请求体已达到字段展开上限'); break;}
      const name=prefix+'.'+member.name;
      expanded.push({...member,name,within:prefix,ancestors:nodes});
      descend(field.properties[member.name],name,[...nodes,member.ref],new Set([...chain,field]));
    }
  }
  for (const item of fields) descend(properties.get(item.name)?.field,item.name,[item.ref],new Set());
  return [...fields,...expanded];
}

// For response-to-page checks only use explicit success JSON properties.
function responseMembers(response:Wiki.Payload,loc:Wiki.Payload) {
  const schema=response.content?.['application/json']?.schema, members:Wiki.Payload[]=[];
  function visit(object:Wiki.Payload,prefix:string,depth:number) {
    if(!object?.properties || object.oneOf || object.anyOf || object.allOf || depth>1) return;
    for (const [key,value] of Object.entries<Wiki.Payload>(object.properties)) {
      if(!value || value.$ref || value.writeOnly || !loc.ref(value) || members.length>=200) continue;
      const ref=loc.memberRef(object.properties,key);
      members.push({name:prefix+key,ref,definitionRef:loc.ref(value)});
      visit(value,prefix+key+'.',depth+1);
    }
  }
  visit(schema,'',0);
  return members;
}

async function readContract(path:string, source:string, gap:(message:string)=>void, detailed:boolean) {
  const lineCounter = new LineCounter();
  const doc = parseDocument(source, { lineCounter });
  if (doc.errors.length) throw new Error('YAML 解析失败');
  const root = doc.toJS({ maxAliasCount: 0 });
  if (!root?.openapi || !root.paths) throw new Error('未识别 OpenAPI 3 路径');
  const loc = indexLocations(doc, root, path, lineCounter, gap);
  // Never pass a filename, URL or repository-provided resolver to the library.
  const api:Wiki.Payload = await SwaggerParser.dereference(root, {
    resolve: { external: false, http: false, file: false }
  });
  const operations = [];
  for (const [route, item] of Object.entries<Wiki.Payload>(api.paths)) {
    if (!route.startsWith('/') || !loc.ref(item)) continue;
    for (const [method, op] of Object.entries<Wiki.Payload>(item)) {
      if (!verbs.has(method) || !loc.ref(op)) continue;
      const verb = method.toUpperCase();
      const id = text(op.operationId) || `${verb} ${route}`;
      if (!text(op.operationId)) gap(`${id} 未指定 operationId，暂用方法和路径标识`);
      const params = new Map();
      for (const param of [...list(item!.parameters), ...list(op.parameters)]) {
        const ref = loc.ref(param);
        if (!ref || !text(param.name) || !text(param.in)) {
          gap(`${id} 存在未解析的操作参数`);
          continue;
        }
        params.set(`${param.in}:${param.name}`, { name: param.name, in: param.in, ref });
      }
      const responses = [];
      for (const [status, response] of Object.entries<Wiki.Payload>(op.responses ?? {})) {
        if (status.startsWith('x-')) continue;
        const ref = loc.ref(response);
        if (!ref || response.$ref) {
          gap(`${id} 的 ${status} 响应未解析`);
          continue;
        }
        const item:Wiki.Payload={status,description:text(response.description),ref};
        if(detailed && /^2\d\d$/.test(status)) item.members=responseMembers(response,loc);
        responses.push(item);
      }
      const servers = list(op.servers ?? item!.servers ?? api.servers)
        .filter(s => loc.ref(s) && text(s.url))
        .map(s => ({ url: s.url, ref: loc.ref(s) }));
      operations.push({
        id, verb, path: route, summary: text(op.summary), tags: list(op.tags).filter(text),
        ref: loc.ref(op), pathRef: loc.memberRef(api.paths, route, true),
        servers, parameters: [...params.values()], responses,
        fields: requestFields(op, id, loc, gap, detailed)
      });
    }
  }
  return operations;
}

export async function analyzeOpenAPI(files:ReadonlyMap<string,string>,{detailed=false}={}) {
  const operations = [];
  const gaps=new Set<string>();
  for (const [path, source] of files) {
    if (!/\.(ya?ml|json)$/i.test(path)) continue;
    if (!/openapi/i.test(path) && !/["']?openapi["']?\s*:/.test(source)) continue;
    const gap = (reason:string) => gaps.add(`${path} · ${reason}`);
    try {
      operations.push(...await readContract(path, source, gap, detailed));
    } catch (error) {
      // Parser diagnostics can contain excerpts of source text or absolute paths.
      gap(`契约解析失败，未列入操作盘点（${(error as NodeJS.ErrnoException).code ?? (error as Error).name}）`);
    }
  }
  return { operations, gaps: [...gaps] };
}
