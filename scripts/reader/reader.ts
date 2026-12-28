'use strict';
// All values coming from a snapshot are untrusted plain text. Build elements
// directly and keep the reader independent of fetch, storage and an HTTP server.
(() => {
const $=<T extends HTMLElement=HTMLElement>(s:string)=>document.querySelector<T>(s)!;
type IndexedFact=import('../../shared/knowledge.ts').IndexedFact
type Data=import('../../shared/knowledge.ts').ReaderData
type Relation=import('../../shared/knowledge.ts').Relation
type Behavior=import('../../shared/knowledge.ts').Behavior
type Observation=import('../../shared/knowledge.ts').Observation
type Entity=import('../../shared/knowledge.ts').Entity
type Feature=import('../../shared/knowledge.ts').Feature
type Journey=import('../../shared/knowledge.ts').Journey
type Change=import('../../shared/knowledge.ts').Change
type Endpoint=import('../../shared/knowledge.ts').Endpoint

const {knowledge:k,sources,repos,flows,product,library,version}:Data=JSON.parse($('#data').textContent!);
const index=<T extends {id:string}>(xs:T[])=>new Map(xs.map(x=>[x.id,x]));
const rows=index<IndexedFact>([k.capabilities,k.contexts,k.objects,k.rules,k.behaviors,k.interactions,k.journeys,k.relations].flat());
const proofs=index(flows), refs=index(sources), unique=<T>(xs:T[])=>[...new Set(xs.filter(Boolean))];
const by=<T>(xs:T[],f:(item:T)=>string|(string|undefined)[])=>{
  const m=new Map<string|undefined,T[]>();
  for(const x of xs)for(const v of unique([f(x)].flat())) {
    if(!m.has(v))m.set(v,[]);
    m.get(v)!.push(x);
  }
  return (key:string)=>m.get(key)??[];
};
const actions=by(k.behaviors,b=>b.capability_id);
const interfaces=by(k.interactions,x=>x.behavior_id);
const touches=(b:Behavior)=>unique([b.object_id,...dependencies(b).map(x=>x.object_id),...(b.effects??[]).map(x=>x.object_id),...(b.changes??[]).map(x=>x.object_id)]);
const aboutObject=by(k.behaviors,touches);
const paths=by(k.journeys,j=>j.steps.map(x=>x.behavior_id));
const capOf=(b:Behavior)=>rows.get(b.capability_id);
const groupFor=(bs:Behavior[])=>unique(bs.map(b=>capOf(b)?.domain));
const names:Record<string,string>={functions:'功能',objects:'对象',journeys:'旅程'};
const kinds:Record<string,string>={entry:'进入时',submit:'提交时',receiver:'接收端',readback:'回查时',background:'后台处理',
  role:'角色',configuration:'配置',data:'数据',input:'输入',state:'状态',time:'时间',scope:'范围',
  create:'新增',update:'修改',delete:'删除',read:'读取',publish:'发布',consume:'接收',
  success:'成功',partial:'部分完成',failure:'失败',empty:'无结果',invalid:'无效',conflict:'冲突',
  denied:'拒绝',expired:'已过期',pending:'待处理',cancelled:'取消',recover:'恢复或替代',stop:'终止',retry:'重试',
  sync:'同步',async:'异步',event:'事件',inferred:'根据源码归纳',observed:'代码可见',direct:'按返回标识回查',indirect:'沿用原有范围回查'};
const label=(x:string)=>Object.hasOwn(kinds,x)?kinds[x]:x;
const tabs=[['action','操作与条件','pointer'],['state','对象与状态','layers'],['impact','功能影响','bolt'],
  ['api','接口','code'],['paths','相关旅程','share']];
const icons:Record<string,string>={
 book:'M12 6Q10 3 5 3H2a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h4q4 0 6 2 2-2 6-2h4a1 1 0 0 0 1-1V4a1 1 0 0 0-1-1h-3q-5 0-7 3v15',
 branch:'M6 6v12m0-6h5a7 7 0 0 0 7-7M6 2a2 2 0 1 0 0 4 2 2 0 1 0 0-4M6 18a2 2 0 1 0 0 4 2 2 0 1 0 0-4M18 3a2 2 0 1 0 0 4 2 2 0 1 0 0-4',
 search:'M17 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0Zm-2 5 6 6',
 file:'M6 2h8l6 6v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2ZM14 2v6h6M8 12h8m-8 4h8',
 arrow:'m9 6 6 6-6 6',folder:'M3 20a1.5 1.5 0 0 1-1.5-1.5v-13A1.5 1.5 0 0 1 3 4h6l2.5 3H21a1.5 1.5 0 0 1 1.5 1.5v10A1.5 1.5 0 0 1 21 20Z',
 link:'m10 14 4-4M8 10l-3 3a4.5 4.5 0 1 0 6 6l3-3m-4-8 3-3a4.5 4.5 0 1 1 6 6l-3 3',
 pointer:'m3 2 4 19 4-6 5 6 3-3-5-5 7-1Z',layers:'m12 2 10 5-10 5L2 7Zm-10 10 10 5 10-5M2 17l10 5 10-5',
 bolt:'M14 2 3 14h8l-1 8 11-12h-8Z',code:'m8 6-6 6 6 6m8-12 6 6-6 6M14 5l-4 14',
 share:'M15 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM9 19a3 3 0 1 1-6 0 3 3 0 1 1 6 0Zm12 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM11 8l-4 8m6-8 4 8M9 19h6',
 menu:'M3 5h18M3 12h18M3 19h18',close:'M5 5l14 14M19 5 5 19',
 external:'M8 5H4v15h15v-4M13 3h8v8M21 3 10 14',next:'M3 12h18m-6-7 7 7-7 7'
};
function icon(key:string) {
  const make=(t:string)=>document.createElementNS('http://www.w3.org/2000/svg',t);
  const i=make('svg'),p=make('path');
  for(const [k,v] of Object.entries({viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',
    'stroke-width':key==='book'?1.8:1.85,'stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'}))
    i.setAttribute(k,String(v));
  p.setAttribute('d',icons[key]);i.append(p);return i;
}
function h<T extends keyof HTMLElementTagNameMap>(tag:T,cls:string,...nodes:unknown[]) {
  const el=document.createElement(tag);
  if(cls)el.className=cls;
  el.append(...nodes.flat(Infinity).filter(x=>x!=null&&x!==false) as (string|Node)[]);
  return el;
}
const btn=(cls:string,fn:EventListener,...content:unknown[])=>{
  const v=h('button',cls,...content);v.type='button';v.addEventListener('click',fn);return v;
};
const active=<T extends Element>(v:T,yes:boolean)=>{if(yes)v.setAttribute('aria-current','page');return v};
const arr=<T>(x:T|T[]):T[]=>Array.isArray(x)?x:[x];
const ul=(xs:unknown[],cls='')=>h('ul',cls|| (xs.length===1?'single':''),xs.map(t=>h('li','',t)));
const dl=(pairs:unknown[][])=>h('dl','',pairs.filter(([,v])=>v!=null&&v!==''&&(!Array.isArray(v)||v.length))
  .map(([t,v])=>[h('dt','',t),h('dd','',Array.isArray(v)?ul(v):v)]));
const empty=(t:string)=>h('p','notice',t);
const more=(title:string,...stuff:unknown[])=>h('details','more',h('summary','',title),stuff);
const section=(t:string|null,...parts:unknown[])=>h('section','',t?h('h2','',t):null,parts);
const table=(cls:string,cols:string[],items:unknown[][])=>h('table',cls,h('thead','',h('tr','',cols.map(t=>h('th','',t)))),
  h('tbody','',items.map(cells=>h('tr','',cells.map((v,i)=>{
    const cell=h('td','',h('div','',v||h('span','muted','未取证')));
    cell.dataset.label=cols[i];return cell;
  })))));
const tname=(o:IndexedFact)=>o?.goal||o?.name||o?.subject||o?.operation||o?.id;
const main=$('main'),dialog=$<HTMLDialogElement>('dialog'),tree=$('#tree'),search=$<HTMLInputElement>('.search input'),toolbar=$('#types');
const point=(id:string,tab:string='',pos:string|number='')=>'#'+[id,tab,pos].map(x=>encodeURIComponent(x)).join('/').replace(/\/+$/,'');
function jump(hash:string,...content:unknown[]) {
  const a=h('a','',...content);a.href=hash;
  a.addEventListener('click',e=>{
    if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
    closeRail();
    if(location.hash===hash){e.preventDefault();render()}
  });
  return a;
}
const to=(id:string,text?:string)=>jump(point(id),text||tname(rows.get(id)!)||id);
const via=(b:Behavior,tab:string='action',text?:string)=>jump(point(b.id,tab),text??tname(capOf(b)!));
function popup(title:string,...content:unknown[]) {
  $('#dialog-title').textContent=title;
  $('#detail').replaceChildren(...content.flat().filter(Boolean) as (string|Node)[]);
  if(!dialog.open)dialog.showModal();
  $('#detail').scrollTop=0;
}
let timer:ReturnType<typeof setTimeout>;
function notify(message:string){
  $('#status').textContent=message;clearTimeout(timer);
  timer=setTimeout(()=>{$('#status').textContent=''},2600);
}
function sourceList(keys:string|string[]) {
  return h('ul','single',unique(arr(keys)).map(id=>{
    const ref=refs.get(id);
    if(!ref)return h('li','',id);
    const name=ref.path+'  ·  '+ref.lines.join('–');
    let text=h('span','mono',name);
    if(ref.url){
      const a=h('a','',text,' ',icon('external'));
      a.href=ref.url;a.rel='noopener noreferrer';a.target='_blank';a.title='在 GitHub 打开固定版本';
      text=a;
    }
    return h('li','',text,h('small','mono',ref.repo+'  ·  '+id));
  }));
}
type Group=[string,string[]]
type SourceInfo={id?:string;evidence_ids?:string[];groups?:Group[]}
function sourceButton(data:SourceInfo|string[]|null,caption:string='查看依据',className:string='reference'){
  const info=Array.isArray(data)?undefined:data;
  const grouped=info?.groups;
  const keys=Array.isArray(data)?data:info?.evidence_ids;
  if(!grouped&&!keys?.length)return null;
  const open=()=>popup('代码依据',empty('路径与行号对应当前快照。点击外部链接才会访问 GitHub。'),
    info?.id&&h('p','mono extra',info.id),
    grouped?grouped.flatMap(([t,list]:[string,string[]])=>[h('h3','',t),sourceList(list)]):sourceList(keys!));
  return btn(className,open,className==='reference'&&icon('file'),caption);
}
function noteRows(...items:(IndexedFact|undefined|(IndexedFact|undefined)[])[]){
  const gaps=unique(items.flat().flatMap(i=>i?.gaps??[]));
  if(!gaps.length)return null;
  const item=items[0] as IndexedFact|undefined;
  return more(item?.operation?'接口限制':item?.impact?'影响范围与限制':item?.from_id?'关联限制':'依据与限制',ul(gaps));
}
function heading(title:unknown,data:SourceInfo|string[]|null){
  return h('div','heading',typeof title==='string'?h('h2','',title):title,sourceButton(data));
}
function title(crumbs:unknown[],info:IndexedFact,focus=info.id) {
  const copy=btn('compact',async()=>{
    const url=location.href.split('#')[0]+(location.hash||point(focus));
    try{await navigator.clipboard.writeText(url);notify('已复制本页链接')}
    catch{popup('复制本页链接',empty('选择并复制下面的地址，可在同一份阅读页定位。'),h('p','mono extra',url))}
  },icon('link'));
  copy.title='复制本页链接';copy.setAttribute('aria-label',copy.title);
  main.append(h('div','crumbs',[...crumbs,k.purpose&&'源码归纳 · 未运行系统'].filter(Boolean).map(x=>h('span','',x))),
    h('div','heading title',h('h1','',tname(info)),copy));
  document.title=tname(info)+' · '+product+' · 产品知识库';
}


// Navigation and search use the same links. A search match in an action or
// rule should open that action, even when it is not first on the capability.
function conditions(b:Behavior) {
  return (rows.get(b.context_id)?.conditions??[]).filter(g=>g.behavior_id===b.id);
}
function dependencies(b:Behavior){
  return (rows.get(b.context_id)?.data_dependencies??[]).filter(x=>x.behavior_id===b.id);
}
function dataView(b:Behavior){
  const items=dependencies(b);
  return items.length?section('数据来源',ul(items.map(d=>h('span','',d.data,' · ',d.source,'　',
    d.object_id&&[to(d.object_id),'　'],sourceButton(d.refs,'来源依据','text'))))):null;
}
function goals(b:Behavior){
  return (capOf(b)?.goals??[]).filter(g=>g.behavior_ids.includes(b.id));
}
const norm=(s:unknown)=>String(s).normalize('NFKC').toLowerCase().replace(/\s+/gu,' ');
const combine=(...xs:unknown[])=>norm(xs.flat(Infinity).filter(Boolean).join(' '));
const actionText=new Map(k.behaviors.map(b=>{
  const context=rows.get(b.context_id);
  return [b.id,combine(b.id,b.entry,b.before,b.input,b.action,b.after,context?.actor,context?.prerequisites,context?.preparation,
    dependencies(b).map(x=>[x.data,x.source]),
    goals(b).map(g=>[g.actor,g.goal,g.scope,g.result]),
    b.observations.map(o=>[o.when,o.where,o.what,label(o.outcome!)]),
    b.rule_ids.map(id=>{const r=rows.get(id);return [id,r?.subject,r?.when,r?.effect,r?.layer]}),
    interfaces(b.id).map(io=>[io.id,io.operation,io.sender,io.receiver,io.mapping]),
    conditions(b).map(g=>[g.when,g.then,g.otherwise]),touches(b).map(id=>tname(rows.get(id!)!)))];
}));
type Entry={kind:string;item:IndexedFact;group:string;meta:unknown;title:string;key:string;words:string}
const entries:Entry[]=[];
function entry(kind:string,item:IndexedFact,group:string,meta:unknown,...words:unknown[]) {
  const title=tname(item);
  entries.push({kind,item,group,meta,title,key:norm(title),words:combine(title,item.id,group,meta,words)});
}
for(const c of k.capabilities)
  entry('functions',c,c.domain||'其他',c.feature_path.join(' / '),c.entries,c.aliases);
for(const o of k.objects) {
  const domains=groupFor(aboutObject(o.id));
  entry('objects',o,domains.length>1?'跨业务域':domains[0]||'其他',domains.join(' / '),o.identity,o.attributes,o.states);
}
for(const j of k.journeys) {
  const bs=j.steps.map(s=>rows.get(s.behavior_id) as Behavior);
  const domains=groupFor(bs);
  entry('journeys',j,domains.length>1?'跨业务域':domains[0]||'其他',domains.join(' / '),
    j.start,j.end,bs.map(b=>[tname(capOf(b)!),b!.action,goals(b).map(g=>g.goal)]),j.steps.flatMap(s=>s.next.map(x=>x.when)));
}
const catalogue=index(entries.map(en=>({...en,id:en.item.id})));
let selected:Entry|undefined,category='functions';
const expanded=new Set();
const railKey=(type:string,group:string)=>type+'/'+group;
function hit(en:Entry,terms:string[]){
  if(terms.every(t=>en.key.includes(t)))return {en,n:0};
  if(terms.every(t=>en.words.includes(t)))return {en,n:1};
  if(en.kind!=='functions')return;
  for(const b of actions(en.item.id)){
    if(terms.every(t=>en.words.includes(t)||actionText.get(b.id)!.includes(t)))
      return {en,n:2,matched:b};
  }
}
function treeLink({en,matched}:{en:Entry;matched?:Behavior},result:boolean=false) {
  const {kind,item,title,meta}=en;
  const id=matched?.id??item.id;
  const link=jump(point(id),icon(({functions:'file',journeys:'share',objects:'layers'} as Record<string,string>)[kind]),
    h('span','leaf',title,result?h('small','',[names[kind],matched?.entry||meta||en.group].join(' · ')):null));
  link.className='row';link.title=[en.group,meta,title].filter(Boolean).join(' / ');
  return active(link,item.id===selected?.item.id);
}
const totals=new Map(Object.keys(names).map(type=>[type,entries.filter(en=>en.kind===type).length]))
const searchTools=h('div','search-tools')
toolbar.after(searchTools)
let filter:string|null=null
function clearSearch(){
  search.value=''
  filter=null
  if(selected)category=selected.kind
  drawRail(true)
  search.focus()
}
function drawRail(locate=false) {
  const y=tree.scrollTop;
  const terms=norm(search.value).trim().split(/\s+/u).filter(Boolean);
  const found=terms.length?entries.map(en=>hit(en,terms)).filter(Boolean).sort((a,b)=>a!.n-b!.n):[];
  const types=Object.keys(names);
  toolbar.replaceChildren(...types.map((type,i)=>{
    const n=terms.length?found.filter(m=>m!.en.kind===type).length:totals.get(type)
    const v=btn('tab',()=>{
      if(terms.length)filter=type
      else category=type
      drawRail(!terms.length)
      toolbar.querySelectorAll('button')[i].focus({preventScroll:true})
    },names[type],h('span','total',n))
    v.setAttribute('aria-pressed',String(type===(terms.length?filter:category)))
    return v
  }))
  searchTools.replaceChildren()
  if(terms.length){
    const list=filter?found.filter(m=>m!.en.kind===filter):found
    const all=btn('text',()=>{
      filter=null
      drawRail()
      searchTools.querySelector('button')?.focus()
    },'全部结果（'+found.length+'）')
    all.setAttribute('aria-pressed',String(!filter))
    searchTools.append(all,btn('text',clearSearch,'清空搜索'))
    tree.replaceChildren(...list.map(m=>treeLink(m!,true)))
    if(!list.length)tree.append(empty(filter?'该类没有匹配项，可查看全部结果。':'没有找到匹配的知识。试试其他关键词。'))
    tree.scrollTop=0;
  }else{
    const groups=new Map();
    for(const en of entries)if(en.kind===category){
      if(!groups.has(en.group))groups.set(en.group,[]);
      groups.get(en.group).push(en);
    }
    const nodes=[];
    const first=groups.keys().next().value;
    if(locate&&first&&!groups.has(selected?.group))expanded.add(railKey(category,first));
    for(const [name,list] of groups){
      const key=railKey(category,name);
      const det=h('details','',h('summary','folder',icon('arrow'),icon('folder'),name),
        list.map((en:Entry)=>treeLink({en})));
      det.open=expanded.has(key);
      det.addEventListener('toggle',()=>{
        if(det.isConnected)det.open?expanded.add(key):expanded.delete(key);
      });
      nodes.push(det);
    }
    tree.replaceChildren(...(nodes.length?nodes:[empty('当前版本还没有此类知识。')]));
    tree.scrollTop=locate?0:y;
  }
  const marked=tree.querySelector('[aria-current]');
  if(locate&&marked){
    const row=marked.getBoundingClientRect(),box=tree.getBoundingClientRect();
    if(row.top<box.top||row.bottom>box.bottom)
      tree.scrollTop+=row.top-box.top-box.height*.4;
  }
}
const mobile=matchMedia('(max-width:960px)');
function rail(open:boolean){
  const show=open&&mobile.matches;
  document.body.classList.toggle('open',show);
  $('#menu').setAttribute('aria-expanded',String(show));
  $('#menu').setAttribute('aria-label',show?'收起目录':'打开目录');
  $('#menu').replaceChildren(icon(show?'close':'menu'));
  main.inert=show;
}
function closeRail(){rail(false)}
function startSearch(){rail(true);search.focus();search.select()}
$('#menu').onclick=()=>{
  rail(!document.body.classList.contains('open'));
  if(document.body.classList.contains('open'))search.focus();
};
$('#shade').onclick=closeRail;
mobile.addEventListener('change',closeRail);
search.addEventListener('input',()=>{filter=null;drawRail()});
search.addEventListener('keydown',e=>{
  if(e.key==='Enter'&&!e.isComposing)tree.querySelector('a')?.click();
});
document.addEventListener('keydown',e=>{
  if(dialog.open||e.isComposing)return;
  if((e.key==='/'&&document.activeElement!==search)||((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k')){
    e.preventDefault();startSearch();
  }
  if(e.key==='Escape'){
    if(search.value)clearSearch()
    else if(document.body.classList.contains('open')){closeRail();$('#menu').focus()}
    else search.blur();
  }
});
$('.close').onclick=()=>dialog.close();
dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close()});
$('.brand').prepend(icon('book'));$('.search').prepend(icon('search'));
$('#product').textContent=product;$('#product').title=product;
if(library) {
  const home=h('a','brand',...$('.brand').childNodes);
  home.href='/';home.title='返回知识库列表';home.setAttribute('aria-label',home.title);
  $('.brand').replaceWith(home);
  const link=h('a','release',h('span','',version||'草稿预览'),h('span','manage-version','版本管理'),icon('next'));
  link.href='/libraries/'+encodeURIComponent(library)+'/versions?build='+encodeURIComponent(k.build_id);
  link.title=(version||'草稿预览')+' · 查看版本管理';
  $('#version').replaceWith(link);
} else $('#version').append(icon('branch'),repos.length===1?'版本 '+repos[0].commit.slice(0,8):repos.length+' 个仓库');
$('#about').onclick=()=>popup('版本信息',
  dl([['产品',product],['版本',version|| (library?'预览草稿':null)],['功能与旅程',k.capabilities.length+' 项功能 · '+k.objects.length+' 个对象 · '+k.journeys.length+' 条旅程'],['知识格式',k.format],['快照',h('code','',k.snapshot_id)],['构建',h('code','',k.build_id)],['范围',k.scope],
    ...repos.map(r=>[r.id,h('code','',r.commit)])]),
  h('h3','','适用范围'),h('p','','当前生产源码的静态归纳，仅支持理解已有功能。新增需求、实际部署配置与运行结果需要另行核对。'),
  k.gaps?.length?ul(k.gaps):null);


function ruleView(id:string){
  const r=rows.get(id)!;
  const fields:Record<string,string>={field_id:'字段',value_type:'类型',initial_value:'初始值',required:'必填',allow_blank:'允许留空',
    min_length:'最短',max_length:'最长',minimum:'下限',maximum:'上限',options_source:'选项来源',options:'选项',format:'格式'};
  return h('article','',heading(h('h3','',r.subject),r),dl([['判断位置',r.layer],['适用条件',r.when],['实际处理',r.effect],
    ...Object.entries(r.field??{}).map(([key,v])=>[fields[key]??key,
      typeof v==='boolean'?(v?'是':'否'):typeof v==='string'?v||'空串':JSON.stringify(v)])]));
}
function observed(o:Observation){
  return h('span','',o.outcome&&h('b',o.outcome==='success'?'':'note',label(o.outcome!)+' · '),
    o.when,'　',h('span','place',o.where+'　'),o.what,
    o.refs&&['　',sourceButton(o.refs,'反馈依据','text')]);
}
function actionView(b:Behavior){
  const ctx=rows.get(b.context_id), guards=conditions(b);
  const blocks:HTMLElement[]=[dl([['操作角色',ctx?.actor],['操作入口',actions(b.capability_id).length===1?b.entry:null],['前置条件',b.before],['输入信息',b.input],
    ['操作或事件',b.action],['操作结果',b.after]])];
  if(goals(b).length)blocks.push(section('用户目标',...goals(b).map(g=>
    h('article','',heading(h('h3','',g.goal),g.refs),dl([['角色',g.actor],['适用范围',g.scope],
      ['可观察结果',g.result],['关联操作',g.behavior_ids.map(id=>via(rows.get(id) as Behavior,'action',rows.get(id)!.action))]])))));
  if(guards.length)blocks.push(section('生效条件',table('checks',['判断阶段','条件','满足时','否则'],
    guards.map(g=>[[sourceButton(g.refs,label(g.stage),'text')??label(g.stage),h('small','',label(g.kind))],
      g.when,g.then,g.otherwise]))));
  if(b.observations.length)blocks.push(section('可观察结果',ul(b.observations.map(observed),'outcomes')));
  if(ctx)blocks.push(more('配置与已有条件',dl([['配置',ctx.configuration],
    ['已有条件',ctx.prerequisites],['旧版补充',ctx.preparation],['依据',sourceButton(ctx)]])));
  if(dependencies(b).length)blocks.push(dataView(b)!);
  if(b.rule_ids.length)blocks.push(section('相关规则',b.rule_ids.map(ruleView)));
  return blocks;
}
const objectLink=(id:string)=>rows.has(id)?to(id):id;
function stateTable(pairs:[Behavior,Change][],origin:boolean=false) {
  return table('changes',[origin?'功能与操作':'业务对象','发生条件','状态与反馈'],pairs.map(([b,t])=>{
    const st=t.from_state===t.to_state?'保持「'+t.to_state+'」':t.from_state+' → '+t.to_state;
    const o=b.observations[t.observation];
    return [[origin?via(b):objectLink(t.object_id),origin&&h('small','',b.entry),sourceButton(t.refs,'状态依据','text')],
      t.when||o?.when,[h('strong','',st),t.recorded_failure&&h('div','note','已记录失败 · ',t.recorded_failure),
        o&&h('div','',label(o.outcome!)||'反馈',' · ',o.what),
        o?.refs&&sourceButton(o.refs,'反馈依据','text')]];
  }));
}
function states(b:Behavior){
  const changes=b.changes??[], effects=b.effects??[];
  const nodes:HTMLElement[]=[dl([['主要对象',objectLink(b.object_id)]])];
  if(changes.length)nodes.push(section('变化与保留',stateTable(changes.map(c=>[b,c]))));
  else if(b.transition)nodes.push(section('状态变化',h('p','',b.transition.from_state,' → ',b.transition.to_state)));
  else nodes.push(empty('未单独记录这项操作前后的状态。'));
  if(effects.length)nodes.push(section('相关对象',table('effects',['对象','作用','字段和范围'],
    effects.map(e=>[objectLink(e.object_id),[label(e.access),h('small','',(e.fields??[]).join('、'))],e.detail]))));
  return nodes;
}
function objectPage(o:Entity){
  const bs=aboutObject(o.id),related=unique(k.relations.filter(r=>r.kind==='representation_of'&&
    (r.from_id===o.id||r.to_id===o.id)).map(r=>r.from_id===o.id?r.to_id:r.from_id));
  title(['对象',...groupFor(bs)],o);
  main.append(section(null,heading('对象资料',o),dl([['识别方式',o.identity],['业务属性',o.attributes],['已知状态',o.states],
    ['其他表示',related.map(objectLink)],['关联对象',(o.associations??[]).map(a=>
      h('span','',objectLink(a.target_id),'　',a.description))]])));
  const changes=bs.flatMap(b=>(b.changes??[]).filter(t=>t.object_id===o.id).map((t):[Behavior,Change]=>[b,t]));
  if(changes.length)main.append(section('变化与保留',stateTable(changes,true)));
  if(bs.length)main.append(section('相关操作',table('effects',['功能','入口','作用'],
    bs.map(b=>[via(b),b.entry,(b.effects??[]).filter(e=>e.object_id===o.id)
      .map<HTMLElement|string>(e=>h('p','',h('strong','',label(e.access)),'　',e.detail)).concat(
        !(b.effects??[]).some(e=>e.object_id===o.id)?[b.action]:[])]))));
  const gap=noteRows(o);
  if(gap)main.append(gap);
}
function impacts(b:Behavior){
  const all=k.relations.filter(r=>r.impact&&(r.impact.write.behavior_id===b.id||r.impact.read.behavior_id===b.id));
  function detail(r:Relation){
    const i=r.impact!,w=rows.get(i.write.behavior_id) as Behavior,other=rows.get(i.read.behavior_id) as Behavior;
    const role=(t:Endpoint,a:Behavior)=>h('span','',via(a,'action',a.entry),'　',label(t.access),' ',objectLink(t.object_id));
    const groups:Group[]=[['发生变化',i.refs.write],['传递依据',i.refs.link],['读取与观察',i.refs.read]];
    return h('article','',heading(h('h3','route',via(w),icon('next'),via(other)),{id:r.id,groups}),
      dl([['产生变化',role(i.write,w)],['影响到',role(i.read,other)],['适用范围',i.scope],
        ['触发条件',i.when],['何时生效',i.timing],['可见结果',i.result],['例外',i.except]]),noteRows(r));
  }
  const out=[];
  for(const [end,t] of [['write','这项操作会影响'],['read','这项操作受什么影响']] as const){
    const rels=all.filter(r=>r.impact![end].behavior_id===b.id);
    if(rels.length)out.push(section(t,rels.map(detail)));
  }
  if(!all.length)out.push(empty('未取证这项操作的直接影响。'));
  const others=k.relations.filter(r=>!r.impact&&(r.from_id===b.capability_id||r.to_id===b.capability_id));
  if(others.length)out.push(section('功能层面的关联',empty('这些关联没有绑定到当前动作的读写两端。'),
    others.map(r=>h('article','',heading(h('h3','route',to(r.from_id),icon('next'),to(r.to_id)),r),
      h('p','',r.reason),noteRows(r)))));
  return out;
}
function api(b:Behavior) {
  const list=interfaces(b.id);
  return list.length?list.map(x=>h('article','',heading(h('h3','mono',x.operation),x),
    dl([['发起方',x.sender],['接收方',x.receiver],['交互方式',label(x.mode)],['关联标识',x.correlation],
      ['数据传递',x.mapping],['返回结果',x.result]]),
    x.rule_ids?.length&&more('接口规则',x.rule_ids.map(ruleView))||null,noteRows(x))):
    [empty('当前操作未单独记录接口。')];
}
function journeys(b:Behavior){
  const list=paths(b.id);
  return list.length?list.map(j=>{
    const s=j.steps.find(t=>t.behavior_id===b.id)!;
    return h('article','',heading(h('h3','',jump(point(j.id,'step',s.step_id),j.goal)),j),
      dl([['起点',j.start],['结果',j.end]]));
  }):[empty('已有旅程未覆盖当前操作。')];
}
function actionLabel(b:Behavior,items:Behavior[]) {
  const i=items.indexOf(b);
  return (i+1)+' · '+b.entry+(items.filter(a=>a.entry===b.entry).length>1?' · '+b.action:'');
}
function functionPage(c:Feature,b?:Behavior|null,sectionKey?:string){
  const list=actions(c.id),tab=tabs.some(([id])=>id===sectionKey)?sectionKey!:'action';
  b=b??list[0];
  title([c.domain,...c.feature_path],c,b?.id);
  if(!b){
    main.append(section(null,heading('功能入口',c),ul(c.entries),
      c.aliases?.length?dl([['别名',c.aliases]]):null,empty('尚未记录操作详情。'),noteRows(c)));
    return;
  }
  const menu=h('nav','sections',tabs.map(([key,name,ico])=>{
    const a=jump(point(b.id,key),icon(ico),name);
    a.className='tab';return active(a,tab===key);
  }));
  menu.setAttribute('aria-label','知识维度');main.append(menu);
  const activeTab=menu.querySelector<HTMLElement>('[aria-current]');
  menu.scrollLeft=activeTab!.offsetLeft-menu.offsetLeft-(menu.offsetWidth-activeTab!.offsetWidth)/2;
  const controls=h('div','picker',h('h2','',list.length>1?'当前操作':'操作详情'));
  if(list.length>1){
    const select=h('select','',list.map((item:Behavior)=>{
      const op=h('option','',actionLabel(item,list));op.value=item.id;op.selected=b===item;return op;
    }));
    select.setAttribute('aria-label','切换当前操作');
    select.title=b.entry;select.onchange=()=>{location.hash=point(select.value,tab)};
    controls.append(select);
  }
  const display={action:actionView,state:states,impact:impacts,api,paths:journeys}[tab];
  const showControls=list.length>1||tab==='action';
  const pane=section(null,showControls?heading(controls,tab==='action'?b:null):null);
  const [first,...rest]=display!(b);
  if(first?.tagName==='SECTION'){
    if(showControls)main.append(pane);
    main.append(first);
  }else{if(first)pane.append(first);main.append(pane)}
  main.append(...rest);
  main.append(more('功能信息与依据',dl([['入口',c.entries],['别名',c.aliases],['功能依据',sourceButton(c)],
    ['操作依据',tab==='action'?null:sourceButton(b)]])));
  const gaps=noteRows(c,b,rows.get(b.context_id),b.rule_ids.map(id=>rows.get(id)));
  if(gaps)main.append(gaps);
}


function journeyPage(j:Journey,target?:string|null) {
  const proof=proofs.get(j.id),check=j.readback??proof?.check;
  const order=new Map(j.steps.map((s,i)=>[s.step_id,i+1]));
  const move=(id:string,caption:string)=>jump(point(j.id,'step',id),caption??'第 '+order.get(id)+' 步');
  const original=j.steps.find(s=>s.step_id===target);
  title(['旅程',...groupFor(j.steps.map(s=>rows.get(s.behavior_id) as Behavior))],j);
  main.append(section(null,heading('起点与结果',j),dl([['起点',j.start],['结果',j.end]])));
  if(check){
    const parts:[string,string,'write'|'read'|'observe'][]=[['写入',check.write,'write'],['重新读取',check.read,'read'],['展示',check.observe,'observe']];
    const groups=parts.map<Group>(([t,,key])=>[t,check.refs[key]]).concat([['传递依据',check.refs.link]]);
    main.append(section(null,heading(label(check.method),{id:j.id,groups}),
      dl([['所在步骤',h('span','inline',parts.map(([t,id])=>move(id,t+' · '+order.get(id))))],
        ['定位范围',check.scope],['展示字段',"displayed" in check?check.displayed:undefined],['旧版比对资料',"compare" in check?check.compare:undefined],
        ['读取关联',check.link],['关联限制',check.limitation??("ambiguity" in check?check.ambiguity:undefined)]])));
  }
  const branch=section('流程分支');
  if(j.steps.length>1){
    const links=h('div','route',j.steps.map(s=>move(s.step_id,order.get(s.step_id)+' '+tname(capOf(rows.get(s.behavior_id) as Behavior)!))));
    branch.append(more('跳转到步骤（'+j.steps.length+'）',empty('后续操作取决于分支条件。'),links));
  }
  main.append(branch);
  let mark;
  for(const [i,s] of j.steps.entries()){
    const b=rows.get(s.behavior_id) as Behavior,detail=proof?.steps.find(d=>d.step_id===s.step_id);
    const c=rows.get(b.context_id!);
    const step=h('article','step',heading(h('h3','',i+1,'　',via(b)),b),
      dl([['操作角色',c?.actor],['前序数据',detail?.needs],['操作入口',b.entry],['操作或事件',b.action],
        ['操作结果',b.after],['本步提供',s.carry]]));
    if(s.next.length){
      step.append(h('ul','routes',s.next.map((e,n)=>{
        const ex=e.exception,observed=ex&&b.observations![ex.observation];
        return h('li',ex?'exception':'',ex&&h('strong','',label(observed?.outcome!),' · ',label(ex.resolution),'　'),
          e.when,'　',move(e.to_step,'→ 第 '+order.get(e.to_step)+' 步'),'　',
          detail?.edges[n]?.length?sourceButton(detail.edges[n],'依据','text'):null,
          observed&&h('p','notice',observed.where,'　',observed.what));
      })));
    }else step.append(empty('本分支结束'));
    step.append(more('操作前提、输入与观察',dl([['前提',b.before],['已有条件',c?.prerequisites],['输入',b.input]]),dataView(b),
      ul(b.observations!.map(observed),'outcomes'),via(b,'action','查看完整操作')));
    if(original===s){step.classList.add('mark');mark=step}
    main.append(step);
  }
  const gap=noteRows(j);if(gap)main.append(gap);
  if(mark)mark.scrollIntoView({block:'start'});
}
function render(){
  let id,sectionKey,pos;
  try{[id,sectionKey,pos]=location.hash.slice(1).split('/').map(decodeURIComponent)}
  catch{id=location.hash}
  const item=rows.get(id),b=item?.capability_id?item as Behavior:null;
  selected=catalogue.get(b?.capability_id??id)??(!id?entries[0]:undefined);
  closeRail();main.replaceChildren();window.scrollTo(0,0);
  if(!k.purpose)main.append(h('p','notice','旧版回放 · 可能含测试建议，未按新版存量产品知识约定提取。'));
  if(selected){
    category=selected.kind;expanded.add(railKey(category,selected.group));
    if(category==='objects')objectPage(selected.item as Entity);
    else if(category==='journeys')journeyPage(selected.item as Journey,sectionKey==='step'?pos:null);
    else functionPage(selected.item as Feature,b,sectionKey);
  }else{
    document.title='产品知识库 · '+product;
    main.append(section(id?'本版本未找到此记录':'本版本尚无可阅读的记录',
      entries.length?to(entries[0].item.id,'返回首项'):empty('请查看版本信息和取证范围。')));
  }
  drawRail(true);
  if(id)main.focus({preventScroll:true});
}
window.addEventListener('hashchange',render);
render();
})();
