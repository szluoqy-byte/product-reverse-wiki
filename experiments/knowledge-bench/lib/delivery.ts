import {mkdtempSync,cpSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {withWiki} from '../../../service/wiki-client.ts'
import {Workspace} from '../../../service/workspace.ts'
import {startServer} from '../../../service/server.ts'
import type {Discovery} from '../../../service/wiki-discovery.ts'
import {describeBuild} from '../../../service/versions.ts'
import {loadBuild} from '../../../src/build.ts'
import {check,home} from './core.ts'
import type {Payload} from '../../../shared/knowledge.ts'

export interface Query {id:string;q:string;terms:string[]}
interface Answer {id:string;calls:{tool:string;args:Payload;status:string;truncated:boolean;results:Payload[]}[]}
type Call=Parameters<Parameters<typeof withWiki>[2]>[0]

// A query may only use frozen terms and identifiers actually seen on this
// connection. Scope each result to its question, including standalone facts.
// Never use a stored answer, record inventory or code location as a search key.
export async function readQuestion(query:Query,read:Call):Promise<Answer>{
  const calls:Answer['calls']=[]
  async function request(tool:string,args:Payload){
    const reply=await read(tool,args)
    const extra=reply.independent_statements as {results:Payload[];truncated:boolean}|undefined
    const results=reply.results
    calls.push({tool,args,status:String(reply.status),truncated:!!(reply.truncated||extra?.truncated),
      results:[...results,...extra?.results??[]]})
    return results
  }
  const terms=query.terms
  const main=await request('wiki_search',{terms,limit:6})
  const detail=await request('wiki_search',{terms,kind:'detail',limit:6})
  const heads=main.filter(x=>x.kind!=='detail').slice(0,3)
  for(const {id,kind} of heads){
    const section=kind==='journey'?'steps':kind==='feature'?'actions':'record'
    await request('wiki_read',{id,section,limit:6})
  }
  for(const {id} of detail.slice(0,4))await request('wiki_read',{id,section:'record',limit:6})
  const top=heads[0]??detail[0]
  if(top){
    const id=top.id
    await request('wiki_related',{id,limit:6})
    for(const section of ['conditions','rules','interfaces'])await request('wiki_read',{id,section,limit:6})
  }
  return {id:query.id,calls}
}

// Install only the selected preview in a disposable catalog. The regular MCP
// protocol cannot see the user's workspace, and their current pointer is intact.
export async function measureMcp(out:string,build:string,queries:Query[],rank?:Discovery){
  const bundle=loadBuild(out,build,{checkPages:true})
  const snapshot=bundle.knowledge.snapshot_id
  const storage=mkdtempSync(join(tmpdir(),'wiki-delivery-'))
  const opts={storage,roots:[home],samples:false,picker:null}
  try {
    const db=new Workspace({root:home,...opts})
    try{
      const lib=db.create({name:bundle.evidence.snapshot.product,sources:[]})
      cpSync(join(out,'builds',build),join(db.dir(lib),'builds',build),{recursive:true})
      lib.versions.push(describeBuild(bundle))
      db.publish(lib,{id:build,label:'实验快照',expected:null,release:0})
    }finally{await db.close()}
    const app=await startServer({...opts,port:0,rank})
    try{
      return await withWiki(Number(new URL(app.url).port),undefined,async call=>{
        const list=await call('wiki_list_baselines')
        const base=list.results[0]
        check(list.results.length===1&&base.build_id===build&&base.snapshot_id===snapshot,'Incorrect baseline')
        const {library_id,build_id}=base
        // Meter one copy of each structured response including metadata and
        // links. Selection and browsing are fixed setup, outside the queries.
        const volume:{characters:number;bytes:number}[]=[]
        let characters=0,bytes=0
        const read:Call=async(tool,args)=>{
          const response=await call(tool,{...args,library_id,build_id})
          check(response.library_id===library_id&&response.build_id===build&&response.snapshot_id===snapshot,'MCP version drift')
          const body=JSON.stringify(response)
          characters+=body.length
          bytes+=Buffer.byteLength(body)
          return response
        }
        const catalog=await read('wiki_browse')
        const answers:Answer[]=[]
        for(const q of queries){
          characters=bytes=0
          answers.push(await readQuestion(q,read))
          volume.push({characters,bytes})
        }
        return {snapshot,build,catalog:catalog.results,answers,volume}
      })
    }finally{await app.close()}
  }finally{rmSync(storage,{recursive:true,force:true})}
}

type Grade={id:string;status:string}
export function retention(extracted:Grade[],stored:Grade[],retrieved:Grade[]){
  const stages=[extracted,stored,retrieved].map(votes=>new Map(votes.map(v=>[v.id,v.status])))
  for(const [i,table] of stages.entries()){
    check(table.size===[extracted,stored,retrieved][i].length&&table.size===extracted.length,'Missing or duplicate grade')
    check(extracted.every(v=>/^[HPMX]$/.test(table.get(v.id)??'')),'Unpaired grade')
  }
  const rows=extracted.map(({id})=>{
    const [a,b,c]=stages.map(table=>table.get(id)==='H')
    return {id,a,b,c}
  })
  const count=(condition:(row:typeof rows[number])=>boolean)=>rows.filter(condition).length
  return {n:rows.length,extracted:count(x=>x.a),stored:count(x=>x.b),retrieved:count(x=>x.c),
    lostMapping:count(x=>x.a&&!x.b),onlyStored:count(x=>!x.a&&x.b),
    lostRetrieval:count(x=>x.b&&!x.c),onlyRetrieved:count(x=>!x.b&&x.c),
    retained:count(x=>x.a&&x.b&&x.c),matchedInput:count(x=>x.a&&x.c)}
}

export function eightDimensions(extracted:Grade[],stored:Grade[],retrieved:Grade[]){
  const groups=[extracted,stored,retrieved] as const
  const subset=(predicate:(id:string)=>boolean)=>{
    const [a,b,c]=groups.map(rows=>rows.filter(v=>predicate(v.id)))
    check(a.length>0,'Empty stratum')
    return retention(a,b,c)
  }
  check(extracted.every(v=>/^Q[1-8][BD]\d+$/.test(v.id)),'Require neutral eight-axis reference IDs')
  const axes=Array.from({length:8},(_,axis)=>{
    const belongs=(id:string)=>Number(id[1])===axis+1
    return {axis:axis+1,...subset(belongs),
      breadth:subset(id=>belongs(id)&&id[2]==='B'),depth:subset(id=>belongs(id)&&id[2]==='D')}
  })
  return {total:retention(...groups),breadth:subset(id=>id[2]==='B'),depth:subset(id=>id[2]==='D'),axes}
}
