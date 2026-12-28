import type {Adapter, Dimension, Id} from './domain.ts'

export type {Dimension} from './domain.ts'

// Both historical product-wiki.v0.2 and the current v0.3 use these dimensions.
// Version-specific requirements and closed field sets are validated by AJV.
export const dimensions: Dimension[] = ['capabilities','contexts','objects','rules','behaviors','relations','interactions','journeys']
export interface Metadata extends Id {
  basis:string; gaps:string[]; evidence_ids:string[]
}
export interface Goal {actor:string; goal:string; scope:string; result:string; behavior_ids:string[]; refs:string[]}
export interface Feature extends Metadata {
  name:string; domain:string; entries:string[]; feature_path:string[]; aliases:string[]; depth:string; goals?:Goal[]
}
export interface Condition {
  behavior_id:string; stage:string; kind:string; when:string; then:string; otherwise?:string; refs:string[]
}
export interface Dependency {
  behavior_id:string; kind:string; data:string; source:string; object_id?:string; refs:string[]
}
export interface Context extends Metadata {
  actor:string; preparation?:string[]; configuration:string[]; prerequisites:string[]; conditions?:Condition[]; data_dependencies?:Dependency[]
}
export interface Entity extends Metadata {
  name:string; identity:string[]; states:string[]; attributes?:string[]; associations?:{target_id:string;description:string}[]
}
export interface Field {
  field_id:string; value_type?:string; initial_value?:string|number|boolean|null; required?:boolean; allow_blank?:boolean
  min_length?:number; max_length?:number; minimum?:number; maximum?:number; options_source?:string
  options?:(string|boolean|number|null)[]; format?:string
}
export interface Rule extends Metadata {subject:string; layer:string; when:string; effect:string; field?:Field}
export interface Observation {refs?:string[]; where:string; when:string; what:string; outcome?:string}
export interface Effect {object_id:string; access:string; detail:string; fields?:string[]}
export interface Transition {from_state:string;to_state:string}
export interface Change extends Transition {
  object_id:string;when:string;recorded_failure?:string;observation:number;outcome:string;refs:string[]
}
export interface Behavior extends Metadata {
  capability_id:string; context_id:string; object_id:string; entry:string; action:string; rule_ids:string[]
  changes?:Change[]; before:string; input:string; observations:Observation[]; after:string
  effects?:Effect[]; transition?:Transition; check?:string
}
export interface Interaction extends Metadata {
  behavior_id:string; rule_ids:string[]; operation:string; sender:string; receiver:string; mode:string
  correlation:string[];mapping:string[];result:string
}
export interface Endpoint {behavior_id:string;object_id:string;access:string}
export interface Impact {
  write:Endpoint; read:Endpoint; scope:string; when:string; timing:string; result:string; except?:string
  refs:{write:string[];read:string[];link:string[]}
}
export interface Relation extends Metadata {from_id:string; to_id:string; kind:string; reason:string; impact?:Impact}
export interface Edge {when:string; to_step:string; exception?:{observation:number;resolution:string}}
export interface Step {step_id:string; behavior_id:string; carry:string[]; next:Edge[]}
export interface Readback {
  method:string; write:string; read:string; observe:string; scope:string[]; link:string; displayed:string[]
  observation:number; limitation?:string; refs:{write:string[];read:string[];observe:string[];link:string[]}
}
export interface Journey extends Metadata {
  goal:string; start:string; end:string; steps:Step[]; readback?:Readback; check?:string; verification_path?:string
}
export interface Rows {
  capabilities:Feature; contexts:Context; objects:Entity; rules:Rule; behaviors:Behavior
  relations:Relation; interactions:Interaction; journeys:Journey
}
export type Sections = {[K in Dimension]:Rows[K][]}
export type Fact = Rows[Dimension]
export type IndexedFact = Metadata & Partial<Feature & Context & Entity & Rule & Behavior & Interaction & Relation & Journey>
export type Index = Map<string,{type:Dimension;row:IndexedFact}>
export interface Knowledge extends Sections {
  build_id:string; snapshot_id:string; gaps:string[]; scope:string; format:string; purpose?:string; evidence_file:string
}

