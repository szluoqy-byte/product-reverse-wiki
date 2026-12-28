import type {Adapter,Model,Settings} from '../../shared/domain'
import type {SourceRow} from './Sources'
import {useRef} from 'react'
import {Plus} from 'lucide-react'
import {Alert,Field,modes,Spinner,Status,useAction,useApp} from './core'
import {busy,readiness,validBudget} from './workflow'

export interface Form {
  revision:number
  sources:SourceRow[]
  settings:Omit<Settings,'maxCalls'> & {maxCalls:number|''|null}
}

function Connection({form,change,editModel}:{
  form:Form;change:(patch:Partial<Form['settings']>)=>void;editModel:(model?:Model)=>void
}) {
  const {info,mutate}=useApp()
  const {model,connectionIssue}=readiness(form.sources,form.settings,info)
  const {modelId,localOnly}=form.settings
  const defaultModel=info.models.find(m=>m.id===info.defaultModel)
  const describe=(m:Model)=>m.name+' · '+m.model+(!m.enabled?'（已停用）':localOnly&&!m.local?'（非本机）':'')
  const test=useAction()
  const canTest=model?.enabled&&(!localOnly||model.local)
  const inUse=model&&info.jobs.some(j=>busy(j)&&j.modelName===model.name)
  return <div className="connection">
    <div className="split"><h3>模型连接</h3>
      <label className="check"><input type="checkbox" checked={localOnly} onChange={e=>change({localOnly:e.target.checked})}/>仅允许本机模型</label>
    </div>
    <div className="tool-row">
      {info.models.length?<select aria-label="选择模型连接" value={modelId} disabled={test.pending}
        onChange={e=>{test.setError('');change({modelId:e.target.value})}}>
        <option value="">系统默认{defaultModel?' · '+describe(defaultModel):'（未配置）'}</option>
        {modelId&&!model&&<option value={modelId} disabled>原连接不可用</option>}
        {info.models.map(m=><option key={m.id} value={m.id} disabled={!m.enabled||localOnly&&!m.local}>{describe(m)}</option>)}
      </select>:<span className="subtle">尚未添加模型，连接通过测试后即可下发。</span>}
      {model&&<button disabled={test.pending||inUse} title={inUse?'任务正在使用该连接':undefined} onClick={()=>editModel(model)}>编辑</button>}
      <button onClick={()=>editModel()} disabled={test.pending}><Plus/>添加连接</button>
    </div>
    {model&&<div className="inline model-meta">
      {connectionIssue?<Status tone="amber">{connectionIssue}</Status>:<Status tone="green">已通过测试</Status>}
      <small className="wrap">{model.endpoint}</small>
      {canTest&&!model.testedAt&&<button className="text" disabled={test.pending} onClick={()=>test.run(()=>
        mutate('test',{id:model.id,body:{revision:model.revision}},'连接测试通过'))}>
        {test.pending?<><Spinner/>测试中</>:'测试连接'}</button>}
    </div>}
    {canTest&&!model.testedAt&&<small>测试发送两次不含源码的请求，可能计费。</small>}
    <Alert message={test.error}/>
  </div>
}

export function Strategy({form,update,editModel}:{
  form:Form;update:(patch:Partial<Form>)=>void;editModel:(model?:Model)=>void
}) {
  const {settings:s,sources}=form
  const change=(patch:Partial<Form['settings']>)=>update({settings:{...s,...patch}})
  const limit=s.maxCalls!==null
  const previousLimit=useRef<number|''>('')
  return <section className="strategy panel">
    <h2>解析方式</h2>
    <div className="radios">
      {([['agent','调用模型，提取产品功能、条件、影响与旅程。'],
        ['static','在本机提取 Angular 页面或 OpenAPI 接口，无需模型。']] as const).map(([id,description])=>
        <label key={id} className="choice"><input type="radio" name="mode" checked={s.mode===id} onChange={()=>change({mode:id})}/>
          <span><strong>{modes[id]}</strong><small>{description}</small></span></label>)}
    </div>
    {s.mode==='static'?<>
      <h3>各仓库的解析器</h3>
      {!sources.length&&<small>添加代码仓库后，为每个仓库选择一种解析器。</small>}
      <div className="fields">{sources.map(row=><Field key={row.uid} label={row.key||'新仓库'}>
        <select value={row.adapter} onChange={e=>update({sources:sources.map(r=>r.uid===row.uid?{...r,adapter:e.target.value as Adapter}:r)})}>
          <option value="source" disabled>请选择解析器</option><option value="angular">Angular 页面与路由</option><option value="openapi">OpenAPI 接口契约</option>
        </select></Field>)}</div></>:<>
      <Connection form={form} change={change} editModel={editModel}/>
      <h3>复查与请求限制</h3>
      <div className="fields three">
        <Field label="复查轮数">
          <select value={s.rounds} onChange={e=>change({rounds:Number(e.target.value)})}>
            {[0,1,2,3].map(n=><option key={n} value={n}>{n?n+' 轮':'不复查'}</option>)}
          </select>
        </Field>
        <Field label="并行请求数">
          <select value={s.parallel} onChange={e=>change({parallel:Number(e.target.value)})}>
            {[1,2,3,4,5,6,7,8].map(n=><option key={n} value={n}>{n}</option>)}
          </select>
        </Field>
        <div className="field">
          <label htmlFor="budget">每次任务请求上限</label>
          <div className="inline budget">
            <select id="budget" value={limit?'custom':'none'} onChange={e=>{
              const custom=e.target.value==='custom'
              if(!custom)previousLimit.current=s.maxCalls??''
              change({maxCalls:custom?previousLimit.current:null})
            }}>
              <option value="none">不限次数</option><option value="custom">自定义</option>
            </select>
            {limit&&<input type="number" required aria-label="请求次数上限" aria-invalid={!validBudget(s.maxCalls)}
              min={1} max={1000} placeholder="1–1000" value={s.maxCalls??''}
              onChange={e=>change({maxCalls:e.target.value===''?'':Number(e.target.value)})}/>}
          </div>
        </div>
      </div>
      <small>实际并行数受连接上限约束。{limit?'请求上限为 1 至 1000 的整数。':'不限次数时，请求量和费用取决于代码规模与复查轮数。'}</small>
    </>}
  </section>
}
