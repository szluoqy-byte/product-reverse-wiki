import type {Source,Settings,Library,FileItem,Pinned,Summary} from '../shared/domain.ts';
import type {Body} from '../shared/http.ts';
import {scopeFilter} from '../shared/scope.ts';
import { execFileSync } from 'node:child_process';
import { realpathSync, statSync, readdirSync, existsSync } from 'node:fs';
import { resolve, dirname, join, sep } from 'node:path';
import { readProjectConfig, safePath } from '../src/source.ts';
import { survey } from '../src/survey.ts';
import { ensure, field, number, errorMessage, readJSON, UserError } from './util.ts';

type SourceInput=NonNullable<Body<'create'>['sources']>[number];
const isRecord=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);

const allowedKey = /^[a-z][a-z0-9_-]{0,55}$/;
const allowedRepo = /^[\w.-]+(?:\/[\w.-]+)?$/;
const validCommit = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

export function settings(input:Partial<Settings>={}):Settings {
  const mode = input.mode ?? 'agent';
  ensure(['static','agent'].includes(mode),'请选择解析方式');
  return { mode, modelId:field(input.modelId,'模型连接',80,true),
    localOnly:input.localOnly === true,
    parallel:number(input.parallel??2,1,8,'并行度'), rounds:number(input.rounds??1,0,3,'复查轮数'),
    maxCalls:input.maxCalls==null?null:number(input.maxCalls,1,1000,'模型请求上限') };
}

function paths(key:string,list:string[]=[],label:string){
  ensure(Array.isArray(list) && list.length<=4000,key+' 的'+label+'请按目录或文件选择，最多 4000 项');
  return [...new Set(list.map(value=>{
    const p=field(value,label,2048).replace(/\/+$/,'');
    ensure(safePath(p)&&!/^[a-z]:/i.test(p),key+' 的'+label+'请填写仓内相对路径，不能含盘符、隐藏目录或上级目录');
    return p;
  }))];
}

// Incomplete forms can be saved. The explicit check below requires usable repositories.
export function sources(rows:SourceInput[]=[]):Source[] {
  ensure(Array.isArray(rows) && rows.length<=50, '最多配置 50 个仓库');
  const keys = new Set();
  return rows.map((item,index) => {
    const caption='第 '+(index+1)+' 个仓库';
    const key=field(item.key,caption+'标识');
    ensure(allowedKey.test(key) && !keys.has(key),caption+'标识重复或无效。请用小写字母开头，可含数字、短横线或下划线');
    keys.add(key);
    const path=field(item.path,'仓库路径',2048,true);
    const repository=field(item.repository,'仓库名',200,true)||key;
    ensure(allowedRepo.test(repository) && !repository.split('/').some(v=>v==='.' || v==='..'),key+' 的仓库名应为英文名称或组织/仓库名');
    const github=item.github === true;
    ensure(!github || repository.includes('/'),key+' 的 GitHub 名称须包含组织和仓库名');
    const adapter=item.adapter??'source';
    ensure(['source','angular','openapi'].includes(adapter),'未知解析器');
    const include=paths(key,item.include,'包含路径'),exclude=paths(key,item.exclude,'排除路径');
    ensure(item.wholeRepository===undefined || item.wholeRepository===!include.length,key+' 的整仓设置与包含路径冲突');
    return {key,path,repository,github,adapter,include,exclude};
  });
}

export function withAdapters(rows:Source[],adapters:Body<'check'>['adapters']) {
  if(!adapters)return rows;
  ensure(Object.keys(adapters).every(key=>rows.some(s=>s.key===key)),'代码来源已变化，请重新检查',409);
  return rows.map(s=>Object.hasOwn(adapters,s.key)?{...s,adapter:adapters[s.key]}:s);
}

// Resolve identity, paths and permissions from the saved library only. A task can
// select fewer repositories, narrow their includes and add exclusions.
export function taskSources(rows:Source[],scope:Body<'check'>['scope']) {
  if(!scope)return rows;
  ensure(scope.length,'请至少选择一个仓库');
  const choices=new Map(scope.map(item=>[item.key,item]));
  ensure(choices.size===scope.length,'本次任务不能重复选择同一个仓库');
  const selected=rows.filter(r=>choices.has(r.key));
  ensure(selected.length===choices.size,'代码来源已变化，请重新选择仓库',409);
  return selected.map(row=>{
    const {key}=row,choice=choices.get(key)!;
    const include=choice.include?paths(key,choice.include,'包含路径'):row.include;
    if(choice.include){
      const {allows}=scopeFilter(row);
      ensure(include.length&&include.every(allows),key+' 的所选路径超出知识库范围或已被排除');
    }
    const exclude=paths(key,[...(row.exclude??[]),...(choice.exclude??[])],'排除路径');
    return {...row,include,exclude};
  });
}

