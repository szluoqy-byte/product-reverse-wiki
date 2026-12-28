// Portable, deterministic review archives. Exclude request logs, credentials,
// private reviewer mappings, and source files from every distribution.
import {existsSync,readFileSync,readdirSync,renameSync,rmSync,writeFileSync} from 'node:fs';
import {basename,join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {unzipSync,zipSync} from 'fflate';
import {check,home,id,json,root,sha} from '../lib/core.ts';
import type {Hashes} from '../lib/types.ts';

type Entries=Map<string,Buffer>;
type Publication={files:Hashes;offline:Hashes};
type ReviewManifest={
  source:string;frame:string;key:string;
  files:{accuracy:Hashes;coverage:Hashes}
};
function valid(name:string){
  check(/^[\w./-]+$/.test(name)&&name.split('/').every(s=>s&&s!=='.'&&s!=='..'),'Invalid name '+name);
}

export function pack(entries:Entries){
  const sorted=[...entries.keys()].sort();
  const hashes=sorted.map(name=>{
    valid(name);
    const data=entries.get(name)!;
    check(!data.includes('/Users/')&&!data.includes('"thread_id":')&&!data.includes('"request": "0'),
      'Local identifier in '+name);
    return sha(data)+'  '+name+'\n';
  });
  const files=new Map(entries);
  files.set('SHA256SUMS.txt',Buffer.from(hashes.join('')));
  const bytes=zipSync(Object.fromEntries([...files].sort(([a],[b])=>a<b?-1:a>b?1:0)),{
    level:6,mtime:new Date(1980,0,1),os:3,attrs:0o644<<16
  });
  const unzipped=unzipSync(bytes);
  check(Object.keys(unzipped).length===files.size,'Incomplete archive');
  for(const [name,data] of files)check(data.equals(unzipped[name]),'Archive mismatch '+name);
  return bytes;
}

function checked(entries:Entries,folder:string,files:Hashes){
  for(const [name,digest] of Object.entries(files)){
    valid(name);
    const data=readFileSync(join(folder,name));
    check(sha(data)===digest,'Republish before export: '+name);
    entries.set(name,data);
  }
}

export function exportResults(run:string){
  const dir=join(root,'runs',id(run)),out=join(home,'out/comparison',run);
  const publication=json<Publication>(join(dir,'publication.json'));
  const entries:Entries=new Map();
  checked(entries,dir,publication.files);
  checked(entries,out,publication.offline);
  const collect=(name:string)=>{
    valid(name);
    if(existsSync(join(dir,name)))entries.set(name,readFileSync(join(dir,name)));
  };
  for(const name of ['methods.json','protocol.json','source.json','registration.json','reference.json',
    'assessment-protocol.json','gold-seal.json','outputs-seal.json','assessment-seal.json',
    'scope.json','scope-protocol.json','failed-attempts.json','unscored-diagnostic.json',
    'sharing.json','reviewer-repair.json','delivery-diagnostic.json','spot-questions.json','spot-checks.md'])
    collect(name);
  for(const name of readdirSync(dir))if(/^plan-transport-.*\.json$/.test(name))collect(name);
  for(const name of readdirSync(join(dir,'assessment')))if(name.endsWith('.json'))collect('assessment/'+name);
  for(const arm of readdirSync(join(dir,'artifacts'),{withFileTypes:true}))if(arm.isDirectory()){
    for(const name of readdirSync(join(dir,'artifacts',arm.name)))if(name.startsWith('document.'))
      collect('artifacts/'+arm.name+'/'+name);
  }
  entries.set('README.md',Buffer.from(entries.get('README.md')!.toString()
    .replaceAll('../../../../out/comparison/'+run+'/','')
    .replaceAll('[运行协议](../../README.md)','[运行协议](protocol.json)')
    .replaceAll('[判读与提取用量](calls/)','[判读与提取用量](usage.csv)')));
  entries.set('ABOUT.txt',Buffer.from(
    '离线打开 report.html。README.md 为本次实测表，discussion.md 为结果解读。\n'+
    'audit.json 保存评审采用的各组原文、支持位置和裁决。artifacts 内的作者原始交付可能含被隔离的额外格式修改，应以 audit.json 为准。\n'+
    '该包未包含模型请求上下文、会话标识、可执行依赖或完整产品代码。独立重放请使用项目内 experiments/knowledge-bench。\n'));

  if(entries.has('change-protocol.json')&&entries.has('delivery.csv')){
    entries.set('check_results.py',readFileSync(join(root,'scripts/check_results.py')));
    entries.set('ABOUT.txt',Buffer.from(entries.get('ABOUT.txt')!.toString()+
      '运行 python3 check_results.py '+run+'-results.zip 可在本地复算指标。delivery.csv 逐行对应结构化交付与隔离结果。README.md 提供编译、普通复查、定向复查三个阶段可用的 Markdown 预览入口。\n'));
    if(entries.has('calibration.md'))entries.set('calibration.md',Buffer.from(entries.get('calibration.md')!.toString()
      .replace(/\(\.\.\/[^)]+\/reference\.json\)/g,'(reference.json)').replace(/\[([^\]]+)\]\(\.\.\/[^)]+\)/g,'$1')));
  }
  const packages=new Map([['results',entries]]);
  const independent=join(out,'independent'),manifest=join(independent,'manifest.json');
  if(existsSync(manifest)){
    const checklist=json<ReviewManifest>(manifest);
    check(sha(json(join(dir,'outputs-seal.json')))===checklist.source&&
      sha(json(join(dir,'assessment/classify.json')))===checklist.frame&&
      sha(json(join(independent,'organizer-key.json')))===checklist.key,
      'Masked packet mismatch. Generate the independent packets again.');
    for(const kind of ['accuracy','coverage'] as const){
      const content:Entries=new Map();
      for(const name of Object.keys(checklist.files[kind]))
        check(/^(README\.md|ballot\.csv|source\.csv|W[a-f0-9]{12}\.txt)$/.test(name),'Unknown reviewer file '+name);
      checked(content,join(independent,kind),checklist.files[kind]);
      packages.set('blind-'+kind,content);
    }
  }
  const ready=Array.from(packages,([key,files])=>({path:join(out,run+'-'+key+'.zip'),bytes:pack(files),count:files.size+1}));
  for(const {path,bytes,count} of ready){
    const tmp=path+'.'+randomUUID();
    try{
      writeFileSync(tmp,bytes,{flag:'wx'});
      renameSync(tmp,path);
    }finally{rmSync(tmp,{force:true})}
    console.log('Verified',count,'files',basename(path));
  }
}
