import type {Job,Mode} from '../../shared/domain'
import {useState} from 'react'
import {createPortal} from 'react-dom'
import {Pause,Play,Trash2} from 'lucide-react'
import {Actions,Alert,Dialog,Link,short,Spinner,time,useAction,useApp} from './core'
import {canPause} from './workflow'

type Target=Pick<Job,'id'|'status'|'phase'|'startedAt'>

export function ModelToggle({job,mode,compact=false}:{job:Target;mode:Mode;compact?:boolean}){
  const {mutate}=useApp()
  const {run,pending,error}=useAction()
  const paused=job.status==='paused'
  if(!paused&&!canPause(job,mode))return null
  const label=paused?'继续':'暂停'
  const action=()=>run(()=>mutate(paused?'resume':'pause',{id:job.id,body:{}},paused?'已继续任务':'已暂停新的模型请求'))
  return <>
    <button className={compact?'text':paused?'small primary':'small'} onClick={action} disabled={pending}
      aria-label={compact?label+'任务 '+short(job.id):undefined}
      title={paused?'继续使用本次任务的剩余请求额度':'暂停新的模型请求，已发出的请求会继续完成'}>
      {pending?<Spinner/>:!compact&&(paused?<Play/>:<Pause/>)}{label}{!compact&&'解析'}
    </button>
    {error&&<span className="action-error" role="alert">{error}</span>}
  </>
}

export function DeleteTask({job,after,compact=false}:{
  job:Pick<Job,'id'|'library'|'createdAt'>;after?:()=>void;compact?:boolean
}){
  const {info,mutate,notify}=useApp()
  const [open,setOpen]=useState(false)
  const {run,pending,error,setError}=useAction()
  const close=()=>{setOpen(false);setError('')}
  const remove=()=>run(async()=>{
    const result=await mutate('deleteJob',{id:job.id,body:{}})
    notify(result.cleanupPending?'任务记录已删除，文件清理失败。请检查工作区权限后重启服务。':'任务已删除')
    close()
    after?.()
  })
  const name=info.libraries.find(l=>l.id===job.library)?.name
  const dependent=open&&info.jobs.find(j=>j.comparisonOf===job.id||j.retryOf===job.id&&j.resumeAt)
  return <>
    <button className="text delete-task" aria-label={compact?'删除任务 '+short(job.id):undefined} onClick={()=>setOpen(true)}>
      {!compact&&<Trash2/>}{compact?'删除':'删除任务'}
    </button>
    {open&&createPortal(<Dialog title={dependent?'暂时无法删除任务':'删除任务？'} onClose={close} busy={pending}>
      <p>「{name}」 · 任务 {short(job.id)} · {time(job.createdAt,true)} 创建</p>
      {dependent?<Alert tone="warn">
        <Link to={'/tasks/'+dependent.id} onClick={close}>{dependent.comparisonOf?'复查对比':'续跑'}任务 {short(dependent.id)}</Link> 仍需使用这条记录。请先删除关联任务。
      </Alert>:<>
        <p>知识库中的草稿和已发布版本都会保留。</p>
        <Alert tone="warn">执行记录、中间文件和断点将永久删除，无法恢复。</Alert>
      </>}
      <Alert message={error}/>
      <Actions submit={dependent?null:'确认删除'} cancel={dependent?'知道了':'取消'} danger onClose={close} busy={pending} onSubmit={remove}/>
    </Dialog>,document.body)}
  </>
}
