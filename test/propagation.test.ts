import type * as Wiki from '../shared/knowledge.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {dimensions,digest} from '../src/source.ts';
import {propagationIndex} from '../src/propagation.ts';
import {acquisition,compareLocations,maskedLocations,checkReading} from '../scripts/propagation-audit.ts';

function inputs(){
  const project={snapshot:{snapshot_id:'S'},sources:{
    frontend:{files:new Map([
      ['src/receiver.js','bus.subscribe("line.changed", applyQuotaDelta);\nrefreshView();'],
      ['src/cache.other','session.set(key, filters)\nrestoreFilters(session.get(key));'],
      ['src/more.other','// sender.emit()\n"notify": "trigger cascades on remove";\n'+('subscribe() '.repeat(400))],
      ['vendor/ignore.foo','register(callBack);\nupdateQuota()']])},
    backend:{files:new Map([
      ['src/compute.py','def apply_quota_delta(entry):\n  if entry.enabled:\n    update_balance(entry.id)'],
      ['src/record.java','if (previousGroup != newGroup) {\n  recalculate(previousGroup);\n  update(newGroup);\n}'],
      ['src/rule.other','parent = ForeignKey(owner, on_delete=CASCADE)'],
      ['src/chart.abc','refresh_count()\nupdate_metrics()'],
      ['src/派发.zz','订阅(变更)\n更新(列表)']])}
  }};
  const knowledge:Wiki.Payload={snapshot_id:'S',build_id:'B',...Object.fromEntries(dimensions.map(d=>[d,[]]))};
  const evidence={snapshot:project.snapshot,build_id:'B',evidence:[
    {id:'e',repo:'backend',path:'src/compute.py',lines:[1,2]},
    {id:'r',repo:'backend',path:'src/chart.abc',lines:[1,1]}],
    product:{plan:{tasks:['frontend','backend'].map(repo=>({id:repo,roots:[{repo,path:'src'}]}))},
      report:{tasks:['frontend','backend'].map(task=>({task})),inspection:{items:[]}}}};
  knowledge.behaviors.push({id:'one',evidence_ids:['e']});
  knowledge.relations.push({id:'two',evidence_ids:['r']});
  return {project:project as unknown as Wiki.Project,data:{knowledge,evidence} as unknown as Pick<Wiki.Bundle,"knowledge"|"evidence">};
}

test('从源码反查异名副作用，跨仓找回调；同一行已用于其他维度时仍可追问，不升级为事实',()=>{
  const {project,data}=inputs(),before=structuredClone(data);
  const read=propagationIndex(project,data),page=read(),byPath=(path:string)=>page.items.find((x:Wiki.Payload)=>x.path==='src/'+path)!;
  const callback=byPath('compute.py');
  assert.equal(callback.status,'other');
  assert.deepEqual(callback.related,['one']);
  assert.equal(callback.kind,'hook');
  assert.deepEqual(callback.tasks,['backend','frontend']);
  assert.equal(callback.links[0].repo,'frontend');
  assert.ok(read({task:'connections'}).items.some((x:Wiki.Payload)=>x.id===callback.id));
  assert.equal(read({id:callback.id}).item.links[0].path,'src/receiver.js');
  assert.equal(byPath('record.java').kind,'delta');
  assert.equal(byPath('cache.other').kind,'retained');
  assert.equal(byPath('rule.other').kind,'dependency');
  assert.ok(read({focus:'hook'}).items.some((x:Wiki.Payload)=>x.id===byPath('rule.other').id));
  assert.equal(byPath('chart.abc').kind,'refresh');
  assert.equal(byPath('chart.abc').status,'linked');
  assert.equal(byPath('派发.zz').kind,'hook');
  assert.equal(byPath('more.other'),undefined);
  assert.ok(page.items.every((x:Wiki.Payload)=>x.path.startsWith('src/')&&x.start>=1&&x.end-x.start<12&&x.start<=x.line&&x.line<=x.end));
  assert.doesNotMatch(JSON.stringify(page),/apply_quota|update_balance|applyQuota/);
  assert.deepEqual(data,before);
  assert.equal(read({focus:'delta'}).items[0].path,'src/record.java');
  assert.equal(read({limit:2}).next_start,3);
  callback.links[0].path='other';
  assert.equal(read({id:callback.id}).item.links[0].path,'src/receiver.js');
  for(const invalid of [{focus:'x'},{task:'x'},{id:'missing'},{start:0},{limit:201}])assert.throws(()=>read(invalid));
  assert.throws(()=>propagationIndex({...project,snapshot:{snapshot_id:'s'} as Wiki.Snapshot},data),/快照/);
});

test('回源排序不读裁决，区分触及起始行与范围相交。评分拒绝错版和窗口外推断',()=>{
  const {project,data}=inputs(),acquired=acquisition(project,data);
  const {repo,path,start}=acquired.lists.propagation[0];
  const assessment={build_id:'B',snapshot_id:'S',items:[
    {id:'one',dimension:'relations',status:'partial',source:{repo,path,start,end:start}},
    {id:'two',dimension:'relations',status:'missing',source:{repo,path,start:start+100,end:start+102}},
    {id:'skip',dimension:'rules',status:'missing',source:{repo,path,start,end:start}}]};
  const stats=compareLocations(acquired,assessment);
  assert.deepEqual(stats.stats[1].all,{of:2,anchor:1,overlap:1});
  assert.deepEqual(stats.stats[1].missing,{of:1,anchor:0,overlap:0});
  assert.throws(()=>compareLocations(acquired,{...assessment,build_id:'wrong'}));
  const packet=maskedLocations(acquired);
  const mixed=acquisition(project,data,{combined:true});
  assert.deepEqual(maskedLocations(mixed),packet);
  assert.deepEqual(mixed.lists.propagation,acquired.lists.propagation);
  assert.deepEqual(mixed.lists.uncovered,acquired.lists.uncovered);
  const supplement=compareLocations(mixed,assessment);
  assert.deepEqual(supplement.stats.filter(x=>x.method!=='combined'),stats.stats);
  assert.deepEqual(supplement.stats.filter(x=>x.method==='combined').map(x=>x.budget),[50,100,200,500]);
  assert.ok(mixed.lists.combined.length);
  assert.ok(supplement.ranks[0].combined.overlap);
  assert.ok(!JSON.stringify(packet.positions).match(/uncovered|propagation|status|rank/));
  const decisions=Object.fromEntries(packet.positions.map(x=>[x.id,{status:'local',note:'局部定义'}]));
  const first=packet.positions[0];
  decisions[first.id]={status:'link',note:'收到事件',from:'订阅',to:'视图',when:'通知到达',effect:'刷新',
    lines:[first.start,first.end]};
  const review={format:'reading-review.v1',batch_digest:digest(packet),decisions};
  assert.equal(checkReading(acquired,review).positions.length,packet.positions.length);
  assert.throws(()=>checkReading(acquired,{...review,batch_digest:'wrong'}));
  decisions[first.id].lines[1]++;
  assert.throws(()=>checkReading(acquired,review),/越界/);
});
