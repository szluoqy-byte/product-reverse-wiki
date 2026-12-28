import type * as B from './types.ts';
// Portable, read-only audit view. All active content is repository-authored.
// Model text is inert data. No external requests are needed to open or filter.
import {addPairView,pairStyle} from './pair-view.ts';
import {statuses} from './publish.ts';
const escape=(s:unknown)=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const style=`
:root{color-scheme:light;--ink:#122e39;--dim:#506971;--rule:#d7e1e1;--accent:#006a61;--bg:#f3f6f5;--navy:#0c343b}
*{box-sizing:border-box}body{margin:0;background:var(--bg);font:15px/1.65 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft Yahei",sans-serif;color:var(--ink);font-variant-numeric:tabular-nums}header{color:#e9f6f3;background:var(--navy);border-bottom:4px solid #5bc8a9}header>div,main{width:min(1216px,93%);margin:auto}header>div{padding:25px 0 29px}.row,.nav,.section-head{display:flex;gap:14px;flex-wrap:wrap;align-items:center;justify-content:space-between}
small,.sub,.muted{font-size:13px;color:var(--dim)}b,strong{font-weight:650}a{color:var(--accent);text-underline-offset:3px;overflow-wrap:anywhere}.nav{font-size:13px;gap:24px}.nav a{color:#e2f1ee;text-decoration:none}.nav a:hover{text-decoration:underline}.kicker{font-size:11px;letter-spacing:1.8px;color:#8ddfc9;font-weight:700}h1,h2,h3,p{margin:0}h1{font-size:clamp(26px,3vw,39px);font-weight:630;letter-spacing:-.8px;line-height:1.32;margin:18px 0 10px}h2{font-size:21px;letter-spacing:-.3px}h3{font-size:16px}header p,header small{color:#c3d8d9}nav{display:flex;gap:18px}.topnote{font-size:13px;max-width:630px;line-height:1.75;color:#d9eeea}
main{padding:0 0 45px}section{scroll-margin-top:10px;padding-top:29px}.section-head{margin-bottom:13px}.section-head p{margin-top:3px}.paper{border:1px solid var(--rule);border-radius:12px;background:#fff;overflow:hidden}.pad{padding:20px}.scroll{overflow-x:auto}table{border-collapse:collapse;width:100%;text-align:left;white-space:nowrap}td,th{padding:13px 16px;border-bottom:1px solid #e6ecec;line-height:1.5}th{background:#f7faf9;font-size:13px;color:var(--dim);font-weight:550}td:first-child{font-weight:600}tbody tr:last-child td{border-bottom:0}tbody tr:hover{background:#f7faf9}.score td{font-size:15px}.score td b{font-size:18px;font-weight:640}.score td small{display:block;line-height:1.5}.score td:last-child{font-size:13px}.caption{padding:13px 16px;font-size:13px;color:var(--dim);border-top:1px solid var(--rule)}.bad{color:#904516}.ok{color:var(--accent)}
button,select,input{font:inherit;color:inherit;border:1px solid #c7d5d4;border-radius:7px;background:white;padding:7px 11px;line-height:1.5;min-height:36px;font-size:14px}button,select{cursor:pointer}button:disabled{opacity:.4;cursor:default}button:hover:not(:disabled),select:hover{border-color:var(--accent)}button:focus-visible,input:focus-visible,select:focus-visible,a:focus-visible,summary:focus-visible{outline:3px solid #e5a727;outline-offset:3px}.segments{display:flex;gap:3px;padding:3px;background:#e1eae8;border-radius:9px;max-width:100%;overflow-x:auto}.segments button{white-space:nowrap;background:transparent;border:0;padding:6px 15px;min-height:31px;border-radius:6px;font-weight:550}.segments button[aria-pressed=true]{background:var(--navy);color:white}.heat{table-layout:fixed;min-width:715px}.heat th:not(:first-child){text-align:center}.heat td{padding:3px 5px;border:0}.heat tr:first-child td{padding-top:8px}.heat tr:last-child td{padding-bottom:8px}.heat td:first-child{padding-left:17px;font-size:14px}.heat td:last-child{padding-right:9px}.cell{display:flex;width:100%;align-items:center;justify-content:center;gap:12px;padding:7px 8px;border:1px solid transparent;border-radius:5px;transition:filter .1s}.cell:hover{filter:brightness(.94)}.cell b{font-size:16px}.cell span{font-size:12px;opacity:.88}.footline{display:flex;gap:15px;justify-content:space-between;align-items:center;flex-wrap:wrap;border-top:1px solid var(--rule);padding:12px 16px;font-size:13px;color:var(--dim)}.ramp{display:inline-block;width:100px;height:10px;border-radius:2px;margin:0 7px;background:linear-gradient(to right,#eff4f2,#90d2be,#006857)}
.compare{padding:16px 20px;margin-top:15px}.quick{display:flex;align-items:center;gap:9px;flex-wrap:wrap}.pairbox{display:grid;grid-template-columns:repeat(4,1fr);gap:15px;margin:15px 0 5px}.pairbox div{border-left:3px solid #a8cfc4;padding-left:14px}.pairbox strong{font-size:24px;margin-left:12px}.filters{display:flex;align-items:center;flex-wrap:wrap;gap:10px;padding:16px;background:#f8faf9;border-bottom:1px solid var(--rule)}.filters input{flex:1;min-width:158px}.filters button{background:transparent;border:0;color:var(--accent)}.browse{display:grid;grid-template-columns:36% minmax(0,1fr);min-height:360px}.queue{border-right:1px solid var(--rule)}.listHead{display:flex;gap:6px;align-items:center;justify-content:space-between;padding:13px 15px;border-bottom:1px solid var(--rule)}.listHead button{padding:2px 11px;min-height:29px;font-size:15px}.queueItem{border:0;border-radius:0;border-bottom:1px solid #e5ebea;padding:11px 15px;text-align:left;display:block;width:100%;background:white}.queueItem[aria-pressed=true]{box-shadow:inset 4px 0 var(--accent);background:#e2f2ed}.queueItem:hover{background:#f0f7f5}.queueItem p{margin-top:4px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;word-break:break-word}.queueItem small{font-size:12px}
.badge{display:inline-block;border-radius:4px;padding:1px 7px;line-height:1.7;font-size:12px;font-weight:580;background:#ecf0f2;color:#476570;white-space:nowrap}.H,.S,.C{color:#00594b;background:#d8f2e7}.P{color:#894b0a;background:#fff0d7}.X{color:#932c36;background:#fae8e9}.detail{padding:20px 22px;min-width:0;overflow-wrap:anywhere}.detail h3{font-size:17px;line-height:1.7;margin:8px 0 10px}.detail .claim{padding:12px 14px;background:#f3f6f5;border-left:3px solid #92afa6;border-radius:3px;white-space:pre-wrap;font-size:14px;margin:6px 0 11px}.detail h4{margin:16px 0 5px}.detail p{margin:6px 0}.detail .proof{font-size:13px;color:var(--dim)}details{border-top:1px solid var(--rule);padding-top:10px;margin:13px 0}summary{cursor:pointer;color:var(--accent);font-size:14px}.links a{display:inline-block;margin-right:10px;font-size:13px}.links{line-height:1.7}pre{font:13px/1.6 ui-monospace,monospace;white-space:pre-wrap;background:#f6f8f8;border:1px solid var(--rule);border-radius:6px;padding:10px;overflow-wrap:anywhere}.note{padding:20px 23px;margin-top:14px}.note p{margin-top:8px;font-size:14px;line-height:1.9}footer{color:var(--dim);font-size:12px;padding-top:25px;overflow-wrap:anywhere}
@media(max-width:820px){.browse{grid-template-columns:1fr}.queue{border-right:0;border-bottom:1px solid var(--rule)}.queueItems{max-height:270px;overflow:auto}.pairbox{grid-template-columns:repeat(2,1fr)}.pairbox strong{font-size:21px}.segments button{padding:7px 12px}.nav{gap:10px}header>div{padding-top:16px}th,td{padding:11px 12px}.filters{padding:11px;gap:8px}.filters select{max-width:100%;flex:auto}.detail{padding:16px}.score tr>:first-child,.heat tr>:first-child{position:sticky;left:0;background:white;z-index:1;box-shadow:1px 0 #d7e1e1}.heat th:first-child,.heat td:first-child{padding:8px;width:138px;font-size:13px}.score td:first-child{font-size:13px}.compare{padding:15px}nav{gap:12px}section{padding-top:23px}.caption,.footline{padding:12px}.pairbox span{display:block}.pairbox strong{margin:0}}
#scope{text-wrap:balance}.heat .short{display:none}.score th+th,.score td+td{font-variant-numeric:tabular-nums}
@media(max-width:650px){.score,.score tbody{display:block}.score thead{position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden}.score tbody tr{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));padding:10px 13px;border-bottom:1px solid var(--rule);gap:5px}.score tbody tr:last-child{border:0}.score td{padding:0;box-shadow:none!important;position:static!important;border:0;white-space:normal;font-size:12px}.score td b{font-size:16px}.score td:first-child{grid-column:1/4;font-size:14px;background:none}.score td:nth-child(6){grid-area:1/4;align-self:center;text-align:right}.score td:nth-child(2)::before{content:"广度"}.score td:nth-child(3)::before{content:"深度"}.score td:nth-child(4)::before{content:"整条准确性"}.score td:nth-child(5)::before{content:"直接追溯"}.score td::before{display:block;color:var(--dim);font-size:11px}.score td small{font-size:12px}.score td:last-child{grid-column:1/-1;font-size:12px}.score td:nth-child(6)::after{content:" Token";font-size:10px}.score td:nth-child(6){white-space:nowrap;justify-self:end}
.heat.compact{min-width:0}.heat.compact .full{display:none}.heat.compact .short{display:inline}.heat.compact td,.heat.compact th{padding:2px;white-space:normal;font-size:11px}.heat.compact th{height:42px;overflow-wrap:anywhere}.heat.compact tr>:first-child{width:29%;padding:7px 5px;text-wrap:balance;font-size:12px;box-shadow:none}.heat.compact .cell{flex-direction:column;gap:0;line-height:1.4;padding:6px 0}.heat.compact .cell b{font-size:14px}.heat.compact .cell span{font-size:11px}.pairbox{gap:8px}.segments button{padding:6px 10px}.pairbox div{padding-left:9px}.pairbox span{font-size:13px}.section-head{gap:7px}header p{font-size:14px}header .row{gap:8px}}
@media print{body{background:white}header,header p,.topnote,.kicker{background:white;color:var(--ink)}.nav,button:not(.cell),.filters,.queue,#audit{display:none}.paper{overflow:visible}td,th{font-size:11px!important;padding:6px}.score td b{font-size:12px}.scroll{overflow:visible}section{break-inside:avoid}main,header>div{width:100%}.heat{min-width:0}.cell{color:var(--ink)!important}}
`;
export function report(data:{summary:{product:string;run:string};notes?:string[];reference:unknown[];detail?:unknown[];files?:unknown[]}){
  const s=data.summary;
  const paired='paired' in s;
  const doc={...data,statuses};
  const script=JSON.stringify(doc).replaceAll('<','\\u003c').replaceAll('\u2028','\\u2028').replaceAll('\u2029','\\u2029');
  return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'+
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data:; connect-src \'none\'; base-uri \'none\'; form-action \'none\'">'+
    '<title>'+escape(s.product)+' · 产品知识提取实测</title><style>'+style+(paired?pairStyle:'')+'</style></head><body>'+
    '<header><div><div class="nav"><span class="kicker">KNOWLEDGE BENCH　/　'+escape(s.run.toUpperCase())+'</span><nav><a href="#matrix">八维对比</a><a href="#audit">逐条复核</a><a href="#cost">成本与协议</a></nav></div>'+
    '<h1>'+escape(s.product)+' 产品知识提取实测</h1><div class="row"><p id="scope"></p><span class="topnote" id="model"></span></div></div></header>'+
    '<main><section><div class="section-head"><h2>同一份源码，能还原多少产品事实</h2><small>单产品 · 单次计分 · 同宿主工作流</small></div><div id="summary" class="paper"></div></section>'+
    (data.notes?.length?'<div class="paper note"><h3>怎样解读这个结果</h3>'+data.notes.map(v=>'<p>'+escape(v)+'</p>').join('')+'</div>':'')+
    '<section id="matrix"><div class="section-head"><div><h2>八维对比</h2><p class="sub" id="description"></p></div><div class="segments" id="metrics" role="group" aria-label="指标"></div></div>'+
    '<div class="paper"><div class="scroll" id="heat"></div><div class="footline"><span>选择任意单元格，回看该组原文和评审依据。</span><span>0%<i class="ramp"></i>100%</span></div></div>'+
    '<div class="paper compare"><div class="row"><h3>同题配对 · 全部维度</h3><div class="quick"><select aria-label="配对口径" id="pairedMeasure"><option value="content">完整命中</option><option value="direct">完整命中且引文充分</option></select><select aria-label="左侧方法" id="left"></select>与<select aria-label="右侧方法" id="right"></select></div></div><div id="pairs"></div></div></section>'+
    '<section id="audit"><div class="section-head"><div><h2>逐条复核</h2><p class="sub">切换工作流可对照同一参照事实。评审只读匿名正文。</p></div><div class="segments" id="type" aria-label="复核类型" role="group"></div></div>'+
    '<div class="paper"><div class="filters"><select id="arm" aria-label="审阅方法"></select><select id="dim" aria-label="知识维度"></select><select id="axis" aria-label="参照类型"></select><select id="boundary" aria-label="产品事实范围"></select><select id="grade" aria-label="判定筛选"></select><input id="query" type="search" aria-label="搜索原文" placeholder="搜索题号、事实或原文"><button id="clear">清空筛选</button></div>'+
    '<div class="browse"><div class="queue"><div class="listHead" id="nav"></div><div class="queueItems" id="list"></div></div><div id="detail" class="detail"></div></div></div></section>'+
    '<section id="cost"><div class="section-head"><h2>成本与协议</h2><small>毛量含缓存输入和推理输出</small></div><div id="costTable" class="paper"></div><div class="paper note" id="limits"></div></section>'+
    '<footer id="foot"></footer></main><script type="application/json" id="payload">'+script+'</script><script>('+interact.toString()+')();'+(paired?'('+addPairView.toString()+')();':'')+'</script></body></html>';
}


