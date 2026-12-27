import type * as Wiki from '../shared/knowledge.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {analyzeReactive} from '../src/reactive.ts';

const code = `
import {Component, inject} from '@angular/core';
import {FormGroup, FormControl as Input, Validators as V} from '@angular/forms';
import {Router, ActivatedRoute} from '@angular/router';
@Component({ templateUrl:'./screen.html' })
export class ParcelPanel {
  constructor(private readonly api: ParcelClient, private readonly location:ActivatedRoute) {}
  nav = inject(Router);
  parcel = new FormGroup({
    carrier: new Input('', { validators: [V.required, V.maxLength(22)] }),
    itemCount: new Input(2),
  });
  badge = new Input(null);
  save(){
    const tracking = this.location.snapshot.params['trackingNo'];
    const payload = { ...this.parcel.value, color: this.badge.value };
    const result = tracking ? this.api.revise({...payload,tracking}) : this.api.dispatch(payload);
    result.pipe(takeUntilDestroyed()).subscribe({
      next: reply => this.nav.navigate(['/receipt/',reply.code]),
      error: reason => { this.problem.set(reason); this.busy.set(false); },
    });
  }
}`;
const template = `<custom-warning [message]="problem()" />
<form [formGroup]="parcel">
  <fieldset [disabled]="busy()">
    <label for="x">Carrier name</label>
    <input formControlName="carrier" id="x"/>
    <input formControlName="itemCount" placeholder="Packages">
    <input [formControl]="badge" placeholder="Color">
    <button type="button" (click)="save()">Dispatch parcel</button>
  </fieldset>
</form>`;
function analyze(ts:string=code,html:string=template) {
  const files=new Map([['src/screen.ts',ts], ['src/screen.html',html]]);
  return analyzeReactive(files);
}

test('reactive controls, declared defaults and validators link to original locations',()=>{
  const {forms,gaps}=analyze();
  assert.deepEqual(gaps,[]);
  const [f]=forms;
  assert.equal(f.component,'ParcelPanel');
  assert.equal(f.name,'parcel');
  assert.deepEqual(f.fields.map((a:Wiki.Payload)=>[a.field,a.label,a.grouped]),[
    ['carrier','Carrier name',true],['itemCount','Packages',true],['badge','Color',false]
  ]);
  assert.deepEqual(f.rules.map(r=>[r.field,r.kind,r.value]),[
    ['carrier','required',true],['carrier','maxLength',22]
  ]);
  assert.deepEqual(f.initial.map(r=>r.value),['',2,null]);
  assert.equal(f.submit!.label,'Dispatch parcel');
  assert.equal(f.submit!.fieldsetDisabled,'busy()');
  assert.equal(f.submit!.disabled,null);
  assert.equal(f.rootRef.start,2);
  assert.equal(f.submit!.ref.start,8);
  assert.ok(code.split('\n')[f.rules[1].ref.start-1].includes('V.maxLength'));
});

test('parameter dependent calls preserve the branch, payload and destination key',()=>{
  const [a,b]=analyze().forms[0].actions;
  assert.equal(a.call.method,'revise');
  assert.equal(a.call.service,'ParcelClient');
  assert.equal(a.condition.param,'trackingNo');
  assert.equal(a.condition.present,true);
  assert.equal(b.call.method,'dispatch');
  assert.equal(b.condition.present,false);
  assert.equal(b.success.target,'/receipt/:code');
  assert.equal(b.success.carry,'reply.code');
  assert.equal(a.failure.bindingRef.start,1);
  assert.equal(a.failure.bindingRef.path,'src/screen.html');
  assert.ok(code.split('\n')[a.groupValueRef.start-1].includes('this.parcel.value'));
  assert.deepEqual(a.groupValueRef,b.groupValueRef);
});

