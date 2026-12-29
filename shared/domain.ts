export type Mode = 'static' | 'agent'
export type Adapter = 'source' | 'angular' | 'openapi'
export type Dimension = 'capabilities' | 'contexts' | 'objects' | 'rules' | 'behaviors' | 'relations' | 'interactions' | 'journeys'
export type Id = {id: string}
export interface Scope {include: string[]; exclude?: string[]}
export interface Source extends Scope {
  key: string; path: string; repository: string; adapter: Adapter; github: boolean
}
export interface Settings {
  mode: Mode; modelId: string; localOnly: boolean; parallel: number; rounds: number
  maxCalls: number | null // null means no per-job request limit
}
export interface Template {name: string; sources: Source[]; settings: Settings}
export interface Version extends Id {
  snapshot: string; createdAt: string; mode: Mode; counts: Record<Dimension, number>
  repos: {key: string; commit: string}[]; gaps: string[]; gapCount: number
  followUp: number; files: number; cited: number; jobId?: string; example?: boolean
  label?: string; releasedAt?: string; format?: string; purpose?: string | null; warning?: string
}
export interface Library extends Template, Id {
  product: string; description: string; archived: boolean; revision: number
  icon: 'calendar'|'bookmark'|'message'|'paw'|'pen'|'book'
  createdAt: string; updatedAt: string; current: string | null; release: number; versions: Version[]
  history: {at: string; id: string; previous: string | null; restore: boolean}[]
}
export const modelTimeoutSeconds={min:5,default:300,max:600} as const
export const environmentModelId='environment'
export const modelRuntime={
  parallel:{min:1,max:16,default:2},maxRetries:{min:0,max:5,default:2},
  timeout:modelTimeoutSeconds,maxTokens:{min:1024,max:131072,default:null}
} as const
export interface Model extends Id {
  name: string; model: string; endpoint: string; revision: number; enabled: boolean; local: boolean
  hasKey: boolean; testedAt?: string; timeout: number; parallel: number
  stream?: boolean; maxRetries?: number; maxTokens?: number
  hasHeaders?: boolean; parameterCount?: number; accessRevision?: number
  // Stable across edits to the request timeout only.
  resumeRevision?: number
}
export type ModelDetail=Model & {headers:Record<string,string|null>;requestParameters:Record<string,unknown>}
export interface FileItem {name: string; file: boolean}
export interface Directory {path: string; parent: string | null; items: FileItem[]; git: boolean}
export interface Tree {commit: string; items: FileItem[]}
export interface Summary {
  snapshot_id: string; files: number; lines: number; chunks: number
  reports: (Scope & {
    key: string; commit: string; adapter: Adapter; selected: number; tracked: number
    skipped?: Record<string,number>; excludedByUser?: number; unmatched: string[]; unmatchedExclude?: string[]
  })[]
}
export interface Check {
  summary: Summary; settings: Settings; model?: Model | null; ticket?: string; blocked?: string
}
export interface Pinned {
  product: string
  repos: Record<string,Omit<Source,'key'> & {commit: string; wholeRepository?: boolean}>
}
export interface JobInput {
  config: Pinned; settings: Settings; summary: Summary; model: Model | null; promptVersion: string | null
  comparison?: {source:string; build:string; edits:number[]}
}
export interface Review {
  round: number; before: string; after: string; edits: number; cleared: number; raised: number; remaining: number
}
export interface Checkpoint {turns:number; batches:number; stage:string; name:string; reading:boolean}
export type TaskPhase='snapshot'|'restore'|'static'|'plan'|'write'|'review'|'map'|'validate'
export type ConversionStep='extract'|'ownership'|'bind'|'properties'|'verify'|'journeys'|'fields'
export interface ConversionProgress {
  document:number; documents:number
  steps:ConversionStep[]; step:ConversionStep
  batches:Partial<Record<ConversionStep,{completed:number;total:number}>>
}
export interface Progress {
  stage: string; calls: number; tokens: number | null; completed?: number | null; total?: number | null
  phase?:TaskPhase; conversion?:ConversionProgress
  writing?:{targets:number[];lines:number[]}
  knownTokens?:number; missingUsage?:number; inFlight?:number
  authorEnd?:Checkpoint; reviewEdits?:number[]
  retryAt?: number | null; rateUntil?: number
  checkpoint?: Checkpoint; restored?: number; rejectedMapping?: boolean
}
export interface Job extends Id, Progress {
  pausedAt?: string; pausedMs?: number
  status: 'running' | 'paused' | 'queued' | 'cancelled' | 'interrupted' | 'done' | 'failed'
  createdAt: string; startedAt?: string; endedAt?: string; library: string; input: JobInput
  retryOf?: string; resumeAt?: number; events: {stage: string; at: string}[]; error?: string; reused?: boolean
  buildIds?: string[]; reviews?: Review[]
  comparisonId?:string
}
export type JobSummary = Omit<Job,'input'|'events'> & {mode: Mode; modelName?: string; files: number; comparisonOf?:string}
export interface State {
  modelCooldowns?: Record<string,number>
  format: 1; libraries: Library[]; models: Model[]; defaultModel: string; jobs: Job[]; grants: string[]
}
export type WorkspaceInfo = Omit<State,'jobs'> & {roots: string[]; canPick: boolean; jobs: JobSummary[]}
export interface Change extends Id {
  type: Dimension; name: string; before?: string; fields?: string[]; reasons?: string[]
  original?: string[]; target?: string[]
}
export type Comparison = Record<'added'|'removed'|'changed'|'relocated'|'affected', Change[]>
export interface Guide {
  launch: {command: string; args: string[]}; skill: string; skillName: string; skillText: string
  examples: Record<string,string | undefined>; tools: {name: string; title: string; description: string}[]
}
export type Kind = 'feature'|'object'|'journey'|'detail'
export interface Probe {
  tool: 'wiki_browse'|'wiki_search'; build_id: string; tool_count: number
  terms?: {term: string; expanded?: boolean}[]; total: number; status: string; truncated: boolean
  detail_hint?: {id:string;title:string;message:string}; groups?: Record<string,number>; warning?: string
  results: {id?: string; type?: string; title?: string; kind?: string; count?: number; reader?: string
    readers?: string[]; summary?: string; entry?: string; depth?: string}[]
}
