import {parseArgs} from 'node:util';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {packet} from './src/host.ts';
import {locate} from './src/locate.ts';
import {brief} from './src/brief.ts';
import {build,loadBuild,selectBuild} from './src/build.ts';
import {readProject} from './src/source.ts';
import {query} from './src/views.ts';
import {contract} from './src/boundary.ts';
import {diffBundles} from './src/diff.ts';

const help = `Product Reverse Wiki · 指定版本的产品知识
  pnpm cli notes <project.json> [事实批次.json]
  pnpm cli build <project.json> <输出目录> [--candidates <候选.json> | --suite <全产品任务目录> | --notes <事实批次.json>]
  pnpm cli survey <project.json> [片段ID] [--budget 1800]
  pnpm cli contracts <project.json> [输出目录 --build ID]
  pnpm cli dispatch <project.json> <全产品任务目录> [任务键]
  pnpm cli run-notes <project.json> <新任务目录> <输出目录> --agent <本机宿主模块.ts> [--batches 3] [--rounds 1]
  pnpm cli run <project.json> <新任务目录> <输出目录> --agent <可信宿主模块.ts> [--parallel 3] [--rounds 1] [--per-task]
  pnpm cli coverage <输出目录> [--build ID]
  pnpm cli inspect <输出目录> [问题ID] --project <project.json> [--build ID] [--task 键] [--focus conditions|boundary|depth|lifecycle|causes|objects|impacts|exceptions|inventory] [--topic gate|storage|setting|async|downstream|divergence] [--start 1] [--limit 数量]
  pnpm cli inspect <输出目录> --job <任务键> --project <project.json> [--build ID] [--round 1]
  pnpm cli inspect <输出目录> <影响问题ID> --readers --project <project.json> [--build ID] [--start 1] [--limit 30]
  pnpm cli inspect <输出目录> [线索ID] --propagation --project <project.json> [--build ID] [--task 键] [--focus combined|hook|delta|dependency|refresh|retained] [--start 1] [--limit 20]
  pnpm cli inspect <输出目录> --branches --project <project.json> [--build ID] [--task 键] [--start 1] [--limit 30]
  pnpm cli inspect <输出目录> --support --round 1 --project <project.json> [--build ID] [--task 键] [--focus 方向]
  pnpm cli inspect <输出目录> [记录ID或声明ID] --support --project <project.json> [--build ID] [--task 键] [--focus goals|objects|rules|interactions|conditions|data|readback|lifecycle|causes|observations] [--start 1] [--limit 30]
  pnpm cli inspect <输出目录> [交互ID] --handoffs --project <project.json> [--build ID] [--task 键] [--start 1] [--limit 30]
  pnpm cli inspect <输出目录> [功能或操作ID] --goals --project <project.json> [--build ID] [--task 键] [--start 1] [--limit 30]
  pnpm cli inspect <输出目录> --uncovered --project <project.json> [--build ID] [--task 键] [--focus objects|impacts|exceptions] [--start 1] [--limit 数量]
  pnpm cli revise <project.json> <原任务目录> <修订目录> <输出目录> [--round 1]
  pnpm cli audit <输出目录> <参照.json> [评审.json] --project <project.json> [--build ID]
  pnpm cli brief <project.json>
  pnpm cli packet <project.json> [<仓库键> <相对路径> [--start 1] [--limit 100]]
  pnpm cli locate <project.json> <源码字面词> [--repo 仓库键] [--start 1] [--limit 30]
  pnpm cli facts <输出目录> <关键词或 '*'> [--build ID] [--start 1] [--limit 10]
  pnpm cli search <输出目录> <词或 ID> [--start 1] [--limit 10] [--build ID]
  pnpm cli describe <输出目录> <ID> [--stage SDV|SIT|SVT] [--build ID]
  pnpm cli related|journey|trace|impact <输出目录> <目标> [--build ID] [--start 1] [--limit 10]
  pnpm cli explain <输出目录> <ID> [--focus conditions|data|lifecycle|causes] [--build ID] [--start 1] [--limit 10]
  pnpm cli reader <输出目录> [--build ID]
  pnpm cli diagnose <输出目录> [问题ID] [--build ID] [--task 键] [--focus 维度名或boundary] [--round 1] [--start 1] [--limit 20]
  pnpm cli boundary <输出目录> [--build ID]
  pnpm cli intent-pass <输出目录> [复核包ID] [--build ID] [--assessment <全量意图复核.json>]
  pnpm cli intent <输出目录> [记录ID] [--build ID] [--all] [--task 键] [--start 1] [--limit 12]
  pnpm cli intent <输出目录> --assessment <逐条复核.json> [--build ID] [--all]
  pnpm cli verify <输出目录> [--build ID] [--project project.json]
  pnpm cli diff <输出目录> <旧构建 ID> <新构建 ID>
  pnpm cli progress <输出目录> <首轮构建 ID> <复查构建 ID>
  pnpm cli select <输出目录> <构建 ID>
不指定 --build 时读取 current.json。带 --candidates、--suite 或 --notes 时只生成预览，select 可显式启用。`;

