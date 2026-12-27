import type * as B from './types.ts';
// Only a pinned, production-only readProject is accepted. No target code is executed.
import fs from 'node:fs';
import {join,dirname,resolve,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readProject} from '../../../src/source.ts';
export const root=resolve(fileURLToPath(new URL('..',import.meta.url)));
export const home=resolve(root,'../..');
export function check(v:unknown,msg:string):asserts v {if(!v) throw Error(msg)}
export const text=(p:string)=>fs.readFileSync(p,'utf8');
export const json=<T=B.Payload>(p:string):T=>JSON.parse(text(p));
export const sha=(x:unknown)=>createHash('sha256').update(typeof x==='string'||Buffer.isBuffer(x)?x:JSON.stringify(x)).digest('hex');
export const exists=(p:string)=>fs.existsSync(p);
export function save(path:string,data:unknown,{replace=false}={}){
  fs.mkdirSync(dirname(path),{recursive:true});
  fs.writeFileSync(path,typeof data==='string'?data:JSON.stringify(data,null,2)+'\n',{flag:replace?'w':'wx'});
}
export function list(folder:string){
  return fs.readdirSync(folder,{recursive:true,withFileTypes:true}).filter(e=>e.isFile())
    .map(e=>relative(folder,join(e.parentPath,e.name))).sort();
}
export const sums=(folder:string,files=list(folder))=>Object.fromEntries(files.map(f=>[f,sha(fs.readFileSync(join(folder,f)))]));
export const id=(x:string)=>{check(typeof x==='string'&&/^[a-z0-9][a-z0-9_-]{0,63}$/.test(x),'Invalid name '+x);return x};
export const lines=(s:string)=>s.replace(/\r\n?/g,'\n').replace(/\n$/,'').split('\n');
export function snapshot(config:string){
  const project=readProject(config);
  const files:Record<string,B.FileInfo & {body:string[]}>={},manifest:B.SourceManifest={snapshot:project.snapshot,coverage:{},files:[]};
  for(const [repo,source] of Object.entries(project.sources)){
    manifest.coverage[repo]=source.coverage;
    check(source.meta.adapter==='source'&&!source.coverage.unmatched.length,'Invalid production scope '+repo);
    for(const [path,raw] of source.files){
      const key='F'+(manifest.files.length+1),body=lines(raw);
      const item={key,repo,path,lines:body.length,blob:source.blobs.get(path),sha256:sha(raw)};
      manifest.files.push(item);
      files[key]={...item,body};
    }
  }
  const packet=Object.values(files).map(f=>'\n--- '+f.key+' '+f.repo+'/'+f.path+' ---\n'+
    f.body.map((x,i)=>String(i+1)+'|'+x).join('\n')).join('\n');
  manifest.packet_sha256=sha(packet);
  manifest.lines=manifest.files.reduce((n,x)=>n+x.lines,0);
  function range(ref:string){
    const match=typeof ref==='string'&&ref.match(/^([F][1-9]\d*):([1-9]\d*)(?:-([1-9]\d*))?$/);
    check(match,'Invalid source location '+ref);
    const file=files[match[1]],start=Number(match[2]),end=Number(match[3]??match[2]);
    check(file&&start<=end&&end<=file.lines,'Source outside snapshot '+ref);
    return {...file,start,end,excerpt:file.body.slice(start-1,end)};
  }
  const block=(ref:string)=>{const x=range(ref);return ref+' '+x.path+'\n'+x.excerpt.map((v,i)=>(i+x.start)+'|'+v).join('\n')};
  return {project,manifest,files,packet,range,block};
}
export const methods=join(home,'.local/compare1/methods');
export function fetchPinned(dir:string,repository:string,commit:string){
  check(/^[\w.-]+\/[\w.-]+$/.test(repository)&&/^[a-f0-9]{40}$/.test(commit),'Require public owner/repo and full commit');
  const git=(...args:string[])=>execFileSync('git',['--no-replace-objects','-C',dir,...args],{
    env:{...process.env,GIT_TERMINAL_PROMPT:'0'},stdio:'pipe',encoding:'utf8'});
  if(!exists(dir)) { fs.mkdirSync(dir,{recursive:true}); git('init','-q','--bare') }
  if(git('rev-parse','--is-bare-repository').trim()!=='true')throw Error('Use an isolated bare cache for downloads');
  try {git('cat-file','-e',commit+'^{commit}')} catch {git('fetch','-q','--depth=1','https://github.com/'+repository+'.git',commit)}
  check(git('rev-parse',commit+'^{commit}').trim()===commit,'Wrong version');
}
export const getBlob=(up:B.Method,path:string)=>execFileSync('git',['--no-replace-objects','-C',join(methods,id(up.key)),'show',up.commit+':'+path],{encoding:'utf8'});
function asset(up:B.Method,path:string) {
  return up.commit?getBlob(up,path):text(join(home,path));
}
export function guide(up:B.Method,stage:string,load=(path:string)=>asset(up,path)){
  return [...(up.files??[]),...(up[(stage+'_files') as 'plan_files'|'review_files'|'write_files']??[])].map((path:string)=>{
    check(path.split('/').every(p=>p&&p!=='.'&&p!=='..'),'Unsafe file name');
    return '=== '+path+' ===\n'+load(path);
  }).join('\n')
}
export const locRE=/\bF[1-9]\d*:[1-9]\d*(?:-[1-9]\d*)?\b/g;
export const refs=(s:string)=>[...new Set(s.match(locRE)??[])];
export function parseReply(s:string){
  return JSON.parse(s.trim().replace(/^```(?:json)?\s*/,'').replace(/\s*```$/,''));
}
