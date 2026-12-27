import type {Task} from '../shared/host.ts';
// Re-run exactly the host's submissions. This module has no evaluation input.
// A missing recorded response is an error, including an omitted no-op.
import {readFileSync,existsSync,mkdtempSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {readProject} from '../src/source.ts';
import {loadBuild} from '../src/build.ts';
import {runProduct} from '../src/run.ts';
import {comparison,profile} from '../src/trial.ts';
export {profile};

export async function replay(config:string,source:string,out:string,rounds:number=1){
  const read=(folder:string,id:string)=>JSON.parse(readFileSync(join(source,folder,id+'.json'),'utf8'));
  mkdirSync(out,{recursive:true});
  const work=join(mkdtempSync(join(out,'replay-')),'suite');
  const inputs=Array.from({length:rounds},()=>Object.create(null));
  async function recorded(job:Task){
    switch(job.phase){
      case 'discover': return read('first','plan');
      case 'extract': return read('first',job.task.id);
      case 'connect': return existsSync(join(source,'first/connections.json'))?read('first','connections'):null;
      case 'review': {
        const response=read('round'+job.round,job.task);
        inputs[job.round-1][job.task]=response;
        return response;
      }
      default: throw Error('无法重放的阶段 '+(job as {phase:string}).phase);
    }
  }
  const result=await runProduct(config,work,out,recorded,{parallel:3,rounds,perTask:true});
  if(result.previews.length!==rounds+1) throw Error('录制的复查未形成预期轮次');
  const project=readProject(config);
  const stages=result.previews.map(id=>loadBuild(out,id,{project,checkPages:true}));
  const trial=comparison(stages,inputs);
  return {project,stages,trial,result,profiles:stages.map(profile)};
}
