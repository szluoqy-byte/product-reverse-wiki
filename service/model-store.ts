import {randomUUID} from 'node:crypto'
import {existsSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {isDeepStrictEqual} from 'node:util'
import {environmentModelId,type Model} from '../shared/domain.ts'
import type {Body} from '../shared/http.ts'
import {digest} from '../src/source.ts'
import {busy} from './jobs.ts'
import {editableHeaders,emptyAccess,modelConfig,type ModelAccess} from './model-options.ts'
import {probe} from './models.ts'
import {ensure,find,now,readJSON,writeJSON} from './util.ts'
import type {Workspace} from './workspace.ts'

const hasAccess=(m:Model)=>m.hasKey||m.hasHeaders||m.parameterCount
const signature=(m:Model,access:ModelAccess,old?:Model|null)=>
  digest([old?.id,old?.revision,m.endpoint,m.model,!!m.stream,m.maxTokens,access])

export interface EnvironmentModel {endpoint:string;model:string;apiKey?:string;stream?:boolean}

export class ModelStore {
  private readonly db:Workspace
  private environment?:ModelAccess
  private readonly probes=new Map<string,number>()
  private readonly receipts=new Map<string,{signature:string;at:string}>()

  constructor(db:Workspace){this.db=db}

  // Only the connection identity check is persisted, never the environment key.
  // A changed environment invalidates both the previous test and resume identity.
  initialize(env?:EnvironmentModel){
    const state=this.db.state
    const old=state.models.find(m=>m.id===environmentModelId)
    if(!env&&!old)return
    if(!env){
      this.commit(state.models.filter(m=>m!==old),state.defaultModel===environmentModelId?'':state.defaultModel)
      if(old)rmSync(this.file(old),{force:true})
      return
    }
    const {config,access}=modelConfig({...env,name:'环境配置'},null)
    this.environment=access
    const fingerprint=digest([config.endpoint,config.model,access.key])
    if(old&&old.endpoint===config.endpoint&&old.model===config.model&&existsSync(this.file(old))&&
      readJSON<{fingerprint:string}>(this.file(old)).fingerprint===fingerprint)return
    config.id=environmentModelId
    config.revision=(old?.revision??state.jobs.reduce((n,j)=>j.input.model?.id===environmentModelId?
      Math.max(n,j.input.model.revision):n,0))+1
    config.accessRevision=config.revision
    writeJSON(this.file(config),{fingerprint})
    this.commit([config,...state.models.filter(m=>m!==old)],state.defaultModel||config.id)
    if(old)rmSync(this.file(old),{force:true})
  }

  private file(model:Model){
    const suffix=model.accessRevision?'.'+model.accessRevision:''
    return join(this.db.storage,'credentials',model.id+suffix+'.json')
  }

  access(model:Model):ModelAccess {
    if(model.id===environmentModelId){
      ensure(this.environment,'环境配置已失效，请检查模型环境变量')
      return this.environment
    }
    if(!hasAccess(model))return emptyAccess()
    const data={...emptyAccess(),...readJSON<Partial<ModelAccess>>(this.file(model))}
    ensure(typeof data.key==='string'&&!!data.key===model.hasKey&&!!Object.keys(data.headers).length===!!model.hasHeaders&&
      Object.keys(data.requestParameters).length===(model.parameterCount??0),'模型凭据文件不完整，请检查工作区')
    return data
  }

  detail(model:Model){
    const access=this.access(model)
    return {...model,headers:editableHeaders(access),requestParameters:access.requestParameters}
  }

  // The catalog points to a new private file only after it has been fully written.
  // An interrupted edit must never pair new credentials with the old endpoint.
  private commit(models:Model[],defaultModel:string){
    const state=this.db.state
    const before={models:state.models,defaultModel:state.defaultModel}
    Object.assign(state,{models,defaultModel})
    try {this.db.save()} catch(error){Object.assign(state,before);throw error}
  }

  save(data:Body<'saveModel'>){
    const state=this.db.state
    const old=data.id?find(state.models,data.id,'模型连接'):null
    ensure(!old||old.revision===data.revision,'连接配置已变更，请刷新后重试',409)
    ensure(!old||!state.jobs.some(j=>busy(j)&&j.input.model?.id===old.id),'正在使用该连接，请先取消任务或等待完成')
    const previous=old?this.access(old):emptyAccess()
    const {config,access}=modelConfig(data,old,previous)
    if(old?.id===environmentModelId){
      ensure(config.enabled&&config.model===old.model&&config.endpoint===old.endpoint&&config.name===old.name&&
        !data.apiKey&&!data.clearKey&&isDeepStrictEqual(previous,access),'环境配置仅可修改响应方式和运行参数')
      config.accessRevision=old.accessRevision
    }
    ensure(!state.models.some(m=>m.name===config.name&&m.id!==config.id),'配置名称已存在')
    const receipt=data.testReceipt&&this.receipts.get(data.testReceipt)
    if(receipt&&Date.now()-Date.parse(receipt.at)<600000&&receipt.signature===signature(config,access,old)){
      config.testedAt=receipt.at
    }
    const changed=!isDeepStrictEqual(previous,access)
    if(hasAccess(config)){
      if(old)config.accessRevision=changed?config.revision:old.accessRevision
      if(changed)writeJSON(this.file(config),access)
    }
    let defaultId=state.defaultModel
    if(!config.enabled&&defaultId===config.id)defaultId=''
    if(config.enabled&&(!defaultId||data.makeDefault))defaultId=config.id
    try {
      this.commit(old?state.models.map(m=>m===old?config:m):[...state.models,config],defaultId)
    }catch(error){
      if(changed&&hasAccess(config))rmSync(this.file(config),{force:true})
      throw error
    }
    if(data.testReceipt)this.receipts.delete(data.testReceipt)
    if(changed&&old&&hasAccess(old))rmSync(this.file(old),{force:true})
    return config
  }

  // A pre-save probe issues a short-lived, single-use receipt. Never trust a
  // browser-supplied "passed" flag or send stored secrets to an edited URL.
  private receipt(config:Model,access:ModelAccess,old?:Model){
    const id=randomUUID()
    for(const [key,value] of this.receipts){
      if(this.receipts.size>=64||Date.now()-Date.parse(value.at)>=600000)this.receipts.delete(key)
    }
    this.receipts.set(id,{signature:signature(config,access,old),at:now()})
    return id
  }

  async testNew(data:Body<'testNew'>){
    const {config,access}=modelConfig(data,null)
    const result=await probe(config,access)
    return {...result,testReceipt:this.receipt(config,access)}
  }

  // Reserve the worker's maximum number of simultaneous requests before
  // launching it. A probe runs in this thread, outside the worker's queue.
  probesBlock(model:Model,parallel:number){
    return (this.probes.get(model.id)??0)+Math.min(model.parallel,parallel)>model.parallel
  }

  async test(model:Model,stream=!!model.stream){
    ensure(model.enabled,'请先启用此连接')
    const running=this.db.state.jobs.find(j=>(j.status==='running'||j.status==='paused'&&j.inFlight)&&j.input.model?.id===model.id)
    const count=this.probes.get(model.id)??0
    const reserved=running?Math.min(running.input.settings.parallel,model.parallel):0
    ensure(count+reserved<model.parallel,'该模型已达到并发上限，请稍后再测试',429)
    const access=this.access(model)
    const config={...model,stream}
    const alternate=stream!==!!model.stream
    this.probes.set(model.id,count+1)
    try {
      let result
      try { result=await probe(config,access) }
      catch(error){
        if(!alternate&&this.db.state.models.includes(model)){
          delete model.testedAt
          this.db.save()
        }
        throw error
      }
      ensure(this.db.state.models.includes(model),'连接已更改，请重新测试',409)
      if(alternate)return {...result,testReceipt:this.receipt(config,access,model)}
      model.testedAt=now()
      this.db.save()
      return result
    } finally {
      const remaining=this.probes.get(model.id)!-1
      if(remaining)this.probes.set(model.id,remaining)
      else this.probes.delete(model.id)
      void this.db.jobs.pump()
    }
  }

  setDefault(model:Model){
    ensure(model.enabled,'请先启用此连接')
    this.commit(this.db.state.models,model.id)
    return {ok:true}
  }

  remove(model:Model){
    const state=this.db.state
    ensure(model.id!==environmentModelId,'请通过环境变量移除环境配置')
    ensure(!state.libraries.some(l=>l.settings.modelId===model.id),'已有库选择了这个连接，请先更换模型或停用连接')
    ensure(!state.jobs.some(j=>busy(j)&&j.input.model?.id===model.id),'模型正在使用，请先等待解析完成')
    this.commit(state.models.filter(m=>m!==model),state.defaultModel===model.id?'':state.defaultModel)
    rmSync(this.file(model),{force:true})
    return {ok:true}
  }
}
