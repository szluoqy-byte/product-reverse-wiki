import type {Knowledge,BuildInput,Analyzed,Coverage,Payload,Project,Bundle,Manifest,Evidence} from '../shared/knowledge.ts';
import {readFileSync,writeFileSync,existsSync,mkdirSync,mkdtempSync,renameSync,rmSync,readdirSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readProject,dimensions,digest,newBundle} from './source.ts';
import {applyCandidates} from './host.ts';
import {applySemantic} from './semantic.ts';
import {validateBundle} from './validate.ts';
import {renderWiki} from './views.ts';
import {bindStatements} from './statements.ts';
import {contract} from './boundary.ts';
import {retryLocal} from './local-io.ts';

const home=fileURLToPath(new URL('../',import.meta.url));
const json=(data:unknown)=>JSON.stringify(data,null,2)+'\n';
const read=<T>(path:string):T=>JSON.parse(retryLocal(()=>readFileSync(path,'utf8')));
const counts=(k:Knowledge)=>Object.fromEntries(dimensions.map(d=>[d,k[d].length])) as Manifest['counts'];
const buildName=(input:BuildInput)=>'B-'+digest(input).slice(0,24);

const agentOnly=(p:Project)=>p.snapshot.profile==='general' &&
  Object.values(p.sources).every(s=>s.meta.adapter==='source');
// Historical manifests contain their own generator revision. Only new builds
// read today's sources. Cover every parser, including lazily imported modules.
export function generator(root=home) {
  const paths=['package.json','pnpm-lock.yaml','tsconfig.json',
    ...['src','shared','schemas'].flatMap(folder=>readdirSync(join(root,folder))
      .filter(file=>folder==='schemas'?file.endsWith('.schema.json'):file.endsWith('.ts'))
      .sort().map(file=>folder+'/'+file))];
  return {version:read<{version:string}>(join(root,'package.json')).version,node:process.version,icu:process.versions.icu,
    revision:digest(paths.map(p=>[p,readFileSync(join(root,p),'utf8')]))};
}

export async function analyze(project:Project,buildId:string,candidates?:Payload):Promise<Analyzed> {
  const notes=candidates?.format==='product.v1'?candidates.statements:undefined;
  let coverage:Record<string,Coverage>,semantic,product;
  if(candidates?.format==='product.v1') {
    const {mergeSuite}=await import('./product.ts');
    product=mergeSuite(project,candidates);
    candidates=product.candidates;
  }
  const legacy=candidates?.format==='semantic.v1'||candidates?.format==='host.v1';
  const bundle=newBundle(project,buildId,{legacy});
  if(candidates?.format==='host.v1') {
    const {format,...raw}=candidates;
    candidates=raw;
  }
  if(agentOnly(project)) {
    coverage=Object.fromEntries(Object.entries(project.sources).map(([key,s])=>
      [key,{...s.coverage,entries:0,notes:['仅按固定源码取证，未运行框架提取器。']}]));
    if(product) {
      bundle.k.scope=project.snapshot.product+' · 全产品源码发现，按业务域与用户目标组织。';
      bundle.k.gaps.push(legacy?'已分配全部选中文件。未取证的功能、运行时配置及实际结果仍待核查。':
        '源码范围外的功能、实际生效的运行配置及线上结果未知。');
    } else {
      bundle.k.scope=project.snapshot.product+' · Agent 根据所选源码归纳的存量能力与操作，范围限于已取证的功能。';
      bundle.k.gaps.push('未做全产品入口盘点，未列出的功能和分支仍可能存在。');
    }
  } else {
    const {inventory}=await import('./inventory.ts');
    const legacy=project.snapshot.profile==='petclinic'?await import('./petclinic.ts'):null;
    const scan=await inventory(project,bundle,legacy);
    coverage=scan.coverage;
    if(legacy) legacy.enrichPetclinic(project,bundle,scan.result);
    else if(project.snapshot.profile==='general') {
      const {deriveGeneral}=await import('./general.ts');
      deriveGeneral(bundle,scan.result,coverage);
    } else bundle.k.gaps.push('仅盘点已解析的结构，未核实业务目标、适用条件、运行结果和用户旅程。');
  }
  if(candidates!==undefined) {
    let count;
    if(['semantic.v1','semantic.v2'].includes(candidates?.format)) ({count,semantic}=applySemantic(project,bundle,candidates));
    else count=applyCandidates(project,bundle,candidates);
    if(!count) throw Error('候选文件没有记录');
    if(legacy) bundle.k.gaps.push('包含 '+count+' 条宿主归纳记录。来源位置已核对，语义与覆盖范围需复核。');
  }
  if(!bundle.k.capabilities.length) throw Error('未提取到可用入口，请核对范围或通过 packet 和 --candidates 补充有依据的记录。');
  const statements=notes!==undefined?bindStatements(project,bundle,notes):undefined;
  const {knowledge,evidence}=bundle.finish(statements?.flatMap(x=>x.evidence_ids));
  if(semantic) evidence.semantic=semantic;
  for(const [key,report] of Object.entries(coverage)) {
    const used=evidence.evidence.filter(row=>row.repo===key);
    report.cited_files=new Set(used.map(row=>row.path)).size;
    report.citations=used.length;
  }
  validateBundle(knowledge,evidence,project);
  if(product) {
    const {assess}=await import('./coverage.ts');
    const report:Payload=assess(knowledge,evidence,product,project);
    const {inspection}=await import('./inspection.ts');
    report.inspection=inspection(knowledge,evidence,product.origin,report,project,product.plan);
    evidence.product={plan:product.plan,origin:product.origin,part_digests:product.part_digests,report,...(statements&&{statements})};
    if(legacy&&report.follow_up.length) knowledge.gaps.push('有 '+report.follow_up.length+' 项结构检查提示，见覆盖与查漏。');
    validateBundle(knowledge,evidence,project);
  }
  return {knowledge,evidence,coverage};
}