export function fromManifest(data:unknown, base:string) {
  ensure(isRecord(data) && isRecord(data.repos) && Object.keys(data.repos).length, '清单需要 product 和非空 repos');
  ensure(!data.profile || data.profile==='general','服务仅支持 general 清单，请使用通用产品清单');
  const name=field(data.product,'产品名');
  const rows=sources(Object.entries(data.repos).map(([key,r])=>{
    ensure(isRecord(r), '请检查清单中的仓库配置');
    const entry=r as Partial<SourceInput>;
    return {key,path:resolve(base,field(r.path,'仓库路径',2048)),
      repository:entry.repository,include:entry.include,exclude:entry.exclude,wholeRepository:entry.wholeRepository,github:entry.github,adapter:entry.adapter};
  }));
  const mode=rows.every(r=>r.adapter!=='source')?'static':'agent';
  ensure(mode==='static'||rows.every(r=>r.adapter==='source'), '清单混用了静态和通用源码模式，请为各仓库选择同一解析方式');
  return {name,sources:rows,settings:settings({mode})};
}

function git(path:string, ...args:string[]) {
  const env:NodeJS.ProcessEnv={...process.env,GIT_TERMINAL_PROMPT:'0',GIT_NO_LAZY_FETCH:'1',GIT_OPTIONAL_LOCKS:'0'};
  for(const key of ['GIT_DIR','GIT_WORK_TREE','GIT_INDEX_FILE','GIT_OBJECT_DIRECTORY','GIT_COMMON_DIR']) delete env[key];
  return execFileSync('git',['--no-replace-objects','-C',path,...args],{
    env,stdio:['ignore','pipe','pipe'],encoding:'utf8',maxBuffer:64*1024*1024,timeout:20000
  }).trimEnd();
}
const natural = (a:FileItem,b:FileItem) => a.name.localeCompare(b.name,'zh-CN',{numeric:true});
// Ask Windows for canonical paths before comparing Explorer and Git spellings.
const canonical = process.platform==='win32'?realpathSync.native:realpathSync;
const within = (file:string, root:string) => file === root || file.startsWith(root+sep);

