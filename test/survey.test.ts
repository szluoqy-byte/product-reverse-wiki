import type * as Wiki from '../shared/knowledge.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {packet} from '../src/host.ts';
import {survey,readChunk} from '../src/survey.ts';

function source(entries:[string,string,string][]) {
  return {
    files:new Map(entries as unknown as [string,string][]),
    blobs:new Map(entries.map(([path,,id])=>[path,id.repeat(40)]))
  };
}

function fixture() {
  return {snapshot:{snapshot_id:'fixture'},sources:{
    web:source([['src/run','复核\n', 'a']]),
    empty:source([['src/blank','', 'b']]),
    api:source([
      ['src/结算.规则','通过\r\n\r\n提交\r重试\n结果\r\n结束','c'],
      ['src/run','开始\n执行','d'],
      ['src/blank','', 'b'],
      ['src/flags','\n','e']
    ])
  }};
}

test('普查按仓库和路径分片，长文件续行、空仓内容和同名路径保留独立坐标',()=>{
  const project = fixture() as unknown as Wiki.Project;
  const result = survey(project,{budget:4});
  const {chunks,...summary} = result;
  assert.deepEqual(summary,{format:'survey.v1',snapshot_id:'fixture',files:6,lines:10});
  assert.deepEqual(chunks.map(({repo,lines,spans})=>[repo,lines,
    spans.map(({path,start,end}:Wiki.Payload)=>[path,start,end])]),[
    ['api',4,[['src/blank',1,0],['src/flags',1,1],['src/run',1,2],['src/结算.规则',1,1]]],
    ['api',4,[['src/结算.规则',2,5]]],
    ['api',1,[['src/结算.规则',6,6]]],
    ['empty',0,[['src/blank',1,0]]],
    ['web',1,[['src/run',1,1]]]
  ]);
  assert.equal(new Set(chunks.map(c=>c.id)).size,chunks.length);
  assert.ok(!JSON.stringify(result).includes('复核'));
  project.sources = Object.fromEntries(Object.entries(project.sources).reverse());
  project.sources.api.files = new Map([...project.sources.api.files].reverse());
  assert.deepEqual(survey(project,{budget:4}),result);
});

test('任意行预算下按顺序拼合分片，逐文件与 packet 的行号、文本和 blob 完全相同',()=>{
  const project = fixture() as unknown as Wiki.Project;
  const expected = packet(project).files!.map(({repo,path,lines})=>{
    const {blob,lines:rows} = packet(project,repo,path,{limit:Math.max(1,lines)});
    return {repo,path,blob,lines:rows};
  });
  for (const budget of [1,2,3,4,9,1800,Number.MAX_SAFE_INTEGER]) {
    const manifest = survey(project,{budget});
    const actual = new Map();
    for (const chunk of manifest.chunks) {
      assert.ok(chunk.lines<=budget);
      const {snapshot_id,spans,...header} = readChunk(project,chunk.id,{budget});
      assert.equal(snapshot_id,manifest.snapshot_id);
      assert.deepEqual({...header,spans:spans.map(({lines,...span}:Wiki.Payload)=>span)},chunk);
      assert.equal(spans.flatMap((span:Wiki.Payload)=>span.lines).length,chunk.lines);
      for (const {path,start,end,blob,lines} of spans) {
        const repo = chunk.repo, key = repo+'/'+path;
        if (!actual.has(key)) actual.set(key,{repo,path,blob,lines:[]});
        else assert.ok(lines.length>0);
        const file = actual.get(key);
        assert.equal(blob,file.blob);
        assert.equal(start,file.lines.length+1);
        file.lines.push(...lines);
        assert.equal(end,file.lines.length);
      }
    }
    assert.equal(actual.size,expected.length);
    for (const file of expected) assert.deepEqual(actual.get(file.repo+'/'+file.path),file);
  }
});

test('默认每片 1800 行，精确落在边界的行尾和空文件不会新增空片',()=>{
  const project = fixture() as unknown as Wiki.Project;
  project.sources = {app:source([['a','行\r\n'.repeat(3600),'a'],['b','','b']]) as Wiki.SourceFiles};
  const {chunks} = survey(project);
  assert.deepEqual(chunks.map(c=>c.lines),[1800,1800]);
  const {spans} = readChunk(project,chunks[1].id);
  assert.deepEqual(spans[0].lines.at(-1),{line:3600,text:'行'});
  assert.deepEqual(spans[1],{path:'b',start:1,end:0,blob:'b'.repeat(40),lines:[]});
});

test('拒绝非法预算、伪造 ID、错版快照、跨预算读取和缺失的 blob',()=>{
  const project = fixture() as unknown as Wiki.Project;
  const {id} = survey(project).chunks[0];
  for (const budget of [0,-1,1.1,NaN,Infinity,Number.MAX_SAFE_INTEGER+1,'2',null]) {
    assert.throws(()=>survey(project,{budget:budget as number}),/budget/);
    assert.throws(()=>readChunk(project,id,{budget:budget as number}),/budget/);
  }
  for (const bad of [null,0,{},[id],'','../src/run','__proto__','C-'+'0'.repeat(20)])
    assert.throws(()=>readChunk(project,bad as string),/分片/);
  assert.throws(()=>readChunk(project,id,{budget:1801}),/budget/);
  project.snapshot.snapshot_id = 'another';
  assert.throws(()=>readChunk(project,id),/快照/);
  project.snapshot.snapshot_id = 'fixture';
  project.sources.api.blobs.set('src/run','f'.repeat(40));
  assert.throws(()=>readChunk(project,id),/快照/);
  project.sources.api.blobs.delete('src/run');
  assert.throws(()=>survey(project),/blob/);
});
