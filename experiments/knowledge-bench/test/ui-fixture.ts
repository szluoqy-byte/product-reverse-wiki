import type * as B from '../lib/types.ts';
// Only for a local layout smoke test. Never writes to a registered run.
import {join} from 'node:path';
import {save,json,home,root} from '../lib/core.ts';
import {report} from '../lib/report.ts';
import {compareRows} from '../lib/results.ts';
const methodology=json<B.Protocol>(join(root,'protocol-compact.json'));
const reference:B.Reference[]=methodology.dimensions.flatMap((d,i)=>['B','D'].map((t):B.Reference=>['Q'+(i+1)+t+'01','布局样例 · '+d[0]+' · '+t,['F1:1-2']]));
const empty={calls:0,input:0,output:0,cached:0,reasoning:0,gross:0};
const tally={n:1,H:0,C:0,rate:0,agreement:{agreement:0,both:0,either:0},traced:0,support:{S:0}};
const arms=json<B.Method[]>(join(root,'methods.json')).map((r,i)=>({
  key:r.key,name:r.name,totals:empty,status:i===3?'invalid_native_build':'citation_warnings',counts:{},
  breadth:tally,depth:tally,overall:tally,accuracy:{...tally,macro:0},focus:tally,
  byDim:methodology.dimensions.map(()=>({breadth:tally,depth:tally,overall:tally,accuracy:tally}))
}));
const vote={status:'M',cited:[],note:'演示用空白条目'};
const detail=arms.map(r=>({
  key:r.key,rows:['布局样例'],cards:[{n:1,body:'样例'}],proof:[],
  hits:reference.map(([id])=>({id,...vote,agreed:true,votes:[vote,vote]})),
  accuracy:[{id:'q',n:1,dim:1,status:'U',note:'没有业务事实',cited:[],votes:[vote,vote],agreed:true}],
  focus:[{n:1,quote:'样例',status:'U',note:'占位',cited:[]}]
}));
const pair=compareRows(detail[0].hits,detail[1].hits);
const compare=arms.flatMap(a=>arms.map(b=>({left:a.key,right:b.key,breadth:pair,depth:pair,overall:pair})));
const summary={arms,methodology,model:'演示数据',effort:'无实测',input:{files:0,lines:0},product:'布局测试',run:'fixture',questions:reference.length,
  compare,costs:{total:empty,review:empty,reference:empty},sources:[]};
save(join(home,'.local/compare1/browser/index.html'),report({summary,reference,detail,files:[]}),{replace:true});

