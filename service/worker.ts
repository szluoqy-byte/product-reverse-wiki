import type {CheckTask,RunTask,RunResult,WorkerMessage} from './jobs.ts';
import type {Progress,Review} from '../shared/domain.ts';
import { parentPort, workerData as payload } from 'node:worker_threads';
import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { readProject } from '../src/source.ts';
import { build } from '../src/build.ts';
import {readBuild as loadBuild} from './engine.ts';
import { runProduct } from '../src/run.ts';
import { inspect } from './repositories.ts';
import { describeBuild } from './versions.ts';
import { createAgent } from './agent.ts';
import { ensure, writeJSON, errorCode, errorMessage } from './util.ts';

const workerData:CheckTask|RunTask=payload;
ensure(parentPort,'请通过后台线程运行解析任务');
const port=parentPort;
const send=(message:WorkerMessage)=>port.postMessage(message);
const emit=(patch:Partial<Progress>)=>send({patch});
async function run({input,roots,grants,dir,id,key}:RunTask):Promise<RunResult> {
  const {config,settings,model,summary}=input;
  emit({stage:'核对代码快照'});
  const checked=inspect(config,roots,grants);
  ensure(checked.snapshot_id===summary.snapshot_id,'快照已变化，请重新检查代码来源');
  const work=join(dir,'jobs',id);
  mkdirSync(work,{recursive:true,mode:0o700});
  const file=join(work,'project.json');
  writeJSON(file,config);
  const project=readProject(file);
  let ids:string[],reused=false,reviews:Review[]=[];
  if(settings.mode==='static') {
    emit({stage:'静态提取入口与规则'});
    const result=await build(file,dir,{previewOnly:true});
    ids=[result.build_id];
    reused=result.reused;
  } else {
    ensure(model,"请先选择模型连接");
    const agent=createAgent(project,model,key,settings,emit);
    const result=await runProduct(file,join(work,'suite'),dir,agent,{
      parallel:Math.min(model.parallel,settings.parallel),rounds:settings.rounds,perTask:true
    });
    ids=result.previews;
    reviews=result.rounds.map(({before,after,responses,cleared,raised,remaining},index)=>({
      round:index+1,before,after,edits:responses.edited_ids.length,cleared:cleared.length,
      raised:raised.length,remaining:remaining.length
    }));
  }
  emit({stage:'校验页面与证据',completed:null,total:null});
  const versions=ids.map(buildId=>describeBuild(loadBuild(dir,buildId,{project,checkPages:true})));
  return {versions,reused,reviews};
}

try {
  const result=workerData.check?inspect(workerData.config,workerData.roots,workerData.grants):await run(workerData);
  send({result});
} catch(error) {
  // A parser or Git subprocess may print source lines and user paths.
  let message=errorMessage(error)||'解析失败';
  if(!workerData.check && workerData.key)message=message.replaceAll(workerData.key,'[已隐藏]');
  if(errorCode(error) || message.includes('Command failed'))message='读取本机快照失败。请重新检查 Git 仓库、目录权限和可用空间';
  send({error:message.split('\n')[0].slice(0,500)});
}
