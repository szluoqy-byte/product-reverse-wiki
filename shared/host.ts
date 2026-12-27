// The parts of the extraction engine's callback protocol used by the model adapter.
import type {Id} from './domain.ts'
import type {Payload} from './knowledge.ts'
export interface FileInfo {repo:string; path:string; lines:number}
interface SourceLine {line:number; text:string}
export interface Reference {repo:string; path:string; start:number; end?:number; anchor?:string}
export type Sources = Record<string,Reference>
export type Seen=Map<string,Map<number,Set<string>>>
export type {Project} from './knowledge.ts'
export type Task = {sources?:Sources} & (
  {phase:'discover';survey:object} |
  {phase:'extract';task:Id & {title:string};files:FileInfo[];neighbors:unknown[]} |
  {phase:'connect';index:unknown} |
  {phase:'review';task:string;round:number;page?:object;items:Payload[];base_digest:string;inspection_digest:string}
)
export interface Host {
  packet():{files:FileInfo[]}
  packet(repo:string,path:string,range:{start?:number;limit:number}):{lines:SourceLine[];repo:string;path:string;total:number}
  locate(term:string,scope:object):{total:number; matches:(SourceLine & {repo:string;path:string})[]}
  brief():{submission:string;fields:unknown;trace:unknown;facts:unknown}
  citation(repo:string,path:string,start:number,end:number,anchor:string):Reference
  part?(task:string):{records:Id[];flows:Id[];sources:Sources}
  proofPlan?(params:object):unknown
  support?(params:object):{statement:{tasks:string[]}}
  propagation?(params:object):unknown
  branches?(params:object):unknown
  intents?(params:object):{submission:unknown;guide:unknown}
}
export interface ToolArgs {
  repo?:string; path?:string; start?:number; limit?:number; id?:string; term:string; task:string
  focus?:string; subject?:string; axis?:string; offset?:number; section:'fields'|'submission'|'facts'|'trace'
}
export interface Submission {
  noChange?:boolean; sources?:Sources; tasks?:unknown[]; records?:{dimension:string}[]; flows?:unknown[]
  notes?:unknown; out_of_scope?:unknown
}
