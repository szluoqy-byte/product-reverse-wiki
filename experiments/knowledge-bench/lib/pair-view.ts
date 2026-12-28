import type {Payload,Report} from './types.ts';
import type {Effect} from './pair-stats.ts';

// Optional section for the shared-first-draft report. Render only local data
// from the application/json payload. Provider replies never become HTML.
export const pairStyle=`
.paired [hidden]{display:none!important}.paired .lens{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 14px}.paired .lens button[aria-pressed=true]{background:var(--navy);border-color:var(--navy);color:#fff}.paired .lens button{font-size:14px}
.paired #effects .paper{padding:18px 20px}.paired .small-guide{color:var(--dim);margin:0 0 12px;font-size:14px}.paired #effects select{max-width:100%;font-size:14px}.paired .delta-good{color:#006351}.paired .delta-bad{color:#a64226}
.paired .change-list{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin:8px 0}.paired .change-list button{min-height:28px;font-size:13px;padding:2px 6px;font-variant-numeric:tabular-nums}.paired .change-list b{min-width:56px}
.paired .stat-strip{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin:16px 0}.paired .stat-strip div{padding:14px;background:#f2f7f6;border-radius:8px}.paired .stat-strip span{display:block;font-size:13px;color:var(--dim)}.paired .stat-strip strong{display:block;font-size:25px;line-height:1.6;font-variant-numeric:tabular-nums}
.paired #effects td,.paired #effects th{font-variant-numeric:tabular-nums;white-space:nowrap;text-align:right}.paired #effects td:first-child,.paired #effects th:first-child{text-align:left}.paired .delta-note{border-top:1px solid var(--rule);padding-top:14px;margin-top:13px;font-size:14px}.paired #effects details{margin:18px 0 0}
.paired #heat th{white-space:normal;overflow-wrap:anywhere;line-height:1.45}.paired #heat table:not(.compact){min-width:var(--matrix-width)}.paired #heat table:not(.compact) tr>:first-child{width:180px;position:sticky;left:0;background:white;z-index:1;border-right:1px solid var(--rule)}
@media(max-width:650px){.paired #heat table:not(.compact) tr>:first-child{width:105px}.paired .heat.compact th{font-size:11px;text-wrap:balance}.paired .heat.compact tr>:first-child{width:27%}.paired .heat.compact .cell b{font-size:13px}}.paired .caption b{font-weight:600}.paired .score .citation-count{margin-top:4px;color:var(--dim);font-size:12px;white-space:nowrap}@media(max-width:650px){.paired .score td:nth-child(5)::before{content:"完整命中"}}.paired .score td:nth-child(5) b{color:#006550}.paired .cost-explain details{margin-top:8px}.paired .cost-explain{padding:16px 20px;margin:12px 0;font-size:14px}
@media(max-width:760px){.paired .stat-strip{grid-template-columns:1fr 1fr;gap:8px}.paired #effects .paper{padding:14px}.paired .stat-strip strong{font-size:20px}.paired .stat-strip div{padding:10px}.paired .section-head{flex-wrap:wrap}.paired .lens button{padding:6px 8px}}`;

