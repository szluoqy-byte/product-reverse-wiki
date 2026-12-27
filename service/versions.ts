import type {Library,Version,Dimension,Comparison,Change} from '../shared/domain.ts';
import type {Body} from '../shared/http.ts';
import {readBuild as loadBuild,type Bundle,type IndexedFact} from './engine.ts';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { existsSync, readFileSync, cpSync, statSync, rmSync } from 'node:fs';
import { selectBuild } from '../src/build.ts';
import { diffBundles } from '../src/diff.ts';
import { dimensions } from '../src/source.ts';
import {contract} from '../src/boundary.ts';
import { ensure, find, errorMessage, now, readJSON, writeJSON, field, UserError } from './util.ts';
import { fromManifest } from './repositories.ts';

export function describeBuild(data:Bundle,createdAt=now()):Version {
  const {manifest:m,evidence:e,knowledge:k}=data;
  return {
    id:m.build_id, snapshot:k.snapshot_id, createdAt, counts:m.counts, ...contract(k),
    mode:m.input.mode==='product'?'agent':'static',
    repos:Object.entries(e.snapshot.repos).map(([key,repo])=>({key,commit:repo.commit})),
    gaps:k.gaps.slice(0,10), gapCount:k.gaps.length,
    followUp:e.product?.report.follow_up.length??0,
    files:Object.values(m.coverage).reduce((sum,repo)=>sum+repo.selected,0),
    // Older manifests predate cited_files. Count actual files across all repositories.
    cited:new Set(e.evidence.map(r=>JSON.stringify([r.repo,r.path]))).size
  };
}

const samples:[string,string,Library['icon'],string?][]=[
  ['appointments','appointments/project','calendar','Easy!Appointments'],
  ['linkding','linkding/project','bookmark'],
  ['fider','fider/project','message'],
  ['petclinic-general','petclinic/general','paw'],
  ['conduit','conduit/project','pen']
];

// Import only builds linked by the demo's current pointer or preview index.
// Keep original demo directories and their publication state untouched.
export function importSamples(root:string,storage:string) {
  const libraries:Library[]=[];
  for(const [id,example,icon,title] of samples) {
    const from=join(root,'out',id),dest=join(storage,'libraries',id);
    const config=join(root,'examples',example+'.json');
    const pointer=join(from,'current.json'), index=join(from,'README.md');
    if(!existsSync(config) || (!existsSync(pointer)&&!existsSync(index))) continue;
    try {
      const current=existsSync(pointer)?readJSON<{build_id:string}>(pointer).build_id:null;
      const builds=current?[current]:[...new Set([...readFileSync(index,'utf8').matchAll(/builds\/(B-[a-f0-9]{24})\/wiki\/index\.md/g)].map(m=>m[1]))];
      if(!builds.length)continue;
      const dir=join(config,'..');
      const initial=fromManifest(readJSON(config),dir);
      const versions=[];
      for(const build of builds.slice(0,1).concat(builds.slice(1).reverse())) {
        const bundle=loadBuild(from,build,{checkPages:true});
        ensure(bundle.manifest.input.product===initial.name,'示例产品名不一致');
        const path=join(from,'builds',build);
        const time=statSync(join(path,'manifest.json')).mtime.toISOString();
        const version=describeBuild(bundle,time);
        const target=join(dest,'builds',build);
        for(const file of ['manifest.json','knowledge.json','evidence.json',...Object.keys(bundle.manifest.pages).map(p=>'wiki/'+p)]) {
          cpSync(join(path,file),join(target,file));
        }
        version.example=true;
        if(build===current){
          selectBuild(dest,current);
          version.label='基线 '+build.slice(2,10);
          version.releasedAt=time;
        }
        versions.push(version);
      }
      const updatedAt=versions[0].createdAt;
      libraries.push({...initial,id,icon,name:title||initial.name,product:initial.name,
        description:'',updatedAt,createdAt:updatedAt,revision:1,current,release:current?1:0,
        versions,history:[],archived:false});
    } catch(error) {
      console.warn('略过无法校验的示例 '+id+'：'+errorMessage(error));
    }
  }
  return libraries;
}

