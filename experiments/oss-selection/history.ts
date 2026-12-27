// Reproduce the contract diff and citation checks on two public REST commits.
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';

const [repo,oas,cts]=process.argv.slice(2).map(p=>resolve(p));
assert(repo&&oas&&cts,'Usage: history.ts REPOSITORY OASDIFF CODETOSPEC');
const before='d35009035de3b6981d8aaaaf7ac4c0995e89ff91';
const after='5180cc9bd0163393c4e628bedc1bc4c27cfaab1b';

interface Change {id:string;operationId:string;text:string;disclaimers?:string[]}
const contract=(commit:string)=>execFileSync('git',
  ['-C',repo,'show',commit+':src/main/resources/openapi.yml'],{encoding:'utf8'});
const counts=(keys:string[])=>Object.fromEntries(
  Object.entries(Object.groupBy(keys,key=>key)).map(([key,items])=>[key,items!.length]));
const requests=(rows:Change[])=>Object.fromEntries(rows.filter(r=>r.id.startsWith('request-')).map(r=>[r.operationId,r.text]));

const work=mkdtempSync(join(tmpdir(),'wiki-contract-'));
try{
  const original=contract(before);
  const cases={before:original,after:contract(after),shifted:'\n'+original,broken:null};
  for(const [key,body] of Object.entries(cases)){
    mkdirSync(join(work,key));
    if(body!==null)writeFileSync(join(work,key,'openapi.yml'),body);
  }
  const compare=(...extra:string[]):Change[]=>JSON.parse(execFileSync(oas,[
    'changelog','before/openapi.yml','after/openapi.yml','--allow-external-refs=false','--format','json',...extra
  ],{cwd:work,encoding:'utf8'}));
  const changes=compare(),flat=compare('--flatten-allof=true');
  assert.equal(changes.length,23);
  assert.equal(flat.length,23);
  assert.deepEqual(Object.keys(requests(flat)).sort(),['addVisit','addVisitToOwner','updatePet','updateVisit']);
  const describe=(rows:Change[])=>({
    count:rows.length,by_kind:counts(rows.map(r=>r.id)),
    disclaimers:counts(rows.flatMap(r=>r.disclaimers??[])),requests:requests(rows)
  });
  const {count,by_kind,disclaimers}=describe(changes);
  const oasdiff={count,by_kind,operations:[...new Set(changes.map(r=>r.operationId))].sort(),
    disclaimers,no_disclaimer:changes.filter(r=>!r.disclaimers?.length).map(r=>r.operationId),requests:requests(changes),
    flatten_allof:describe(flat)};

  const folder=join(work,'spec/nodes/rules');
  mkdirSync(folder,{recursive:true});
  const span=original.split('\n').slice(2280,2284).join('\n');
  const digest=createHash('sha256').update('openapi.yml|2281-2284\n'+span+'\n').digest('hex').slice(0,16);
  for(const [key,statement] of Object.entries({
    correct:'Only description is in the required array.',
    wrong:'There is a field called amount in the required array.'
  })){
    const lines=['---','id: rule.'+key,'type: rule','status: active','sources:',
      '  - path: openapi.yml','    lines: "2281-2284"','edges: []','digest: '+digest,'---','',statement,''];
    writeFileSync(join(folder,key+'.md'),lines.join('\n'));
  }
  const codetospec=Object.fromEntries(Object.keys(cases).map(label=>{
    const run=(command:string,...extra:string[])=>{
      const result=spawnSync(cts,[command,'--src',label,'--out','spec',...extra],{cwd:work,encoding:'utf8'});
      if(result.error)throw result.error;
      assert(result.status!==null,'Command interrupted');
      return result;
    };
    const verify=run('verify'),drift=run('drift','--format','json');
    return [label,{verify_exit:verify.status,verify:(verify.stdout+verify.stderr).trim(),
      drift_exit:drift.status,drift:JSON.parse(drift.stdout)}];
  }));
  assert.equal(codetospec.before.verify_exit,0);
  assert.equal(codetospec.before.drift.ok,2);
  for(const label of ['after','shifted'])assert.equal(codetospec[label].drift.stale,2);
  assert.notEqual(codetospec.broken.verify_exit,0);
  assert.equal(codetospec.broken.drift.broken,2);
  console.log(JSON.stringify({before,after,oasdiff,codetospec},null,2));
}finally{
  rmSync(work,{recursive:true,force:true});
}
