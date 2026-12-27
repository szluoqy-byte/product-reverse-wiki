import type * as Wiki from '../shared/knowledge.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {cpSync,existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,symlinkSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {readProject,digest} from '../src/source.ts';
import {loadBuild} from '../src/build.ts';
import {fingerprint} from '../src/trial.ts';
import {dispatch} from '../src/product.ts';
import {survey} from '../src/survey.ts';
import {inspector} from '../src/leads.ts';
import {relocate} from '../blind/relocate.ts';

test('双仓首轮从空目录重放，不需要评审材料，所有来源和步骤均能回读',async t=>{
  const root=mkdtempSync(join(tmpdir(),'wiki-first-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const dir=join(root,'examples/linkding'),out=join(root,'out/linkding');
  for(const path of ['cli.ts','shared','src','scripts','schemas','.agents','package.json','pnpm-lock.yaml','tsconfig.json'])
    cpSync(path,join(root,path),{recursive:true});
  mkdirSync(dir,{recursive:true});
  for(const file of ['first','project.json','protocol.json','discovery.json','first-lock.json'])
    cpSync(join('examples/linkding',file),join(dir,file),{recursive:true});
  symlinkSync(resolve('node_modules'),join(root,'node_modules'),'dir');
  mkdirSync(join(root,'.local/inputs'),{recursive:true});
  for(const path of ['.local/inputs/linkding','.local/inputs/linkding-extension'])
    if(existsSync(path))symlinkSync(resolve(path),join(root,path),'dir');
  const run=(...args:string[])=>JSON.parse(execFileSync(process.execPath,['--experimental-strip-types',...args],{cwd:root,encoding:'utf8',maxBuffer:8*1024*1024}));
  const load=(key:string)=>JSON.parse(readFileSync(join(dir,key+'.json')).toString());
  const {summary,verified,preview,reader}=run('scripts/first.ts','linkding');
  assert.ok(verified&&preview&&existsSync(reader));
  for(const file of ['audit.json','current.json','scores.json'])assert.equal(existsSync(join(out,file)),false);
  const config=join(dir,'project.json'),project=readProject(config),source=join(dir,'first');
  const data=loadBuild(out,summary.build_id,{project,checkPages:true});
  assert.deepEqual(fingerprint(data),load('first-lock').build);
  const d=load('discovery');
  assert.deepEqual(d.chunks,survey(project).chunks.map(c=>c.id));
  const paths=Object.entries(project.sources).flatMap(([repo,s])=>[...s.files.keys()].map(p=>repo+'/'+p));
  assert.equal(paths.length,265);
  assert.deepEqual(new Set(d.groups.map((x:Wiki.Payload)=>x.repo+'/'+x.path)),new Set(paths));
  assert.ok(d.groups.every((g:Wiki.Payload)=>g.tasks.length));
  assert.deepEqual(dispatch(project,source).unassigned,[]);
  const host=inspector(project,data);
  const options={subject:'host.addon.x.save',task:'connections'};
  const handoff=host.handoffs(options);
  const viaCli=run('cli.ts','inspect',out,options.subject,'--handoffs','--task',options.task,'--project',config,'--build',summary.build_id);
  assert.equal(digest(handoff),digest(viaCli));
  assert.ok(handoff.items.some((x:Wiki.Payload)=>x.id==='host.api.x.create'));
  assert.ok(handoff.items.every((x:Wiki.Payload)=>x.operation.startsWith('POST ')));
  assert.deepEqual(new Set(handoff.selected.repos),new Set(['web','extension']));
  assert.equal(summary.counts.journeys,94);
  assert.equal(summary.readbacks,56);
  assert.equal(summary.goals,346);
  assert.equal(summary.cited_observations,summary.observations);
  assert.ok(data.knowledge.behaviors.some(b=>b.changes?.some(t=>t.recorded_failure)));
  assert.equal(summary.branch_warnings,0);
  // Rebind to neutral names and file suffixes. A single first pass has no delta.
  const split=await relocate(project,join(root,'anon'),[source],[data]);
  assert.equal(split.paths,summary.readbacks);
  assert.equal(split.count.left+split.count.right,paths.length);
});
