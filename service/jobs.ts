import {emptyAccess,type ModelAccess} from './model-options.ts';
import type {SessionControl} from './model-session.ts';
import type {Workspace} from './workspace.ts';
import type {Body} from '../shared/http.ts';
import type {Job,JobInput,Library,Summary,Version,Review,Check,Pinned,Progress} from '../shared/domain.ts';
import { recoverRemoval, removeJob } from './task-removal.ts';
import { Worker } from 'node:worker_threads';
import { randomUUID } from 'node:crypto';
import { ensure, now, find, UserError, errorMessage } from './util.ts';
import { selectModel } from './models.ts';
import { settings as validateSettings, taskSources, withAdapters } from './repositories.ts';
import { promptVersion,supportedPrompts } from './agent.ts';
import { recoverProgress,type Segment } from './checkpoints.ts';

type Access={roots:string[];grants:string[]};
export type CheckTask=Access & {check:true;config:Pinned};
type Execution={id:string;worker:Worker;flag:Int32Array};
export type RunTask=Access & {check?:false;control:SessionControl;input:JobInput;dir:string;id:string;access:ModelAccess;history?:Segment[];canYield?:boolean};
export type RunResult={versions:Version[];reviews:Review[];reused:boolean};
type RunOutcome=RunResult|{paused:true};
export type WorkerMessage={result:Summary|RunOutcome}|{patch:Partial<Progress>}|{error:string}|{waitUntil:number};

export const busy = (j:Pick<Job,"status">)=>j.status==='queued'||j.status==='running'||j.status==='paused';

function spawn(data:CheckTask):{worker:Worker;promise:Promise<Summary>};
function spawn(data:RunTask,onProgress:(patch:Partial<Progress>)=>void,onWait:(until:number)=>void):{worker:Worker;promise:Promise<RunOutcome>};
function spawn(data:CheckTask|RunTask,onProgress:(patch:Partial<Progress>)=>void=()=>{},onWait:(until:number)=>void=()=>{}) {
  const worker=new Worker(new URL('./worker.ts',import.meta.url),{workerData:data});
  const promise=new Promise<Summary|RunOutcome>((resolve,reject)=>{
    worker.on('message',(message:WorkerMessage)=>{
      if('error' in message) reject(new UserError(message.error));
      else if('patch' in message||'waitUntil' in message) {
        // This callback runs outside the promise executor. An uncaught disk
        // error here would bring down the whole management service.
        try {
          if('patch' in message)onProgress(message.patch);
          else onWait(message.waitUntil);
        } catch(error) { reject(error); }
      }
      else resolve(message.result);
    });
    worker.once('error',()=>reject(new UserError('后台进程异常退出，请检查服务环境后重试')));
    worker.once('exit',()=>reject(new UserError('解析进程已结束')));
  });
  return {worker,promise};
}

function record(job:Job,stage:string){
  if(job.stage!==stage) job.events.push({stage,at:now()});
  job.stage=stage;
}
function endPause(job:Job){
  if(job.pausedAt)job.pausedMs=(job.pausedMs??0)+Math.max(0,Date.now()-Date.parse(job.pausedAt));
  delete job.pausedAt;
}
function finish(job:Job,status:Job["status"],stage:string,error?:string) {
  endPause(job);
  delete job.inFlight;
  job.status=status;
  job.endedAt=now();
  if(error)job.error=error;
  record(job,stage);
}

