// Evaluation side only. The reader receives the product snapshot and the frozen
// client requests. Reference answers are available only after MCP has closed.
import {join} from 'node:path'
import {loadBuild} from '../../../src/build.ts'
import {readProject} from '../../../src/source.ts'
import {inlineReading} from '../../../src/production/reading.ts'
import {assessDelivery,paper,readerPaper} from './delivery-panel.ts'
import {measureMcp,type Query} from './delivery.ts'
import type {Discovery} from '../../../service/wiki-discovery.ts'
import {check,json,sha,text,root} from './core.ts'
import {policy} from './runner.ts'
import {scoreRound,stage,verifyAnchor,verifyEdition,type Edition,type Anchor} from './anchor.ts'
import type {Reference} from './types.ts'

type Review=(stage:'raw'|'stored'|'mcp',job:string,message:string)=>Promise<string>
type Items={gold:Reference[];queries:Query[]}
export const clientHash=()=>{
  const file=text(join(root,'lib/delivery.ts'))
  const a=file.indexOf('export async function readQuestion('),b=file.indexOf('// Install only',a)
  check(a>=0&&b>a,'Missing client policy')
  return sha(file.slice(a,b).trim())
}
export function pinnedItems(anchor:Anchor,file:string){
  const {gold,queries}=json<Items>(file)
  const spec=anchor.protocol
  check(sha(gold)===spec.gold&&sha(queries)===spec.queries&&sha(anchor.ids)===sha(gold.map(r=>r[0]))&&
    sha(anchor.ids)===sha(queries.map(q=>q.id)),'Question set drift')
  check(sha(policy)===spec.policy&&sha(text(join(root,'lib/delivery-panel.ts')))===spec.evaluator&&
    sha(text(join(root,'lib/blind.ts')))===spec.renderer&&clientHash()===spec.client,'Evaluator or query policy drift')
  return {gold,queries}
}

interface Input {
  id:string; file:string; items:string; out:string; build:string
  model:string;effort:string;cli:string
  // Omit the original only when reusing the previous author output.
  lines?:string[];author:number;mapping:number
}
export async function evaluateRound(anchor:Anchor,previous:Edition,input:Input,review:Review,rank?:Discovery){
  verifyAnchor(anchor)
  verifyEdition(anchor,previous)
  const {protocol:p}=anchor
  check(input.id!==previous.id&&input.model===p.model&&input.effort===p.effort&&input.cli===p.cli,'Run or model drift')
  const {gold,queries}=pinnedItems(anchor,input.items)
  const project=readProject(input.file)
  check(project.snapshot.snapshot_id===p.snapshot&&sha(inlineReading(project).context)===p.packet,'Input drift')
  const {evidence}=loadBuild(input.out,input.build,{project,checkPages:true})
  const statements=evidence.product?.statements
  check(statements?.length,'Missing stored statements')
  const stored=paper(statements.map(s=>s.body))
  const measured=await measureMcp(input.out,input.build,queries,rank)
  const mcp=readerPaper(measured.answers)
  const judge=async(key:'raw'|'stored'|'mcp',cards:Parameters<typeof assessDelivery>[1])=>{
    const old=previous[key]
    if(sha(cards)===old.paper)return old
    const grades=await assessDelivery(gold,cards,p.seed,(job,prompt)=>review(key,job,prompt))
    return stage(cards,grades)
  }
  const edition:Edition={
    id:input.id,parent:sha(previous),anchor:sha(anchor),build:input.build,
    raw:input.lines?await judge('raw',paper(input.lines)):previous.raw,
    stored:await judge('stored',stored),mcp:await judge('mcp',mcp),
    cost:{author:input.author,mapping:input.mapping,calls:measured.answers.reduce((n,a)=>n+a.calls.length,0),
      characters:JSON.stringify(mcp).length}
  }
  return {edition,measured,report:scoreRound(anchor,previous,edition)}
}
