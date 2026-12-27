import type * as Wiki from '../shared/knowledge.ts';
// Apply a set of task-scoped responses using the same jobs as the live host.
// Every response is checked against the *same* baseline, even when the host
// delivered it sequentially. Never write into the original submission directory.
import {lstatSync,mkdtempSync,readdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {readProject} from './source.ts';
import {build,loadBuild} from './build.ts';
import {readSuite} from './product.ts';
import {revisionRequest,revise,summarizeRevision} from './revise.ts';

export async function applyRound(config:string,source:string,patches:string,out:string,round:number=1){
  const project=readProject(config),suite=readSuite(project,source);
  const initial=await build(config,out,{candidates:suite});
  const base=loadBuild(out,initial.build_id,{project,checkPages:true});
  const parts:Wiki.Payload={...suite.parts},edits=Object.create(null);
  const files=readdirSync(patches).filter(name=>name.endsWith('.json')).sort();
  if(!files.length) throw Error('没有单任务修订文件');
  for(const file of files) {
    const id=file.slice(0,-5),path=join(patches,file);
    const job=revisionRequest(base,id,suite.parts[id],round);
    if(!lstatSync(path).isFile())throw Error('修订需要普通 JSON 文件');
    const patch=JSON.parse(readFileSync(path,'utf8'));
    const result=revise(job,suite.parts[id],patch);
    if(result) parts[id]=result;
    edits[id]=patch;
  }
  const result=await build(config,out,{candidates:{...suite,parts}});
  const updated=loadBuild(out,result.build_id,{project,checkPages:true});
  const directory=mkdtempSync(join(out,'revision-'+round+'-'));
  for(const [id,part] of Object.entries({plan:suite.plan,...parts}))
    writeFileSync(join(directory,id+'.json'),JSON.stringify(part,null,2)+'\n',{flag:'wx'});
  return {...result,directory,summary:summarizeRevision(base,updated,edits)};
}
