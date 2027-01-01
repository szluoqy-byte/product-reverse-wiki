import type {TestContext} from 'node:test'
import {Jobs} from '../service/jobs.ts'
import {compactProjectionVersion,investigationVersions,journeyRepairPromptVersion} from '../service/agent.ts'

// Old drafts may contain empty headings or rely exclusively on tool-delivered
// source. Pin their original producer, retaining real workers and checkpoints.
function pinAuthor(t:TestContext,promptVersion:string){
  const enqueue=Jobs.prototype.enqueue
  t.mock.method(Jobs.prototype,'enqueue',function(this:Jobs,...args:Parameters<typeof enqueue>){
    const [library,input,prior,resume]=args
    return enqueue.call(this,library,prior?input:{...input,promptVersion},prior,resume)
  })
}

export const useV9Author=(t:TestContext)=>pinAuthor(t,journeyRepairPromptVersion)
export const useHAuthor=(t:TestContext)=>pinAuthor(t,investigationVersions.completion)
export const useSerialK=(t:TestContext)=>pinAuthor(t,investigationVersions.bridge)
export const useCompactProjection=(t:TestContext)=>pinAuthor(t,compactProjectionVersion)
