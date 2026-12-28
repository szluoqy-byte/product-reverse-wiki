import {join} from 'node:path'
import {root,check,sha,text} from '../lib/core.ts'

// Historical projections are immutable copies with imports relocated to
// the benchmark directory. Compare the original bytes, including imports.
export function verifyArchive(hashes:Record<string,string>,version:'2.1'|'2.3'){
  const live={...hashes}
  for(const name of ['projection','facets','placement']){
    const file=name==='projection'?'delivery-v'+version:name+'-v2.3'
    const original=text(join(root,'versions',file+'.ts'))
      .replaceAll("from '../../../shared/","from '../../shared/")
      .replaceAll("from '../../../src/production/","from './")
      .replaceAll("from '../../../src/","from '../")
      .replace("from './placement-v2.3.ts'","from './placement.ts'")
      .replace("from './facets-v2.3.ts'","from './facets.ts'")
    const key='src/production/'+name+'.ts'
    check(sha(original)===live[key],'archived projection drift '+key)
    delete live[key]
  }
  return live
}