// One local queue, with per-model concurrency inside a product run. Only the
// parent commits catalog changes. A terminated worker can never publish a build.
export class Jobs {
  private readonly db:Workspace;
  private readonly tickets:Map<string,{library:string; revision:number; input:JobInput; expires:number}>;
  private readonly checks:Set<Worker>;
  private running:Execution|null;
  // One additional snapshot may wait in memory. Its model session is paused,
  // so an unrelated library can use the queue without losing in-flight state.
  private parked?:Execution;
  private wake?:NodeJS.Timeout;
  closed:boolean;
  constructor(db:Workspace) {
    this.db=db;
    this.tickets=new Map();
    this.checks=new Set();
    this.running=null;
    this.closed=false;
    try {recoverRemoval(db);} catch {console.error('清理已删除任务的文件失败，请检查工作区权限');}
    let dirty=false;
    for(const job of db.state.jobs.filter(busy)) {
      recoverProgress(db.dir(db.library(job.library)),job);
      dirty=true;
      if(job.status==='paused'){
        // Never resume spending on service startup. A lost in-flight call
        // still counts against the task budget even if its usage is unknown.
        if(job.inFlight)job.missingUsage=(job.missingUsage??0)+job.inFlight;
        delete job.inFlight;
        continue;
      }
      finish(job,'interrupted','服务中断','任务未完成，可以按原快照继续解析');
    }
    if(dirty)db.save();
  }
  async check(lib:Library,{revision,settings:overrides,adapters,scope}:Body<'check'>):Promise<Check> {
    ensure(!lib.archived,'请先恢复归档的知识库');
    ensure(lib.revision===revision,'配置已变化，请刷新后重新检查',409);
    ensure(this.checks.size<3,'同时检查的任务过多，请稍后再试',429);
    const {access,state}=this.db;
    // Only the ticket and the resulting job own the requested options. Older
    // clients can still send just the revision to use the saved defaults.
    const settings=validateSettings({...lib.settings,...overrides});
    if(lib.settings.localOnly)settings.localOnly=true;
    const sources=withAdapters(taskSources(lib.sources,scope),adapters);
    const config=access.pin({...lib,sources,settings});
    const {worker,promise}=spawn({check:true,config,roots:access.roots,grants:access.grants});
    this.checks.add(worker);
    let summary;
    try { summary=await promise; } finally { this.checks.delete(worker); }
    ensure(lib.revision===revision && !lib.archived,'检查期间配置已变化，请重新检查',409);
    let model,blocked;
    try { model=selectModel(state,settings); } catch(error) { blocked=errorMessage(error); }
    const input={config,summary,settings,model:model?{...model}:null,
      promptVersion:model?promptVersion:null};
    let ticket;
    if(!blocked) {
      ticket=randomUUID();
      const time=Date.now();
      for(const [id,row] of this.tickets) if(row.expires<time)this.tickets.delete(id);
      if(this.tickets.size>=100)this.tickets.delete(this.tickets.keys().next().value!);
      this.tickets.set(ticket,{library:lib.id,revision,input,expires:time+15*60*1000});
    }
    return {summary,settings,model,blocked,ticket};
  }
  start(lib:Library,ticket="") {
    const row=this.tickets.get(ticket);
    ensure(row?.library===lib.id && row.expires>=Date.now() && row.revision===lib.revision,
      '检查已过期或配置已变化，请重新检查',409);
    this.tickets.delete(ticket);
    return this.enqueue(lib,row.input);
  }
  retry(job:Job,resume=true) {
    ensure(['failed','interrupted','cancelled'].includes(job.status),'只有失败、中断或取消的任务能直接重试');
    if(job.input.comparison&&!resume)return this.compareDrafts(find(this.db.state.jobs,job.input.comparison.source,'原任务'));
    const lib=this.db.library(job.library);
    if(resume)recoverProgress(this.db.dir(lib),job);
    ensure(!(resume&&job.rejectedMapping&&!job.checkpoint),'正文没有可用引证，请选择从头解析原快照',409);
    return this.enqueue(lib,this.currentInput(job),job,resume);
  }
  compareDrafts(source:Job) {
    const lib=this.db.library(source.library),build=source.buildIds?.at(-1);
    ensure(source.status==='done'&&!source.input.comparison&&source.authorEnd&&source.reviewEdits&&source.reviewEdits.some(Boolean)&&build,
      '原任务没有待生成的复查对比',409);
    const existing=this.db.state.jobs.find(j=>j.input.comparison?.source===source.id&&(busy(j)||j.status==='done'));
    if(existing)return {id:existing.id};
    const comparison={source:source.id,build,edits:source.reviewEdits};
    return this.enqueue(lib,{...this.currentInput(source),comparison},{...source,checkpoint:source.authorEnd},true);
  }
  private currentInput(job:Job) {
    let input=job.input;
    const model=selectModel(this.db.state,input.settings);
    const old=input.model;
    // Allow a timeout-only edit after an upstream timeout. A changed model,
    // endpoint, credential or default selection still requires a fresh check.
    if(model){
      ensure(old&&model.id===old.id&&model.endpoint===old.endpoint&&model.model===old.model&&
        (model.resumeRevision??model.revision)===(old.resumeRevision??old.revision),
        '模型连接已更新，请重新检查',409);
      input={...input,model:{...model}};
    }
    return input;
  }
  private history(job:Job) {
    const segments:Segment[]=[];
    const seen=new Set<string>();
    let through=job.resumeAt??0;
    while(job.resumeAt){
      ensure(job.retryOf&&!seen.has(job.id),'续跑任务记录异常');
      seen.add(job.id);
      const parent=find(this.db.state.jobs,job.retryOf,'原任务');
      ensure(parent.library===job.library&&parent.input.summary.snapshot_id===job.input.summary.snapshot_id&&
        job.resumeAt<=(parent.checkpoint?.turns??0),'原任务与断点不匹配');
      // A rejected conversion can roll back across an earlier interruption.
      // Never bring its rejected suffix back on a subsequent retry.
      through=Math.min(through,job.resumeAt);
      // An interrupted attempt may have recorded a split before saving its
      // first child, without advancing the number of completed turns.
      if(through>=(parent.resumeAt??0))segments.unshift({id:parent.id,through});
      job=parent;
    }
    return segments;
  }
  verify(input:JobInput,lib:Library) {
    const model=selectModel(this.db.state,input.settings);
    ensure(!model || (model.id===input.model?.id && model.revision===input.model.revision &&
      supportedPrompts.includes(input.promptVersion??'')),'模型连接或解析策略已更新，请重新检查',409);
    ensure(!model || !lib.settings.localOnly || model.local,'本库现仅允许使用本机模型');
  }
  enqueue(lib:Library,input:JobInput,prior?:Job,resume=false) {
    ensure(!lib.archived,'请先恢复归档的知识库');
    this.verify(input,lib);
    const id=randomUUID();
    const checkpoint=resume?prior?.checkpoint:undefined;
    const job:Job={id,stage:'',library:lib.id,createdAt:now(),status:'queued',calls:0,tokens:null,events:[],input,
      retryOf:prior?.id,...checkpoint&&{resumeAt:checkpoint.turns,checkpoint}};
    record(job,'等待解析');
    const source=input.comparison&&find(this.db.state.jobs,input.comparison.source,'原任务');
    const previous=source?.comparisonId;
    if(source)source.comparisonId=id;
    this.db.state.jobs.unshift(job);
    try { this.persist(); } catch(error) {
      this.db.state.jobs.shift();
      if(source)source.comparisonId=previous;
      throw error;
    }
    this.pump();
    return {id};
  }
  private persist() {
    try { this.db.save(); }
    catch { throw new UserError('保存任务进度失败，请检查工作区空间和写入权限，修复后按原快照继续',503); }
  }
  pause(job:Job) {
    const current=this.execution(job.id);
    ensure(job.input.model&&job.phase!=='validate'&&(job.status==='running'||job.status==='queued'&&job.startedAt),
      '只有正在解析的模型任务可以暂停',409);
    if(current)Atomics.store(current.flag,0,1);
    const status=job.status;
    job.status='paused';
    job.pausedAt=now();
    job.events.push({stage:'暂停模型请求',at:job.pausedAt});
    try {this.persist();} catch(error){
      job.status=status;
      delete job.pausedAt;
      job.events.pop();
      if(current)Atomics.store(current.flag,0,0);
      throw error;
    }
  }
  resume(job:Job) {
    ensure(job.status==='paused','只有暂停的任务可以继续',409);
    const current=this.execution(job.id);
    const {pausedAt,pausedMs}=job;
    endPause(job);
    job.status=this.running?.id===job.id?'running':'queued';
    job.events.push({stage:'继续模型请求',at:now()});
    try {this.persist();} catch(error){
      Object.assign(job,{status:'paused',pausedAt,pausedMs});
      job.events.pop();
      throw error;
    }
    if(current)Atomics.store(current.flag,0,0);
    this.pump();
  }
  remove(job:Job) {
    ensure(!busy(job)&&!this.execution(job.id),'请先取消任务或等待任务结束，再删除',409);
    return removeJob(this.db,job);
  }
  async cancel(job:Job) {
    ensure(busy(job),'任务已经结束');
    finish(job,'cancelled','已取消');
    const worker=this.execution(job.id)?.worker;
    if(worker) {
      await worker.terminate();
      recoverProgress(this.db.dir(this.db.library(job.library)),job);
    }
    this.persist();
    this.pump();
  }
  private execution(id:string) {
    return this.running?.id===id?this.running:this.parked?.id===id?this.parked:undefined;
  }
  private next(){
    clearTimeout(this.wake);
    const jobs=this.db.state.jobs;
    const nowMs=Date.now(),limits=new Map<string,number>();
    for(const [id,until] of Object.entries(this.db.state.modelCooldowns??{})){
      if(until>nowMs)limits.set(id,until);
    }
    for(const j of jobs){
      const id=j.input.model?.id;
      if(id&&j.rateUntil&&j.rateUntil>nowMs)limits.set(id,Math.max(j.rateUntil,limits.get(id)??0));
    }
    let wake=Infinity;
    // Jobs are newest first. Never let a later job in the same library
    // overtake an earlier paused, rate-limited or probe-blocked job.
    const libraries=new Set<string>();
    const job=jobs.findLast(j=>{
      if(!busy(j)||libraries.has(j.library))return false;
      libraries.add(j.library);
      if(j.status!=='queued'||j.input.model&&this.db.models.probesBlock(j.input.model,j.input.settings.parallel))return false;
      const until=limits.get(j.input.model?.id??'');
      if(!until)return true;
      wake=Math.min(wake,until);
      if(j.id!==this.parked?.id&&j.retryAt!==until){
        j.retryAt=until;
        record(j,'等待模型连接解除限流');
      }
      return false;
    });
    if(!job&&Number.isFinite(wake))this.wake=setTimeout(()=>this.pump(),Math.min(300000,wake-nowMs));
    return job;
  }
  async pump() {
    if(this.closed||this.running)return;
    const job=this.next();
    if(!job)return;
    const {id,input}=job;
    if(this.parked?.id===id){
      this.running=this.parked;
      this.parked=undefined;
      job.status='running';
      this.running.worker.postMessage('continue');
      return;
    }
    const lib=this.db.library(job.library);
    try {
      this.verify(input,lib);
      let access:ModelAccess;
      try { access=input.model?this.db.models.access(input.model):emptyAccess(); }
      catch { throw new UserError('无法读取模型凭据，请检查模型连接与工作区权限'); }
      const {roots,grants}=this.db.access;
      job.status='running';
      const history=this.history(job);
      const restoring=!!job.startedAt;
      if(restoring)history.push({id,through:job.checkpoint?.turns??0});
      job.startedAt??=now();
      this.persist();
      const flag=new Int32Array(new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT));
      const control={flag,calls:job.calls,knownTokens:job.knownTokens,missingUsage:job.missingUsage};
      const {worker,promise}=spawn({input,roots,grants,dir:this.db.dir(lib),id,access,history,control,canYield:!this.parked},patch=>{
        if(!busy(job)) return;
        // Replaying this task's own checkpoints after a restart must not
        // zero the bills already recorded for the same task.
        if(restoring&&(patch.phase==='snapshot'||patch.phase==='restore'||patch.restored))return;
        if(patch.stage)record(job,patch.stage);
        Object.assign(job,patch);
        this.persist();
      },until=>{
        if(!busy(job)||this.running?.id!==id||this.closed)return;
        job.rateUntil=until;
        if(job.status!=='paused')job.status='queued';
        this.persist();
        this.parked=this.running;
        this.running=null;
        setImmediate(()=>this.pump());
      });
      this.running={id,worker,flag};
      const result=await promise;
      if(!busy(job))return;
      if('paused' in result){
        // Resume may have raced with the worker draining its final lanes.
        // Restart under the same id only if the user already pressed continue.
        if(job.status==='running')job.status='queued';
        this.persist();
        return;
      }
      const {versions,reused,reviews}=result;
      const before=lib.versions,updatedAt=lib.updatedAt;
      const previous={...job,events:[...job.events]};
      lib.versions=before.slice();
      job.reused=reused||lib.versions.some(v=>v.id===versions.at(-1)?.id);
      job.buildIds=versions.map(v=>v.id);
      job.reviews=reviews;
      const terminal=lib.versions.findIndex(v=>v.id===input.comparison?.build);
      for(const v of versions){
        if(lib.versions.some(old=>old.id===v.id))continue;
        // A late comparison must not displace a newer draft or look like
        // fresh work after the original final version has been published.
        if(terminal>=0)lib.versions.splice(terminal+1,0,{...v,createdAt:lib.versions[terminal].createdAt,jobId:id});
        else lib.versions.unshift({...v,jobId:id});
      }
      lib.updatedAt=now();
      finish(job,'done','解析完成');
      try { this.persist(); }
      catch(error){
        lib.versions=before;
        lib.updatedAt=updatedAt;
        delete job.buildIds;
        delete job.reused;
        delete job.reviews;
        delete job.endedAt;
        Object.assign(job,previous);
        throw error;
      }
    } catch(error) {
      if(busy(job)&&!this.closed){
        finish(job,'failed','解析失败',error instanceof UserError?errorMessage(error):'解析进程异常，请检查服务环境');
        await this.execution(id)?.worker.terminate();
        recoverProgress(this.db.dir(lib),job);
        try {this.persist();} catch {console.error('无法保存解析状态，已停止当前任务');}
      }
    } finally {
      if(this.running?.id===id)this.running=null;
      if(this.parked?.id===id)this.parked=undefined;
      if(!this.closed)setImmediate(()=>this.pump());
    }
  }
  async close() {
    this.closed=true;
    clearTimeout(this.wake);
    for(const active of [this.running,this.parked]){
      if(!active)continue;
      const job=find(this.db.state.jobs,active.id,'任务');
      if(busy(job)&&job.status!=='paused') finish(job,'interrupted','服务中断','服务已停止，可以按原快照继续解析');
      await active.worker.terminate();
      if(job.status==='interrupted'||job.status==='paused'){
        recoverProgress(this.db.dir(this.db.library(job.library)),job);
      }
    }
    await Promise.all([...this.checks].map(worker=>worker.terminate()));
    try {this.persist();} catch {console.error('关闭服务时无法保存解析状态，下次启动将检查断点');}
  }
}
