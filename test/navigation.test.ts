import type * as Wiki from '../shared/knowledge.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {analyzeNavigation} from '../src/navigation.ts';

const markup=`@if (shipment(); as row) {
  <h1>{{row.subject}}</h1>
  <div [innerHTML]="row.notes | transform | async"></div>
  <a [routerLink]="['/shipment', row.key, 'receive']">
    <i class="icon"></i> Receive
  </a>
}
<p>{{other()?.approval}}</p>`;

const component=`import {Component, inject} from '@angular/core';
import {ActivatedRoute} from '@angular/router';
import {combineLatest} from 'rxjs';
@Component({templateUrl:'./page.html'})
export class Detail {
  private readonly url=inject(ActivatedRoute);
  constructor(private transport: Transport, private labels: LabelService) {}
  ngOnInit(){
    const key = this.url.snapshot.params['trackingNumber'];
    combineLatest([this.labels.getAll(), this.transport.find(key)])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(([options, parcel])=>{
        this.other.set(options);
        this.shipment.set(parcel);
      });
  }
}`;

function analyze(ts:string=component,html:string=markup) {
  return analyzeNavigation(new Map([['src/feature/page.ts',ts],['src/feature/page.html',html]]));
}

test('导航保留绝对路径和实际菜单条件，区分同一入口的多条呈现路径',()=>{
  const {links}=analyze(component,`@if (permitted()) {
    <a routerLink="/parcel">Create</a>
  } @else {<a [routerLink]="['/parcel']">Review</a>}
  <a routerLink="/parcel/{{row.id}}">Inspect</a>`);
  assert.deepEqual(links.map(({source,label,target,conditions})=>[source,label,target,conditions]),[
    ['Detail','Create','/parcel',['permitted()']],
    ['Detail','Review','/parcel',['!(permitted())']],
    ['Detail','Inspect','/parcel/:id',[]]
  ]);
  assert.equal(links[0].conditionRefs[0].start,1);
  assert.equal(links[0].ref.start,2);
  const {links:[row]}=analyze();
  assert.equal(row.target,'/shipment/:key/receive');
  assert.equal(row.label,'Receive');
  assert.deepEqual(row.ref,{path:'src/feature/page.html',start:4,end:6,anchor:'routerLink'});
});

test('按 combineLatest 槽位对齐服务返回与实际显示，保留路径参数和模板证据',()=>{
  const {reads,gaps}=analyze();
  assert.deepEqual(gaps,[]);
  assert.equal(reads.length,1);
  const [read]=reads;
  assert.deepEqual([read.component,read.param,read.service,read.method],['Detail','trackingNumber','Transport','find']);
  assert.deepEqual(read.fields,['subject','notes']);
  assert.equal(read.ref.start,9);
  assert.equal(read.callRef.start,10);
  assert.deepEqual(read.viewRefs.map((x:Wiki.Payload)=>x.start),[14,1,2,3]);
  assert.ok(!read.fields.includes('key')); // passed into a link, not visible
});

test('支持直接订阅、路由 paramMap、普通字段和内联组件模板',()=>{
  const src=`@Component({template: \`
    <b>{{ model?.caption }}</b>\`})
    class Screen {
      constructor(private route:ActivatedRoute, private orderApi:Orders) {}
      ngOnInit(){
        this.orderApi.open(this.route.snapshot.paramMap.get('number')!)
          .subscribe({next: data => this.model = data});
      }
    }`;
  const {reads:[record]}=analyze(src,'');
  assert.equal(record.param,'number');
  assert.deepEqual(record.fields,['caption']);
  assert.equal(record.viewRefs[1].start,2);
  assert.equal(record.viewRefs[1].path,'src/feature/page.ts');
});

