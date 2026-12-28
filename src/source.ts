import {dimensions,type Repository,type Builder,type Project,type SourceFiles,type Citation,type SourceRef,type Sections,type Rows,type Metadata,type Evidence} from '../shared/knowledge.ts'
import type {Dimension} from '../shared/domain.ts'
type RepoInput=Partial<Repository>&{path:string;repository:string;commit:string}
type Entry=[string,string]
import { isUtf8 } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

export const digest = (value:unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const unique = <T>(values:Iterable<T>) => [...new Set(values)];

const maxBuffer = 128 * 1024 ** 2;
function git(dir:string, args:string[], input?:string) {
  const env:NodeJS.ProcessEnv = { ...process.env, GIT_NO_LAZY_FETCH: '1', GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' };
  for (const key of ['GIT_DIR','GIT_WORK_TREE','GIT_INDEX_FILE','GIT_OBJECT_DIRECTORY','GIT_COMMON_DIR'])
    delete env[key];
  return execFileSync('git', ['--no-replace-objects','-C',dir,...args],
    { env, input, maxBuffer, stdio: ['pipe','pipe','pipe'] });
}

function checkKeys(obj:unknown, allowed:string[]) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw Error('清单字段须为对象');
  for (const key of Object.keys(obj)) if (!allowed.includes(key)) throw Error('不支持的清单字段 ' + key);
}

export const safePath = (path:unknown):path is string => typeof path === 'string' && !/[\\\x00-\x1f]/.test(path)
  && path.split('/').every(p => p && !p.startsWith('.'));

// Match complete path components. A rule for "src/api" must not match "src/api2".
// Check ancestors rather than scanning every configured rule for every file.
export function matchesPath(file:string, roots:Set<string>, matched?:Set<string>) {
  if (!roots?.size) return false;
  let found=false;
  for (let path=file; ; ) {
    if (roots.has(path)) {
      if (!matched) return true;
      matched.add(path);
      found=true;
    }
    const slash=path.lastIndexOf('/');
    if (slash<0) return found;
    path=path.slice(0,slash);
  }
}
const excluded = /(^|\/)(tests?|__tests__|fixtures?|__fixtures__|e2e|specs?|mocks?|__mocks__|docs?|examples?|stories|node_modules|dist|generated|vendor)(\/|$)|[.](spec|test|mock|stories|e2e|cy)[.]/i;
const testFile = /(?:Tests?|IT)\.java$|(?:^|\/)test_[^/]+\.py$|_test\.(go|py|rs)$/;

// These extra exclusions apply to general source packets only. They supplement
// the caller's production scope, which must still omit unrelated or private data.
function sourceExclusion(file:string) {
  const name = file.slice(file.lastIndexOf('/') + 1);
  if (/(^|[._/-])(secrets?|credentials?|private[-_]keys?|id_(rsa|dsa|ecdsa|ed25519)|kubeconfig|passwd)([./]|$)/i.test(file)
    || /\.(env(\..*)?|pem|key|p12|pfx|jks|keystore|crt|cer)$/i.test(name)
    || /^(client[-_]secret|service[-_]account)([._-]|$)/i.test(name)) return 'sensitive';
  if (!safePath(file)) return 'unsafePath';
  if (excluded.test(file) || testFile.test(file)
    || /(^|\/)(testing|testdata|__snapshots__|cypress|coverage|documentation)(\/|$)/i.test(file)
    || /(^|[._/-])(tests?|mocks?|fixtures?|e2e|conftest)([._/-]|$)/i.test(file)
    || /(^|[._/-])specs?([._/]|$)/i.test(file) || /^Test[A-Z]|(?:Tests?|Specs?)\./.test(name)
    || /^(readme|license|notice|changelog|contributing|authors)([._-]|$)|\.(md|mdx|markdown|rst|adoc|asciidoc|feature)$/i.test(name))
    return 'excluded';
}

// Inspect sizes only for in-scope blobs. A large asset must not exhaust the
// output buffer and hide unrelated source files in the same Git invocation.
function* sourceBatches(dir:string, entries:Entry[], skipped:Record<string,number>) {
  const sizes = git(dir, ['cat-file','--batch-check=%(objectsize)'],
    entries.map(([,blob])=>blob+'\n').join('')).toString().split('\n');
  let batch = [], used = 0;
  for (const [index,entry] of entries.entries()) {
    const size = Number(sizes[index]);
    if (!Number.isSafeInteger(size) || size < 0) throw Error('无法读取 ' + entry[0]);
    // Space for the object ID, type, decimal size and line breaks in --batch.
    const bytes = size + 100;
    if (bytes > maxBuffer) { skipped.tooLarge++; continue; }
    if (used + bytes > maxBuffer) {
      yield batch;
      batch = [];
      used = 0;
    }
    batch.push(entry);
    used += bytes;
  }
  if (batch.length) yield batch;
}

function readBlobs(dir:string, entries:Entry[], files:Map<string,string>, blobs:Map<string,string>, skipped:Record<string,number>|null) {
  // Read raw Git objects only. Do not checkout files, follow links or run project filters.
  const bytes = git(dir, ['cat-file','--batch'], entries.map(([,blob])=>blob+'\n').join(''));
  const decoder = new TextDecoder('utf8',{fatal:true});
  let i = 0;
  for (const [file,blob] of entries) {
    const nl = bytes.indexOf(10,i);
    const [actual,type,size] = bytes.subarray(i,nl).toString().split(' ');
    const end = nl + 1 + Number(size);
    if (actual !== blob || type !== 'blob' || bytes[end] !== 10) throw Error('无法读取 ' + file);
    const raw = bytes.subarray(nl+1,end);
    i = end + 1;
    if (skipped && raw.includes(0)) { skipped.binary++; continue; }
    if (skipped && !isUtf8(raw)) { skipped.nonUtf8++; continue; }
    const text = decoder.decode(raw);
    if (skipped && /[\x01-\x08\x0b\x0e-\x1f\x7f]/.test(text)) { skipped.binary++; continue; }
    if (skipped && /^-----BEGIN (?:[\w-]+ )*PRIVATE KEY-----/m.test(text)) { skipped.sensitive++; continue; }
    if (text.includes('\0')) throw Error('不支持二进制输入 ' + file);
    files.set(file,text);
    blobs.set(file,blob);
  }
}

function snapshotRepo(key:string, config:RepoInput, base:string):SourceFiles {
  checkKeys(config, ['path','repository','commit','include','exclude','wholeRepository','adapter','github']);
  const { path, repository, commit, include=[], exclude=[], wholeRepository=false, adapter='source', github = false } = config;
  if (!/^[a-z][a-z0-9_-]*$/.test(key) || !['angular','openapi','source'].includes(adapter)
    || typeof github !== 'boolean' || typeof path !== 'string' || !path
    || typeof repository !== 'string' || !/^[\w.-]+(?:\/[\w.-]+)?$/.test(repository)
    || (github && !repository.includes('/'))) throw Error('仓库标识或适配器无效 ' + key);
  if (typeof commit !== 'string' || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(commit))
    throw Error(key + ' 必须指定完整的 Git commit，不能使用分支');
  // A missing/empty allowlist in a CLI manifest must never grant implicit access.
  // The workspace pins the user's full-repository choice explicitly for replay.
  if (!Array.isArray(include) || !include.every(safePath) || wholeRepository !== (include.length===0))
    throw Error('必须声明允许读取的生产源文件或目录 ' + key);
  if (!Array.isArray(exclude) || !exclude.every(safePath))
    throw Error('排除范围必须使用仓内相对路径 ' + key);
  const included=new Set(include), omitted=new Set(exclude), matchedExclusions=new Set<string>();
  const dir = resolve(base, path);
  if (git(dir, ['cat-file','-t',commit]).toString().trim() !== 'commit') throw Error('无效提交 ' + commit);
  const tree = git(dir, ['ls-tree','-rz','--full-tree',commit]);
  const eligible = {source:undefined, angular:/\.(ts|html)$/i, openapi:/\.(ya?ml|json|java|properties)$/i}[adapter];
  const skipped:Record<string,number>|null = adapter==='source' || wholeRepository ? {outsideScope:0,notRegular:0,unsafePath:0,excluded:0,
    sensitive:0,tooLarge:0,binary:0,nonUtf8:0,...(eligible&&{unsupported:0})} : null;
  const entries:Entry[] = [];
  let tracked = 0, excludedByUser = 0;
  for (let start = 0; start < tree.length;) {
    const end = tree.indexOf(0,start);
    if (end < 0) throw Error('无法读取 Git 文件列表 ' + key);
    const row = tree.subarray(start,end);
    start = end + 1;
    tracked++;
    // Git paths are byte strings. Lossy decoding could merge distinct evidence paths.
    if (!isUtf8(row)) { if(skipped) skipped.unsafePath++; continue; }
    const entry = row.toString('utf8');
    const pos = entry.indexOf('\t');
    const [mode,type,blob] = entry.slice(0,pos).split(' ');
    const file = entry.slice(pos+1);
    if (!wholeRepository && !matchesPath(file,included)) {
      if (skipped) skipped.outsideScope++;
      continue;
    }
    // Enforce exclusions before requesting blob sizes or content, for every adapter.
    if (matchesPath(file,omitted,matchedExclusions)) {
      excludedByUser++;
      continue;
    }
    if (type !== 'blob' || !/^100(644|755)$/.test(mode)) {
      if (skipped) skipped.notRegular++;
      continue;
    }
    // A full scan discovers canonical contracts in specs/. A scoped scan
    // still needs the exact filename. Neither bypasses tests/ or user exclusions.
    const contract=(wholeRepository || included.has(file)) && /(^|\/)openapi\.(ya?ml|json)$/i.test(file);
    const filtered=contract?file.replace(/(^|\/)specs\//gi,'$1'):file;
    if (skipped) {
      const reason = sourceExclusion(filtered);
      if (reason) { skipped[reason]++; continue; }
      if (eligible && !eligible.test(file)) { skipped.unsupported++; continue; }
    } else {
      if (!safePath(file) || excluded.test(filtered) || testFile.test(file) || !eligible!.test(file)) continue;
    }
    entries.push([file, blob]);
  }
  const files = new Map<string,string>(), blobs = new Map<string,string>();
  if (entries.length) {
    const batches = skipped ? sourceBatches(dir,entries,skipped) : [entries];
    for (const batch of batches) readBlobs(dir,batch,files,blobs,skipped);
  }
  if (skipped && omitted.size) skipped.userExcluded=excludedByUser;
  if (!files.size && omitted.size) throw Error(key + ' 没有可分析的生产文件，请在高级配置中检查包含和排除路径。已按规则排除 '+excludedByUser+' 个文件');
  if (!files.size) throw Error(key + ' 没有可分析的生产文件，请检查版本与范围'
    + (skipped ? '，跳过统计 '+JSON.stringify(skipped) : ''));
  const meta = {repository,commit,adapter,github,include:[...included].sort(),
    ...(wholeRepository&&{wholeRepository:true}),...(omitted.size&&{exclude:[...omitted].sort()})};
  const matchedIncludes=new Set<string>();
  if (included.size) for (const file of files.keys()) matchesPath(file,included,matchedIncludes);
  const coverage = {tracked,selected:files.size,...(skipped && {skipped}),
    unmatched:meta.include.filter(p=>!matchedIncludes.has(p)),
    ...(omitted.size&&{excludedByUser,unmatchedExclude:meta.exclude!.filter(p=>!matchedExclusions.has(p))})};
  return {meta,files,blobs,coverage};
}

export function readProject(configPath:string) {
  const config = JSON.parse(readFileSync(configPath,'utf8'));
  return readProjectConfig(config,dirname(resolve(configPath)));
}

// The service checks an in-memory, already pinned manifest before writing a job.
export function readProjectConfig(config:{product:string;profile?:string;repos:Record<string,RepoInput>},base:string):Project {
  checkKeys(config,['product','profile','repos']);
  const {product,profile='general',repos} = config;
  if (typeof product !== 'string' || !product.trim() || !['inventory','petclinic','general'].includes(profile)
    || !repos || Array.isArray(repos) || !Object.keys(repos).length) throw Error('产品清单不完整');
  if (profile==='petclinic' && (repos.web?.adapter!=='angular' || repos.api?.adapter!=='openapi'))
    throw Error('Petclinic 需要 web 和 api 两个仓库');
  const sources = Object.fromEntries(Object.keys(repos).sort().map(id=>
    [id,snapshotRepo(id,repos[id],base)]));
  const input = {product,profile,repos:Object.fromEntries(Object.entries(sources).map(([k,v])=>[k,v.meta]))};
  const snapshot = {...input, snapshot_id:'S-'+digest(input).slice(0,20), kind:'analysis_bundle',
    release_verified:false,runtime_observed:false,configuration:'按所列代码与仓内配置分析，未核对部署环境'};
  return {snapshot,sources};
}

export {dimensions};

export function newBundle(project:Project, buildId:string, {legacy=false}={}):Builder {
  const {snapshot,sources} = project;
  const details = snapshot.profile==='general' ? '按入口、表单、客户端调用与契约恢复条件行为，缺乏交接证据的路径保持分段'
    : snapshot.profile==='petclinic' ? '深入分析就诊表单及从主人到就诊列表的候选路径' : '尚未追踪具体界面行为和跨仓交接';
  const k = {format:legacy?'product-wiki.v0.2':'product-wiki.v0.3',
    ...(!legacy&&{purpose:'existing_product_behavior'}),snapshot_id:snapshot.snapshot_id,build_id:buildId,evidence_file:'evidence.json',
    scope:snapshot.product+' · 声明范围内的静态入口和契约盘点。'+details+'。',
    gaps:['仓库组合未核实为配套发布，未运行系统或核对实际账号、部署配置。'],
    ...Object.fromEntries(dimensions.map(d=>[d,[] as Rows[Dimension][]])) as Sections};
  const evidence = new Map<string,Citation>();
  function cite(repo:string, ref:SourceRef) {
    const {path,start,end=start,anchor} = ref;
    const id='E.'+digest([repo,path,start,end,anchor]).slice(0,16);
    const source=sources[repo];
    if (!source?.files.has(path)) throw Error('引用超出已选文件范围 '+repo+'/'+path);
    const {github,repository,commit} = source.meta;
    const item:Citation = {id,repo,path,lines:[start,end],anchor,blob:source.blobs.get(path)!};
    if (github) item.url='https://github.com/'+repository+'/blob/'+commit+'/'+path.split('/').map(encodeURIComponent).join('/')+'#L'+start+'-L'+end;
    evidence.set(id,item);
    return id;
  }
  function add<D extends Dimension>(dimension:D,id:string,fields:Omit<Rows[D],keyof Metadata>,refs:(string|null|false|undefined)[],gaps:string[]=[],basis='inferred'):Rows[D] {
    const row={id,...fields,basis,evidence_ids:unique(refs.filter((v):v is string=>!!v)),gaps:unique(gaps)} as Rows[D];
    (k[dimension] as Rows[D][]).push(row);
    return row;
  }
  const e:Omit<Evidence,"evidence">={format:legacy?'product-wiki.evidence.v0.2':'product-wiki.evidence.v0.3',origin:'static_analysis',snapshot,build_id:buildId};
  return {k,add,cite,finish(retained:string[]=[]){
    k.gaps=unique(k.gaps);
    for(const d of dimensions) k[d].sort((a,b)=>a.id.localeCompare(b.id,'en'));
    const used = new Set([...retained,...dimensions.flatMap(d=>k[d].flatMap(row=>row.evidence_ids))]);
    const selected = [...evidence.values()].filter(x=>used.has(x.id));
    return {knowledge:k,evidence:{...e,evidence:selected}};
  }};
}
