import assert from 'node:assert/strict';
import {existsSync,readFileSync,readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import type {State,Version} from '../shared/domain.ts';
import {loadBuild} from '../src/build.ts';
import {query} from '../src/views.ts';
import {renderReader} from './reader.ts';

// Never instantiate Workspace here. Acquiring the service lock, recovering an
// interrupted publication or exporting a reader would write to the old store.
const root=fileURLToPath(new URL('../',import.meta.url));
const home=process.env.WIKI_HOME?resolve(process.env.WIKI_HOME):join(root,'.local/workspace');
const errors:string[]=[];
function empty() {
  return {builds:0,formats:{} as Record<string,number>,pages:0,citations:0,featuresChecked:0,journeysChecked:0};
}
const workspace=empty(),archives=empty();

function check(totals:ReturnType<typeof empty>,dir:string,id:string,version?:Version) {
  try {
    const data=loadBuild(dir,id,{checkPages:true});
    const {knowledge:k,evidence:e,manifest:m}=data;
    if(version) {
      assert.equal(k.snapshot_id,version.snapshot,'快照与工作区记录不符');
      assert.deepEqual(m.counts,version.counts,'条目数量与工作区记录不符');
    }
    const html=renderReader(data);
    assert.ok(html.includes(id),'离线阅读器缺少构建编号');
    const [feature]=k.capabilities,[journey]=k.journeys;
    if(feature)assert.equal(query(k,e,'describe',feature.id).results[0]?.record?.id,feature.id,'功能回读失败');
    if(journey)assert.deepEqual(query(k,e,'journey',journey.id).results[0]?.steps?.map((s:{step_id:string})=>s.step_id),
      journey.steps.map(s=>s.step_id),'旅程回读失败');
    totals.builds++;
    totals.formats[k.format]=(totals.formats[k.format]??0)+1;
    totals.pages+=Object.keys(m.pages).length;
    totals.citations+=e.evidence.length;
    if(feature)totals.featuresChecked++;
    if(journey)totals.journeysChecked++;
  } catch(error) {
    errors.push(join(dir,id)+' · '+(error instanceof Error?error.message:String(error)));
  }
}

const stateFile=join(home,'workspace.json');
if(existsSync(stateFile)){
  const state:State=JSON.parse(readFileSync(stateFile,'utf8'));
  assert.equal(state.format,1,'工作区格式无法识别');
  for(const lib of state.libraries) {
    assert.match(lib.id,/^[a-z0-9-]+$/);
    const dir=join(home,'libraries',lib.id);
    if(lib.current && !lib.versions.some(v=>v.id===lib.current))errors.push(lib.id+' · 发布版本未登记');
    for(const v of lib.versions)check(workspace,dir,v.id,v);
  }
}

const out=join(root,'out');
if(existsSync(out))for(const entry of readdirSync(out,{withFileTypes:true})){
  if(!entry.isDirectory())continue;
  const dir=join(out,entry.name),builds=join(dir,'builds');
  if(!existsSync(builds))continue;
  for(const build of readdirSync(builds,{withFileTypes:true})){
    if(build.isDirectory()&&build.name.startsWith('B-'))check(archives,dir,build.name);
  }
}
if(!errors.length&&!workspace.builds&&!archives.builds)errors.push('没有可验证的历史构建');
console.log(JSON.stringify({workspace,archives,errors},null,2));
if(errors.length)process.exitCode=1;
