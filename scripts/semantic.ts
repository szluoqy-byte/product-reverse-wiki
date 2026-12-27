import type * as Wiki from '../shared/knowledge.ts';
// Replay actual host outputs. No model, app or framework extractor is run here.
import {sample} from './samples.ts';

const results:Wiki.Payload={};
for(const [manifest,out] of [['petclinic/semantic','petclinic-semantic'],['oscar/basket','oscar-basket']]) {
  results[out]=await sample(manifest,out,{host:true,candidateFile:manifest.split('/')[1]+'.candidates.json'});
}
console.log(JSON.stringify(results,null,2));
