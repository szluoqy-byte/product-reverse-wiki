import ts from 'typescript';
import type {Knowledge,Evidence,ReaderData} from '../shared/knowledge.ts';
// Build a portable, read-only view. Do not bundle the host plan, source text,
// user-specific file paths, ratings or any repository credentials.
import {createHash} from 'node:crypto';
import {readFileSync,mkdtempSync,renameSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';

const template=(name:string)=>readFileSync(new URL('./reader/'+name,import.meta.url),'utf8');
const encode=(data:unknown)=>JSON.stringify(data).replace(/[<>&\u2028\u2029]/gu,
  c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));

type ReaderInput={knowledge:Knowledge;evidence:Evidence}
type ReaderOptions={library?:string;version?:string}

// A CLI export can run without building the React application. Compile the
// self-contained script once per process and hash the exact bytes we embed.
let embedded:{script:string;signature:string}|undefined;
function readerScript(){
  if(!embedded) {
    const {outputText:script}=ts.transpileModule(template('reader.ts'),{
      fileName:'reader.ts',compilerOptions:{target:ts.ScriptTarget.ES2023,module:ts.ModuleKind.None}
    });
    const signature=createHash('sha256').update(script).digest('base64');
    embedded={script,signature};
  }
  return embedded;
}

export function renderReader({knowledge,evidence}:ReaderInput, {library,version}:ReaderOptions={}) {
  const {snapshot,evidence:sources,semantic}=evidence;
  if(knowledge.snapshot_id!==snapshot.snapshot_id||knowledge.build_id!==evidence.build_id)
    throw Error('阅读页需要同一版知识与证据');
  const repos=Object.entries(snapshot.repos).map(([id,{commit}])=>({id,commit}));
  const data:ReaderData={product:snapshot.product||snapshot.snapshot_id,repos,knowledge,
    ...(/^[a-z0-9-]+$/.test(library??'')&&{library,version}),
    sources:sources.map(({id,repo,path,lines,url})=>({id,repo,path,lines,
      ...(/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/blob\/[a-f0-9]{40}\//.test(url??'')&&{url})})),
    flows:semantic?.flows??[]};
  const {script,signature}=readerScript();
  const pieces={signature,script,style:template('reader.css'),data:encode(data)};
  return template('reader.html').replace(/\{\{(style|script|signature|data)\}\}/g,(_,key:keyof typeof pieces)=>pieces[key]);
}

// Use a build-specific path outside the immutable Markdown pages. Never
// activate or modify a preview to export a standalone reader.
export function exportReader(out:string,bundle:ReaderInput){
  const {build_id,snapshot_id}=bundle.knowledge;
  if(!/^B-[0-9a-f]{24}$/.test(build_id))throw Error('阅读页构建编号无效');
  const reader=join(out,'reader-'+build_id+'.html');
  const temp=mkdtempSync(join(out,'.reader-'));
  try {
    const file=join(temp,'index.html');
    writeFileSync(file,renderReader(bundle));
    renameSync(file,reader);
    return {reader,build_id,snapshot_id};
  } finally {rmSync(temp,{recursive:true,force:true});}
}
