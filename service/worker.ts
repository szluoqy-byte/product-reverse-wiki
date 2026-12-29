import type {CheckTask,RunTask,RunResult,WorkerMessage} from './jobs.ts';
import type {Progress,Review} from '../shared/domain.ts';
import { parentPort, workerData as payload } from 'node:worker_threads';
import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { build } from '../src/build.ts';
import {readBuild as loadBuild} from './engine.ts';
import { runProduction } from '../src/production/preview.ts';
import { inspect, loadSnapshot } from './repositories.ts';
import { describeBuild } from './versions.ts';
import { createRuntime,legacyPromptVersion } from './agent.ts';
import type {Document} from '../src/production/document.ts';
import { ModelPaused } from './model-session.ts';
import { Checkpoints } from './checkpoints.ts';
import { ensure, writeJSON, errorCode, errorMessage } from './util.ts';

const workerData:CheckTask|RunTask=payload;
ensure(parentPort,'请通过后台线程运行解析任务');
const port=parentPort;
const send=(message:WorkerMessage)=>port.postMessage(message);
const emit=(patch:Partial<Progress>)=>send({patch});
function waitForRate(until:number){
  return new Promise<void>(resolve=>{
    port.once('message',()=>resolve());
    send({waitUntil:until});
  });
}
async function run({input,roots,grants,dir,id,access,history=[],canYield,control}:RunTask):Promise<RunResult> {
  const {config,settings,model,summary}=input;
  emit({phase:'snapshot',stage:'核对代码快照'});
  const project=loadSnapshot(config,roots,grants);
  ensure(project.snapshot.snapshot_id===summary.snapshot_id,'快照已变化，请重新检查代码来源');
  const work=join(dir,'jobs',id);
  mkdirSync(work,{recursive:true,mode:0o700});
  const file=join(work,'project.json');
  writeJSON(file,config);
  let ids:string[],reused=false,reviews:Review[]=[];
  if(settings.mode==='static') {
    emit({phase:'static',stage:'静态提取入口与规则'});
    const result=await build(project,dir,{previewOnly:true});
    ids=[result.build_id];
    reused=result.reused;
  } else {
    ensure(model,"请先选择模型连接");
    const checkpoints=new Checkpoints(dir,id,input,history,emit);
    if(checkpoints.replaying)emit({phase:'restore',stage:'恢复原快照与读码证据'});
    const runtime=createRuntime(project,model,access,settings,emit,checkpoints,canYield?waitForRate:undefined,control);
    const result=await runProduction(project,dir,{
      project,...runtime,rounds:settings.rounds,
      projection:input.promptVersion===legacyPromptVersion?undefined:input.comparison?'earlier':'final',
      trace:(name,data,status)=>{
        checkpoints.artifact(status);
        writeJSON(join(work,name+'.json'),data);
        if(name==='document'&&input.promptVersion!==legacyPromptVersion){
          const reviewEdits=(data as Document).revisions.slice(1).map(r=>r.edits);
          emit({authorEnd:checkpoints.current,reviewEdits});
        }
      }
    },undefined,input.comparison);
    checkpoints.finish();
    ids=result.previews;
    reviews=result.reviews;
    reused=result.reused;
  }
  emit({phase:'validate',stage:'校验页面与证据',completed:null,total:null});
  const versions=ids.map(buildId=>describeBuild(loadBuild(dir,buildId,{project,checkPages:true})));
  return {versions,reused,reviews};
}

try {
  if(workerData.check)send({result:inspect(workerData.config,workerData.roots,workerData.grants)});
  else {
    try {send({result:await run(workerData)});}
    catch(error){
      if(!(error instanceof ModelPaused))throw error;
      send({result:{paused:true}});
    }
  }
} catch(error) {
  // A parser or Git subprocess may print source lines and user paths.
  let message=errorMessage(error)||'解析失败';
  if(!workerData.check){
    const {key,headers}=workerData.access;
    for(const secret of [key,...Object.values(headers)])if(secret)message=message.replaceAll(secret,'[已隐藏]');
  }
  const code=errorCode(error);
  if(code==='ENOSPC'||code==='EDQUOT')message='工作区磁盘空间或配额不足，请清理空间后按原快照继续';
  else if(code==='ETIMEDOUT')message='读取 Git 快照超时，请检查仓库所在磁盘或挂载状态后重试';
  else if(code==='EACCES'||code==='EPERM'||code==='EROFS')message='仓库或工作区权限不足，请确认源码可读、工作区可写';
  else if(code||message.includes('Command failed'))message='读取本机快照或写入草稿失败。请检查 Git 仓库、目录权限和可用空间';
  send({error:message.split('\n')[0].slice(0,500)});
}
