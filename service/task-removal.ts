import {existsSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import type {Job} from '../shared/domain.ts'
import type {Workspace} from './workspace.ts'
import {ensure,readJSON,writeJSON} from './util.ts'

// Catalog replacement is the commit point. A crash before it must leave the
// original checkpoints intact. After it, finish cleaning only this job's files.
const marker=(db:Workspace)=>join(db.storage,'removing-job.json')

function jobFolder(db:Workspace,job:Pick<Job,'library'|'id'>){
  ensure(typeof job.id==='string'&&/^[a-f0-9-]+$/i.test(job.id),'任务编号无效')
  return join(db.dir(db.library(job.library)),'jobs',job.id)
}

export function recoverRemoval(db:Workspace){
  const file=marker(db)
  if(!existsSync(file))return
  const target=readJSON<Pick<Job,'library'|'id'>>(file)
  if(!db.state.jobs.some(j=>j.id===target.id)){
    rmSync(jobFolder(db,target),{recursive:true,force:true,maxRetries:2})
  }
  rmSync(file,{force:true})
}

export function removeJob(db:Workspace,job:Job){
  const {state}=db
  const {jobs,modelCooldowns}=state
  const dependent=jobs.find(j=>j.input.comparison?.source===job.id||j.retryOf===job.id&&j.resumeAt)
  ensure(!dependent,'续跑或复查对比仍依赖此任务，请先删除关联任务',409)
  const lib=db.library(job.library),versions=lib.versions
  const links=jobs.filter(j=>j.retryOf===job.id||j.comparisonId===job.id)
    .map(j=>({j,retryOf:j.retryOf,comparisonId:j.comparisonId}))
  recoverRemoval(db)
  if(existsSync(jobFolder(db,job)))writeJSON(marker(db),{library:lib.id,id:job.id})
  // Keep live job references stable for the scheduler and its workers.
  for(const {j} of links){
    if(j.retryOf===job.id)delete j.retryOf
    if(j.comparisonId===job.id)delete j.comparisonId
  }
  state.jobs=jobs.filter(j=>j!==job)
  lib.versions=versions.map(v=>v.jobId===job.id?{...v,jobId:undefined}:v)
  const model=job.input.model?.id
  if(model&&job.rateUntil&&job.rateUntil>Date.now()){
    state.modelCooldowns={...modelCooldowns,[model]:Math.max(modelCooldowns?.[model]??0,job.rateUntil)}
  }
  try {db.save()} catch(error){
    Object.assign(state,{jobs,modelCooldowns})
    lib.versions=versions
    for(const {j,retryOf,comparisonId} of links)Object.assign(j,{retryOf,comparisonId})
    throw error
  }
  try {recoverRemoval(db)} catch {return {ok:true,cleanupPending:true}}
  return {ok:true}
}
