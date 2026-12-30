import {existsSync,readFileSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {type Exam,type Study,verifyExam,summarize} from '../lib/source-blind.ts'
import {deliverySummary} from '../lib/source-delivery.ts'
import {verifyProofs} from '../lib/source-proof.ts'
const [dir,repo]=process.argv.slice(3)
if(!dir)throw Error('Usage: pnpm bench source-blind DIR [REPOSITORY]')
const file=(n:string)=>join(resolve(dir),n+'.json')
const load=(n:string)=>JSON.parse(readFileSync(file(n),'utf8'))
const exam:Exam=load('exam'),study:Study=load('study')
const cache=new Map<string,string>()
const source=repo?(name:string)=>{
  if(!cache.has(name))cache.set(name,execFileSync('git',['-C',resolve(repo),'show',exam.commit+':'+name],
    {encoding:'utf8',maxBuffer:8*1024*1024}))
  return cache.get(name)!
}:undefined
if(source)verifyExam(exam,source)
const result=summarize(exam,study)
if(existsSync(file('lock'))||existsSync(file('proofs')))
  verifyProofs(exam,study,load('lock'),load('protocol'),load('proofs'),source)
const delivery=existsSync(file('delivery'))?deliverySummary(exam,study,load('delivery'),load('protocol')):undefined
console.log(JSON.stringify({...result,delivery},null,2))
