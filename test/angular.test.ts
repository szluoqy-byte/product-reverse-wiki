import type * as Wiki from '../shared/knowledge.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import {analyzeAngular} from '../src/angular.ts';

const schema = `
  import {required as mandatory, maxLength, schema} from '@angular/forms/signals';
  export const bookSchema = schema(p => {
    mandatory(p.title);
    maxLength(p.title, 40);
  });
`;
const component = `
  import {bookSchema as rules} from './rules';
  import {form} from '@angular/forms/signals';
  @Component({templateUrl:'./edit.html'})
  class EditBook {
    api = inject(BookService);
    router = inject(Router);
    book = signal({title:'',id:null,author:load()});
    edit = form(this.book,rules,{submission:{action: async () => {
      try {
        await firstValueFrom(this.api.save(this.book()));
        this.back();
      } catch (error) { this.warning.set(String(error)); }
    }}});
    back() { this.router.navigate(['/books',this.book().id]); }
  }
`;
const template = `@if (warning()) { <div class="alert">{{warning()}}</div> }
<button type="submit">Other</button>
<form [formRoot]="edit">
  <label for="t">Title</label>
  <input id="t" [formField]="edit.title">
  <button type="submit" [disabled]="edit().invalid()">Save</button>
</form>`;

function sample() {
  return new Map([
    ['src/edit.ts',component], ['src/edit.html',template], ['src/rules.ts',schema],
    ['src/service.ts',`
      class BookService {
        http = inject(HttpClient);
        base = environment.REST_API_URL + 'books';
        save(book:Book) {
          const id = book.id;
          const url = environment.REST_API_URL + \`books/\${id}\`;
          return this.http.put<Book>(url,book);
        }
        remove(bookId:number) { return this.http.delete(this.base + '/' + bookId); }
        unknown() { return this.http.post(computePath(),{}); }
      }`],
  ]);
}

test('expand imported child arrays, retaining both routes and ancestor evidence', () => {
  const {routes, gaps} = analyzeAngular(new Map([
    ['src/main.ts',"import {routes} from './app.routes'; provideRouter(routes);"],
    ['src/app.routes.ts',`
      import {children} from './books';
      export const routes: Routes = [
        {path:'books/:id',children:[...children],canActivate:[guard]},
        {path:'draft',component:EditBook},
        {path:computePath(),component:EditBook},
      ];`],
    ['src/books.ts',"export const children=[{path:'edit',component:EditBook}];"],
    ['src/unused.ts',"export const unusedRoutes=[{path:'ghost',component:Never}];"],
  ]));
  assert.deepEqual(routes.map(r=>r.path),['/books/:id','/books/:id/edit','/draft']);
  assert.deepEqual(routes[1].conditions,['[guard]']);
  assert.equal(routes[1].parents.length,2);
  assert.equal(routes[1].ref.path,'src/books.ts');
  assert.equal(routes[2].component,routes[1].component);
  assert.ok(gaps.some(g=>g.includes('动态路由')));
});

test('cyclic route spreads and missing references leave gaps', () => {
  const {gaps,routes}=analyzeAngular(new Map([['app.routes.ts',
    "const routes=[...routes,...missing,{path:'known',component:Here}];"]]));
  assert.equal(gaps.length,2);
  assert.equal(routes[0].path,'/known');
});

test('follow TS aliases in memory, locate linked controls, initial values and submission branches', () => {
  const files=sample();
  files.set('src/copy.ts',component.replace('class EditBook','class Duplicate'));
  const read = ts.sys.readFile, exists = ts.sys.fileExists;
  const forbid = () => assert.fail('TypeScript reached the host filesystem');
  let forms;
  try {
    ts.sys.readFile = ts.sys.fileExists = forbid;
    ({forms}=analyzeAngular(files));
  } finally {
    ts.sys.readFile = read;
    ts.sys.fileExists = exists;
  }
  const [edit,another]=forms;
  assert.equal(edit.schema,'bookSchema');
  assert.deepEqual(edit.schemaRef,another.schemaRef);
  assert.deepEqual(edit.rules.map((r:Wiki.Payload)=>[r.kind,r.value,r.ref.start]),[['required',true,4],['maxLength',40,5]]);
  assert.deepEqual(edit.initial.map((r:Wiki.Payload)=>[r.field,r.value]),[['title',''],['id',null]]);
  assert.equal(edit.fields[0].label,'Title');
  assert.equal(edit.fields[0].ref.start,5);
  assert.equal(edit.rootRef!.start,3);
  assert.equal(edit.submit!.label,'Save');
  assert.equal(edit.submit!.disabled,'edit().invalid()');
  assert.equal(edit.call!.method,'save');
  assert.equal(edit.call!.service,'BookService');
  assert.equal(edit.success!.target,'/books/:id');
  assert.match(edit.failure!.expression,/warning.set/);
  assert.equal(edit.alert!.expression,'warning()');
});

