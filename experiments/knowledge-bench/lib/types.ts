import type {Payload,Snapshot,Coverage} from '../../../shared/knowledge.ts';
import type {snapshot} from './core.ts';
import type {aggregate} from './runner.ts';

export type {Payload};
export type Hashes=Record<string,string>;
export interface Method {
  key:string; name:string; adapter:'text'|'semantic'; strategy:string;
  repository?:string; commit?:string;
  files?:string[]; plan_files?:string[]; write_files?:string[]; review_files?:string[];
}
export interface Limits {maxCalls:number; totalTokens:number; outputTokens:number}
export interface Budget extends Limits {normalCalls:number;targets:number[];repairTarget:number}
export interface Protocol {
  target:string; model:string; effort:string; mode:string; provider:string; budget:Budget;
  references:{perAxis:number}; dimensions:[string,string,string][];
  assessment:{seed:string;accuracyPerDimension:number};
  paired?:{prior:string;branches:Record<string,string[]>;implementation:Hashes;gold:string;scope:string;generator:string;carry?:import('./carry.ts').Carry};
  calibration?:{mode:string;script:Hashes;changes:{write:string;review:string}};
}
export interface Registration {
  run:string; caseId:string; at:string; snapshot_id:string; source:string;
  protocol:string; methods:string; cli:string; argv:string[]; versions:Record<string,Hashes>;
}
export interface Run {
  run:string;dir:string;config:string;arms:Method[];src:Source;p:Protocol;seal:Registration;
  read:<T=Payload>(path:string)=>T;
  offline?:boolean;reviewerRepair?:boolean;
  queue?:import('../scripts/throttle.ts').ProviderQueue;
}
export type Source=ReturnType<typeof snapshot>;
export interface FileInfo {key:string;repo:string;path:string;lines:number;blob?:string;sha256:string}
export interface SourceManifest {
  snapshot:Snapshot;coverage:Record<string,Coverage>;files:FileInfo[];packet_sha256?:string;lines?:number
}
export interface Meter {
  ms:number;usage:{input_tokens:number;cached_input_tokens:number;output_tokens:number;reasoning_output_tokens:number}
}
export type Costs=ReturnType<typeof aggregate>;
export type Reference=[id:string,statement:string,refs:string[]];
export interface Row {task?:string;value:string}
export interface Card {n:number;body:string;refs:string[]}
export interface Paper {
  code:string;arm:Method;meta:Payload;cards:Card[];rows:Row[];saved:Row[];transport:Payload|null
}
export interface Frame {labels:{n:number;dim:number;intent:string}[];draw:{n:number;dim:number}[];population:number[]}
export type Frames=Record<string,Frame>;
export type Grades=Record<string,Payload[]>;
export interface Vote {id:string;status:string;cited:(string|number)[];note?:string;quote?:string}
export interface Panel {
  roster:Paper[];frames:Frames;hits:Grades;accuracy:Grades;focus:Grades;proof:Grades;marker:Payload;plan:Payload
}
export interface Plan {format:string;snapshot_id:string;tasks:{id:string;roots:{repo:string;path:string}[]}[];sources:Payload}
export interface PacketInput {
  seed:string|string[];roster:{code:string;arm:{key:string};rows:{value:string}[];cards:Pick<Card,'n'|'body'>[]}[];
  reference:Reference[];frames:Record<string,Pick<Frame,'draw'>>;files:Payload[]
}
export interface Detail extends Payload {
  key:string;hits:Payload[];proof:Payload[];accuracy:Payload[];focus:Payload[];cards:Card[];frame:Frame;rows:string[];
}
export interface AuditNote {id?:string;n?:number;method?:string;note:string;refs:string[]}
export interface Report extends Payload {
  summary:Payload & {product:string;run:string;arms:Payload[];methodology:Protocol;compare:Payload[];costs:Payload;sources:Payload[];methods:Method[]};
  detail:Detail[];reference:Reference[];files:FileInfo[];eligibility?:Payload[];auditNotes?:AuditNote[];notes?:string[]
}