export interface Repository {
  repository:string;path?:string;commit:string;github:boolean;include:string[];exclude?:string[];wholeRepository?:boolean;adapter:Adapter
}
export interface Snapshot {
  product:string; profile:string; repos:Record<string,Repository>; snapshot_id:string
  kind:string; release_verified:boolean; runtime_observed:boolean; configuration:string
}
export interface SourceRef {path:string; start:number; end?:number; anchor:string}
export interface Citation extends Id {
  repo:string; path:string; lines:[number,number]; anchor:string; blob:string; url?:string
}
export interface Coverage {
  tracked:number; selected:number; unmatched:string[]; skipped?:Record<string,number>
  excludedByUser?:number; unmatchedExclude?:string[]; entries?:number; operations?:number; notes?:string[]
  traced?:{route:string;id:string;operation:string|null;readback:string|null;stopped:string|null}[]; cited_files?:number; citations?:number
}
export interface SourceFiles {
  meta:Repository; files:Map<string,string>; blobs:Map<string,string>; coverage:Coverage
}
export interface Project {snapshot:Snapshot; sources:Record<string,SourceFiles>}

// Extensible model submissions, detector annotations and legacy report payloads.
// These records are validated by their protocol before entering a published bundle.
export type Payload=Record<string,any>
export type Ask=(focus:string,kind:string,subject:string,related:string[],question:string,extra?:Payload,priority?:number,also?:string[])=>void
export interface ProductStatement {
  id:string;type:string;body:string;record_ids:string[];evidence_ids:string[]
}
export interface Evidence {
  build_id:string; origin:string; format:string; product?:{report:Payload; plan:Payload; origin:Payload; part_digests:Payload; statements?:ProductStatement[]}
  semantic?:Payload; snapshot:Snapshot; evidence:Citation[]
}
export interface Generator {version:string;node:string;icu?:string;revision:string}
export interface BuildInput {
  product:string; snapshot_id:string; generator:Generator; mode:string; candidates_digest?:string
}
export interface Manifest {
  build_id:string; input:BuildInput; counts:Record<Dimension,number>; detailed:string[]
  coverage:Record<string,Coverage>; pages:Record<string,string>; content:string
}
export interface Analyzed {knowledge:Knowledge; evidence:Evidence; coverage:Record<string,Coverage>}
export interface Bundle {knowledge:Knowledge;evidence:Evidence;manifest:Manifest}
export interface Builder {
  k:Knowledge
  cite(repo:string,ref:SourceRef):string
  add<D extends Dimension>(dimension:D,id:string,fields:Omit<Rows[D],keyof Metadata>,refs:(string|null|undefined|false)[],gaps?:string[],basis?:string):Rows[D]
  finish(retained?:string[]):{knowledge:Knowledge;evidence:Evidence}
}

export type Page<T=Payload>={start:number;total:number;next_start:number|null;items:T[]}
export type PageOptions={start?:number;limit?:number;focus?:string;task?:string;subject?:string}
export interface PagedReader<Detail=Payload,Summary=Payload> {
  (options:PageOptions & {id:string}):Detail
  (options?:PageOptions & {id?:undefined}):Page<Summary> & {counts?:Record<string,number>}
  (options:PageOptions & {id?:string}):Detail | Page<Summary>
}

// The standalone reader intentionally receives only public source locations.
// v0.2 stores verification details on the flow. v0.3 stores them on the journey.
export interface ReaderFlow extends Id {
  steps:{step_id:string;needs:string[];edges:string[][]}[]
  check?:Omit<Readback,'displayed'|'observation'> & {compare:string[];ambiguity?:string}
}
export interface ReaderData {
  knowledge:Knowledge
  sources:Pick<Citation,'id'|'repo'|'path'|'lines'|'url'>[]
  flows:ReaderFlow[]
  repos:{id:string;commit:string}[]
  product:string
  library?:string
  version?:string
}