test('参数、订阅结果、绑定或模板断开时不猜测，无法跟踪的变换有缺口',()=>{
  for(const source of [
    component.replace('ActivatedRoute);','OtherToken);'),
    component.replace('find(key)','find(somethingElse)'),
    component.replace('set(parcel)','set(changed)'),
    component.replace('set(parcel)','set(options)'),
    component.replace('this.shipment.set(parcel);',''),
    component.replace('this.shipment.set(parcel);','this.shipment.set(parcel); this.shipment.set(options);'),
    component.replace('this.shipment.set(parcel);','parcel = replacement; this.shipment.set(parcel);'),
    component.replace('const key','let key')
  ]) assert.equal(analyze(source).reads.length,0);
  const remapped=analyze(component.replace('takeUntilDestroyed(this.destroyRef)','map(x => x[0])'));
  assert.equal(remapped.reads.length,0);
  assert.ok(remapped.gaps.length);
  assert.equal(analyze(component,markup.replace('shipment()','different()')).reads.length,0);
  assert.equal(analyze(component,'@if (shipment(); as row) { @for(row of others; track row.id){ {{ row.subject }} } }').reads.length,0);
  assert.equal(analyze(component,'@if (shipment(); as row) {<p [hidden]="row.hidden">x</p>}').reads.length,0);
});

test('不将动态 URL 或相对链接推测为绝对路径，不读取未给出的模板',()=>{
  const {links,gaps}=analyze(component,`<a [routerLink]="chooseRoute()">Dynamic</a>
     <a routerLink="relative">Relative</a>
     <a [routerLink]="['/part', getId()]">Nested</a>`);
  assert.equal(links.length,0);
  assert.equal(gaps.length,3);
  const missing=analyze(component.replace('./page.html','../other.html'));
  assert.equal(missing.links.length,0);
  assert.equal(missing.reads.length,0);
  assert.match(missing.gaps[0],/模板不可用/);
});

test('启动组件经模板承载菜单，未挂载的组件不作为入口，路由页独立可达',()=>{
  const files=new Map([
    ['client/main.ts',`import {bootstrapApplication as start} from '@angular/platform-browser';
      import {Shell as Root} from './shell';
      start(Root).catch(console.error);`],
    ['client/shell.ts',`@Component({templateUrl:'./shell.html',imports:[Panel]}) class Shell {}`],
    ['client/shell.html',`@if (ready()) {<nav-panel/>}`],
    ['client/menu.ts',`@Component({selector:'nav-panel',template:'<a routerLink="/intake">Create</a>'}) class Panel {}`],
    ['client/archive.ts',`@Component({template:'<a routerLink="/search">Browse</a>'}) class History {}`],
    ['client/other.ts',`@Component({selector:'nav-legacy',template:'<a routerLink="/legacy">Retired</a>'}) class Legacy {}`],
  ]);
  const routes=[{component:'History',path:'/archive',ref:{path:'client/routes.ts',start:10,end:11,anchor:'/archive'}}];
  function menus() {
    return Object.fromEntries(analyzeNavigation(files,routes).links.map(l=>[l.label,l]));
  }
  const {Create,Browse,Retired}=menus();
  assert.equal(Create.reachable,true);
  assert.equal(Create.bootstrap,true);
  assert.equal(Browse.bootstrap,false);
  assert.ok(Create.reachRefs.some((r:Wiki.Payload)=>r.path==='client/main.ts'));
  assert.ok(Create.reachRefs.some((r:Wiki.Payload)=>r.path==='client/shell.html'));
  assert.deepEqual(Create.conditions,['ready()']);
  assert.ok(Browse.reachRefs.some((r:Wiki.Payload)=>r.path==='client/routes.ts'));
  assert.equal(Retired.reachable,false);
  assert.deepEqual(Retired.reachRefs,[]);
  files.set('client/shell.html','<!-- <nav-panel/> -->');
  assert.equal(menus().Create.reachable,false);
  assert.equal(menus().Browse.reachable,true);
  files.set('client/shell.html','<nav-panel/>');
  files.delete('client/main.ts');
  assert.equal(menus().Create.reachable,false);
});