export function addPairView(){
  const get=(id:string)=>document.getElementById(id) as HTMLInputElement;
  const {summary:s}=JSON.parse(get('payload').textContent!) as Report;
  const p=s.paired;
  if(!p)return;
  const e=(x:unknown)=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
  const number=(x:number)=>x.toLocaleString('zh-CN');
  const signed=(x:number)=>x>0?'+'+x:String(x);
  const name=(key:string)=>s.arms.find(a=>a.key===key)!.name;
  const tint=(x:number|null)=>x===null?'—':'<strong class="'+(x>0?'delta-good':x<0?'delta-bad':'')+'">'+(x>0?'+':'')+(100*x).toFixed(2)+'</strong>';
  const table=(head:string[],rows:string[][])=>'<div class="scroll"><table><thead><tr>'+head.map(x=>'<th>'+e(x)+'</th>').join('')+'</tr></thead><tbody>'+
    rows.map(row=>'<tr>'+row.map(x=>'<td>'+x+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
  const lenses=[{title:'正式对照',keys:p.formal},{title:'同一首稿',keys:['draft','structure','ordinary','product']},
    {title:'格式与索引',keys:['free','draft','structure','indexed','product']},{title:'全部结果',keys:s.arms.map(a=>a.key)}];
  document.body.classList.add('paired');
  get('scope').textContent=p.formal.length+' 组正式对照　·　'+(s.arms.length-p.formal.length)+' 份中间或派生文档　·　'+s.input.files+' 个文件　·　'+s.questions+' 个固定参照点';
  const buttonGroup=()=>'<div class="lens" role="group" aria-label="选择对照范围">'+lenses.map((x,i)=>'<button type="button" data-lens="'+i+'">'+x.title+'</button>').join('')+'</div>';
  get('summary').insertAdjacentHTML('beforebegin',buttonGroup());
  get('heat').parentElement!.insertAdjacentHTML('beforebegin',buttonGroup());
  if(p.placement){
    const group=p.placement;
    get('summary').insertAdjacentHTML('afterend','<div class="paper cost-explain"><strong>引文位置会影响追溯率。</strong> 原协议只认同行引文。正式四组另作补充核验，纳入紧邻的明确出处和同一列表末尾的证据。两项均以全部 '+s.questions+' 个参照为分母，不改变覆盖、深度和准确性。下方矩阵与配对表的直接追溯仅按同行引文计算。'+
      '<details><summary>查看四组引文的补充核验</summary><p>事后仅重查可用原区间增加的题，不跨段寻找新出处。没有任何有效区间的数量只统计完整命中的题。</p>'+
      table(['工作流','原无区间','归并后无区间','重查','原充分','归并后充分','共同题充分'],group.rows.map((x:Payload)=>[e(name(x.key)),x.before.noSpan,x.after.noSpan,x.changed.length,x.before.S,x.after.S,x.after.shared+'/'+group.same.length].map(String)))+
      '</details></div>');
  }
  get('summary').querySelectorAll('th')[4].textContent='完整命中';
  const rows=[...get('summary').querySelectorAll<HTMLTableRowElement>('tbody tr')];
  rows.forEach((r,i)=>{
    const a=s.arms[i],v=a.overall,flag=r.querySelector('td:last-child span')!;
    if(a.status==='partial_build')flag.textContent='预览有隔离项';
    if(a.key==='draft')flag.textContent='短行首稿，尚未编译';
    if(a.key==='free')flag.textContent='自由首稿，尚未复查';
    if(a.key==='indexed'&&a.status==='partial_build')flag.textContent='同一预览，仅取关联行';
    r.cells[4].innerHTML='<b>'+(100*v.rate).toFixed(1)+'%</b><small>'+v.H+' / '+v.n+'</small>';
    const after=p.placement?.rows.find((x:Payload)=>x.key===a.key)?.after.S;
    const count=document.createElement('small');
    count.className='citation-count';
    count.textContent='引文充分 · 同行 '+v.support.S+(after==null?'':'，含相邻 '+after)+' 题';
    r.cells[6].appendChild(count);
  });
  let which=0;
  function filter(){
    const selected=lenses[which].keys;
    document.querySelectorAll<HTMLButtonElement>('button[data-lens]').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.lens)===which)));
    const short:Record<string,string>={free:'自由首稿',draft:'轻量首稿',structure:'编译后',ordinary:'普通复查',product:'定向复查',indexed:'仅索引'};
    const order=(elements:HTMLElement[])=>{
      const byKey=new Map(elements.map((el,i)=>{
        const key=el.dataset.method??s.arms[i].key;
        el.dataset.method=key;
        el.hidden=!selected.includes(key);
        const title=el.querySelector('.short');
        if(title&&short[key])title.textContent=short[key];
        return [key,el];
      }));
      for(const key of selected){
        const item=byKey.get(key)!;
        item.parentElement!.append(item);
      }
    };
    order(rows);
    const matrix=get('heat');
    matrix.style.setProperty('--matrix-width',(180+selected.length*141)+'px');
    matrix.querySelectorAll('tr').forEach(tr=>order([...tr.cells].slice(1)));
    matrix.querySelector('table')?.classList.toggle('compact',selected.length<=4);
  }
  document.querySelectorAll<HTMLButtonElement>('button[data-lens]').forEach(b=>b.onclick=()=>{which=+b.dataset.lens!;filter()});
  new MutationObserver(filter).observe(get('heat'),{childList:true});
  filter();
  const effects=p.effects as Effect[],overall=effects.filter(x=>!x.dimension);
  const labeled=(x:Effect)=>name(x.from)+' → '+name(x.to);
  const options=overall.map((x,i)=>'<option value="'+i+'"'+(x.from==='ordinary'&&x.to==='product'?' selected':'')+'>'+e(labeled(x))+'</option>').join('');
  get('matrix').insertAdjacentHTML('beforebegin','<section id="effects"><div class="section-head"><h2>改动带来了什么</h2><select id="change-view" aria-label="选择消融对照">'+options+'</select></div><div class="paper"><div id="change-results"></div><div id="delivery"></div></div></section>');
  document.querySelector('header nav')?.insertAdjacentHTML('afterbegin','<a href="#effects">增益</a>');
  const metric=(title:string,delta:string)=>'<div><span>'+title+'</span>'+delta+'</div>';
  const fmt=(x:number)=>'<strong>'+signed(x)+'</strong>';
  const ids=(title:string,keys:string[],arm:string)=>'<div class="change-list"><b>'+title+'</b>'+(!keys.length?'无':keys.map(key=>
    '<button data-ref="'+e(key)+'" data-side="'+e(arm)+'" type="button">'+e(key)+'</button>').join(''))+'</div>';
  function update(){
    const x=overall[+get('change-view').value];
    const pair=p.changes.pairs.find((v:Payload)=>v.keys[0]===x.from&&v.keys[1]===x.to);
    const dims=effects.filter(y=>y.dimension&&y.from===x.from&&y.to===x.to);
    const intro='右侧减左侧。各项比例差用百分点表示。'+e(x.name)+'。';
    const robustness=x.same?'两份判读输入完全相同，分差只反映重复判读波动。':pair?
      '换序复核 '+pair.discordant+' 题，两票都认可的新增有 '+pair.gain+' 题、损失有 '+pair.loss+' 题，另有 '+pair.split+' 题两票不一致。按这两票的逐题净差范围为 '+signed(pair.min)+' 至 '+signed(pair.max)+' 题。':'';
    get('change-results').innerHTML='<p class="small-guide">'+intro+'</p><div class="stat-strip">'+
      metric('广度',tint(x.breadth))+metric('深度',tint(x.depth))+metric('八维等权准确性',tint(x.accuracy))+
      metric('净增命中项',fmt(x.gain.length-x.lost.length))+'</div>'+
      table(['维度','广度','深度','整条准确性','同行追溯','新增 / 失去'],dims.map(d=>[
        e(s.methodology.dimensions[d.dimension-1][0]),tint(d.breadth),tint(d.depth),tint(d.accuracy),tint(d.direct),d.gain.length+' / '+d.lost.length]))+
      '<p class="delta-note">'+robustness+' 选择题号可以对照评审原文。命中变化可能包含评审波动，准确性来自不同陈述样本。</p>'+
      ids('新增',x.gain,x.to)+ids('失去',x.lost,x.from);
  }
  get('change-view').onchange=update;
  get('change-results').onclick=ev=>{
    const b=(ev.target as Element).closest('button');
    if(!b?.dataset.ref)return;
    get('type').querySelector('button')!.click();
    get('clear').click();
    get('arm').value=String(s.arms.findIndex(a=>a.key===b.dataset.side));
    get('query').value=b.dataset.ref;
    get('query').dispatchEvent(new Event('input'));
    get('audit').scrollIntoView({block:'start'});
  };
  update();
  const delivery=p.audit.native as Payload[];
  get('delivery').innerHTML='<details><summary>查看原生构建、独立陈述和复查改动的准确性</summary>'+
    table(['路径','提交行','绑定记录','独立陈述','隔离','旅程','回读未还原'],['structure','ordinary','product'].map(key=>{
      const d=delivery.find(x=>x.key===key);
      return [e(name(key)),...(!d?['—','—','—','—','—','—']:[d.submitted,d.indexed,d.independent,d.quarantined,d.counts.journeys,d.unconfirmed.length].map(String))];
    }))+'<p>独立陈述有固定出处，未生成完整实体关联。隔离行没有计入已构建文档。上面可切换到仅关联记录的对照。</p>'+
    table(['工作流','复查增改行','完全正确','原抽样已核对'],Object.entries<Payload>(p.changes.changed).map(([k,v])=>[e(name(k)),String(v.changed),String(v.correct),String(v.reused)]))+'</details>';
  get('costTable').insertAdjacentHTML('beforebegin','<div class="paper cost-explain">本轮新增已计量 <b>'+number(p.cost.allNew)+'</b> Token，含作者 '+number(p.cost.author)+'、主评 '+number(p.cost.primaryReview)+'、补充核验 '+number(p.cost.supplement)+(p.cost.layout?'、引文排版补核 '+number(p.cost.layout):'')+'、另外隔离的校准复查 '+number(p.calibration?.gross??0)+'。旧参照 '+number(p.cost.reference)+' 未重复计入新增用量。下表为各路径的等价用量和含旧参照的主评账本，共享计划和首稿不可跨行相加。</div>');
}
