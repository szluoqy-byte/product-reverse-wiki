import type * as Wiki from '../shared/knowledge.ts';
// Each experiment starts with an empty output and isolated inputs. Never give
// the replay access to its reference, reviews, another product or old outputs.
import {after,before} from 'node:test';
import assert from 'node:assert/strict';
import {cpSync,existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {join,resolve,basename,posix} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {readProject} from '../src/source.ts';
import {loadBuild} from '../src/build.ts';
import {relocate} from './relocate.ts';

export const read=(path:string)=>readFileSync(path,'utf8');
export const json=(path:string)=>JSON.parse(read(path));

export function experiment(name:string,checkout:string|string[]){
  const root=mkdtempSync(join(tmpdir(),'wiki-blind-'));
  const dir=join(root,'examples',name),out=join(root,'out',name),config=join(dir,'project.json');
  const evaluation=join(dir,'evaluation'),doc=(id:string)=>json(join(out,id+'.json'));
  const run=(...args:string[])=>JSON.parse(execFileSync(process.execPath,['--experimental-strip-types',...args],{cwd:root,
    encoding:'utf8',maxBuffer:32*1024*1024,stdio:['ignore','pipe','pipe']}));
  const state:Wiki.Payload={root,dir,out,config,evaluation,doc,run};
  after(()=>rmSync(root,{recursive:true,force:true}));
  before(async()=>{
    for(const path of ['cli.ts','shared','src','scripts','schemas','.agents','package.json','pnpm-lock.yaml','tsconfig.json','examples/'+name])
      cpSync(path,join(root,path),{recursive:true,filter:(p:string)=>!['evaluation','README.md'].includes(basename(p))});
    symlinkSync(resolve('node_modules'),join(root,'node_modules'),'dir');
    const inputs=join(root,'.local/inputs');
    mkdirSync(inputs,{recursive:true});
    for(const folder of [checkout].flat()){
      const repo=resolve('.local/inputs',folder);
      if(existsSync(repo))symlinkSync(repo,join(inputs,folder),'dir');
    }
    assert.equal(existsSync(evaluation),false);
    assert.equal(existsSync(out),false);
    const report=run('scripts/blind.ts',name);
    for(const p of [evaluation,join(out,'audit.json'),join(out,'current.json')])assert.equal(existsSync(p),false);
    const project=readProject(config),trial=doc('trial');
    const stages=trial.profiles.map((x:Wiki.Payload)=>loadBuild(out,x.build_id,{project,checkPages:true}));
    const first=stages[0],last=stages.at(-1),seal=json(join(dir,'freeze.json'));
    const split=await relocate(project,join(root,'split'),[join(dir,'first'),report.suite],[first,last]);
    assert.equal(existsSync(evaluation),false);
    // The replay and counterfactual test have finished. Only now give the
    // scorer the independently produced assessments.
    cpSync(join('examples',name,'evaluation'),evaluation,{recursive:true});
    const scored=run('scripts/score.ts',name);
    Object.assign(state,{project,report,trial,stages,first,last,seal,split,scored});
  });
  state.rejectChange=(path:string,alter:(value:Wiki.Payload)=>void,error:RegExp)=>{
    const bytes=read(path),value=JSON.parse(bytes);
    alter(value);
    try{
      writeFileSync(path,JSON.stringify(value,null,2)+'\n');
      assert.throws(()=>run('scripts/score.ts',name),error);
    }finally{writeFileSync(path,bytes);}
  };
  return state;
}

export function checkArtifacts({project,stages,first,last,out,doc}:Wiki.Payload){
  for(const stage of stages)loadBuild(out,stage.knowledge.build_id,{project,checkPages:true});
  for(const name of ['README','progress','audit','sampling']){
    const md=read(join(out,name+'.md'));
    assert.doesNotMatch(md,/undefined|\[object Object\]/);
    for(const [,target] of md.matchAll(/\]\((?!https:)([^)\n]+)\)/g)){
      const path=resolve(out,target.split('#')[0]);
      assert.ok(existsSync(path),'无效链接 '+target);
    }
  }
  assert.equal(existsSync(join(out,'current.json')),false);
  const html=read(join(out,'report.html'));
  const embedded=html.split('<script id="data" type="application/json">')[1].split('</script>')[0];
  assert.ok(!embedded.includes('<'));
  const data=JSON.parse(embedded);
  assert.equal(data.snapshot,last.knowledge.snapshot_id);
  const reviewed=doc('audit').items;
  assert.deepEqual(data.points.map((x:Wiki.Payload)=>[x.id,x.d,x.last.status]),reviewed.map((x:Wiki.Payload)=>[x.id,x.dimension,x.status]));
  const repos=Object.values<Wiki.Payload>(project.snapshot.repos).map(r=>
    'https://github.com/'+r.repository+'/blob/'+r.commit+'/');
  for(const item of [...data.points,...data.samples]){
    for(const {url} of item.sources)assert.ok(repos.some(prefix=>url.startsWith(prefix)),url);
    for(const [tier,stage] of [['first',first],['last',last]])for(const {path} of item[tier]?.records??[]){
      assert.ok(path?.startsWith('builds/'+stage.knowledge.build_id+'/wiki/'));
      assert.ok(existsSync(join(out,path)),path);
    }
  }
  for(const stage of stages){
    const wiki=join(out,'builds',stage.knowledge.build_id,'wiki');
    const paths=new Set(Object.keys(stage.manifest.pages));
    const evidence=read(join(wiki,'evidence.md'));
    const anchors=new Set([...evidence.matchAll(/<a name="([^"]+)"/g)].map(x=>x[1]));
    for(const path of paths){
      const md=read(join(wiki,path));
      for(const [,link] of md.matchAll(/\]\((?!https:)([^)\n]+)\)/g)){
        const [dest,anchor]=link.split('#');
        const name=posix.join(posix.dirname(path),dest);
        assert.ok(paths.has(name),path+' → '+link);
        if(anchor)assert.ok(name==='evidence.md'&&anchors.has(anchor),link);
      }
    }
  }
  return data;
}
