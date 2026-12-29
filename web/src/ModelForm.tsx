import {useEffect,useRef,useState,type FormEvent} from 'react'
import {useQuery} from '@tanstack/react-query'
import {environmentModelId,modelRuntime,type Model,type ModelDetail} from '../../shared/domain'
import {Actions,api,Dialog,Spinner,useAction,useApp} from './core'

export const runtimeFields=[
  {id:'parallel',label:'模型请求并发上限',help:'解析和连接测试共用，范围为 1 至 16。'},
  {id:'maxRetries',label:'请求重试次数',help:'临时故障可重试 0 至 5 次。限流单独退避。'},
  {id:'timeout',label:'请求超时（秒）',help:'单次解析请求可等待 5 至 600 秒。'},
  {id:'maxTokens',label:'单次输出上限',help:'可设 1024 至 131072 个 Token，留空沿用服务端设置。'}
] as const
type RuntimeDraft=Record<keyof typeof modelRuntime,string>
const mask='••••••••'

function parseHeaders(text:string):Record<string,string>
function parseHeaders(text:string,saved:ModelDetail['headers']):ModelDetail['headers']
function parseHeaders(text:string,saved?:ModelDetail['headers']){
  let value:unknown
  try {value=JSON.parse(text.trim()||'{}')}catch {throw Error('自定义 Header 必须是有效的 JSON 对象。')}
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error('自定义 Header 必须是值为字符串的 JSON 对象。')
  const masked=new Set(Object.entries(saved??{}).filter(([,v])=>v===null).map(([k])=>k.toLowerCase()))
  return Object.fromEntries(Object.entries(value).map(([name,item])=>{
    if(typeof item!=='string')throw Error('自定义 Header 必须是值为字符串的 JSON 对象。')
    if(!item.includes('•'))return [name,item]
    if(item!==mask||!masked.has(name.trim().toLowerCase()))throw Error('请保留完整掩码，或为新增、修改的 Header 填写完整的值。')
    return [name,null]
  }))
}

function parseParameters(text:string):Record<string,unknown>{
  try {
    const value=JSON.parse(text.trim()||'{}')
    if(value&&typeof value==='object'&&!Array.isArray(value))return value
  }catch { /* Never echo pasted text in a parser error. */ }
  throw Error('自定义请求参数须为有效的 JSON 对象。')
}

interface Props {onClose:()=>void;onSaved?:(model:Model)=>void}
export function ModelDialog({model,...props}:Props & {model?:Model|null}){
  if(!model)return <ConfigurationForm {...props}/>
  return <SavedModel key={model.id} id={model.id} {...props}/>
}

function SavedModel({id,...props}:Props & {id:string}){
  const {data,error,refetch,isFetching}=useQuery({
    queryKey:['model',id],queryFn:({signal})=>api('model',{id},signal),gcTime:0
  })
  if(!data)return <Dialog title="编辑模型配置" onClose={props.onClose}>
    {error&&!isFetching?<p role="alert">{error.message} <button className="text" onClick={()=>refetch()}>重新加载</button></p>:
      <p role="status">正在读取模型配置…</p>}
    <Actions onClose={props.onClose} submit={null}/>
  </Dialog>
  return <ConfigurationForm model={data} {...props}/>
}