function dirFor(root:string,id:string) {
  if(typeof id!=='string' || !/^B-[0-9a-f]{24}$/.test(id)) throw Error('构建 ID 无效');
  return join(root,'builds',id);
}

export function loadBuild(root:string,id?:string|null,{project,checkPages=false}:{project?:Project;checkPages?:boolean}={}):Bundle {
  const buildId=id??read<{build_id:string}>(join(root,'current.json')).build_id;
  const dir=dirFor(root,buildId);
  const manifest=read<Manifest>(join(dir,'manifest.json'));
  const k=read<Knowledge>(join(dir,'knowledge.json')),e=read<Evidence>(join(dir,'evidence.json'));
  if (manifest.build_id!==buildId || k.build_id!==buildId || manifest.input.snapshot_id!==k.snapshot_id ||
      buildName(manifest.input)!==buildId) throw Error('构建目录和版本不一致');
  if (manifest.content!==digest([k,e,manifest.coverage,manifest.counts,manifest.pages]))
    throw Error('知识包校验失败，请检查是否有手工修改');
  validateBundle(k,e,project);
  if(checkPages) for(const [name,expected] of Object.entries(manifest.pages)) {
    if(!/^(?:[a-z]+\/)?[a-zA-Z0-9_.-]+\.md$/.test(name)
      || digest(readFileSync(join(dir,'wiki',name),'utf8'))!==expected)
      throw Error('页面内容不匹配 '+name);
  }
  return {knowledge:k,evidence:e,manifest};
}

function activate(root:string,manifest:Manifest) {
  const next={build_id:manifest.build_id,snapshot_id:manifest.input.snapshot_id};
  const current=join(root,'current.json');
  if(existsSync(current)){
    const old=read<{build_id:string}>(current);
    if(old.build_id===next.build_id) return;
    const previous=read<Manifest>(join(dirFor(root,old.build_id),'manifest.json'));
    if(previous.input.product!==manifest.input.product)
      throw Error('请为不同产品使用独立的输出目录');
  }
  const temp=mkdtempSync(join(root,'.activate-'));
  try {
    writeFileSync(join(temp,'current.json'),json(next));
    renameSync(join(temp,'current.json'),current);
  } finally { rmSync(temp,{recursive:true,force:true}); }
}

export function selectBuild(root:string,id:string) {
  const {manifest}=loadBuild(root,id,{checkPages:true});
  activate(root,manifest);
  return {build_id:id,snapshot_id:manifest.input.snapshot_id};
}

export async function build(config:string|Project,out:string,{candidates,suite,previewOnly=false}:{candidates?:Payload;suite?:string;previewOnly?:boolean}={}) {
  // Long-running service jobs already own an authorized, immutable snapshot.
  // CLI builds continue to load the supplied manifest at their entry point.
  const project=typeof config==='string'?readProject(config):config, root=resolve(out);
  if(suite!==undefined) {
    if(candidates!==undefined) throw Error('不能同时指定 --suite 和 --candidates');
    const {readSuite}=await import('./product.ts');
    candidates=readSuite(project,suite);
  }
  const whole=candidates?.format==='product.v1';
  const input:BuildInput={product:project.snapshot.product,snapshot_id:project.snapshot.snapshot_id,generator:generator(),
    mode:whole?'product':agentOnly(project)?'source':project.snapshot.profile};
  if(candidates!==undefined) input.candidates_digest=digest(candidates);
  const id=buildName(input);
  const path=dirFor(root,id);
  const reused=existsSync(path);
  if (!reused) {
    const {knowledge:k,evidence:e,coverage}=await analyze(project,id,candidates);
    const pages=renderWiki(k,e);
    const manifest:Manifest={build_id:id,input,counts:counts(k),coverage,
      detailed:k.capabilities.filter(c=>c.depth==='detailed').map(c=>c.id),
      pages:Object.fromEntries([...pages].map(([name,body])=>[name,digest(body)])),content:""};
    manifest.content=digest([k,e,coverage,manifest.counts,manifest.pages]);
    mkdirSync(dirname(path),{recursive:true});
    const staging=mkdtempSync(join(dirname(path),'.building-'));
    try {
      for (const [name,data] of Object.entries({'manifest.json':manifest,'knowledge.json':k,'evidence.json':e}))
        retryLocal(()=>writeFileSync(join(staging,name),json(data)));
      for (const [name,body] of pages) {
        const target=join(staging,'wiki',name);
        retryLocal(()=>mkdirSync(dirname(target),{recursive:true}));
        retryLocal(()=>writeFileSync(target,body));
      }
      retryLocal(()=>renameSync(staging,path));
    } finally { rmSync(staging,{recursive:true,force:true}); }
  }
  const {manifest,knowledge}=loadBuild(root,id,{project,checkPages:true});
  const preview=previewOnly || candidates!==undefined;
  if(!preview) activate(root,manifest);
  return {...contract(knowledge),build_id:id,snapshot_id:input.snapshot_id,reused,preview,counts:manifest.counts,
    detailed:manifest.detailed,wiki:join(path,'wiki/index.md')};
}
