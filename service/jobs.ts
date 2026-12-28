import type {Workspace} from './workspace.ts';
import type {Body} from '../shared/http.ts';
import type {Job,JobInput,Library,Summary,Version,Review,Check,Pinned,Progress} from '../shared/domain.ts';
import { Worker } from 'node:worker_threads';
import { randomUUID } from 'node:crypto';
import { ensure, now, find, UserError, errorMessage } from './util.ts';
import { selectModel } from './models.ts';
import { settings as validateSettings } from './repositories.ts';
import { promptVersion } from './agent.ts';
import { recoverProgress,type Segment } from './checkpoints.ts';

type Access={roots:string[];grants:string[]};
export type CheckTask=Access & {check:true;config:Pinned};
export type RunTask=Access & {check?:false;input:JobInput;dir:string;id:string;key:string;history?:Segment[]};
export type RunResult={versions:Version[];reviews:Review[];reused:boolean};
export type WorkerMessage={result:Summary|RunResult}|{patch:Partial<Progress>}|{error:string};

export const busy = (j:Pick<Job,"status">)=>j.status==='queued'||j.status==='running';

function spawn(data:CheckTask):{worker:Worker;promise:Promise<Summary>};
function spawn(data:RunTask,onProgress:(patch:Partial<Progress>)=>void):{worker:Worker;promise:Promise<RunResult>};
function spawn(data:CheckTask|RunTask,onProgress:(patch:Partial<Progress>)=>void=()=>{}) {
  const worker=new Worker(new URL('./worker.ts',import.meta.url),{workerData:data});
  const promise=new Promise<Summary|RunResult>((resolve,reject)=>{
    worker.on('message',(message:WorkerMessage)=>{
      if('error' in message) reject(new UserError(message.error));
      else if('patch' in message) onProgress(message.patch);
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
function finish(job:Job,status:Job["status"],stage:string,error?:string) {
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
  private running:{id:string; worker:Worker}|null;
  closed:boolean;
  constructor(db:Workspace) {
    this.db=db;
    this.tickets=new Map();
    this.checks=new Set();
    this.running=null;
    this.closed=false;
    let dirty=false;
    for(const job of db.state.jobs.filter(busy)) {
      recoverProgress(db.dir(db.library(job.library)),job);
      finish(job,'interrupted','服务中断','任务未完成，可以按原快照继续解析');
      dirty=true;
    }
    if(dirty)db.save();
  }
  async check(lib:Library,{revision,settings:overrides,adapters={}}:Body<'check'>):Promise<Check> {
    ensure(!lib.archived,'请先恢复归档的知识库');
    ensure(lib.revision===revision,'配置已变化，请刷新后重新检查',409);
    ensure(this.checks.size<3,'同时检查的任务过多，请稍后再试',429);
    const {access,state}=this.db;
    // Only the ticket and the resulting job own the requested options. Older
    // clients can still send just the revision to use the saved defaults.
    const settings=validateSettings({...lib.settings,...overrides});
    if(lib.settings.localOnly)settings.localOnly=true;
    ensure(Object.keys(adapters).every(key=>lib.sources.some(s=>s.key===key)),'代码来源已变化，请重新检查',409);
    const sources=lib.sources.map(s=>Object.hasOwn(adapters,s.key)?{...s,adapter:adapters[s.key]}:s);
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
    const lib=this.db.library(job.library);
    if(resume)recoverProgress(this.db.dir(lib),job);
    ensure(!(resume&&job.rejectedMapping&&!job.checkpoint),'正文没有可用引证，请选择从头解析原快照',409);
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
    return this.enqueue(lib,input,job,resume);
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
      if(through>(parent.resumeAt??0))segments.unshift({id:parent.id,through});
      job=parent;
    }
    return segments;
  }
  verify(input:JobInput,lib:Library) {
    const model=selectModel(this.db.state,input.settings);
    ensure(!model || (model.id===input.model?.id && model.revision===input.model.revision &&
      input.promptVersion===promptVersion),'模型连接或解析策略已更新，请重新检查',409);
    ensure(!model || !lib.settings.localOnly || model.local,'本库现仅允许使用本机模型');
  }
  enqueue(lib:Library,input:JobInput,prior?:Job,resume=false) {
    ensure(!lib.archived,'请先恢复归档的知识库');
    this.verify(input,lib);
    ensure(!this.db.state.jobs.some(j=>busy(j)&&j.library===lib.id),'这个库已有任务在执行，请先查看解析记录',409);
    const id=randomUUID();
    const checkpoint=resume?prior?.checkpoint:undefined;
    const job:Job={id,stage:'',library:lib.id,createdAt:now(),status:'queued',calls:0,tokens:null,events:[],input,
      retryOf:prior?.id,...checkpoint&&{resumeAt:checkpoint.turns,checkpoint}};
    record(job,'等待解析');
    this.db.state.jobs.unshift(job);
    this.db.save();
    this.pump();
    return {id};
  }
  async cancel(job:Job) {
    ensure(busy(job),'任务已经结束');
    finish(job,'cancelled','已取消');
    this.db.save();
    if(this.running?.id===job.id) {
      await this.running.worker.terminate();
      recoverProgress(this.db.dir(this.db.library(job.library)),job);
      this.db.save();
    }
  }
  async pump() {
    if(this.closed||this.running)return;
    const {state}=this.db;
    const job=state.jobs.findLast(busy);
    if(!job)return;
    const {id,input}=job;
    const lib=this.db.library(job.library);
    try {
      this.verify(input,lib);
      const key=input.model?this.db.key(input.model):'';
      const {roots,grants}=this.db.access;
      const {worker,promise}=spawn({input,roots,grants,dir:this.db.dir(lib),id,key,history:this.history(job)},patch=>{
        if(!busy(job)) return;
        if(patch.stage)record(job,patch.stage);
        Object.assign(job,patch);
        this.db.save();
      });
      this.running={id,worker};
      job.status='running';
      job.startedAt=now();
      this.db.save();
      const {versions,reused,reviews}=await promise;
      if(!busy(job))return;
      job.reused=reused||lib.versions.some(v=>v.id===versions.at(-1)?.id);
      job.buildIds=versions.map(v=>v.id);
      job.reviews=reviews;
      for(const v of versions){
        if(!lib.versions.some(old=>old.id===v.id))lib.versions.unshift({...v,jobId:id});
      }
      lib.updatedAt=now();
      finish(job,'done','解析完成');
    } catch(error) {
      if(busy(job))finish(job,'failed','解析失败',errorMessage(error));
    } finally {
      this.running=null;
      this.db.save();
      if(!this.closed)setImmediate(()=>this.pump());
    }
  }
  async close() {
    this.closed=true;
    if(this.running) {
      const job=find(this.db.state.jobs,this.running.id,'任务');
      if(busy(job)) finish(job,'interrupted','服务中断','服务已停止，可以按原快照继续解析');
      this.db.save();
      await this.running.worker.terminate();
      if(job.status==='interrupted'){
        recoverProgress(this.db.dir(this.db.library(job.library)),job);
        this.db.save();
      }
    }
    await Promise.all([...this.checks].map(worker=>worker.terminate()));
  }
}