test('do not invent a required field after validation is removed, shadowed, or conditional', () => {
  for (const replacement of ['', 'function mandatory(){} mandatory(p.title);',
    'if (flag) mandatory(p.title);','mandatory(p.title,{when:condition});']) {
    const files = sample();
    files.set('src/rules.ts',schema.replace('mandatory(p.title);',replacement));
    assert.deepEqual(analyzeAngular(files).forms[0].rules.map((r:Wiki.Payload)=>r.kind),['maxLength']);
  }
});

test('a missing binding, removed navigation or ambiguous button cannot become a successful branch', () => {
  const files=sample();
  files.set('src/edit.html',template.replace('="edit"','="somethingElse"'));
  files.set('src/edit.ts',component.replace('this.back();','if(allowed) this.back();'));
  const result=analyzeAngular(files);
  assert.equal(result.forms[0].success,null);
  assert.equal(result.forms[0].submit,null);
  assert.deepEqual(result.forms[0].fields,[]);
  files.set('src/edit.html',template.replace('</form>','<button type="submit">Second</button></form>'));
  assert.equal(analyzeAngular(files).forms[0].submit,null);
  files.set('src/edit.html',template+template);
  assert.equal(analyzeAngular(files).forms[0].alert,null);
  files.delete('src/rules.ts');
  assert.equal(analyzeAngular(files).forms.length,0);
});

test('derive client URL templates without evaluating unknown expressions', () => {
  const {calls,gaps}=analyzeAngular(sample());
  assert.deepEqual(calls.map(c=>[c.method,c.verb,c.path]),[
    ['save','PUT','/books/{id}'], ['remove','DELETE','/books/{bookId}'], ['unknown','POST',null],
  ]);
  assert.ok(gaps.some(g=>g.includes('动态 HTTP')));
});

test('literal lazy exports, nested roots sharing paths and inherited guards resolve without importing code',()=>{
  const files=new Map([
    ['src/app.routes.ts',`
      import {check} from './policy';
      export const routes: Routes = [
        {path:'ship',canActivate:[check],loadChildren:()=>import('./child')},
        {path:'other',loadComponent:()=>import('./views').then(({Details: View})=>View)},
        {path:'dynamic',loadComponent:()=>import(choose())},
        {path:'unbound',loadComponent:()=>import('./views').then(m=>other.Details)}
      ];`],
    ['src/policy.ts',`export const check=()=>state.ready || router.createUrlTree(['/pick','scope']);`],
    ['src/child.ts',`const routes=[
      {path:'',loadComponent:()=>import('./views')},
      {path:':code',loadComponent:()=>import('./views').then(m=>m.Details)}
    ]; export default routes;`],
    ['src/views.ts',"export default class NewView {} export class Details {} throw Error('do not run');"]
  ]);
  const {routes,gaps}=analyzeAngular(files);
  assert.deepEqual(routes.filter(r=>r.component).map(r=>[r.path,r.component]),[
    ['/ship','NewView'],['/ship/:code','Details'],['/other','Details']
  ]);
  const detail=routes.find(r=>r.path==='/ship/:code')!;
  assert.equal(detail.ref.path,'src/child.ts');
  assert.equal(detail.componentRef.path,'src/views.ts');
  assert.equal(detail.parents[0].path,'src/app.routes.ts');
  assert.equal(detail.guardRefs[0].path,'src/policy.ts');
  assert.match(detail.conditions[0],/state\.ready/);
  assert.deepEqual(detail.guardRedirects,['/pick/scope']);
  assert.equal(gaps.filter(g=>g.includes('懒加载组件')).length,2);
  files.delete('src/views.ts');
  assert.equal(analyzeAngular(files).routes.filter(r=>r.component).length,0);
});

test('constructor client, wrapped body, response projection and registered URL rewrite work with renamed bindings',()=>{
  const files=new Map([
    ['src/bootstrap.ts',`import {provideHttpClient, withInterceptors} from '@angular/common/http';
      import {rewrite} from './http';
      provideHttpClient(withInterceptors([rewrite]));`],
    ['src/http.ts',`export const rewrite: HttpInterceptorFn=(event,forward)=>{
        const changed = event.clone({url: \`https://warehouse.example/v2\${event.url}\`});
        return forward(changed);
      };`],
    ['src/transport.ts',`
      import {HttpClient} from '@angular/common/http';
      import {map as select} from 'rxjs/operators';
      class Inventory {
        constructor(private readonly api: HttpClient){}
        replace(part: Item) {
          return this.api.put(\`/parts/\${part.barcode}\`,{ item: part }).pipe(select(envelope=>envelope.saved));
        }
        read(code: string) { return this.api.get(\`/parts/\${code}\`); }
        both(a:string,b:string) {
          return this.api.post('/collection',{a,b}).pipe(select(result=>result.a),select(r=>r.b));
        }
        unknown() { return this.api.get(\`/parts/\${dynamic()}\`); }
      }`]
  ]);
  const {calls,bases}=analyzeAngular(files);
  assert.equal(bases.length,1);
  assert.equal(bases[0].url,'https://warehouse.example/v2');
  assert.equal(bases[0].registrationRef.path,'src/bootstrap.ts');
  assert.equal(calls[0].baseRef.path,'src/http.ts');
  assert.equal(calls[0].baseKey,'relative');
  assert.equal(calls[0].path,'/parts/{barcode}');
  assert.equal(calls[0].bodyKey,'item');
  assert.equal(calls[0].unwrapKey,'saved');
  assert.equal(calls[0].unwrapRef.path,'src/transport.ts');
  assert.equal(calls[1].path,'/parts/{code}');
  assert.equal(calls[2].bodyKey,null);
  assert.equal(calls[2].unwrapKey,null);
  assert.equal(calls[3].path,null);
  const variant=files.get('src/http.ts')!;
  files.set('src/http.ts',variant.replace('forward(changed)','forward(event)'));
  assert.equal(analyzeAngular(files).bases.length,0);
  files.set('src/http.ts',variant!);
  files.delete('src/bootstrap.ts');
  assert.deepEqual(analyzeAngular(files).bases,[]);
});

