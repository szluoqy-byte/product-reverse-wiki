import type {Check,Comparison,Directory,Guide,Id,Job,Library,Model,ModelDetail,Probe,Template,Tree,WorkspaceInfo} from './domain.ts'
import type {inputs} from './inputs.ts'
import type {output} from 'zod'

// Both Fastify and the browser use these relative paths. Only the server loads Zod.
export const routes = {
  workspace: 'workspace', guide: 'agent', probe: 'agent/probe',
  choose: 'repo/choose', revoke: 'repo/revoke', directory: 'repo/directory',
  manifest: 'repo/manifest', refs: 'repo/refs', tree: 'repo/tree',
  create: 'libraries', edit: 'libraries/:id', check: 'libraries/:id/check', run: 'libraries/:id/run',
  publish: 'libraries/:id/publish', compare: 'libraries/:id/compare',
  saveModel: 'models', model: 'models/:id', testNew: 'models/test', test: 'models/:id/test',
  default: 'models/:id/default', remove: 'models/:id/remove',
  job: 'jobs/:id', pause:'jobs/:id/pause', resume:'jobs/:id/resume', deleteJob:'jobs/:id/delete',
  cancel: 'jobs/:id/cancel', retry: 'jobs/:id/retry', history:'jobs/:id/history'
} as const
export type Route = keyof typeof routes
export type ReadRoute = 'workspace' | 'guide' | 'job' | 'model'
export type WriteRoute = Exclude<Route,ReadRoute>
export type Body<K extends WriteRoute> = output<(typeof inputs)[K]>
export type RouteId<K extends Route> = typeof routes[K] extends `${string}:id${string}` ? string : undefined
export type RequestData<K extends Route> =
  (RouteId<K> extends string ? Id : {id?: never}) &
  (K extends WriteRoute ? {body: Body<K>} : {body?: never})

type Ok = {ok: boolean}
type ConnectionTest = {tokens: number | null; testReceipt?:string}
export interface Responses {
  workspace: WorkspaceInfo; guide: Guide; probe: Probe
  choose: {path: string | null}; revoke: Ok; directory: Directory; manifest: Template
  refs: {path: string; refs: string[]; pins: {ref: string; commit: string}[]}; tree: Tree
  create: Library; edit: Library; check: Check; run: Id; publish: Library; compare: Comparison
  saveModel: Model; model: ModelDetail; test: ConnectionTest; testNew: ConnectionTest; default: Ok; remove: Ok
  job: Job; pause: Ok; resume: Ok; deleteJob: Ok & {cleanupPending?:boolean}; cancel: Ok; retry: Id; history: Id
}
