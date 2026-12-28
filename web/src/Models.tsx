import {modelTimeoutSeconds,type Model} from '../../shared/domain'
import React, {useState} from 'react'
import {Link2, Plus, Trash2} from 'lucide-react'
import {Actions, Alert, busy, Dialog, Empty, Field, Spinner, Status, time, useAction, useApp} from './core'

export function ModelDialog({model,onClose,onSaved}:{model?:Model|null;onClose:()=>void;onSaved?:(model:Model)=>void}) {
  const {mutate,info,notify}=useApp()
  const [saved,setSaved]=useState(model)
  const [form,set]=useState(()=>({
    name:model?.name??'',model:model?.model??'',endpoint:model?.endpoint??'',
    apiKey:'',clearKey:false,parallel:String(model?.parallel??2),timeout:String(model?.timeout??modelTimeoutSeconds.default),
    enabled:model?.enabled??true,makeDefault:!info.defaultModel||model?.id===info.defaultModel
  }))
  const {run,error,pending}=useAction()
  const bind=(key:"name"|"model"|"apiKey"|"endpoint"|"timeout"|"parallel")=>({value:form[key],onChange:(e:React.ChangeEvent<HTMLInputElement>)=>set({...form,[key]:e.target.value})})
  const box=(k:"enabled"|"clearKey"|"makeDefault")=>({checked:form[k],onChange:(e:React.ChangeEvent<HTMLInputElement>)=>set({...form,[k]:e.target.checked})})
  const submit=(e:React.FormEvent<HTMLFormElement>)=>{
    e.preventDefault()
    const test=e.nativeEvent instanceof SubmitEvent&&e.nativeEvent.submitter instanceof HTMLButtonElement&&e.nativeEvent.submitter.value==='test'
    run(async()=>{
      const fresh=await mutate('saveModel',{body:{...form,id:saved?.id,revision:saved?.revision,
        timeout:Number(form.timeout),parallel:Number(form.parallel)}})
      setSaved(fresh)
      set(old=>({...old,apiKey:'',clearKey:false}))
      if(test) {
        try { await mutate('test',{id:fresh.id,body:{revision:fresh.revision}},'工具调用和 JSON 输出均已通过测试') }
        catch(e) { throw Error('已保存连接。'+(e instanceof Error?e.message:String(e))) }
      }
      if(!test)notify(fresh.testedAt||!fresh.enabled?'已保存模型连接':'已保存连接，测试通过后可用于解析')
      onSaved?.(fresh)
      onClose()
    })
  }
  return <Dialog title={saved?'编辑模型连接':'添加模型连接'} onClose={onClose} busy={pending} wide>
    <form onSubmit={submit}>
      <fieldset disabled={pending}>
      <div className="fields">
        <Field label="连接名称 *"><input {...bind('name')} data-focus required maxLength={100} placeholder="例如 内网代码模型"/></Field>
        <Field label="模型 ID *"><input {...bind('model')} required maxLength={200} placeholder="服务端提供的模型名称"/></Field>
      </div>
      <Field label="服务地址 *" hint="填写兼容 OpenAI Chat Completions 的 HTTP 或 HTTPS 地址，包含版本前缀。">
        <input type="url" {...bind('endpoint')} required placeholder="http://127.0.0.1:11434/v1" autoComplete="off"/>
      </Field>
      {/^http:\/\//i.test(form.endpoint.trim())&&<Alert tone="warn" message="HTTP 会明文传输请求内容和 API Key，请仅在可信网络中使用。"/>}
      <Field label="API Key（可选）" hint="凭据保存在本机独立文件中，不随知识库导出。">
        <input type="password" {...bind('apiKey')} disabled={form.clearKey} autoComplete="new-password"
          maxLength={4096} placeholder={saved?.hasKey?'已保存，留空保持不变':'无需鉴权的服务可留空'}/>
      </Field>
      {saved?.hasKey&&!form.clearKey&&saved.endpoint!==form.endpoint.trim()&&!form.apiKey&&<small className="caution">更换服务地址时，请重新输入 API Key 或清除原凭据。</small>}
      {saved?.hasKey&&<label className="check"><input type="checkbox" {...box('clearKey')} onChange={e=>set({...form,apiKey:'',clearKey:e.target.checked})}/>清除已保存的 API Key</label>}
      <div className="tool-row">
        <label className="check"><input type="checkbox" {...box('enabled')}/>启用连接</label>
        {form.enabled&&!info.defaultModel&&<small>将作为默认连接</small>}
        {form.enabled&&info.defaultModel&&info.defaultModel!==saved?.id&&<label className="check"><input type="checkbox" {...box('makeDefault')}/>设为默认</label>}
      </div>
      <details className="details parameters">
        <summary>超时与并发限制　{form.timeout} 秒 · 最多 {form.parallel} 个并行请求</summary>
        <div className="fields">
          <Field label="单次请求超时（秒）" hint={`默认 ${modelTimeoutSeconds.default} 秒，可设 ${modelTimeoutSeconds.min} 至 ${modelTimeoutSeconds.max} 秒`}>
            <input type="number" min={modelTimeoutSeconds.min} max={modelTimeoutSeconds.max} required {...bind('timeout')}/>
          </Field>
          <Field label="最大并行请求数"><input type="number" min="1" max="8" required {...bind('parallel')}/></Field>
        </div>
      </details>
      {form.enabled&&<p className="subtle">测试会发送两次不含源码的请求，验证工具调用和 JSON 输出，可能计费。</p>}
      </fieldset>
      <Alert message={error}/>
      <div className="actions">
        <button type="button" disabled={pending} onClick={onClose}>取消</button>
        <button type="submit" value="save" disabled={pending} className={form.enabled?'':'primary'}>保存连接</button>
        {form.enabled&&<button type="submit" value="test" disabled={pending} className="primary">{pending&&<Spinner/>}保存并测试</button>}
      </div>
    </form>
  </Dialog>
}

export function Models() {
  const {info,mutate}=useApp()
  const [dialog,setDialog]=useState<{type:"remove";model:Model}|{type?:never;model?:Model}|null>(null)
  const {pending,error,setError,run}=useAction()
  const [testing,setTesting]=useState('')
  const close=()=>{setDialog(null);setError('')}
  const add=<button className="primary" onClick={()=>setDialog({})}><Plus/>添加模型连接</button>
  const act=(m:Model,action:"default"|"remove"|"test")=>run(async()=>{
    setTesting(action==='test'?m.id:'')
    const msg={test:'已通过工具调用和 JSON 输出测试',default:'已设为默认连接',remove:'连接已删除'}[action]
    await mutate(action,{id:m.id,body:{revision:m.revision}},msg)
    close()
  })
  return <>
    <div className="title-line"><h1>模型连接</h1>{info.models.length>0&&add}</div>
    {dialog?.type!=='remove'&&<Alert message={error}/>}
    {!info.models.length?<Empty icon={Link2} title="尚未配置模型" actions={add}>
      全产品解析需要支持工具调用的模型。静态提取和阅读无需模型。
    </Empty>:<>
    <p className="subtle">全产品解析需要通过测试的连接。测试将发送两次不含源码的请求，可能计费。</p>
    <div className="table-wrap list-table model-table"><table><thead><tr><th>连接名称</th><th>模型与地址</th><th>状态</th><th>操作</th></tr></thead>
    <tbody>{info.models.map(m=>{
      const inUse=info.jobs.some(job=>busy(job)&&job.modelName===m.name)
      const bound=info.libraries.filter(l=>l.settings.modelId===m.id)
      return <tr key={m.id}>
      <td><strong>{m.name}</strong>{m.id===info.defaultModel&&<small className="accent">系统默认</small>}</td>
      <td data-label="模型与地址"><span className="wrap">{m.model}</span><small className="wrap">{m.endpoint}</small><small>{m.local?'本机':'远程'} · 超时 {m.timeout} 秒 · 并行上限 {m.parallel}</small></td>
      <td data-label="连接状态">{!m.enabled?<Status>已停用</Status>:m.testedAt?<Status tone="green">已通过测试</Status>:<Status tone="amber">待测试</Status>}
        {m.testedAt&&<small>{time(m.testedAt)}</small>}</td>
      <td className="ops"><div className="row-actions flex-wrap">
        {m.enabled&&<button className="text" title="发送两次不含源码的请求，可能计费" disabled={pending} onClick={()=>act(m,'test')}>{pending&&testing===m.id?<Spinner/>:null}测试</button>}
        {m.enabled&&m.id!==info.defaultModel&&<button className="text" disabled={pending} onClick={()=>act(m,'default')}>设为默认</button>}
        <button className="small" disabled={inUse||pending} title={inUse?'当前有任务使用此连接':undefined} onClick={()=>setDialog({model:m})}>编辑</button>
        <button className="icon-btn" disabled={pending||inUse||!!bound.length} title={inUse?'解析任务正在使用该连接':bound.length?'请在新建任务中更换连接并设为本库默认 · '+bound.map(l=>l.name).join('、'):'删除连接'} aria-label={'删除连接 '+m.name} onClick={()=>{setError('');setDialog({type:'remove',model:m})}}><Trash2/></button>
      </div>{inUse?<small>任务正在使用</small>:bound.length>0&&<small className="wrap" title={bound.map(l=>l.name).join('、')}>{bound.length} 个库指定此连接</small>}</td>
    </tr>})}</tbody></table></div></>}
    {dialog&&(dialog.type==='remove'?<Dialog title="删除连接" busy={pending} onClose={close}>
      <p>确认删除「{dialog.model.name}」及保存在本机的凭据？已发布的版本仍可阅读。</p>
      <Alert message={error}/>
      <Actions danger submit="确认删除" onClose={close} busy={pending} onSubmit={()=>act(dialog.model,'remove')}/>
    </Dialog>:<ModelDialog model={dialog.model} onClose={close}/>)}
  </>
}