function interact(){
  'use strict';
  const el=(id:string)=>document.getElementById(id) as HTMLInputElement;
  const {summary:s,reference,detail,files,statuses,eligibility=[],auditNotes=[]}=JSON.parse(el('payload').textContent!) as B.Report;
  const scopeLabels=new Map(eligibility.map(x=>[x.id,x]));
  const arms=s.arms,dims=s.methodology.dimensions.map(a=>a[0]),cap=s.methodology.budget;
  const e=(x:unknown)=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
  const pct=(r:number|null)=>r==null?'—':(100*r).toFixed(1)+'%';
  const n=(x:number|null)=>x==null?'—':Math.round(x).toLocaleString('en-US');
  const show=(id:string,t:string)=>el(id).innerHTML=t;
  const tbl=(heads:string[],rows:unknown[][],cl='')=>'<table class="'+cl+'"><thead><tr>'+heads.map(h=>'<th scope="col">'+e(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(x=>'<td>'+x+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
  const opt=(items:unknown[][],def:unknown)=>items.map(([k,v])=>'<option value="'+e(k)+'"'+(String(k)===String(def)?' selected':'')+'>'+e(v)+'</option>').join('');
  const score=(v:B.Payload,k:string,m?:number)=>'<b>'+pct(m===undefined?v.rate:m)+'</b><small>'+v[k]+' / '+v.n+'</small>';
  const specs=arms.map((x,i)=>[i,x.name]);
  const btn=(label:string,on:unknown)=>'<button type="button" aria-pressed="'+!!on+'">'+e(label)+'</button>';
  const badge=(v:string,text:string)=>'<span class="badge '+e(v)+'">'+e(text)+'</span>';
  const names:Record<string,string>={H:'完整命中',M:'未述',X:'矛盾',P:'部分',C:'完全正确',U:'无法核实',S:'充分',N:'证据不足'};
  const kind=(x:string)=>badge(x,names[x]??x);
  const origin=(r:string)=>{
    const m=r.match(/^([A-Z]\d+):(\d+)(?:-(\d+))?$/);
    const file=files.find(x=>x.key===m?.[1]);
    if(!m||!file||+(m[3]||m[2])>file.lines||+m[2]>+(m[3]||m[2]))return e(r)+'（无效）';
    const repo=s.sources.find(q=>q.key===file.repo);
    if(!repo?.repository||!repo?.commit)return e(file.path+' '+r);
    const link='https://github.com/'+repo.repository+'/blob/'+repo.commit+'/'+file.path.split('/').map(encodeURIComponent).join('/')+'#L'+m[2]+(m[3]?'-L'+m[3]:'');
    return '<a href="'+e(link)+'" target="_blank" rel="noopener noreferrer" title="'+e(file.path)+'">'+e(r)+' · '+e(file.path.split('/').at(-1))+'</a>';
  };
  const links=(rs:string[])=>'<span class="links">'+rs.map(origin).join(' ')+'</span>';
  el('scope').textContent=arms.length+' 组工作流　·　'+s.input.files+' 个文件　·　'+n(s.input.lines)+' 行源码　·　'+s.questions+' 个参照点';
  el('model').textContent=s.model+'  /  '+s.effort+'　·　每组 '+n(cap.totalTokens)+' Token 上限';
  const status=(a:B.Payload)=>'<span class="'+(['delivered'].includes(a.status)?'ok':'bad')+'">'+e(a.status==='repair_excluded'&&a.producerStatus==='invalid_native_build'?'修正隔离，未通过构建':statuses[a.status]||a.status)+'</span>';
  show('summary','<div class="scroll">'+tbl(['工作流','广度','深度','整条准确性¹','直接追溯','实际 Token','交付状态'],arms.map(a=>[
    e(a.name),score(a.breadth,'H'),score(a.depth,'H'),score(a.accuracy,'C',a.accuracy.macro),score({...a.overall,S:a.overall.support.S},'S',a.overall.traced),n(a.totals.gross),status(a)
  ]),'score')+'</div><p class="caption">¹ 上方百分比按八维等权，下方为实际正确条数与样本数。若有维度没有样本，等权值留空。内容命中允许等义表达，交付状态另列。</p>');
  const metrics=[
    ['广度','独立能力、入口和可核查的基本事实。'],
    ['深度','条件、边界、分支和跨步骤交接是否完整。'],
    ['准确性','从各组正文分层抽样，整条事实均成立才计正确。'],
    ['直接追溯','内容命中且原始引文充分，分母仍是全部参照。']
  ];
  const read=(d:B.Payload,m:number)=>m===0?[d.breadth.H,d.breadth.n]:m===1?[d.depth.H,d.depth.n]:m===2?[d.accuracy.C,d.accuracy.n]:[d.overall.support.S,d.overall.n];
  const colors=['#eff4f2','#e4f1ec','#d9efe6','#c2e6d9','#a8dfce','#90d2be','#72c4af','#49aa98','#228a79','#117b69','#006857'];
  let metric=0,mode=0,page=0,selected:string|null|undefined=null,all:B.Payload[]=[];
  function heat(){
    show('metrics',metrics.map(([label],i)=>btn(label,metric===i)).join(''));
    el('description').textContent=metrics[metric][1];
    show('heat',tbl(['知识维度',...arms.map(a=>a.name)],dims.map((name,i)=>[e(name),...arms.map((a,j)=>{
      const [ok,size]=read(a.byDim[i],metric),v=size?ok/size:0;
      const index=Math.round(v*10);
      return '<button type="button" aria-label="'+e(a.name+' '+name+' '+metrics[metric][0]+' '+ok+'/'+size)+'" data-d="'+i+'" data-a="'+j+'" class="cell" style="background:'+colors[index]+';color:'+(index>=8?'white':'#123b3a')+'"><b>'+(size?Math.round(v*100)+'%':'—')+'</b><span>'+(size?ok+' / '+size:'缺测')+'</span></button>';
    })]),arms.length<=4?'heat compact':'heat'));
    const short:Record<string,string>={plain:'通用',reverse:'Reverse',codewiki:'CodeWiki',product:'本项目'};
    el('heat').querySelectorAll('th').forEach((th,i)=>{
      if(!i)return;
      const a=arms[i-1];
      th.innerHTML='<span class="full">'+e(a.name)+'</span><span class="short">'+e(short[a.key]||a.name)+'</span>';
    });
  }
  el('metrics').onclick=evt=>{
    const t=(evt.target as Element).closest('button');if(!t)return;
    metric=[...el('metrics').children].indexOf(t);heat();
  };
  if(!s.compare.every(p=>p.direct))el('pairedMeasure').hidden=true;
  const selectedArm=arms.findIndex(a=>a.key==='product');
  show('left',opt(specs,selectedArm<0?arms.length-1:selectedArm));show('right',opt(specs,0));
  function pair(evt?:Event){
    if(el('left').value===el('right').value)el(evt?.target===el('left')?'right':'left').value=String((+el('left').value+1)%arms.length);
    const left=arms[+el('left').value],right=arms[+el('right').value];
    const match=s.compare.find(p=>p.left===left.key&&p.right===right.key)!;
    const row=el('pairedMeasure').value==='direct'?match.direct:match;
    const delta=(x:number)=>(x>0?'+':'')+(100*x).toFixed(2);
    show('pairs','<div class="pairbox">'+[['共同命中',row.overall.both],['仅左侧命中',row.overall.leftOnly],['仅右侧命中',row.overall.rightOnly],['均未命中',row.overall.neither]].map(([k,v])=>'<div><span>'+k+'</span><strong>'+v+'</strong></div>').join('')+'</div><div class="sub">全部 '+row.overall.n+' 个共同参照，左侧相对右侧的广度差 '+delta(row.breadth.delta)+' 个百分点，深度差 '+delta(row.depth.delta)+' 个百分点。</div>');
  }
  el('left').onchange=pair;el('right').onchange=pair;el('pairedMeasure').onchange=pair;
  show('arm',opt(specs,0));
  show('dim',opt([['','全部维度'],...dims.map((x,i)=>[i+1,x])],''));
  show('axis',opt([['','广度与深度'],['B','只看广度'],['D','只看深度']],''));
  show('boundary',opt([['','全部范围'],['keep','双方认可的对外事实'],['skip','其余实现或未决项']],''));
  function switchMode(m:number){
    mode=m;
    show('type',['参照事实','准确性抽样'].map((x,i)=>btn(x,i===m)).join(''));
    el('axis').hidden=!!m;el('boundary').hidden=!!m||!eligibility.length;
    show('grade',opt([['','全部判定'],...(m?['C','P','X','U']:['H','P','M','X']).map(k=>[k,names[k]]),['split','双评分歧'],...(!m?[['diff','各组命中不同'],['only','仅本组命中'],['gap','命中但引文不足'],['direct','命中且引文充分']]:[])],''));
  }
  const record=()=>detail[+el('arm').value];
  const bodyFor=(r:B.Detail,n:number)=>r.cards.find(c=>c.n===n)?.body||'';
  const title=(v:B.Payload)=>mode?'样本 #'+v.n:v.id+'　'+(v.axis==='B'?'广度':'深度');
  function rows(){
    const r=record(),q=el('query').value.toLowerCase().trim(),g=el('grade').value,d=+el('dim').value,axis=el('axis').value;
    const items:B.Payload[]=mode?r.accuracy.map(v=>({...v,body:bodyFor(r,v.n),focus:r.focus.find(x=>x.n===v.n)})):
      reference.map(([id,body,refs],i)=>({...r.hits[i],dim:+id[1],axis:id[2],refs,body,support:r.proof.find(x=>x.q===id),others:detail.map(x=>x.hits[i].status)}));
    return items.filter(v=>{
      if(d&&v.dim!==d||!mode&&axis&&v.axis!==axis)return false;
      if(!mode&&el('boundary').value&&!!scopeLabels.get(v.id)?.keep!==(el('boundary').value==='keep'))return false;
      if(g==='split'&&v.agreed||g.length===1&&v.status!==g)return false;
      if(g==='diff'&&!(v.others.includes('H')&&v.others.some((x:string)=>x!=='H')))return false;
      if(g==='only'&&!(v.status==='H'&&v.others.filter((x:string)=>x==='H').length===1))return false;
      if(g==='gap'&&!(v.status==='H'&&v.support.status!=='S'))return false;
      if(g==='direct'&&v.support?.status!=='S')return false;
      return !q||[v.id,v.body,dims[v.dim-1],v.note,v.n,v.focus?.quote,...(mode?v.cited:v.cited.map((n:number)=>bodyFor(r,n))),...v.refs??[]].join(' ').toLowerCase().includes(q);
    });
  }
  const excerpt=(r:B.Detail,n:number)=>'<div class="claim"><small>原文 #'+n+'</small><br>'+e(bodyFor(r,n))+'</div>';
  const rawText=(r:B.Detail,ns:number[])=>ns.length?'<details><summary>核对未改写的原始交付</summary>'+ns.map(n=>'<pre>#'+n+'　'+e(r.rows[n-1])+'</pre>').join('')+'</details>':'';
  function inspect(){
    const v=all.find(x=>x.id===selected),r=record();
    if(!v){show('detail','<p class="muted">没有符合筛选条件的条目，可尝试清空筛选。</p>');return}
    const post=auditNotes.find(x=>mode?x.n===v.n&&x.method===r.key:x.id===v.id&&(!x.method||x.method===r.key));
    const caution=post?'<div class="claim"><b class="bad">回源复核 · 原判保留</b><br>'+e(post.note)+(post.refs.length?'<div class="proof">复核位置，不计入原引文　'+links(post.refs)+'</div>':'')+'</div>':'';
    const common='<div class="row"><small>'+e(title(v))+'　·　'+e(dims[v.dim-1])+'</small>'+kind(v.status)+'</div><h3>'+e(v.body)+'</h3>';
    const judged='<h4>'+e(arms[+el('arm').value].name)+' · 判读</h4><p>'+kind(v.status)+'　'+e(v.note)+'</p>'+caution;
    const votes='<details><summary>'+ (v.agreed?'双评一致':'双评分歧，独立裁决')+' · '+v.votes.map((x:B.Vote)=>x.status).join(' / ')+'</summary>'+v.votes.map((x:B.Vote,i:number)=>'<p>'+['首评','复评','裁决'][i]+'　'+kind(x.status)+' '+e(x.note)+'</p><div class="proof">'+(mode?links(x.cited as string[]):x.cited.map((n:number|string)=>'#'+n).join(' · '))+'</div>').join('')+'</details>';
    if(mode){
      const f=v.focus;
      show('detail',common+judged+'<div class="proof">评委回源定位　'+links(v.cited)+'</div>'+votes+'<h4>同一样本中的局部主张</h4><div class="claim">'+e(f.quote)+'</div><p>'+kind(f.status)+'　'+e(f.note)+'</p>'+links(f.cited)+rawText(r,[v.n]));
    }else{
      const sp=v.support;
      const label=scopeLabels.get(v.id);
      const domain=label?'<details><summary>范围复核 · '+(label.keep?'双方认定对外可用':'实现细节或归类未决')+'</summary>'+label.votes.map((x:{label:'P'|'I'|'M';reason:string})=>'<p>'+e(({P:'对外产品信息',I:'内部实现',M:'含内部细节'})[x.label]||'未定')+'　'+e(x.reason)+'</p>').join('')+'</details>':'';
      const proofs=sp?'<h4>交付物自带引文</h4><p>'+kind(sp.status)+'　'+e(sp.note)+'</p><div class="proof">直接采用　'+(sp.cited.length?links(sp.cited):'无')+'</div><details><summary>全部许可区间 · '+sp.lines+' 行，越界 '+sp.invalid.length+' 处</summary>'+links([...sp.allowed,...sp.invalid])+'</details>':'<p class="muted">仅对内容完整命中的项目独立核实原引文。</p>';
      show('detail',common+'<p class="proof">参照来源　'+links(v.refs)+'</p><div class="quick">'+v.others.map((x:string,i:number)=>'<small>'+e(arms[i].name)+' '+kind(x)+'</small>').join('')+'</div>'+judged+votes+v.cited.map((n:number)=>excerpt(r,n)).join('')+rawText(r,v.cited)+proofs+domain);
    }
  }


  const pagesize=6;
  function paint(){
    const items=all.slice(page*pagesize,(page+1)*pagesize),pages=Math.ceil(all.length/pagesize);
    if(!items.some(v=>v.id===selected))selected=items[0]?.id;
    show('nav','<small>'+all.length+' 条　'+(pages?page+1:0)+' / '+pages+' 页</small><div class="quick"><button data-move="-1" aria-label="上一页" '+(page<=0?'disabled':'')+'>‹</button><button data-move="1" aria-label="下一页" '+(page+1>=pages?'disabled':'')+'>›</button></div>');
    show('list',items.map(v=>'<button type="button" class="queueItem" aria-pressed="'+(selected===v.id)+'" data-id="'+e(v.id)+'"><div class="row"><small>'+e(title(v))+'</small>'+kind(v.status)+'</div><p>'+e(v.body)+'</p></button>').join(''));
    inspect();
  }
  function refresh(keep=false){
    if(!keep)selected=null;
    all=rows();
    page=Math.max(0,Math.floor(all.findIndex(x=>x.id===selected)/pagesize));paint();
    el('list').scrollTop=0;
  }
  el('type').onclick=evt=>{
    const t=(evt.target as Element).closest('button');if(!t)return;
    switchMode([...el('type').children].indexOf(t));refresh();
  };
  el('nav').onclick=evt=>{
    const target=(evt.target as Element).closest('button');if(!target||target.disabled)return;
    page+=Number(target.dataset.move);paint();el('list').scrollTop=0;
  };
  el('list').onclick=evt=>{
    const t=(evt.target as Element).closest('button');if(!t)return;
    selected=t.dataset.id;paint();
    if(window.innerWidth<=820)el('detail').scrollIntoView({block:'start'});
    else el('list').querySelector<HTMLButtonElement>('button[aria-pressed=true]')?.focus({preventScroll:true});
  };
  for(const id of ['dim','axis','boundary','grade','arm'])el(id).onchange=()=>refresh(id==='arm'&&!mode);
  el('query').oninput=()=>refresh();
  el('clear').onclick=()=>{for(const id of ['dim','axis','boundary','grade','query'])el(id).value='';refresh()};
  el('heat').onclick=evt=>{
    const b=(evt.target as Element).closest('button');if(!b)return;
    switchMode(metric===2?1:0);
    el('dim').value=(+b.dataset.d!+1).toString();
    el('arm').value=b.dataset.a!;el('boundary').value='';
    el('axis').value=['B','D','',''][metric];el('grade').value=metric===3?'direct':'';el('query').value='';
    refresh();el('audit').scrollIntoView({block:'start'});
  };
  const c=s.costs,h=c.history;
  const resourceRows=arms.map(a=>[a.name,a.totals]).concat([['参照',c.reference],['判读与裁决',c.review],['计分轮合计',c.total]],h?[['首轮含参照',h.priorAll],['两轮复用量',h.shared],['全程去重',h.unique]]:[]);
  show('costTable','<div class="scroll">'+tbl(['阶段','调用','输入','其中缓存','输出','其中推理','毛量'],resourceRows.map(([name,t])=>[e(name),t.calls,n(t.input),n(t.cached),n(t.output),n(t.reasoning),'<b>'+n(t.gross)+'</b>']))+
    '</div><div class="caption">实际用量来自独立会话的完成记录。输入已包含缓存，输出已包含推理。每组输出上限 '+n(cap.outputTokens)+'，全程统计不重复计入共享的计划和参照。</div>');
  const first=h?'<p><b>预算校准</b>　首轮有整批超过输出预算。各组保留相同的原始计划，统一下调单批篇幅目标，在评分前全部重新生成。只对第二轮计分，首轮成本照计。</p>':'';
  const extra=c.unmetered?.length?'<p><b>计量范围</b>　另有 '+c.unmetered.length+' 次服务未返回用量，按同一请求重试。表中只加总已完成且可核验的计量。</p>':'';
  const scope=s.sensitivity?.reviewed?'<p><b>黑盒范围</b>　另由两次独立会话筛选参照，双方均认为外部可用的有 '+s.sensitivity.jointlyExternal+' 题。以下子集只用于检查结论是否对内部实现细节敏感。在逐条复核中可筛选对外事实。最右列仍使用全部参照，对证据区间集合相同的题组等权。</p><div class="scroll">'+tbl(['工作流','可见广度','可见深度','可见合计','同源区间等权'],s.sensitivity.rows.map((x:B.Payload,i:number)=>[e(arms[i].name),x.breadth.H+' / '+x.breadth.n,x.depth.H+' / '+x.depth.n,x.overall.H+' / '+x.overall.n,pct(x.grouped)]))+'</div>':'';
  show('limits','<h3>解释边界</h3>'+first+extra+scope+
    '<p><b>阅读范围</b>　全组取同一份生产代码。仅描述当前实现，未读取历史用例或新需求。外部项目移植其固定版本工作流，未执行原生工具链。结构校验失败的组只能解释为候选文本表现。</p>'+
    '<p><b>独立判读</b>　匿名全文任何位置的等义事实都能得分。覆盖与准确性均双评并对分歧独立裁决。原引文和随机局部主张分别单评。不同会话仍共享模型偏好，单次结果不能代表不同语言或复杂多仓。</p>'+
    (s.commonProof?'<details><summary>引文范围与共同答全的 '+s.commonProof.ids.length+' 题</summary><p>只看所有组都完整命中的题可减少内容难度的影响。这是由输出决定的子集，不能替代全题追溯率。行数统计命中行自带的全部有效引文，重叠部分去重。</p><div class="scroll">'+tbl(['工作流','共同题引文充分','共同题中位行数','全部命中中位行数','超过 100 行','最长行数'],s.commonProof.rows.map((v:B.Payload,i:number)=>[e(arms[i].name),v.shared.support.S+' / '+v.shared.support.n,v.shared.median??'—',v.allHits.median??'—',v.allHits.over100,v.allHits.max??'—']))+'</div></details>':'')+
    '<p><b>可复核性</b>　正文及判定均内置在本页。可通过来源链接查看固定提交的代码，链接需要网络。原始 Markdown 按非空行编号，结构化内容按记录编号。</p>'+
    '<details><summary>各组判读一致性与抽样</summary><div class="scroll">'+tbl(['工作流','同级双评','交集 / 并集','可核抽样池','样本中位字符','单项正确','无效引文'],arms.map(a=>[e(a.name),pct(a.overall.agreement.agreement),a.overall.agreement.both+' / '+a.overall.agreement.either,a.counts.pool,a.counts.medianCharsPerDraw,a.focus.C+' / '+a.focus.n,a.counts.invalid+' / '+a.counts.references]))+'</div></details>');
  el('foot').textContent='快照 '+s.input.snapshot+'　·　评审 SHA-256 '+s.assessment;
  heat();pair();switchMode(0);refresh();
}

