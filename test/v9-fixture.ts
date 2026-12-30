import type {TestContext} from 'node:test'
import {Jobs} from '../service/jobs.ts'
import {journeyRepairPromptVersion} from '../service/agent.ts'

// Old drafts may contain empty headings or rely exclusively on tool-delivered
// source. Pin their original producer, retaining real workers and checkpoints.
export function useV9Author(t:TestContext){
  const enqueue=Jobs.prototype.enqueue
  t.mock.method(Jobs.prototype,'enqueue',function(this:Jobs,...args:Parameters<typeof enqueue>){
    const [library,input,prior,resume]=args
    return enqueue.call(this,library,prior?input:{...input,promptVersion:journeyRepairPromptVersion},prior,resume)
  })
}