test('回查标识记录实际参数索引，展开或不唯一的参数不猜测',()=>{
  const read=(expr:string)=>analyze(component.replace('find(key)',expr)).reads[0];
  assert.equal(read('find(key)').argIndex,0);
  assert.equal(read('find(context,key)').argIndex,1);
  assert.equal(read('find(...context,key)').argIndex,null);
  assert.equal(read('find(key,key)'),undefined);
  assert.equal(read('find(other)'),undefined);
});

test('按钮经可追溯的 Router 注入跳转，保留宿主、按钮和方法位置',()=>{
  const menu=`import {Router as Nav} from '@angular/router';
    import {inject} from '@angular/core';
    @Component({templateUrl:'./page.html'})
    class Inventory {
      private router=inject(Nav);
      create(item:Item){this.router.navigate(['/items',item.code,'renew']);}
      leave(){return this.router.navigateByUrl('/summary');}
    }`;
  const files=new Map([['src/feature/page.ts',menu],
    ['src/feature/page.html','<button (click)="create(row())">Renew</button><button (click)="leave()">Leave</button>']]);
  const routes=[{component:'Inventory',path:'/stock',ref:{path:'client/routes.ts',start:10,end:11,anchor:'/stock'}}];
  const {links:[renew,leave]}=analyzeNavigation(files,routes);
  assert.equal(renew.sourceRoute,'/stock');
  assert.equal(renew.bootstrap,false);
  assert.equal(renew.target,'/items/:code/renew');
  assert.equal(renew.ref.path,'src/feature/page.html');
  assert.ok(renew.reachRefs.some((r:Wiki.Payload)=>r.anchor==='create' && r.start===6));
  assert.ok(renew.reachRefs.some((r:Wiki.Payload)=>r.anchor==='Router'));
  assert.equal(leave.target,'/summary');
  const ctor=menu.replace('private router=inject(Nav);','constructor(private router:Nav){}');
  files.set('src/feature/page.ts',ctor);
  assert.equal(analyzeNavigation(files,routes).links.length,2);
});

test('不连接相对路径、未知 Router、条件分支及多个目标',()=>{
  const menu=`import {Router} from '@angular/router';
    @Component({templateUrl:'./page.html'})
    class A {
      constructor(private r:Router){}
      go(){this.r.navigateByUrl('/summary');}
    }`;
  for(const altered of [
    menu.replace('@angular/router','fake-package'),
    menu.replace('this.r.navigate','if(ok) this.r.navigate'),
    menu.replace("'/summary'","'summary'"),
    menu.replace("'/summary'","flag ? '/up' : '/down'"),
    menu.replace('this.r.navigate',"this.r.navigate(['/other']); this.r.navigate"),
    menu.replace("navigateByUrl('/summary')","navigate(['/orders', this.first, this.second])")
  ]) assert.deepEqual(analyze(altered,'<button (click)="go()">Go</button>').links,[]);
});

test('有必传数据的子组件只从提供绑定的父模板进入，路由声明本身不能提供输入',()=>{
  const files=new Map([
    ['src/table.ts',`import {input as value} from '@angular/core';
      @Component({selector:'item-row',template:'<a routerLink="/order">Order</a>'})
      class Row { row=value.required<RowData>({alias:'item'}); }
      @Component({imports:[Row],templateUrl:'./table.html'}) class Table {}`],
    ['src/table.html','@for (r of rows; track r.key) { <item-row [item]="r" /> }']
  ]);
  const routes=['Row','Table'].map(component=>({component,path:'/'+component,
    ref:{path:'src/routes.ts',start:1,end:1,anchor:component}}));
  const target=()=>analyzeNavigation(files,routes).links[0];
  assert.equal(target().sourceRoute,'/Table');
  assert.match(target().conditions.join(),/rows/);
  assert.ok(target().reachRefs.some((r:Wiki.Payload)=>r.anchor==='required'));
  files.set('src/table.html','<item-row [row]="r" />');
  assert.equal(target().reachable,false);
});