export class Repositories {
  readonly roots:string[];
  grants:string[];
  constructor(roots:string[],grants:string[]=[]) {
    this.roots=[...new Set(roots.map(dir=>canonical(dir)))];
    this.grants=grants;
    ensure(this.roots.length>0 && this.roots.every(r=>r!==dirname(r) && statSync(r).isDirectory()),'请指定允许读取的工作目录，不能使用磁盘根目录');
  }
  path(value:string) {
    const raw=resolve(this.roots[0],field(value,'路径',2048));
    let file;
    try { file=canonical(raw); }
    catch { throw new UserError('路径不存在或无法读取，请检查本机路径'); }
    ensure(this.roots.some(r=>within(file,r)), '路径在授权目录之外。请在启动服务时通过 WIKI_REPO_ROOTS 添加该目录');
    return file;
  }
  directory(value?:string, manifests=false) {
    const path=this.path(value || this.roots[0]);
    const parent=this.roots.some(r=>within(dirname(path),r)) ? dirname(path) : null;
    let entries;
    try { entries=readdirSync(path,{withFileTypes:true}); }
    catch { throw new UserError('无法浏览该目录'); }
    const items=entries.filter(e=>!e.name.startsWith('.') && e.name!=='node_modules' &&
      (e.isDirectory() || (manifests && e.isFile() && e.name.endsWith('.json'))))
      .map(e=>({name:e.name,file:e.isFile()})).sort(natural);
    const bare=existsSync(join(path,'objects')) && existsSync(join(path,'HEAD'));
    // A bare repository contains Git internals, not the files to pick for analysis.
    return {path,parent,items:bare&&!manifests?[]:items,git:existsSync(join(path,'.git'))||bare};
  }
  manifest(value:string) {
    const path=this.path(value);
    const stat=statSync(path);
    ensure(stat.isFile() && path.endsWith('.json') && stat.size<=1024*1024,'请选择小于 1 MB 的 JSON 项目清单');
    let data;
    try { data=readJSON(path); } catch { throw new UserError('项目清单不是有效的 JSON'); }
    return fromManifest(data,dirname(path));
  }
  repository(value:string) {
    // A user-picked Git root grants no general directory browsing, manifest
    // access, nested repositories or other access under its parent.
    const raw=resolve(this.roots[0],field(value,'仓库路径',2048));
    let path;
    if(this.grants.includes(raw)) {
      try { path=canonical(raw); } catch {}
      ensure(path===raw && path!==dirname(path),'已授权的仓库已移动，请重新选择');
    } else path=this.path(value);
    try {
      const dir=canonical(git(path,'rev-parse','--absolute-git-dir'));
      ensure(within(dir,path)||this.roots.some(root=>within(dir,root)),'Git 数据目录位于授权范围之外');
      const root=git(path,'rev-parse','--is-bare-repository')==='true' ? dir :
        canonical(git(path,'rev-parse','--show-toplevel'));
      ensure(root===path,'请选择 Git 仓库根目录，仓内目录请在「高级配置」里选择');
      return path;
    } catch(error) {
      if(error instanceof UserError) throw error;
      throw new UserError('无法识别 Git 仓库，请检查仓库路径和读取权限');
    }
  }
  grant(value:string) {
    let path;
    try { path=canonical(value); } catch {}
    ensure(path && path!==dirname(path),'请选择一个可读取的本机 Git 仓库');
    const proposed=new Repositories(this.roots,[path]);
    proposed.repository(path);
    if(!this.roots.some(root=>within(path,root))&&!this.grants.includes(path))this.grants.push(path);
    return path;
  }
  commit(path:string, value:string) {
    const ref=field(value??'HEAD','版本',256);
    ensure(!ref.startsWith('-') && !/[\s~^:?*\[\\]|\.{2}|@\{/.test(ref),'请选择分支、标签或提交号');
    try {
      const hash=git(path,'rev-parse','--verify','--end-of-options',ref+'^{commit}');
      if(validCommit.test(hash)) return hash;
    } catch {}
    throw new UserError('找不到版本 '+ref+'，请确认本地已有该提交，或选择其他分支或标签');
  }
  currentCommit(path:string) {
    try { return this.commit(path,'HEAD'); } catch {}
    // The sample fetches may populate only FETCH_HEAD. Never read it in a
    // worktree: an unborn local branch must not pick up an unrelated fetch.
    if(git(path,'rev-parse','--is-bare-repository')==='true') {
      try { return this.commit(path,'FETCH_HEAD'); } catch {}
      throw new UserError('裸仓库没有可读取的提交，请检查本机仓库');
    }
    throw new UserError('当前分支没有可读取的提交，请先在本机提交代码或切换分支');
  }
  refs(value:string) {
    const path=this.repository(value);
    const refs=git(path,'for-each-ref','--format=%(refname)','refs/heads','refs/remotes','refs/tags').split('\n').filter(Boolean);
    // Shallow bare sample repositories can have FETCH_HEAD but no local branch.
    const pins=[];
    for(const ref of ['HEAD','FETCH_HEAD']) {
      try { pins.push({ref,commit:this.commit(path,ref)}); } catch {}
    }
    return {path,refs,pins};
  }
  tree(value:string,ref?:string,sub='',expectedCommit?:string) {
    const path=this.repository(value);
    // A ref can still be queried explicitly by older inspection clients.
    // The workspace and its file picker follow the current checkout.
    const commit=ref===undefined?this.currentCommit(path):this.commit(path,ref);
    ensure(expectedCommit===undefined || expectedCommit===commit,'仓库已切换提交，请重新打开文件选择器',409);
    ensure(!sub || typeof sub==='string' && safePath(sub),'仓内路径无效');
    let rows;
    try { rows=git(path,'ls-tree','-z',commit+(sub?':'+sub:'')); }
    catch { throw new UserError('当前提交中找不到该目录，请重新选择范围'); }
    const items=[];
    for (const row of rows.split('\0')) {
      const [mode]=row.split(' ');
      if(!['040000','100644','100755'].includes(mode)) continue;
      const name=row.slice(row.indexOf('\t')+1);
      if(!safePath(name) || name.includes('\uFFFD'))continue;
      items.push({name,file:mode!=='040000'});
    }
    items.sort((a,b)=>Number(a.file)-Number(b.file)||natural(a,b));
    return {commit,items};
  }
  pin({product,sources:rows,settings:opts}:Library):Pinned {
    ensure(rows.length,'请先添加至少一个 Git 仓库');
    const repos:Pinned["repos"]=Object.create(null);
    for (const item of rows) {
      const {key,repository,include,exclude=[],github}=item;
      try {
        ensure(item.path,'请填写本机 Git 仓库路径');
        const path=this.repository(item.path);
        const adapter=opts.mode==='agent' ? 'source' : item.adapter;
        ensure(adapter!=='source'|| opts.mode==='agent','请在新建任务中选择 Angular 或 OpenAPI 解析器');
        repos[key]={path,repository,github,commit:this.currentCommit(path),adapter,include,
          ...(!include.length&&{wholeRepository:true}),...(exclude.length&&{exclude})};
      } catch(error) { throw new UserError(key+' · '+errorMessage(error)); }
    }
    return {product,repos};
  }
}

export function loadSnapshot(config:Pinned, roots:string[], grants:string[]=[]) {
  const access=new Repositories(roots,grants);
  for(const entry of Object.values(config.repos)) {
    ensure(access.repository(entry.path)===entry.path,'仓库地址已变化，请重新检查');
  }
  return readProjectConfig(config,roots[0]);
}

export function inspect(config:Pinned, roots:string[], grants:string[]=[]):Summary {
  const project=loadSnapshot(config,roots,grants);
  const {snapshot_id,files,lines,chunks}=survey(project);
  const reports=Object.entries(project.sources).map(([key,{meta,coverage}])=>({
    key,commit:meta.commit,adapter:meta.adapter,include:meta.include,exclude:meta.exclude??[],...coverage
  }));
  return {snapshot_id,files,lines,chunks:chunks.length,reports};
}
