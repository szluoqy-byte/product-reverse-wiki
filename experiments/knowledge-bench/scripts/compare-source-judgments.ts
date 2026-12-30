import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {consistency} from '../lib/source-consistency.ts'

const [dir,option]=process.argv.slice(2)
if(!dir||option&&option!=='--repeat')throw Error('Usage: compare-source-judgments.ts DIR [--repeat]')
const read=(key:string)=>JSON.parse(readFileSync(resolve(dir,key+'.json'),'utf8'))
const result=consistency({exam:read('exam'),study:read('study'),proofs:read('proofs'),lock:read('lock'),
  protocol:read('protocol')},option==='--repeat'?read('sample-evidence'):undefined)
console.log(JSON.stringify(result,null,2))