// The workspace catalog is the commit point. A crash between either atomic
// rename leaves this marker so the CLI pointer can be reconciled on restart.
export function recoverPublication(dir:string,lib:Library) {
  const marker=join(dir,'publishing.json');
  if(!existsSync(marker))return;
  const {previous,id}=readJSON<{previous:string|null;id:string}>(marker);
  ensure([previous,id].includes(lib.current),'发布恢复信息与知识库不符');
  if(lib.current)selectBuild(dir,lib.current);
  else {
    const file=join(dir,'current.json');
    if(existsSync(file)) {
      ensure(readJSON<{build_id:string}>(file).build_id===id,'发布恢复信息与当前版本不符');
      rmSync(file);
    }
  }
  rmSync(marker);
}

export function publish(dir:string,lib:Library,id:string,data:Body<"publish">,save:()=>void) {
  ensure(data.expected===lib.current && data.release===lib.release,'当前版本已变化，请刷新后重新对比',409);
  ensure(lib.current!==id,'该版本已在使用',409);
  const version=find(lib.versions,id,'构建');
  const label=version.label||field(data.label,'版本名称',80);
  ensure(!lib.versions.some(v=>v.id!==id && v.label===label),'这个版本名称已被使用');
  let manifest;
  try { ({manifest}=loadBuild(dir,id,{checkPages:true})); }
  catch { throw new UserError('构建未通过内容与页面完整性校验，已阻止发布。请检查本机工作区',422); }
  ensure(manifest.input.product===lib.product && manifest.input.snapshot_id===version.snapshot,'构建与知识库不匹配');
  const previous=lib.current,at=now();
  const before=structuredClone(lib);
  const marker=join(dir,'publishing.json');
  writeJSON(marker,{previous,id});
  try {
    selectBuild(dir,id);
    lib.history.unshift({at,id,previous,restore:!!version.label});
    if(!version.label)Object.assign(version,{label,releasedAt:at});
    Object.assign(lib,{current:id,updatedAt:at,release:lib.release+1});
    save();
  } catch(error) {
    Object.assign(lib,before);
    recoverPublication(dir,lib);
    throw error;
  }
  rmSync(marker,{force:true});
}

export function compareVersions(dir:string,from:string,to:string):Comparison {
  const a=loadBuild(dir,from,{checkPages:true}),b=loadBuild(dir,to,{checkPages:true});
  const diff=diffBundles(a,b);
  function index(bundle:Bundle) {
    const result=new Map<string,{type:Dimension;name:string;row:IndexedFact;references:string[]}>();
    const locations=new Map(bundle.evidence.evidence.map(e=>[e.id,
      e.repo+'/'+e.path+'#L'+e.lines[0]+(e.lines[1]!==e.lines[0]?'-L'+e.lines[1]:'')]));
    for(const type of dimensions as Dimension[])for(const row of bundle.knowledge[type] as IndexedFact[]){
      const name=row.name||row.action||row.subject||row.goal||row.actor||row.operation||row.reason||row.id;
      result.set(row.id,{type,name,row,references:row.evidence_ids.slice(0,2).map(id=>locations.get(id)!)});
    }
    return result;
  }
  const old=index(a),next=index(b);
  const reasons=new Map<string,string[]>();
  for(const link of diff.via) {
    if(!reasons.has(link.id))reasons.set(link.id,[]);
    const reason=link.reason+' · '+(link.build_id===from?old:next).get(link.from)?.name;
    if(!reasons.get(link.id)!.includes(reason))reasons.get(link.id)!.push(reason);
  }
  const kinds=['added','removed','changed','relocated','affected'] as const;
  return Object.fromEntries(kinds.map(k=>[k,diff[k].map((id:string)=>{
    const prior=old.get(id),after=next.get(id);
    ensure(after||prior,'版本缺少对应条目');
    const {type,name}=(after??prior)!;
    const row:Change={id,type,name};
    if(k==='affected')row.reasons=reasons.get(id);
    if(k==='changed'&&prior&&after) {
      if(prior.name!==name)row.before=prior.name;
      row.fields=Object.keys({...prior.row,...after.row}).filter(key=>key!=='evidence_ids' &&
        !isDeepStrictEqual(Reflect.get(prior.row,key),Reflect.get(after.row,key)));
    }
    if(prior)row.original=prior.references;
    if(after)row.target=after.references;
    return row;
  })])) as Comparison;
}
