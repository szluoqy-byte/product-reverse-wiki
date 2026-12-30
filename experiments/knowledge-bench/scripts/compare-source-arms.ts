import {readFileSync,existsSync} from 'node:fs'
import {resolve} from 'node:path'
import {contrast,type Comparison} from '../lib/source-contrast.ts'

// Arguments are result directories, in experimental order. The common
// control will appear only once. Use source-blind for Git source verification.
const inputs=process.argv.slice(2).map((dir):Comparison=>{
  const file=(name:string)=>resolve(dir,name+'.json')
  const read=(name:string)=>JSON.parse(readFileSync(file(name),'utf8'))
  return {exam:read('exam'),study:read('study'),proofs:read('proofs'),lock:read('lock'),protocol:read('protocol'),
    delivery:existsSync(file('delivery'))?read('delivery'):undefined}
})
console.log(JSON.stringify(contrast(inputs),null,2))
