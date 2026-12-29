import {openRun,start,setup} from './lib/runner.ts';
import {freezeGold} from './lib/reference.ts';
import {ProviderQueue} from './scripts/throttle.ts';

const args=process.argv.slice(2);
let queue:ProviderQueue|undefined;
if(args[0]==='throttle'){
  if(!['judge','scope','reference'].includes(args[2])||!args[3])
    throw Error('Usage: pnpm bench throttle 2 judge RUN [PHASE]');
  queue=new ProviderQueue(Number(args[1]),Number(process.env.KB_INTERVAL??20));
  args.splice(0,2);
}
const [cmd,run,a,b,c]=args;
const providerRun=()=>({...openRun(run),queue});
switch(cmd){
case undefined:case 'help':case '--help':
  console.log([
    'Product knowledge comparison · run from the project root',
    'Read locally',
    '  pnpm bench source-blind DIR [REPOSITORY]',
    '  pnpm bench mall-recall [--json] [--full] [--export=DIR]',
    '  pnpm bench mall-lineage [--json] [--full]',
    '  pnpm bench mall-ownership [--json] [--full]',
    '  pnpm bench mall-atomic [--json] [--full]',
    '  pnpm bench mall [candidate.json] [--json]',
    '  pnpm bench check CASE [METHODS] [PROTOCOL]',
    '  pnpm bench extend METHODS DESCRIPTOR NEW_METHODS',
    '  pnpm bench <status|verify|replay|report|review-pack|export> RUN',
    '  pnpm bench <links|diagnose|failures> RUN',
    'Prepare pinned Git inputs',
    '  pnpm bench setup CASE [METHODS]',
    '  pnpm bench init RUN CASE methods.json protocol-compact.json',
    'Calls the configured real model',
    '  pnpm bench reference RUN',
    '  pnpm bench extract RUN [ARM]',
    '  pnpm bench scope RUN',
    '  pnpm bench throttle SLOTS <judge|scope|reference> RUN [PHASE]',
    '  pnpm bench judge RUN [classify|coverage|accuracy|focus|evidence]',
    'See README.md for partial runs, first-stage calibration, controls and costs.'
  ].join('\n'));break;
case 'source-blind':await import('./scripts/replay-source.ts');break;
case 'mall-recall':await import('./scripts/replay-recall.ts');break;
case 'mall-lineage':
case 'mall-ownership':await import('./scripts/replay-ownership.ts');break;
case 'mall-atomic':await import('./scripts/replay-author.ts');break;
case 'mall':(await import('./scripts/anchor.ts')).showScores(args.slice(1));break;
case 'setup':setup(run,a);break;
case 'init':(await import('./lib/preflight.ts')).preflight(a,b,c);console.log(start(run,a,b,c));break;
case 'check':console.log(JSON.stringify((await import('./lib/preflight.ts')).preflight(run,a,b),null,2));break;
case 'extend':console.log((await import('./lib/preflight.ts')).extend(run,a,b));break;
case 'fork':(await import('./lib/calibration.ts')).fork(run,a);break;
case 'reference':await freezeGold(providerRun());break;
case 'extract':{
  const ctx=openRun(run);
  (await import('./lib/calibration.ts')).activate(ctx);
  (await import('./lib/plan-transport.ts')).enableInternalPlan(ctx);
  await (await import('./lib/extract.ts')).extract(ctx,a);break;
}
case 'limit':(await import('./lib/limit.ts')).limit(openRun(run),a);break;
case 'export':(await import('./scripts/export.ts')).exportResults(run);break;
case 'review-pack':await (await import('./lib/independent.ts')).reviewPack(openRun(run));break;
case 'report':await (await import('./lib/publish.ts')).publish(openRun(run));break;
case 'links':(await import('./lib/links.ts')).auditStructure(openRun(run));break;
case 'diagnose':await (await import('./lib/diagnostic.ts')).diagnose(openRun(run));break;
case 'scope':await (await import('./lib/scope.ts')).scope(providerRun());break;
case 'failures':(await import('./lib/failures.ts')).preserve(openRun(run));break;
case 'reviewer-repair':(await import('./lib/reviewer-repair.ts')).registerRecovery(openRun(run));break;
case 'status':(await import('./lib/status.ts')).status(run);break;
case 'verify':await (await import('./lib/verify.ts')).verify(openRun(run));break;
case 'judge':await (await import('./lib/assessment.ts')).judge(providerRun(),{through:a});break;
case 'replay':await (await import('./lib/assessment.ts')).judge(openRun(run),{offline:true});break;
default:throw Error('Unknown command '+cmd);
}
