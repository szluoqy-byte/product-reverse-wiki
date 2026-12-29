import {z} from 'zod'
import type {WriteRoute} from './http.ts'

// Structural checks at the HTTP boundary. Domain rules and user-facing validation
// stay in the service so the CLI, workspace recovery and HTTP use the same rules.
const text=z.string()
const flag=z.boolean()
const num=z.number()
const path={path:text}
const revision={revision:num}
const settings=z.object({
  mode:z.enum(['static','agent']),modelId:text,localOnly:flag,parallel:num,rounds:num,maxCalls:num.nullable()
}).partial()
const adapter=z.enum(['source','angular','openapi'])
const adapters=z.record(text,adapter).optional()
// Missing include inherits the saved scope. An empty selection must never mean "all".
const taskRepo=z.object({key:text,include:z.array(text).min(1).optional(),exclude:z.array(text).optional()}).strict()
const source=z.object({
  key:text,path:text,repository:text,github:flag,adapter,
  wholeRepository:flag,include:z.array(text),exclude:z.array(text)
}).partial().required({key:true})
const library={name:text,description:text.optional(),sources:z.array(source).optional(),settings:settings.optional()}
const empty=z.object({})
const connection={
  name:text.optional(),model:text,endpoint:text,apiKey:text.optional(),stream:flag.optional(),
  requestParameters:z.record(text,z.unknown()).optional(),
  parallel:num.optional(),timeout:num.optional(),maxRetries:num.optional(),maxTokens:num.nullable().optional()
}
export const inputs={
  probe:z.object({library_id:text,terms:z.array(text).optional(),kind:text.optional()}),
  choose:empty,revoke:z.object(path),manifest:z.object(path),refs:z.object(path),
  directory:z.object({path:text.optional(),manifests:flag.optional()}),
  tree:z.object({...path,ref:text.optional(),sub:text.optional(),expectedCommit:text.optional()}),
  create:z.object(library),edit:z.object({...library,archived:flag,adapters}).partial().extend(revision),
  check:z.object({...revision,settings:settings.optional(),adapters,scope:z.array(taskRepo).max(50).optional()}),
  run:z.object({ticket:text.optional()}),
  publish:z.object({id:text,label:text.optional(),expected:text.nullable(),release:num}),
  compare:z.object({from:text,to:text}),
  saveModel:z.object({...connection,id:text.optional(),revision:num.optional(),enabled:flag.optional(),
    clearKey:flag.optional(),makeDefault:flag.optional(),testReceipt:text.optional(),
    headers:z.record(text,text.nullable()).optional()}),
  testNew:z.object({...connection,headers:z.record(text,text).optional()}).strict(),
  test:z.object({...revision,stream:flag.optional()}).strict(),
  default:z.object(revision),remove:z.object(revision),retry:z.object({resume:flag.optional()}),
  pause:empty,resume:empty,deleteJob:empty,cancel:empty,history:empty
} satisfies Record<WriteRoute,z.ZodType>