function ConfigurationForm({model,onClose,onSaved}:Props & {model?:ModelDetail}){
  const {info,mutate,notify}=useApp()
  const environment=model?.id===environmentModelId
  const savedHeaders=model?.hasHeaders?JSON.stringify(model.headers,(_,v)=>v===null?mask:v,2):''
  const savedParams=model?.parameterCount?JSON.stringify(model.requestParameters,null,2):''
  const [value,setValue]=useState(()=>({
    name:model?.name??'',endpoint:model?.endpoint??'',model:model?.model??'',apiKey:'',
    headers:savedHeaders,requestParameters:savedParams,stream:!!model?.stream,clearKey:false
  }))
  const [runtime,setRuntime]=useState<RuntimeDraft>(()=>({
    parallel:String(model?.parallel??''),timeout:String(model?.timeout??''),
    maxRetries:String(model?(model.maxRetries??modelRuntime.maxRetries.default):''),maxTokens:String(model?.maxTokens??'')
  }))
  const [enabled,setEnabled]=useState(model?.enabled??true)
  const [makeDefault,setDefault]=useState(!info.defaultModel||info.defaultModel===model?.id)
  const [result,setResult]=useState<{ok:boolean;message:string;receipt?:string}>()
  const [testing,setTesting]=useState(false)
  const {pending,run,error,setError}=useAction()
  const locked=pending||testing
  const name=value.name.trim()||Array.from(value.model.trim()).slice(0,100).join('')
  const overrides=!!(savedHeaders||savedParams)
  const feedback=useRef<HTMLParagraphElement>(null)
  useEffect(()=>{feedback.current?.scrollIntoView({block:'nearest'})},[result,error])
  const alwaysDefault=!info.defaultModel||info.defaultModel===model?.id
  const update=(patch:Partial<typeof value>)=>{
    setValue(old=>({...old,...patch}))
    if(patch.name===undefined)setResult(undefined)
    setError('')
  }
  function connection(){
    const {endpoint,model,apiKey,stream}=value
    return {endpoint,name,model,apiKey,stream,requestParameters:parseParameters(value.requestParameters),
      parallel:Number(runtime.parallel||modelRuntime.parallel.default),
      timeout:Number(runtime.timeout||modelRuntime.timeout.default),
      maxRetries:Number(runtime.maxRetries||modelRuntime.maxRetries.default),
      maxTokens:runtime.maxTokens?Number(runtime.maxTokens):null}
  }
  async function test(form:HTMLFormElement|null){
    if(locked||(!model&&!form?.reportValidity()))return
    setTesting(true)
    setError('')
    setResult(undefined)
    try {
      const response=model?await mutate('test',{id:model.id,body:{revision:model.revision,stream:value.stream}}):
        await api('testNew',{body:{...connection(),headers:parseHeaders(value.headers)}})
      setResult({ok:true,message:'连接正常，已通过工具调用和 JSON 输出测试。',receipt:response.testReceipt})
    }catch(error){
      setResult({ok:false,message:(error as Error).message})
    }finally{setTesting(false)}
  }
  function save(event:FormEvent<HTMLFormElement>){
    event.preventDefault()
    if(locked)return
    void run(async()=>{
      const text=value.headers.trim()
      const headers=text&&text!==savedHeaders?parseHeaders(text,model?.headers??{}):undefined
      const fresh=await mutate('saveModel',{body:{...connection(),headers,enabled,clearKey:value.clearKey,
        id:model?.id,revision:model?.revision,makeDefault:enabled&&makeDefault,testReceipt:result?.receipt}})
      notify(!fresh.testedAt&&fresh.enabled?'已保存模型配置，测试通过后可用于解析':model?'已更新模型配置':'已保存模型配置')
      onSaved?.(fresh)
      onClose()
    })
  }
  const runtimeInputs=<fieldset aria-label="运行参数" className="model-runtime-fields" disabled={locked}>
    {environment&&<legend>运行参数</legend>}
    <div className="runtime-settings-grid">
      {runtimeFields.map(({id,label,help})=>{
        const range=modelRuntime[id]
        return <label key={id}>{label}
          <input type="number" aria-label={label} min={range.min} max={range.max} step={1}
            value={runtime[id]} placeholder={range.default===null?'服务端默认':'默认 '+range.default}
            onChange={e=>{
              setRuntime({...runtime,[id]:e.target.value})
              if(id==='maxTokens')setResult(undefined)
              setError('')
            }}/>
          <small>{help}</small>
        </label>
      })}
    </div>
  </fieldset>
  return <Dialog title={environment?'编辑环境配置运行参数':model?'编辑模型配置':'添加模型配置'} onClose={onClose} busy={locked}>
    <form onSubmit={save} onInvalidCapture={event=>{
      const panel=(event.target as HTMLElement).closest('details')
      if(panel)panel.open=true
    }}>
      <div className="model-configuration-form">
        {!environment&&<>
          <label>接口地址<input data-focus type="url" required maxLength={2048} value={value.endpoint}
            placeholder="http://127.0.0.1:8317/v1" aria-describedby="model-base-help" disabled={locked}
            onChange={e=>update({endpoint:e.target.value})}/></label>
          <p className="model-help" id="model-base-help">使用兼容 OpenAI Chat Completions 的地址，保留服务路径。
            {/^http:\/\//i.test(value.endpoint.trim())?'HTTP 会明文传输密钥和源码，请仅在可信网络中使用。':null}</p>
          <label>模型标识<input required maxLength={200} value={value.model} disabled={locked}
            onChange={e=>update({model:e.target.value})}/></label>
          <label>配置名称<input maxLength={100} value={value.name} placeholder={name||'留空使用模型标识'}
            disabled={locked} onChange={e=>update({name:e.target.value})}/></label>
        </>}
        <fieldset className="model-stream-mode" disabled={locked}>
          <legend>响应方式</legend>
          <label className="model-radio"><input type="radio" name="stream" value="false" checked={!value.stream}
            onChange={()=>update({stream:false})}/>非流式</label>
          <label className="model-radio"><input type="radio" name="stream" value="true" checked={value.stream}
            onChange={()=>update({stream:true})} aria-describedby="model-stream-help"/>流式</label>
          <p id="model-stream-help" className="model-help">流式请求收齐后一次处理结果。</p>
        </fieldset>
        {!environment&&<>
          <label>API 密钥<input type="password" autoComplete="new-password" maxLength={4096} disabled={locked||value.clearKey}
            placeholder={model?.hasKey?'留空保持原密钥':'无需鉴权时留空'} value={value.apiKey}
            onChange={e=>update({apiKey:e.target.value})}/></label>
          {model?.hasKey&&<label className="check"><input type="checkbox" checked={value.clearKey} disabled={locked}
            onChange={e=>update({apiKey:'',clearKey:e.target.checked})}/>清除已保存的 API 密钥</label>}
          <details className="model-extra" open={overrides}>
            <summary>自定义 Header 与请求参数{overrides?'（已配置）':''}</summary>
            <label>自定义 Header<textarea rows={Math.min(8,Math.max(3,Object.keys(model?.headers??{}).length+2))}
              value={value.headers} aria-describedby="model-headers-help" disabled={locked} spellCheck={false}
              placeholder={'{"X-API-Key":"your-key"}'} onChange={e=>update({headers:e.target.value})}/></label>
            <p className="model-help" id="model-headers-help">
              {savedHeaders.includes(mask)?mask+' 表示已保存的敏感值，直接替换即可更新。':null}
              {model?'留空保留原 Header，填写 {} 可清空。':'填写以字符串为值的 JSON 对象。普通字段编辑时可见，凭据请使用 Authorization 或 X-API-Key。'}</p>
            <label>自定义 JSON 请求参数<textarea rows={3} value={value.requestParameters} disabled={locked}
              aria-describedby="model-request-parameters-help" spellCheck={false} placeholder={'{"temperature": 0.2, "top_p": 0.9}'}
              onChange={e=>update({requestParameters:e.target.value})}/></label>
            <p className="model-help" id="model-request-parameters-help">留空会清除已保存的请求参数。流式选项由「响应方式」管理。</p>
          </details>
          <div className="inline">
            <label className="check"><input type="checkbox" checked={enabled&&makeDefault} disabled={locked||!enabled||alwaysDefault}
              onChange={e=>setDefault(e.target.checked)}/>设为默认解析模型</label>
            {model&&<label className="check"><input type="checkbox" disabled={locked} checked={enabled}
              onChange={e=>setEnabled(e.target.checked)}/>启用连接</label>}
          </div>
        </>}
        {(!model||model.enabled)&&<>
          <div className="inline model-form-test">
            <button type="button" className="small" disabled={locked} onClick={e=>test(e.currentTarget.form)}>
              {testing?<><Spinner/>正在测试…</>:model?'用所选响应方式测试已保存连接':'测试连接'}
            </button>
            <span className="model-help">测试会发送两次不含源码的请求，可能计费。</span>
          </div>
          {result&&!error&&<p ref={feedback} role={result.ok?'status':'alert'} className={result.ok?'model-success':'model-error'}>{result.message}</p>}
        </>}
        {environment?runtimeInputs:<details className="model-extra">
          <summary>运行参数</summary>
          {runtimeInputs}
        </details>}
        {error&&<p ref={feedback} role="alert" className="model-error">{error}</p>}
      </div>
      <Actions onClose={onClose} busy={locked} submit={pending?'正在保存…':'保存配置'}/>
    </form>
  </Dialog>
}
