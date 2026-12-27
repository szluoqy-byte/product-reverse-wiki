import type * as Wiki from '../shared/knowledge.ts';
import {fieldsShape,isCurrent} from './schema.ts';
import {assertFacts} from './boundary.ts';
import { dimensions } from './source.ts';

const review = '宿主根据源码归纳，证据位置已核对，业务语义待复核。';
const positive = (value:number) => Number.isSafeInteger(value) && value > 0;
const named = (value:unknown) => typeof value === 'string' && !!value.trim();
const lineBreak = /\r\n?|\n/;

function linesOf(body:string) {
  const rows = body.split(lineBreak);
  if (rows.at(-1) === '') rows.pop();
  return rows;
}

function selected(project:Wiki.Project, repo:string, path:string) {
  const source = named(repo) && Object.hasOwn(project.sources, repo) && project.sources[repo];
  if (!source || !named(path) || !source.files.has(path) || !source.blobs.has(path))
    throw Error('文件超出已选源码范围');
  return source;
}

// Never open a host-supplied path. The in-memory maps came from the pinned Git snapshot.
export interface SelectedFile {repo:string;path:string;blob:string|undefined;lines:number}
type PacketRange={start?:number;limit?:number}
type Excerpt={snapshot_id:string;repo:string;path:string;blob:string|undefined;start:number;end:number;total:number;lines:{line:number;text:string}[]}
export function packet(project:Wiki.Project):{snapshot_id:string;files:SelectedFile[]}
export function packet(project:Wiki.Project,repo:string,path:string,range?:PacketRange):Excerpt
export function packet(project:Wiki.Project, repo?:string, path?:string, {start = 1, limit = 100} = {}) {
  const {snapshot_id} = project.snapshot;
  if (repo === undefined && path === undefined) {
    const files = [];
    for (const [name, source] of Object.entries(project.sources)) {
      for (const [file, body] of source.files) {
        files.push({repo:name, path:file, blob:source.blobs.get(file), lines:linesOf(body).length});
      }
    }
    return {snapshot_id, files};
  }
  const source = selected(project,repo!,path!);
  const rows = linesOf(source.files.get(path!)!);
  if (!positive(start) || !positive(limit) || start > Math.max(1,rows.length))
    throw Error('片段起始行或行数无效');
  const end = Math.min(rows.length, start - 1 + limit);
  const lines = rows.slice(start - 1,end).map((text,i)=>({line:start+i,text}));
  return {snapshot_id, repo:repo!, path:path!, blob:source.blobs.get(path!), start, end, total:rows.length, lines};
}

function checkKeys(value:unknown, allowed:string[]) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw Error('宿主数据须为对象');
  for (const name of Object.keys(value))
    if (!allowed.includes(name)) throw Error('宿主数据包含未声明字段 ' + name);
}

// Validate only the fields controlled by the host, deriving the eight shapes
// directly from the published schema. validateBundle checks joins after assembly.
function checkFields(dimension:Wiki.Dimension, fields:Wiki.Payload, modern:boolean) {
  const validate=fieldsShape(dimension,modern);
  if (!validate(fields)) {
    const err = validate.errors[0];
    throw Error('宿主记录字段无效 ' + dimension + err.instancePath + ' · ' + err.keyword+' '+JSON.stringify(err.params));
  }
}

export function checkSource(project:Wiki.Project, source:Wiki.Payload, cache:Map<string,string[]>) {
  checkKeys(source,['repo','path','blob','start','end','anchor']);
  const {repo,path,blob,start,end,anchor} = source;
  const selectedFile = selected(project,repo,path);
  if (!named(blob) || blob !== selectedFile.blobs.get(path)) throw Error('宿主证据 blob 与快照不符');
  if (!cache.has(blob)) cache.set(blob,linesOf(selectedFile.files.get(path)!));
  const lines = cache.get(blob)!;
  if (!positive(start) || !positive(end) || end < start || end > lines.length)
    throw Error('宿主证据行号越界');
  if (!named(anchor) || !lines.slice(start-1,end).some(line=>line.includes(anchor)))
    throw Error('未在引用行中找到宿主证据锚点');
}

export function applyCandidates(project:Wiki.Project, bundle:Wiki.Builder, candidates:Wiki.Payload,cache=new Map()) {
  checkKeys(candidates,['snapshot_id','records']);
  if (project.snapshot.profile !== 'general') throw Error('宿主补充仅支持 general 模式');
  if (candidates.snapshot_id !== project.snapshot.snapshot_id || bundle.k.snapshot_id !== candidates.snapshot_id)
    throw Error('宿主候选与构建快照不一致');
  if (!Array.isArray(candidates.records)) throw Error('宿主 records 须为数组');
  const ids = new Set(dimensions.flatMap(d=>bundle.k[d].map(r=>r.id)));
  // Preflight the entire submission before mutating records or the evidence index.
  for (const record of candidates.records) {
    checkKeys(record,['dimension','id','fields','sources','gaps']);
    const {dimension,id,fields,sources,gaps=[]} = record;
    if (!dimensions.includes(dimension)) throw Error('未知知识维度');
    if (!named(id) || !/^host\.\S+$/u.test(id) || ids.has(id)) throw Error('宿主 ID 必须以 host. 开头且不能重复');
    ids.add(id);
    checkFields(dimension,fields,isCurrent(bundle.k));
    if(isCurrent(bundle.k))assertFacts({fields,gaps},'/'+dimension,id);
    if (!Array.isArray(gaps) || !gaps.every(named)) throw Error('宿主记录 gaps 须为非空字符串的数组');
    if (!Array.isArray(sources) || !sources.length) throw Error('宿主记录缺少来源');
    for (const source of sources) checkSource(project,source,cache);
  }
  for (const {dimension,id,fields,sources,gaps=[]} of candidates.records) {
    const evidence = sources.map((s:Wiki.SourceRef & {repo:string})=>bundle.cite(s.repo,s));
    bundle.add(dimension,id,structuredClone(fields),evidence,isCurrent(bundle.k)?[...gaps]:[review,...gaps],'inferred');
  }
  return candidates.records.length;
}
