import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {Script} from 'node:vm';
import {readFileSync,mkdtempSync,readdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {exportReader,renderReader} from '../scripts/reader.ts';

const load=(name:string)=>JSON.parse(readFileSync(new URL('../examples/petclinic/'+name+'.json',import.meta.url)).toString());
const fixture=()=>({knowledge:load('knowledge'),evidence:load('evidence')});
const payload=(html:string)=>JSON.parse(html.match(/id="data">([^<]+)<\/script>/)![1]);

test('旧版多仓知识也可以离线阅读，源文、工作目录与评分均不打包',()=>{
  const {knowledge,evidence}=fixture();
  evidence.evidence[0].anchor='not-for-display';
  evidence.evidence[0].url='javascript:throw 42';
  evidence.snapshot.repos.web.path='/private/test';
  evidence.product={input:'host-submission'};
  const html=renderReader({knowledge,evidence,review:'post-hoc-result'} as Parameters<typeof renderReader>[0]);
  const data=payload(html);
  assert.deepEqual(data.knowledge,knowledge);
  assert.deepEqual(data.flows,[]);
  assert.equal(data.product,knowledge.snapshot_id);
  assert.equal(data.repos.length,2);
  assert.deepEqual(Object.keys(data.sources[0]),['id','repo','path','lines']);
  assert.match(data.sources[1].url,/^https:\/\/github\.com\//);
  assert.doesNotMatch(html,/not-for-display|host-submission|post-hoc-result|\/private\/test|javascript:throw/);
  assert.doesNotMatch(html,/\.innerHTML|document\.write\(|fetch\(|<script[^>]+src=/);
  assert.equal(renderReader({knowledge,evidence}),html);
});

test('保留任意知识文本，限制页面只运行内嵌的阅读脚本',()=>{
  const {knowledge,evidence}=fixture();
  const dangerous='标题 $& ＜ \u2028\u2029</script><script>void 99<\/script> & {{data}}';
  knowledge.capabilities[0].name=dangerous;
  evidence.snapshot.product=dangerous;
  const html=renderReader({knowledge,evidence});
  assert.equal(payload(html).knowledge.capabilities[0].name,dangerous);
  assert.equal(payload(html).product,dangerous);
  assert.doesNotMatch(html,/<script>void 99/);
  assert.equal((html.match(/<\/script>/g)??[]).length,2);
  const js=html.match(/<script>([^]*?)<\/script>/)![1];
  assert.doesNotThrow(()=>new Script(js));
  const hash=createHash('sha256').update(js).digest('base64');
  assert.ok(html.includes("script-src 'sha256-"+hash+"'"));
  assert.match(html,/default-src 'none'/);
  assert.throws(()=>renderReader({knowledge:{...knowledge,snapshot_id:'other'},evidence}),/同一版/);
  assert.throws(()=>renderReader({knowledge,evidence:{...evidence,build_id:'other'}}),/同一版/);
});

test('导出文件按构建命名，不改活动版本，不允许以外部输入指定路径',t=>{
  const dir=mkdtempSync(join(tmpdir(),'wiki-reader-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const data=fixture();
  data.knowledge.build_id=data.evidence.build_id='../unsafe';
  assert.throws(()=>exportReader(dir,data),/构建编号无效/);
  const id='B-'+'4'.repeat(24);
  data.knowledge.build_id=data.evidence.build_id=id;
  const file='reader-'+id+'.html';
  for(let n=0;n<2;n++){
    const v=exportReader(dir,data);
    assert.equal(v.reader,join(dir,file));
    assert.equal(readFileSync(v.reader,'utf8'),renderReader(data));
    assert.deepEqual(readdirSync(dir),[file]);
  }
});