test('qualified service URL follows actual imported configuration, rejects runtime values',()=>{
  const files=new Map([
    ['env.ts',`export const settings={services:'https://scoped.example/office/'};`],
    ['unused.ts',`export const settings={services:'https://unused.example/'};`],
    ['warehouse.ts',`import {settings as cfg} from './env';
      class Warehouse {
        link=inject(HttpClient);
        root=cfg.services+'products';
        edit(key:string){return this.link.patch(this.root+'/'+key,{});}
      }`],
  ]);
  const {calls,bases}=analyzeAngular(files);
  assert.deepEqual(bases.map(b=>b.url),['https://scoped.example/office/']);
  assert.equal(calls[0].baseKey,'cfg.services');
  assert.equal(calls[0].path,'/products/{key}');
  assert.equal(calls[0].baseRef.path,'env.ts');
  files.set('env.ts','export const settings={services:external()};');
  assert.equal(analyzeAngular(files).calls[0].path,null);
  assert.equal(analyzeAngular(files).bases.length,0);
});


test('guard inheritance is limited to descendants and cannot imply an account role',()=>{
  const {routes}=analyzeAngular(new Map([
    ['tree.ts',`const entitled=()=> policy.allowed || router.parseUrl('/onboarding');
      const routes=[{path:'cart',component:Cart,canActivateChild:[entitled],
                     children:[{path:':nr',component:Line}]}];`],
  ]));
  assert.deepEqual(routes[0].conditions,[]);
  assert.equal(routes[1].guardRefs[0].path,'tree.ts');
  assert.deepEqual(routes[1].guardRedirects,['/onboarding']);
  assert.match(routes[1].conditions[0],/policy.allowed/);
});

test('HTTP injection accepts imported aliases, excludes unrelated same-name packages',()=>{
  const {calls}=analyzeAngular(new Map([
    ['source.ts',`import {HttpClient as Connector} from '@angular/common/http';
      import {HttpClient} from 'unrelated';
      class Shipping {
        constructor(private transport: Connector, private strange: HttpClient) {}
        track(code:string){return this.transport.get('/shipment/'+code);}
        other(){return this.strange.get('/shadow');}
      }`],
  ]));
  assert.deepEqual(calls.map(x=>x.path),['/shipment/{code}']);
});

test('forwarded service arguments and URL values need declaration identity, not matching names',()=>{
  const {calls}=analyzeAngular(new Map([['http.ts',`
    class Delivery {
      constructor(private readonly remote:HttpClient){}
      send(data:Record) { return this.remote.post('/s', {message:data}); }
      dropped(data:Record) { return this.remote.post('/s', {message:{}}); }
      alias(data:Record) { const swapped=data; return this.remote.post('/s', {message:swapped}); }
      reset(data:Record) { data={}; return this.remote.post('/s', {message:data}); }
      mutate(data:Record) { data.code=0; return this.remote.post('/s', {message:data}); }
      update(first:string, pack:Record) {
        return this.remote.put(\`/s/\${first}/\${pack.pin}\`, {pack});
      }
      lookup(renamed:string) { return this.remote.get(\`/s/\${renamed}\`); }
      altered(other:string) { const renamed='different'; return this.remote.get(\`/s/\${renamed}\`); }
      revised(renamed:string) { renamed='different'; return this.remote.get(\`/s/\${renamed}\`); }
      direct(path:string, payload:Record) { return this.remote.put('/s/'+path,payload); }
    }
  `]]));
  const byName=Object.fromEntries(calls.map(x=>[x.method,x]));
  assert.equal(byName.send.payloadIndex,0);
  for(const key of ['dropped','alias','reset','mutate']) {
    assert.equal(byName[key].bodyKey,'message');
    assert.equal(byName[key].payloadIndex,null);
  }
  assert.equal(byName.update.payloadIndex,1);
  assert.deepEqual(byName.update.pathParamIndexes,[0,1]);
  assert.deepEqual(byName.update.pathParamFields,[null,'pin']);
  assert.deepEqual(byName.lookup.pathParamIndexes,[0]);
  assert.deepEqual(byName.altered.pathParamIndexes,[null]);
  assert.deepEqual(byName.revised.pathParamIndexes,[null]);
  assert.equal(byName.direct.payloadIndex,1);
  assert.deepEqual(byName.direct.pathParamIndexes,[0]);
});
