import type * as Wiki from '../shared/knowledge.ts';
// Counterfactual transport check. Reuse the exact host claims. No training,
// new model run, language adapter, inferred link or reference data here.
import {execFileSync} from 'node:child_process';
import {dirname,join} from 'node:path';
import {mkdirSync,writeFileSync} from 'node:fs';
import {readProject,dimensions} from '../src/source.ts';
import {readSuite,validatePlan} from '../src/product.ts';
import {build,loadBuild} from '../src/build.ts';
import {inspector} from '../src/leads.ts';
import {progress} from '../src/progress.ts';
import {mapFactRefs} from '../src/facts.ts';
import assert from 'node:assert/strict';

function commit(dir:string){
  const git=(...args:string[])=>execFileSync('git',['-C',dir,'-c','core.hooksPath=/dev/null',
    '-c','core.autocrlf=false','-c','commit.gpgsign=false',
    '-c','user.name=Fixture','-c','user.email=fixture@example.invalid',...args],{encoding:'utf8'}).trim();
  git('init','-q');
  git('add','-f','--','data');
  git('commit','--quiet','-m','fixture');
  return git('rev-parse','HEAD');
}

// Keep each top-level directory together. Assign larger ones first, to the
// smaller repository. Replace every directory and file name, including suffixes.
function split(project:Wiki.Project,directory:string){
  // A path can be present in both products' components. Keep it qualified
  // all the way through root mapping, even when blob ids are identical.
  const files=Object.entries(project.sources).flatMap(([repo,source])=>
    [...source.files].map(([path,body])=>({repo,path,body})));
  const tree=({repo,path}:Wiki.Payload)=>repo+'/'+path.split('/')[0];
  const trees=Map.groupBy(files,tree);
  const repos:Wiki.Payload={left:{},right:{}},count={left:0,right:0},names=new Map(),owners=new Map();
  function location({repo,path}:Wiki.Payload){
    const segments=path.split('/');
    const keys=segments.map((_:Wiki.Payload,i:number)=>{
      const key=repo+'/'+segments.slice(0,i+1).join('/');
      if(!names.has(key))names.set(key,'n'+String(names.size).padStart(5,'0'));
      return names.get(key);
    });
    return {repo:owners.get(tree({repo,path})),path:'data/'+keys.join('/')};
  }
  for(const [root,paths] of [...trees].sort((a,b)=>b[1].length-a[1].length)){
    const side=count.left<=count.right?'left':'right';
    owners.set(root,side);
    count[side]+=paths.length;
    for(const file of paths){
      const target=join(directory,side,location(file).path);
      mkdirSync(dirname(target),{recursive:true});
      writeFileSync(target,file.body,{flag:'wx'});
    }
  }
  for(const side of Object.keys(repos)){
    const path=join(directory,side);
    repos[side]={commit:commit(path),repository:'fixture/'+side,path,include:['data']};
  }
  const config=join(directory,'project.json');
  writeFileSync(config,JSON.stringify({product:'匿名重放',repos}));
  const next=readProject(config);
  for(const file of files){
    const loc=location(file);
    assert.equal(next.sources[loc.repo].files.get(loc.path),file.body);
  }
  function rebind(suite:Wiki.Payload){
    const copy=structuredClone(suite);
    for(const bundle of [copy.plan,...Object.values(copy.parts)]){
      bundle.snapshot_id=next.snapshot.snapshot_id;
      for(const x of Object.values<Wiki.Payload>(bundle.sources))Object.assign(x,location(x));
    }
    for(const t of copy.plan.tasks)t.roots=t.roots.map(location);
    return copy;
  }
  return {next,config,count,rebind,location};
}

export async function relocate(project:Wiki.Project,directory:string,plans:string[],originals:Wiki.Bundle[]){
  const {next,config,count,rebind,location}=split(project,directory),out=join(directory,'out');
  const rebuilt=[];
  for(const [i,file] of plans.entries()){
    const suite=readSuite(project,file);
    assert.throws(()=>validatePlan(next,suite.plan),/快照/);
    const candidates=rebind(suite);
    assert.deepEqual(validatePlan(next,candidates.plan).unassigned,[]);
    const preview=await build(config,out,{candidates});
    const data=loadBuild(out,preview.build_id,{project:next,checkPages:true});
    rebuilt.push(data);
    assert.notEqual(data.knowledge.snapshot_id,originals[i].knowledge.snapshot_id);
    // Remap each citation to its original ID, including nested conditions,
    // transitions and both endpoints of an impact. A missing or newly attached
    // citation must fail even when every natural-language sentence is unchanged.
    const span=(s:Wiki.Payload)=>JSON.stringify([s.repo,s.path,s.lines,s.blob,s.anchor]);
    const previous=new Map(originals[i].evidence.evidence.map((s:Wiki.Citation)=>[span({...s,...location(s)}),s.id]));
    const remap=new Map(data.evidence.evidence.map(s=>[s.id,previous.get(span(s))]));
    assert.equal(previous.size,remap.size);
    const restore=(ids:string[])=>ids.map(id=>{
      const prior=remap.get(id);
      assert.ok(prior,'重排后引用丢失 '+id);
      return prior;
    });
    for(const d of dimensions) {
      const facts=data.knowledge[d].map(({evidence_ids,...fields})=>({
        ...mapFactRefs({dimension:d,fields},restore).fields,evidence_ids:restore(evidence_ids)}));
      assert.deepEqual(facts,originals[i].knowledge[d]);
    }
    assert.ok(data.evidence.evidence.every(x=>/^data\/n\d+(\/n\d+)*$/.test(x.path)));
    const normalize=(p:Wiki.Project,b:Pick<Wiki.Bundle,"knowledge"|"evidence">)=>inspector(p,b).uncovered({limit:1}).totals;
    assert.deepEqual(normalize(next,data),normalize(project,originals[i]));
    assert.deepEqual(data.evidence.product!.report.inspection.stats,originals[i].evidence.product!.report.inspection.stats);
  }
  let now_traced;
  if(rebuilt.length>1){
    const p=progress(rebuilt[0],rebuilt.at(-1)!),q=progress(originals[0],originals.at(-1)!);
    for(const key of ['objects','impacts','exceptions'] as const)assert.deepEqual(p[key],q[key]);
    now_traced=p.exceptions.counts.now_traced;
  }
  const d=rebuilt.at(-1)!.evidence.product!.report.dimensions;
  return {count,capabilities:d.capabilities.multi_repo.length,interactions:d.interactions.multi_repo.length,
    paths:d.journeys.with_readback.length,now_traced};
}