async function run() {
  const {values,positionals}=parseArgs({allowPositionals:true,options:{
    stage:{type:'string'},limit:{type:'string'},build:{type:'string'},all:{type:'boolean'},assessment:{type:'string'},
    budget:{type:'string'},suite:{type:'string'},notes:{type:'string'},agent:{type:'string'},batches:{type:'string'},parallel:{type:'string'},rounds:{type:'string'},
    task:{type:'string'},focus:{type:'string'},topic:{type:'string'},'per-task':{type:'boolean'},job:{type:'string'},round:{type:'string'},uncovered:{type:'boolean'},readers:{type:'boolean'},
    propagation:{type:'boolean'},branches:{type:'boolean'},support:{type:'boolean'},goals:{type:'boolean'},handoffs:{type:'boolean'},repo:{type:'string'},project:{type:'string'},help:{type:'boolean',short:'h'},start:{type:'string'},candidates:{type:'string'}
  }});
  const [command,root,term,target]=positionals;
  if(!command || values.help) return console.log(help);
  const allowed:Record<string,string[]>={
    'intent-pass':['build','assessment'],intent:['build','task','start','limit','all','assessment'],
    notes:[],build:['candidates','suite','notes'],survey:['budget'],contracts:['build'],dispatch:[],coverage:['build'],boundary:['build'],diagnose:['build','task','focus','round','start','limit'],audit:['build','project'],'run-notes':['agent','batches','rounds'],run:['agent','parallel','rounds','per-task'],
    inspect:['project','build','propagation','task','topic','focus','start','limit','job','round','uncovered','readers','branches','support','goals','handoffs'],revise:['round'],
    brief:[],packet:['start','limit'],locate:['repo','start','limit'],verify:['build','project'],select:[],diff:[],
    facts:['start','limit','build'],search:['start','limit','build'],describe:['stage','build'],related:['start','limit','build'],
    journey:['start','limit','build'],trace:['start','limit','build'],impact:['start','limit','build'],
    explain:['start','limit','build','focus'],reader:['build'],progress:[]
  };
  const arity=new Map(Object.entries({notes:[2,3],packet:[2,4],survey:[2,3],contracts:[2,3],dispatch:[3,4],coverage:[2],boundary:[2],intent:[2,3],'intent-pass':[2,3],diagnose:[2,3],
    inspect:[2,3],revise:[5],audit:[3,4],'run-notes':[4],run:[4],diff:[4],progress:[4],verify:[2],reader:[2],brief:[2]})).get(command)??[3];
  if(!Object.hasOwn(allowed,command) || !arity.includes(positionals.length)
     || Object.keys(values).some(k=>!allowed[command].includes(k))) throw Error(help);
  if(command==='notes'||command==='build'&&values.notes!==undefined){
    if(values.suite!==undefined||values.candidates!==undefined)throw Error('不能同时使用其他提交入口和 --notes');
    const project=readProject(root);
    const {compileNotes,noteIndex}=await import('./src/notes.ts');
    const path=command==='notes'?term:values.notes;
    const {noteGuide,noteIssues,directedReview}=await import('./src/note-author.ts');
    if(path===undefined)return {...noteIndex(project),guide:noteGuide};
    const input=JSON.parse(readFileSync(path,'utf8'));
    if(command==='notes'){
      const {examineNotes}=await import('./src/note-review.ts');
      const {compiled,leads}=await examineNotes(project,input);
      const {suite,...receipt}=compiled;
      return {...receipt,buildable:!!suite,leads,review:[noteIssues(receipt.issues),directedReview(leads)].join('\n')};
    }
    const {suite,issues,accepted,input_digest}=compileNotes(project,input);
    if(!suite)throw Error('没有可用的能力。请运行 notes 查看逐行错误。');
    const result=await build(root,term,{candidates:suite,previewOnly:true});
    return {...result,input_digest,accepted:accepted.length,indexed:accepted.filter(r=>r.ids.length).length,
      independent:accepted.filter(r=>!r.ids.length).length,quarantined:issues.length,issues};
  }
  if(command==='brief') return brief(readProject(root));
  if(command==='contracts'){
    if(!term&&values.build!=null)throw Error('指定 --build 时需提供输出目录');
    const {contractHints}=await import('./src/contracts.ts');
    const project=readProject(root);
    return contractHints(project,term?loadBuild(term,values.build,{project}):undefined);
  }
  if(command==='revise'){
    const {applyRound}=await import('./src/round.ts');
    return applyRound(root,term,target,positionals[4],Number(values.round??1));
  }
  if(command==='run-notes'){
    if(!values.agent)throw Error('请用 --agent 指定本机可信的短行宿主模块');
    const {runNotes}=await import('./scripts/notes-host.ts');
    const {default:agent}=await import(pathToFileURL(values.agent).href);
    return runNotes(root,term,target,agent,{batches:Number(values.batches??3),rounds:Number(values.rounds??1)});
  }
  if(command==='run'){
    if(!values.agent) throw Error('请用 --agent 指定本机可信的宿主模块');
    const {runProduct}=await import('./src/run.ts');
    const {default:agent}=await import(pathToFileURL(values.agent).href);
    return runProduct(root,term,target,agent,{parallel:Number(values.parallel??3),rounds:Number(values.rounds??1),perTask:values['per-task']});
  }
  if(command==='survey'){
    const {survey,readChunk}=await import('./src/survey.ts');
    const project=readProject(root),options={budget:Number(values.budget??1800)};
    return term===undefined?survey(project,options):readChunk(project,term,options);
  }
  if(command==='dispatch') {
    const {dispatch}=await import('./src/product.ts');
    return dispatch(readProject(root),term,target);
  }
  if(command==='diagnose'){
    const {diagnosis}=await import('./src/balance.ts');
    if(term&&(values.start||values.limit))throw Error('查看单个复查题时不支持分页');
    return diagnosis(loadBuild(root,values.build),{id:term,task:values.task,axis:values.focus,
      start:Number(values.start??1),round:Number(values.round??1),limit:Number(values.limit??20)});
  }
  if(command==='intent-pass'){
    const {intentBatches}=await import('./src/intent-batches.ts');
    const review=intentBatches(loadBuild(root,values.build,{checkPages:true}));
    if(values.assessment==null)return review.page(term);
    if(term!=null)throw Error('全量复核不可指定单个包');
    return review.assess(JSON.parse(readFileSync(values.assessment,'utf8')));
  }
  if(command==='intent'){
    const {intentReview}=await import('./src/intent.ts');
    if(term&&(values.start!=null||values.limit!=null))throw Error('查看单条记录时不能分页');
    const review=intentReview(loadBuild(root,values.build,{checkPages:true}),{all:values.all});
    if(values.assessment!=null){
      if(term!=null||values.task!=null||values.start!=null||values.limit!=null)
        throw Error('逐条复核的结论需要整个选集，不可指定记录、任务或分页');
      return review.assess(JSON.parse(readFileSync(values.assessment,'utf8')));
    }
    return review.page({id:term,task:values.task,start:Number(values.start??1),limit:Number(values.limit??12)});
  }
  if(command==='boundary'){
    const {boundaryReport}=await import('./src/boundary.ts');
    const {knowledge,evidence}=loadBuild(root,values.build,{checkPages:true});
    return boundaryReport(knowledge,evidence);
  }
  if(command==='coverage'){
    const report=loadBuild(root,values.build).evidence.product?.report;
    if(!report) throw Error('请选择带 --suite 的全产品构建');
    return report;
  }
  if(command==='inspect'){
    if(!values.project) throw Error('自主查漏需要 --project');
    const project=readProject(values.project);
    const data=loadBuild(root,values.build,{project});
    if(values.job!=null){
      if(term!=null||['task','topic','focus','start','limit','propagation','uncovered','readers','branches','support','goals','handoffs'].some(x=>x in values))throw Error('任务复查包不支持单题或分页参数');
      const {revisionRequest}=await import('./src/revise.ts');
      return revisionRequest(data,values.job,undefined,Number(values.round??1));
    }
    if(values.round!=null&&!values.support)throw Error('复查轮次只在 --job 或 --support 下有效');
    const {inspector}=await import('./src/leads.ts');
    const check=inspector(project,data);
    if(values.propagation){
      if(['goals','topic','handoffs','uncovered','readers','branches','support'].some(x=>x in values)
        ||term!=null&&(values.start!=null||values.limit!=null))throw Error('影响追踪只支持任务、方向与分页，指定单项时不可分页');
      return check.propagation({task:values.task,id:term,focus:values.focus,
        start:Number(values.start??1),limit:Number(values.limit??20)});
    }
    if(values.handoffs){
      if(['goals','topic','focus','uncovered','readers','branches','support'].some(x=>x in values))
        throw Error('核查交接只支持指定交互、任务及分页');
      return check.handoffs({subject:term,task:values.task,start:Number(values.start??1),limit:Number(values.limit??30)});
    }
    if(values.goals){
      if(['topic','focus','uncovered','readers','branches','support'].some(x=>x in values))
        throw Error('反查目标只支持指定功能、操作、任务及分页');
      return check.goals({subject:term,task:values.task,start:Number(values.start??1),limit:Number(values.limit??30)});
    }
    if(values.support){
      if(['readers','topic','branches','uncovered'].some(x=>x in values))
        throw Error('分项核对不能同时选择其他检索方式');
      if(values.round!=null){
        if(term!=null||values.start!=null||values.limit!=null)throw Error('轮换抽取分项时不可限定单条记录或分页');
        return check.proofPlan({task:values.task,focus:values.focus,round:Number(values.round)});
      }
      return check.support({[term?.startsWith('P-')?'id':'subject']:term,task:values.task,focus:values.focus,
        start:Number(values.start??1),limit:Number(values.limit??30)});
    }
    if(values.branches){
      if(term!=null||['readers','topic','focus','uncovered'].some(x=>x in values))
        throw Error('检查异常分支仅支持按任务及分页');
      return check.branches({task:values.task,start:Number(values.start??1),limit:Number(values.limit??30)});
    }
    if(values.readers){
      if(!term||['task','topic','focus','uncovered'].some(x=>x in values))throw Error('展开消费端需要影响题号，可选 start 和 limit');
      return check.readers(term,{start:Number(values.start??1),limit:Number(values.limit??30)});
    }
    if(values.uncovered){
      if(term!=null||values.topic!=null)throw Error('未引用片段不能同时指定单题或检索类别');
      return check.uncovered({task:values.task,focus:values.focus,start:Number(values.start??1),limit:Number(values.limit??30)});
    }
    if(term!==undefined){
      if(values.task||values.focus||values.start) throw Error('单题取证时只可指定 topic 和 limit 进行筛选');
      return check.investigate(term,{topic:values.topic,limit:Number(values.limit??8)});
    }
    if(values.topic) throw Error('选择检索类别时需要提供问题 ID');
    return check.list({task:values.task,focus:values.focus,start:Number(values.start??1),limit:Number(values.limit??30)});
  }
  if(command==='audit'){
    if(!values.project) throw Error('独立评估需要 --project 指定取证清单');
    const project=readProject(values.project);
    const data=loadBuild(root,values.build,{project,checkPages:true});
    const {audit,propose}=await import('./src/audit.ts');
    const reference=JSON.parse(readFileSync(term,"utf8"));
    if(!target) return propose(project,data,reference);
    return audit(project,data,reference,JSON.parse(readFileSync(target,'utf8')));
  }
  if(command==='packet') return packet(readProject(root),term,target,{
    start:Number(values.start??1),limit:Number(values.limit??100)
  });
  if(command==='locate') return locate(readProject(root),term,{
    repo:values.repo,start:Number(values.start??1),limit:Number(values.limit??30)
  });
  if(command==='build') return build(root,term,{suite:values.suite,candidates:values.candidates===undefined
    ?undefined:JSON.parse(readFileSync(values.candidates,'utf8'))});
  if(command==='select') return selectBuild(root,term);
  if(command==='diff') return diffBundles(loadBuild(root,term),loadBuild(root,target));
  if(command==='progress'){
    const {progress}=await import('./src/progress.ts');
    return progress(loadBuild(root,term),loadBuild(root,target));
  }
  if(command==='verify'){
    const project=values.project?readProject(values.project):undefined;
    const {manifest:m,knowledge}=loadBuild(root,values.build,{project,checkPages:true});
    return {...contract(knowledge),build_id:m.build_id,valid:true,source_checked:!!project,counts:m.counts};
  }
  if(command==='reader'){
    const {exportReader}=await import('./scripts/reader.ts');
    return exportReader(root,loadBuild(root,values.build,{checkPages:true}));
  }
  const {knowledge,evidence}=loadBuild(root,values.build);
  return query(knowledge,evidence,command,term,{
    stage:values.stage,limit:values.limit===undefined?undefined:Number(values.limit),
    start:Number(values.start??1),focus:values.focus
  });
}

try {
  const data=await run();
  if(data) console.log(JSON.stringify(data,null,2));
} catch(error) {
  console.error(error instanceof Error?error.message:String(error));
  process.exitCode=1;
}
