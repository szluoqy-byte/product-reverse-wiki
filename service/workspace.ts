import type {State,WorkspaceInfo,Library,Model,Id} from '../shared/domain.ts';
import type {Body} from '../shared/http.ts';
import { mkdirSync, existsSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { ensure, find, field, now, readJSON, writeJSON, UserError, errorCode } from './util.ts';
import { settings, sources, withAdapters, Repositories } from './repositories.ts';
import { importSamples, publish, recoverPublication, compareVersions } from './versions.ts';
import { Jobs, busy } from './jobs.ts';
import { modelConfig, probe } from './models.ts';
import { nativePicker } from './folder.ts';

export type Picker=(()=>Promise<string|null>)|null;
export interface WorkspaceOptions {root:string; storage:string; roots:string[]; samples:boolean; picker?:Picker}

function ownWorkspace(storage:string) {
  const lock=join(storage,'service.lock');
  mkdirSync(storage,{recursive:true,mode:0o700});
  for(let n=0;n<2;n++) {
    try {
      writeFileSync(lock,String(process.pid),{flag:'wx',mode:0o600});
      return ()=>rmSync(lock,{force:true});
    } catch(error) {
      if(errorCode(error)!=='EEXIST')throw error;
      try { process.kill(readJSON<number>(lock),0); }
      catch(e) {
        if(errorCode(e)==='ESRCH') {rmSync(lock,{force:true});continue;}
      }
      break;
    }
  }
  throw new UserError('这个工作区已有管理服务运行，请打开原地址或选择另一个 WIKI_HOME');
}

export class Workspace {
  readonly access:Repositories;
  readonly picker:Picker;
  readonly storage:string;
  readonly file:string;
  readonly release:()=>void;
  readonly state:State;
  readonly jobs:Jobs;
  private choosing=false;
  constructor({root,storage,roots,samples,picker=nativePicker}:WorkspaceOptions) {
    this.access=new Repositories(roots);
    this.picker=picker;
    this.storage=storage;
    this.file=join(storage,'workspace.json');
    this.release=ownWorkspace(storage);
    try {
      this.state=existsSync(this.file)?readJSON<State>(this.file):{
        format:1,libraries:samples?importSamples(root,storage):[],models:[],defaultModel:'',jobs:[],grants:[]
      };
      ensure(this.state.format===1,'工作区格式无法识别');
      this.access.grants=this.state.grants??=[];
      for(const lib of this.state.libraries) {
        // Only change future checks. Preserve the exact commits in jobs and builds.
        if(lib.sources.some(row=>'ref' in row))lib.sources=sources(lib.sources);
        recoverPublication(this.dir(lib),lib);
      }
      this.jobs=new Jobs(this);
      this.save();
    } catch(error) { this.release(); throw error; }
  }
  save() { writeJSON(this.file,this.state); }
  library(id:string) { return find(this.state.libraries,id,'知识库'); }
  dir(lib:Id) { return join(this.storage,'libraries',lib.id); }
  info():WorkspaceInfo {
    return {roots:this.access.roots,canPick:!!this.picker,...this.state,
      jobs:this.state.jobs.map(({input,events,...job})=>({...job,mode:input.settings.mode,
        modelName:input.model?.name,files:input.summary.files}))};
  }
  async choose() {
    ensure(this.picker,'本机未提供系统选择器。请通过 WIKI_REPO_ROOTS 配置目录');
    ensure(!this.choosing,'系统选择器已经打开，请先完成选择',409);
    this.choosing=true;
    try {
      const folder=await this.picker();
      if(!folder||this.jobs.closed)return {path:null};
      const path=this.access.grant(folder);
      this.save();
      return {path};
    } finally {this.choosing=false;}
  }
  revoke(path:string) {
    const {grants,jobs}=this.state;
    ensure(grants.includes(path),'仓库授权已取消或由启动配置管理',409);
    ensure(!jobs.some(j=>busy(j)&&Object.values(j.input.config.repos).some(repo=>repo.path===path)),
      '该仓库仍有未完成的解析，请先取消任务或等待完成');
    grants.splice(grants.indexOf(path),1);
    this.save();
    return {ok:true};
  }
  create(data:Body<"create">) {
    const name=field(data.name,'知识库名称');
    const at=now();
    const lib:Library={
      id:randomUUID(),product:name,name,description:field(data.description,'简介',400,true,true),
      icon:'book',archived:false,revision:1,release:0,createdAt:at,updatedAt:at,
      sources:sources(data.sources),settings:settings(data.settings),versions:[],current:null,history:[]
    };
    this.state.libraries.unshift(lib);
    this.save();
    return lib;
  }
  edit(lib:Library,data:Body<"edit">) {
    ensure(data.revision===lib.revision,'其他窗口已修改此库。请刷新后再保存',409);
    if(typeof data.archived==='boolean') {
      ensure(!this.state.jobs.some(j=>busy(j)&&j.library===lib.id),'请先等待解析完成或取消正在运行的任务');
      lib.archived=data.archived;
    } else {
      ensure(!lib.archived,'请先恢复归档的知识库');
      const update:Partial<Library>={};
      if(data.name!==undefined)update.name=field(data.name,'知识库名称');
      if(data.description!==undefined)update.description=field(data.description,'简介',400,true,true);
      if(data.sources!==undefined||data.adapters!==undefined){
        update.sources=withAdapters(data.sources===undefined?lib.sources:sources(data.sources),data.adapters);
      }
      // Omission keeps a saved budget. Only an explicit null clears it.
      if(data.settings!==undefined)update.settings=settings({...lib.settings,...data.settings});
      Object.assign(lib,update);
    }
    lib.updatedAt=now();
    lib.revision++;
    this.save();
    return lib;
  }
  publish(lib:Library,data:Body<"publish">) {
    ensure(!lib.archived,'请先恢复归档的知识库');
    publish(this.dir(lib),lib,data.id,data,()=>this.save());
    return lib;
  }
  compare(lib:Library,from:string,to:string) {
    find(lib.versions,from,'原版本');
    find(lib.versions,to,'目标版本');
    return compareVersions(this.dir(lib),from,to);
  }
  keyPath(id:string) { return join(this.storage,'credentials',id+'.json'); }
  key(model:Model) {
    return model.hasKey?readJSON<{key:string}>(this.keyPath(model.id)).key:'';
  }
  updateModel(data:Body<"saveModel">) {
    const old=data.id?find(this.state.models,data.id,'模型连接'):null;
    ensure(!old || old.revision===data.revision,'连接配置已变更，请刷新后重试',409);
    ensure(!old || !this.state.jobs.some(j=>busy(j)&&j.input.model?.id===old.id),'正在使用该连接，请先取消任务或等待完成');
    const {config,apiKey}=modelConfig(data,old);
    ensure(!this.state.models.some(m=>m.name===config.name&&m.id!==config.id),'连接名称已存在');
    if(apiKey)writeJSON(this.keyPath(config.id),{key:apiKey});
    if(!config.hasKey && old?.hasKey)rmSync(this.keyPath(config.id),{force:true});
    if(old)this.state.models.splice(this.state.models.indexOf(old),1,config);
    else this.state.models.push(config);
    if(!config.enabled && this.state.defaultModel===config.id)this.state.defaultModel='';
    if(config.enabled && (!this.state.defaultModel || data.makeDefault))this.state.defaultModel=config.id;
    this.save();
    return config;
  }
  async testModel(model:Model) {
    ensure(model.enabled,'请先启用此连接');
    let result;
    try { result=await probe(model,this.key(model)); }
    catch(error) {
      if(this.state.models.includes(model)){
        delete model.testedAt;
        this.save();
      }
      throw error;
    }
    ensure(this.state.models.includes(model),'连接已更改，请重新测试',409);
    model.testedAt=now();
    this.save();
    return result;
  }
  defaultModel(model:Model) {
    ensure(model.enabled,'请先启用此连接');
    this.state.defaultModel=model.id;
    this.save();
    return {ok:true};
  }
  removeModel(model:Model) {
    ensure(!this.state.libraries.some(l=>l.settings.modelId===model.id),'已有库选择了这个连接，请先更换模型或停用连接');
    ensure(!this.state.jobs.some(j=>busy(j)&&j.input.model?.id===model.id),'模型正在使用，请先等待解析完成');
    this.state.models=this.state.models.filter(m=>m!==model);
    if(this.state.defaultModel===model.id)this.state.defaultModel='';
    this.save();
    rmSync(this.keyPath(model.id),{force:true});
    return {ok:true};
  }
  async close() {
    try { await this.jobs.close(); }
    finally { this.release(); }
  }
}
