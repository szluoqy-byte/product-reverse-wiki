// A run's registration fixes which implementation and local instructions
// produced its records. The archived sources are inert bytes, never imports.
import {join} from 'node:path';
import {readFileSync} from 'node:fs';
import {check,guide,root,sha,text} from './core.ts';
import type {Method,Run} from './types.ts';

const registrations = new Map([
  ['microblog-01','b1f3d1e95719babf593f2cd6dfe841515bf578dae89fda16d4d7677b869e9dd1'],
  ['microblog-02','fa0f56cb3d6fe7b57bdbc1fa72241052b2d9c11aa7f045241edb7555a306c22f']
]);
const archive=join(root,'versions/v1.1');

export function historical(ctx:Pick<Run,'run'|'seal'>) {
  const expected=registrations.get(ctx.run);
  if(!expected)return false;
  check(ctx.seal.run===ctx.run&&sha(ctx.seal)===expected,'Registration mismatch for archived experiment');
  return true;
}

export function implementation(ctx:Pick<Run,'run'|'seal'>,paths:string[]) {
  const archived=historical(ctx);
  return Object.fromEntries(paths.map(path=>{
    check(/^lib\/[a-z-]+\.(ts|mjs)$/.test(path),'Invalid implementation path');
    const name=archived?path.replace(/\.ts$/,'.mjs'):path;
    if(archived)return [name,sha(readFileSync(join(archive,name+'.txt')))];
    check(name.endsWith('.ts'),'Expected TypeScript implementation');
    return [name,sha(readFileSync(join(root,name)))];
  }));
}

export function recordedGuide(ctx:Run,arm:Method,stage:string){
  if(!historical(ctx)||arm.commit)return guide(arm,stage);
  return guide(arm,stage,path=>text(join(archive,'inputs',path+'.txt')));
}
