import {test} from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {unzipSync} from 'fflate';
import {exists,json,root,sha,sums} from '../lib/core.ts';
import {historical,implementation,recordedGuide} from '../lib/history.ts';
import {openRun,call} from '../lib/runner.ts';
import type {Method,Registration,Hashes} from '../lib/types.ts';
import {ProviderQueue} from '../scripts/throttle.ts';
import {pack} from '../scripts/export.ts';

test('only registered historical runs can use frozen implementation bytes',()=>{
  for(const run of ['microblog-01','microblog-02']){
    const dir=join(root,'runs',run);
    const seal=json<Registration>(join(dir,'registration.json'));
    const {adapterCode}=json<{adapterCode:Hashes}>(join(dir,'extraction-protocol.json'));
    assert.deepEqual(implementation({run,seal},Object.keys(adapterCode)),adapterCode);
    const reference=implementation({run,seal},['lib/reference.ts','lib/runner.ts','lib/core.ts']);
    assert.equal(sha(reference),json(join(dir,'gold-seal.json')).compiler);
    const changed={run,seal:{...seal,methods:'changed'}};
    assert.throws(()=>historical(changed),/mismatch/);
    const current={run:'new-study',seal:{...seal,run:'new-study'}};
    assert.deepEqual(implementation(current,['lib/runner.ts']),sums(root,['lib/runner.ts']));
    assert.throws(()=>implementation(current,['lib/runner.mjs']),/TypeScript/);
    assert.throws(()=>implementation({run,seal},['lib/../secrets.ts']),/path/);
  }
});

test('local instructions replay by registration, missing provider responses fail closed',async t=>{
  if(!exists(join(root,'../../.local/inputs/microblog')))return t.skip('Requires the pinned public snapshot');
  const ctx=openRun('microblog-02');
  const arm=ctx.read<Method[]>('methods.json').find(m=>m.key==='product');
  assert(arm);
  for(const step of ['plan','write','review'])
    assert.equal(sha(recordedGuide(ctx,arm,step)),ctx.seal.versions.product[step]);
  await assert.rejects(call({...ctx,offline:true},'coverage','absent-vote','unrecorded'),/Missing recorded call/);
});

test('the export is deterministic, checks every entry and rejects private data',()=>{
  const entries=new Map([['b.txt',Buffer.from('中文')],['a/fact.csv',Buffer.from('id\n1\n')]]);
  const archive=pack(entries);
  assert.deepEqual(archive,pack(new Map([...entries].reverse())));
  const files=unzipSync(archive);
  const expected=[...entries.keys()].sort().map(k=>sha(entries.get(k)!)+'  '+k+'\n').join('');
  assert.equal(Buffer.from(files['SHA256SUMS.txt']).toString(),expected);
  for(const key of ['../outside','/absolute','a/../../b','a\\b'])
    assert.throws(()=>pack(new Map([[key,Buffer.alloc(1)]])),/Invalid/);
  for(const value of ['/Users/private','{"thread_id":"private"}','{"request": "0abc"}'])
    assert.throws(()=>pack(new Map([['a.txt',Buffer.from(value)]])),/Local identifier/);
});

test('queue bounds in-flight calls, preserves order and spaces out starts',async()=>{
  for(const n of [0,1.1,5])assert.throws(()=>new ProviderQueue(n));
  assert.throws(()=>new ProviderQueue(1,NaN));
  const queue=new ProviderQueue(2,0);
  const [first,second]=await Promise.all([queue.acquire(),queue.acquire()]);
  const order:number[]=[];
  const third=queue.acquire().then(release=>{order.push(3);return release});
  const fourth=queue.acquire().then(release=>{order.push(4);return release});
  await new Promise<void>(resolve=>setImmediate(resolve));
  assert.deepEqual(order,[]);
  first();
  const releaseThird=await third;
  assert.deepEqual(order,[3]);
  second();
  const releaseFourth=await fourth;
  assert.deepEqual(order,[3,4]);
  releaseThird();releaseFourth();

  const spaced=new ProviderQueue(3,0.008);
  const start=performance.now();
  const releases=await Promise.all([spaced.acquire(),spaced.acquire(),spaced.acquire()]);
  assert(performance.now()-start>=16);
  for(const release of releases)release();
});
