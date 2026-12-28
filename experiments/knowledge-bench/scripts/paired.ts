import {check} from '../lib/core.ts';
import {openRun} from '../lib/runner.ts';
import {registerPair,extractPair,verifyDesign} from '../lib/paired.ts';
import {registerChanges,reviewChanges} from '../lib/changes.ts';
import {layoutReview} from '../lib/placement-amendment.ts';
import {hasPlacement,registerPlacement} from '../lib/placement.ts';
import {auditPair} from '../lib/paired-audit.ts';
import {judge} from '../lib/assessment.ts';
import {consolidate} from '../lib/pair-stats.ts';
import {publishPair} from '../lib/pair-publication.ts';
import {preserve} from '../lib/failures.ts';
import {spotSelection} from '../lib/pair-spot.ts';
import {withTransport} from '../lib/transport.ts';
import {ProviderQueue} from './throttle.ts';

const [action,run,source,calibration]=process.argv.slice(2);
check(run&&['register','addendum','extract','audit','judge','spot','changes','register-placement','placement','verify','report'].includes(action),
  'pnpm bench:paired register RUN SOURCE | extract RUN | judge RUN [STAGE] | changes RUN | register-placement RUN | placement RUN | verify RUN | report RUN');
if(action==='register'){
  check(source,'Source run required');
  registerPair(source,run,calibration);
  registerChanges(openRun(run));
}else{
  const ctx=openRun(run);
  ctx.queue=new ProviderQueue(Number(process.env.KB_WORKERS??2),Number(process.env.KB_INTERVAL??20));
  verifyDesign(ctx);
  if(action==='addendum')console.log('Registered',registerChanges(ctx));
  else if(action==='register-placement'){
    const {protocol:{selection}}=registerPlacement(ctx);
    console.log('Layout diagnostic locked',Object.fromEntries(Object.entries(selection).map(([k,v])=>[k,v.length])));
  }else if(action==='placement'){
    check(hasPlacement(ctx),'First freeze the post hoc placement rule');
    const panel=await judge(ctx,{offline:true});
    check(panel,'No sealed assessment');
    console.log('LAYOUT SEALED',(await layoutReview(ctx,panel)).costs);
  }
  else if(action==='extract')await extractPair(ctx);
  else if(action==='audit')console.log(JSON.stringify(auditPair(ctx,false)));
  else if(action==='spot'){
    await judge(ctx,{offline:true,through:'classify'});
    console.log('MASKED SAMPLE',spotSelection(ctx).sample);
  }
  else if(action==='judge'){
    registerChanges(ctx);
    await withTransport(ctx,false,()=>judge(ctx,{through:source}));
  }else if(action==='changes'){
    const panel=await judge(ctx,{offline:true});
    check(panel,'No sealed panel');
    console.log('SUPPLEMENT SEALED',(await withTransport(ctx,true,()=>reviewChanges(ctx,panel))).costs);
  }
  else {
    ctx.offline=true;
    await extractPair(ctx);
    const panel=await judge(ctx,{offline:true});
    check(panel,'No sealed assessment');
    const changes=await reviewChanges(ctx,panel);
    if(action==='report')preserve(ctx);
    const placement=hasPlacement(ctx)?await layoutReview(ctx,panel):null;
    const audit=auditPair(ctx,true,!!placement);
    const study=consolidate(ctx,panel,changes,audit,placement);
    publishPair(ctx,study,action==='verify');
    console.log('VERIFIED',study.paired.cost);
  }
}