test('unknown conditions, activation sources or multiple buttons do not yield guessed actions',()=>{
  for(const source of [code.replace('tracking ?', 'enabled ?'),code.replace('ActivatedRoute)', 'OtherDependency)')]){
    const {forms,gaps}=analyze(source);
    assert.deepEqual(forms[0].actions,[]);
    assert.ok(gaps.length);
  }
  const duplicate=template.replace('</form>','<button (click)="other()">Other</button></form>');
  const f=analyze(code,duplicate).forms[0];
  assert.equal(f.submit,null);
  assert.deepEqual(f.actions,[]);
  assert.deepEqual(analyze(code.replace('screen.html','unknown.html')).forms,[]);
});

test('do not connect a removed or ambiguous output binding to a failure signal',()=>{
  for(const markup of [template.replace('problem()', 'unrelated()'), template+'<other-box [output]="problem()"/>']){
    const [action]=analyze(code,markup).forms[0].actions;
    assert.ok(action.failure.ref);
    assert.equal(action.failure.bindingRef,undefined);
  }
  const source=code.replace('this.problem.set(reason)','this.problem.set(reason.message)');
  assert.equal(analyze(source).forms[0].actions[0].failure.bindingRef,undefined);
});

test('unknown RxJS transformations do not attach the next response to the first request',()=>{
  const {forms,gaps}=analyze(code.replace('takeUntilDestroyed()', 'switchMap(() => unrelated())'));
  assert.ok(gaps.length);
  for(const action of forms[0].actions){
    assert.equal(action.success,null);
    assert.equal(action.failure,null);
  }
});

test('drop payload or target identity if the local object was mutated or navigation uses unrelated data',()=>{
  for(const source of [
    code.replace('const result','if (!flag) delete payload.carrier; const result'),
    code.replace('color:','carrier:'),
    code.replace('color: this.badge.value','...extra'),
    code.replace('this.parcel.value','this.unrelated.value'),
  ]){
    for(const x of analyze(source).forms[0].actions) assert.equal(x.groupValueRef,undefined);
  }
  for(const source of [
    code.replace('reply.code','unrelated.code'),
    code.replace('reply => this.nav','reply => enabled && this.nav'),
  ])assert.equal(analyze(source).forms[0].actions[0].success,null);
});

test('support inline templates, injected form builders, constructor assignment and route-based captions',()=>{
  const source=`import {Component,inject} from '@angular/core';
import {FormBuilder, Validators} from '@angular/forms';
import {ActivatedRoute} from '@angular/router';
@Component({template:\`
<form (ngSubmit)="run()" [formGroup]="form">
  <input formControlName="amount" placeholder="Units">
  @if(mode === 'special'){<input formControlName="discount">}
  <button type="submit" [disabled]="!form.valid">{{ caption }}</button>
</form>\`})
class Request {
  fb=inject(FormBuilder);
  source=inject(ActivatedRoute);
  processor=inject(Processor);
  constructor(){
    this.form = this.fb.group({ amount: [1, [Validators.required]] });
  }
  ngOnInit(){
    this.mode=this.source.snapshot.url.at(-1)!.path;
    this.caption=this.mode==='special' ? 'Send request' : 'Save for later';
  }
  run(){
    const req=this.mode==='special'?this.processor.submit(this.form.value):this.processor.store(this.form.value);
    req.subscribe(done=>log(done));
  }
}`;
  const {forms:[f],gaps}=analyze(source);
  assert.equal(f.fields.length,1);
  assert.ok(gaps.some(x=>x.includes('discount')));
  assert.equal(f.submit!.disabled,'!form.valid');
  assert.equal(f.initial[0].value,1);
  assert.equal(f.rules[0].kind,'required');
  assert.equal(f.rootRef.path,'src/screen.ts');
  assert.equal(f.rootRef.start,5);
  assert.equal(f.actions[0].success,null);
  assert.deepEqual(f.actions.map(x=>[x.label,x.condition.segment,x.condition.present]),[
    ['Send request','special',true],['Save for later','special',false]
  ]);
});
