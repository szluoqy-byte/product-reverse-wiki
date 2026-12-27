import type * as Wiki from '../shared/knowledge.ts';
// Only the post-freeze scorer reads these files.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {digest} from '../src/source.ts';
import {sha256} from './experiment.ts';

export function readReference(folder:string,seal:Wiki.Payload,snapshot_id:string){
  const checked=(name:string,hash:string)=>{
    const bytes=readFileSync(join(folder,name));
    if(sha256(bytes)!==hash)throw Error('参照摘要与事先封存值不一致 '+name);
    return bytes.toString('utf8');
  };
  if(seal.algorithm==='sha256-json'){
    const data=JSON.parse(readFileSync(join(folder,'reference.json'),'utf8'));
    if(digest(data)!==seal.sha256||data.snapshot_id!==snapshot_id||data.items?.length!==seal.items||
        data.items.some((x:Wiki.Payload)=>!['breadth','depth'].includes(x.axis)))throw Error('检查点摘要、广度深度标注或快照不符');
    return data;
  }
  if(!seal.fragments)return JSON.parse(checked('reference.json',seal.sha256));
  if(digest(seal.fragments)!==seal.sha256)throw Error('参照片段次序或内容不符');
  const items=[];
  for(const [name,f]of Object.entries<Wiki.Payload>(seal.fragments)){
    if(!/^[a-z][a-z0-9_-]*$/.test(name))throw Error('参照片段命名无效');
    const part=JSON.parse(checked(name+'.json',f.sha256));
    checked(name+'.scope.md',f.scope_sha256);
    if(part.format!=='audit.v1'||part.snapshot_id!==snapshot_id||!Array.isArray(part.items)||!part.items.length)
      throw Error('参照片段与快照不符 '+name);
    items.push(...part.items);
  }
  return {format:'audit.v1',snapshot_id,items};
}
