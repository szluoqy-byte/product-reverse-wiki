import {Fragment,useState} from 'react'
import {Plus,Star,Trash2} from 'lucide-react'
import {environmentModelId,modelRuntime,type Model} from '../../shared/domain'
import {Actions,Alert,busy,Dialog,Spinner,Status,time,useAction,useApp} from './core'
import ActionMenu from './ActionMenu'
import {ModelDialog,runtimeFields} from './ModelForm'

type Result={revision:number;ok:boolean;message:string}
export function Models(){
  const {info,mutate}=useApp()
  const [editing,setEditing]=useState<Model|'new'|null>(null)
  const [deleting,remove]=useState<Model|null>(null)
  const [testing,setTesting]=useState('')
  const [results,setResults]=useState<Record<string,Result>>({})
  const {pending,error,setError,run}=useAction()
  const locked=pending||!!testing
  function edit(model:Model|'new'){
    if(model!=='new')setResults(old=>{
      const next={...old}
      delete next[model.id]
      return next
    })
    setError('')
    setEditing(model)
  }
  async function test({id,revision}:Model){
    setTesting(id)
    setError('')
    try{
      await mutate('test',{id,body:{revision}})
      setResults(old=>({...old,[id]:{revision,ok:true,message:'连接正常，已通过工具调用和 JSON 输出测试。'}}))
    }catch(error){
      setResults(old=>({...old,[id]:{revision,ok:false,message:(error as Error).message}}))
    }finally{setTesting('')}
  }
  function act({id,revision}:Model,action:'default'|'remove'){
    void run(async()=>{
      await mutate(action,{id,body:{revision}},action==='default'?'已更新默认模型':'已删除模型配置')
      remove(null)
    })
  }
  const close=()=>{remove(null);setError('')}
  return <>
    <div className="title-line"><h1>模型配置</h1></div>
    {!deleting&&<Alert message={error}/>}
    <section className="panel model-settings" aria-label="解析模型列表">
      <div className="model-settings-heading">
        <p>新任务预选默认模型，连接测试通过后可用于解析。测试会发送两次不含源码的请求，可能计费。</p>
        <button className="primary" onClick={()=>edit('new')} disabled={locked}><Plus/>添加模型配置</button>
      </div>
      {info.models.length?<ul className="model-connections">
        {info.models.map(item=>{
          const environment=item.id===environmentModelId
          const isDefault=info.defaultModel===item.id
          const result=results[item.id]?.revision===item.revision?results[item.id]:null
          const inUse=info.jobs.some(job=>busy(job)&&job.modelName===item.name)
          const bound=info.libraries.filter(lib=>lib.settings.modelId===item.id)
          const reason=inUse?'任务正在使用该连接':bound.length?'请先更换这些库的默认连接 · '+bound.map(l=>l.name).join('、'):undefined
          return <li key={item.id} className="model-connection">
            <div className="model-connection-details">
              <div className="model-connection-title">
                <h2>{item.name}</h2>
                {isDefault&&<Status tone="green">默认模型</Status>}
                {!item.enabled?<Status>已停用</Status>:item.testedAt?
                  <span title={time(item.testedAt,true)}><Status tone="blue">已通过测试</Status></span>:<Status tone="amber">待测试</Status>}
              </div>
              <dl>
                {item.model!==item.name&&<><dt>模型标识</dt><dd>{item.model}</dd></>}
                <dt>接口地址</dt><dd>{item.endpoint}</dd>
                <dt>响应方式</dt><dd>{item.stream?'流式':'非流式'}</dd>
                <dt>API 密钥</dt><dd>{item.hasKey?'已配置':'未配置'}</dd>
                {item.hasHeaders&&<><dt>自定义 Header</dt><dd>已配置</dd></>}
                {!!item.parameterCount&&<><dt>请求参数</dt><dd>{item.parameterCount} 项</dd></>}
              </dl>
              <details className="model-runtime-summary">
                <summary>运行参数</summary>
                <dl>{runtimeFields.map(({id,label})=><Fragment key={id}>
                  <dt>{label}</dt><dd>{item[id]??modelRuntime[id].default??'服务端默认'}</dd>
                </Fragment>)}</dl>
              </details>
              {testing===item.id?<p role="status">正在测试连接…</p>:result&&
                <p className={result.ok?'model-success':'model-error'} role={result.ok?'status':'alert'}>{result.message}</p>}
              {reason&&<p>{inUse?reason:bound.length+' 个库指定此连接'}</p>}
            </div>
            <div className="row-actions model-connection-actions">
              <button className="small" disabled={!item.enabled||locked} title={!item.enabled?'请先启用此连接':undefined}
                onClick={()=>test(item)}>{testing===item.id?<><Spinner/>正在测试…</>:'测试连接'}</button>
              <button className="small" disabled={locked||inUse} title={inUse?reason:undefined} onClick={()=>edit(item)}>{environment?'编辑运行参数':'编辑'}</button>
              {(!environment||!isDefault)&&<ActionMenu label={item.name+' 的更多操作'} disabled={locked}>
                {!isDefault&&item.enabled&&<button type="button" onClick={()=>act(item,'default')}><Star/>设为默认</button>}
                {!environment&&<button type="button" className="model-delete" disabled={!!reason} title={reason}
                  onClick={()=>{setError('');remove(item)}}><Trash2/>删除模型配置</button>}
              </ActionMenu>}
            </div>
          </li>
        })}
      </ul>:<p className="model-settings-empty" role="status">暂无模型配置。</p>}
    </section>
    {editing&&<ModelDialog model={editing==='new'?null:editing} onClose={()=>setEditing(null)}/>}
    {deleting&&<Dialog title="删除模型配置" busy={pending} onClose={close}>
      <p>确认删除「{deleting.name}」及保存在本机的凭据？已发布的版本仍可阅读。</p>
      <Alert message={error}/>
      <Actions danger submit="确认删除" onClose={close} busy={pending} onSubmit={()=>act(deleting,'remove')}/>
    </Dialog>}
  </>
}
