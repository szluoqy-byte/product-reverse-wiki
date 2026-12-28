import {join} from 'node:path'
import {root,text,sha,check} from '../lib/core.ts'

// Old MCP runs depend on the previous selector. Only its import locations
// differ. Verify that restoring those paths reproduces the exact old file.
export function archivedSearch(files:Record<string,string>){
  const live={...files}
  const old=text(join(root,'versions/joint-v2.ts'))
    .replaceAll("from '../../../shared/","from '../shared/")
    .replaceAll("from '../../../service/wiki-","from './wiki-")
  check(sha(old)===files['service/wiki-joint.ts'],'archived joint search drift')
  delete live['service/wiki-joint.ts']
  return live
}
