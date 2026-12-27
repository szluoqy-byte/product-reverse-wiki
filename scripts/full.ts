import type * as Wiki from '../shared/knowledge.ts';
// Replay a recorded host session through the generic scheduler. The first
// pass never sees the reference. All later edits are kept in a separate file.
import {fileURLToPath} from 'node:url';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {sample} from './samples.ts';
import {runProduct} from '../src/run.ts';
import {readProject,dimensions,digest} from '../src/source.ts';
import {loadBuild} from '../src/build.ts';
import {audit} from '../src/audit.ts';

const home=fileURLToPath(new URL('../',import.meta.url));
const source=join(home,'examples/petclinic'),config=join(source,'full.json');
const out=join(home,'out/petclinic-full');
const read=(name:string)=>JSON.parse(readFileSync(join(source,name+'.json'),'utf8'));
const write=(name:string,data:unknown)=>writeFileSync(join(out,name+'.json'),JSON.stringify(data,null,2)+'\n');
const first=await sample('petclinic/full','petclinic-full',{suite:'full'});
const session=mkdtempSync(join(out,'replay-'));
async function recorded(job:Wiki.Payload,tools:Wiki.Payload) {
  switch(job.phase){
    case 'discover': return read('full/plan');
    case 'extract': return read('full/'+job.task.id);
    case 'connect': return read('full/connections');
    case 'review': {
      const changes=read('evaluation/revisions');
      const result:Wiki.Payload={};
      for(const [id,edits] of Object.entries<Wiki.Payload>(changes)) {
        const part=tools.part(id);
        if(digest(part)!==edits.base_digest) throw Error('复查材料与原始任务不一致 '+id);
        for(const [key,s] of Object.entries(edits.sources)){
          if(Object.hasOwn(part.sources,key)) throw Error('补查来源与已有名称冲突 '+key);
          part.sources[key]=s;
        }
        const rows=new Map(part.records.map((row:Wiki.Payload)=>[row.id,row]));
        for(const row of edits.records) rows.set(row.id,row);
        result[id]={...part,records:[...rows.values()]};
      }
      return result;
    }
  }
}
const result=await runProduct(config,join(session,'tasks'),out,recorded);
if(result.previews[0]!==first.build_id) throw Error('任务重放与初次提交不符');
const project=readProject(config),reference=read('evaluation/reference');
const evaluate=(id:string,review?:string)=>audit(project,loadBuild(out,id,{project,checkPages:true}),reference,read('evaluation/'+review));
const before=evaluate(first.build_id,'first-review'),after=evaluate(result.build_id,'review');
write('first-audit',before);
write('audit',after);
const names=['功能','适用条件','对象','规则','行为','关系','交互','旅程'];
const status:Record<string,string>={hit:'命中',partial:'部分',missing:'遗漏',unreviewed:'未评审'};
const md=(s:string)=>s.replace(/[|<>\n]/g,' ');
const lines=['# Petclinic 八维核查','','[补查后的 Wiki](builds/'+result.build_id+'/wiki/index.md) · [首次 Wiki](builds/'+first.build_id+'/wiki/index.md)',
  '','范围为 '+project.snapshot.snapshot_id+'。每项只给同一维度的明确命中计分。首次评审基于独立清单，补查已知晓缺口，不能拿补查成绩衡量未知项目的召回率。',
  '','功能按外部可达结果归组，交互枚举随版本交付的契约操作，其他六维为抽查。未运行系统。','',
  '| 维度 | 检查点 | 首次命中 | 部分 | 遗漏 | 补查后命中 | 部分 | 遗漏 |','|---|---:|---:|---:|---:|---:|---:|---:|'];
for(const [i,d] of dimensions.entries()){
  const a=before.counts[d],b=after.counts[d];
  if(a.unreviewed||b.unreviewed) throw Error('仍有未评审条目');
  lines.push('| '+[names[i],a.total,a.hit,a.partial,a.missing,b.hit,b.partial,b.missing].join(' | ')+' |');
}
for(const [i,d] of dimensions.entries()) {
  lines.push('','## '+names[i],'','| 参照及来源 | 首次 | 补查后 | 关联记录 | 核查说明 |','|---|---|---|---|---|');
  for(const [n,x] of after.items.entries()) if(x.dimension===d) {
    const old=before.items[n],s=x.source,repo=project.snapshot.repos[s.repo];
    const url='https://github.com/'+repo.repository+'/blob/'+repo.commit+'/'+s.path+'#L'+s.start+'-L'+s.end;
    lines.push('| ['+md(x.label)+']('+url+') | '+status[old.status]+' | '+status[x.status]+' | '+
      x.ids.join('<br>')+' | '+[...new Set([old.note,x.note].filter(Boolean))].map(md).join('<br>')+' |');
  }
}
writeFileSync(join(out,'audit.md'),lines.join('\n')+'\n');
console.log(JSON.stringify({first:first.build_id,build_id:result.build_id,preview:result.preview,wiki:result.wiki,
  suite:result.directory,report:join(out,'audit.md'),counts:result.counts,initial:before.counts,revised:after.counts},null,2));
