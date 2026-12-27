// A recorded, explicitly scoped interpretation. Replaying it never invokes a
// model, reads historical cases or changes any current version.
import {resolve} from 'node:path';
import {sample} from './samples.ts';
import {loadBuild} from '../src/build.ts';
import {readProject} from '../src/source.ts';
import {boundaryReport} from '../src/boundary.ts';
import {exportReader} from './reader.ts';

const root=resolve('out/petclinic-facts');
const result=await sample('petclinic/semantic','petclinic-facts',{host:true,candidateFile:'system-knowledge.json'});
const data=loadBuild(root,result.build_id,{project:readProject('examples/petclinic/semantic.json'),checkPages:true});
const audit=boundaryReport(data.knowledge,data.evidence);
if(!data.knowledge.purpose||audit.issues.length)throw Error('请检查存量产品知识的提交约定');
console.log(JSON.stringify({...result,...exportReader(root,data),source_checked:true,format:audit.format,
  boundary:audit.status,citations:data.evidence.evidence.length},null,2));
