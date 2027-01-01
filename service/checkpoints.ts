import type {Checkpoint,Job,JobInput,Progress} from '../shared/domain.ts'
import type {Message} from './models.ts'
import {existsSync} from 'node:fs'
import {join} from 'node:path'
import {digest} from '../src/source.ts'
import {ensure,readJSON,UserError,writeJSON} from './util.ts'

// Each attempt owns only the new suffix. Ancestors are read-only, so retrying
// an older job creates an independent branch, including after another restart.
export interface Segment {id:string;through:number}
const adjustments=['shrink','compact','brief','format','finish','coverage'] as const
export type Adjustment=typeof adjustments[number]
interface Entry {
  checkpoint:Checkpoint
  request:string
  shrinks?:number // Original v1 files only recorded window reductions.
  adjustments?:Adjustment[]
  message:Message
}
interface RecordFile {entry:Entry;hash:string}
const invalid='续跑断点缺失、损坏或与当前输入不一致。请从原任务选择从头解析'
const file=(dir:string,id:string,n:number)=>join(dir,'jobs',id,'checkpoints',n+'.json')

function seed(input:JobInput){
  const m=input.model
  return digest(['model-turn.v1',input.config,input.summary.snapshot_id,input.settings,input.promptVersion,
    m&&[m.id,m.endpoint,m.model,m.resumeRevision??m.revision]])
}

function load(dir:string,id:string,turn:number){
  try{
    const record=readJSON<RecordFile>(file(dir,id,turn))
    ensure(record?.entry?.checkpoint?.turns===turn&&typeof record.hash==='string',invalid)
    return record
  }
  catch{throw new UserError(invalid)}
}

// A process can stop between the worker's atomic rename and the parent saving
// progress. The files are authoritative. Full validation happens on replay.
export function recoverProgress(dir:string,job:Job){
  if(!job.input.model||job.rejectedMapping)return
  let next=(job.checkpoint?.turns??0)+1
  while(existsSync(file(dir,job.id,next))){
    // A broken file must neither block opening the workspace nor turn a
    // resume into an unannounced fresh model call. Validate in the worker.
    job.checkpoint={turns:next,batches:job.checkpoint?.batches??0,stage:'等待校验',name:'',reading:false}
    next++
  }
}

// No prompts, tool responses, authorization headers or provider metadata.
// Keep the assistant fields that are also used to reconstruct the next turn.
export function assistantReply(message:Message):Message{
  return {role:'assistant',content:typeof message.content==='string'?message.content:null,
    ...message.tool_calls?.length&&{tool_calls:message.tool_calls.map(({id,function:fn})=>({
      id,type:'function',function:{name:fn.name,arguments:fn.arguments}
    }))}}
}

export class Checkpoints {
  readonly promptVersion:JobInput['promptVersion']
  private readonly dir:string
  private readonly id:string
  private readonly history:Segment[]
  private readonly emit:(patch:Partial<Progress>)=>void
  private previous:string
  private primaryStart?:{hash:string;turns:number}
  private last?:Checkpoint
  private beforeMapping?:Checkpoint
  private pendingReview?:Entry

  constructor(dir:string,id:string,input:JobInput,history:Segment[],emit:(p:Partial<Progress>)=>void){
    this.promptVersion=input.promptVersion
    this.dir=dir
    this.id=id
    this.history=history
    this.emit=emit
    this.previous=seed(input)
  }

  private get turns(){return this.last?.turns??0}
  get current(){return this.last}
  get nextName(){
    if(!this.replaying)return
    const n=this.turns+1
    return load(this.dir,this.history.find(s=>s.through>=n)!.id,n).entry.checkpoint.name
  }
  get replaying(){return this.turns<(this.history.at(-1)?.through??0)}

  // A split is a routing decision, not an accepted model reply. Persist it
  // before either child runs, without advancing the chain or the token count.
  // Parallel siblings can append a reply between splitting and accepting a
  // child. Pin routing to the validated prefix before this conversion step.
  beginPrimary(){
    this.primaryStart={hash:this.previous,turns:this.turns}
  }
  private splitPath(id:string,request:string){
    return join(this.dir,'jobs',id,'checkpoints','split-'+digest([this.primaryStart?.hash??this.previous,request])+'.json')
  }
  recordSplit(request:string){
    writeJSON(this.splitPath(this.id,request),{request})
  }
  wasSplit(request:string){
    return this.history.some(segment=>segment.through>=(this.primaryStart?.turns??this.turns)&&existsSync(this.splitPath(segment.id,request)))
  }

  restore(stage:string,name:string,request:(changes:Adjustment[])=>string){
    if(!this.replaying)return
    const turn=this.turns+1
    const owner=this.history.find(s=>s.through>=turn)!
    const {entry,hash}=load(this.dir,owner.id,turn)
    ensure(entry&&hash===digest([this.previous,owner.id,entry]),invalid)
    const {checkpoint,shrinks,message}=entry
    const legacy=typeof shrinks==='number'&&Number.isInteger(shrinks)&&shrinks>=0&&shrinks<=3
    const changes=entry.adjustments??(legacy?Array<Adjustment>(shrinks).fill('shrink'):undefined)
    ensure(checkpoint.turns===turn&&checkpoint.stage===stage&&checkpoint.name===name&&
      Array.isArray(changes)&&changes.length<=6&&changes.every(c=>adjustments.includes(c))&&
      entry.request===request(changes),invalid)
    this.previous=hash
    this.last=checkpoint
    if(!this.replaying)this.emit({checkpoint,restored:turn,tokens:0,stage:'已恢复 '+turn+' 次模型结果'})
    return message
  }

  save(stage:string,name:string,request:string,adjustments:Adjustment[],message:Message,review:boolean){
    const reading=!!message.tool_calls?.length
    const checkpoint={turns:this.turns+1,batches:(this.last?.batches??0)+(reading?0:1),stage,name,reading}
    const entry={checkpoint,request,adjustments,message}
    // The author validates the line patch synchronously before starting the
    // next batch or sealing the document. Never replay a rejected patch.
    if(review&&!reading)this.pendingReview=entry
    else this.append(entry)
  }

  flushReview(){
    if(this.pendingReview){
      this.append(this.pendingReview)
      this.pendingReview=undefined
    }
  }

  artifact(status?:'rejected'){
    this.flushReview()
    // A terminal conversion without a single usable candidate is not a
    // completed round. A transport failure during it never takes this path.
    // If no mapping request was possible, the document itself lacked evidence.
    if(status==='rejected'){
      const checkpoint=this.beforeMapping?.turns===this.turns?undefined:this.beforeMapping
      this.emit({rejectedMapping:true,checkpoint})
    }
    this.beforeMapping=this.last
  }

  private append(entry:Entry){
    ensure(!this.replaying,invalid)
    const {checkpoint}=entry
    const hash=digest([this.previous,this.id,entry])
    try{writeJSON(file(this.dir,this.id,checkpoint.turns),{entry,hash})}
    catch{throw new UserError('保存解析断点失败，请检查工作区磁盘空间和写入权限')}
    this.previous=hash
    this.last=checkpoint
    this.emit({checkpoint})
  }

  finish(){
    this.flushReview()
    ensure(!this.replaying,invalid)
  }
}
