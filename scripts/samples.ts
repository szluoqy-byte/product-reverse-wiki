import type * as Wiki from '../shared/knowledge.ts';
// Explicit public demos may fetch a missing commit. Regular builds never fetch.
import {readFileSync,existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname,resolve} from 'node:path';
import {execFileSync,spawnSync} from 'node:child_process';
import {build} from '../src/build.ts';

const root=fileURLToPath(new URL('../',import.meta.url));
const allowed=new Map([
  ['spring-petclinic/spring-petclinic-angular','web'],
  ['spring-petclinic/spring-petclinic-rest','api'],
  ['realworld-apps/angular-realworld-example-app','conduit'],
  ['realworld-apps/realworld','conduit-spec'],
  ['getfider/fider','fider'],
  ['alextselegidis/easyappointments','ea'],
  ['sissbruecker/linkding','linkding'],
  ['sissbruecker/linkding-extension','linkding-extension'],
  ['django-oscar/django-oscar','oscar'],
  ['taigaio/taiga-back','taiga-back'],
  ['taigaio/taiga-front','taiga-front'],
  ['taigaio/taiga-events','taiga-events'],
  ['taigaio/taiga-protected','taiga-protected']
]);
const read=(path:string)=>JSON.parse(readFileSync(path,'utf8'));

export async function sample(name:string,output:string,{host=false,check,candidateFile='candidates.json',suite}:Wiki.Payload={}) {
  const config=resolve(root,'examples',name+'.json');
  const {repos}=read(config);
  const paths:Wiki.Payload={};
  for(const [key,repo] of Object.entries<Wiki.Repository>(repos)) {
    const dir=resolve(dirname(config),repo.path!);
    const dest=allowed.get(repo.repository);
    if(!dest || dir!==resolve(root,'.local/inputs',dest) || !/^[a-f0-9]{40}$/.test(repo.commit))
      throw Error('请使用随附的公开样本清单');
    if(!existsSync(dir)) execFileSync('git',['init','-q','--bare',dir]);
    const args=['--no-replace-objects','-C',dir];
    if(spawnSync('git',[...args,'cat-file','-e',repo.commit],{stdio:'ignore'}).status!==0)
      execFileSync('git',[...args,'fetch','--depth=1','--no-tags','https://github.com/'+repo.repository+'.git',repo.commit],{stdio:'inherit'});
    paths[key]=dir;
  }
  check?.(repos,paths);
  const opts=suite?{suite:resolve(dirname(config),suite)}:
    host?{candidates:read(resolve(dirname(config),candidateFile))}:{};
  return build(config,resolve(root,'out',output),opts);
}
