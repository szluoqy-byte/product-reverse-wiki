import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import digests from './replay-digests.json' with {type:'json'};

// The sealed Taiga protocols name exact source files. Only the reviewed,
// matching pair can replay an older recorded digest. This never substitutes
// one hash for another when writing a build or evaluating a new algorithm.
export function matchesReplayDigest(root:string,path:string,expected:unknown) {
  const body=readFileSync(join(root,path.replace(/\.mjs$/,'.ts')));
  const current=createHash('sha256').update(body).digest('hex');
  const pair=Object.hasOwn(digests,path)?digests[path as keyof typeof digests]:undefined;
  if(current===expected)return true;
  if(!pair||pair.original!==expected)return false;
  if(pair.migrated===current)return true;
  // Old inputs predate product.statements. Only the exact reviewed addition
  // below is dormant on these inputs. Require BOTH pinned digests, never
  // normalize arbitrary changes to a classifier or to its test corpus.
  if(!('statementExtension' in pair)||pair.statementExtension!==current)return false;
  const addition="  for(const note of e?.product?.statements??[])walk(note.body,'/evidence/product/statements',note.id,issues,review);\n";
  const prior=body.toString('utf8').replace(addition,'');
  return createHash('sha256').update(prior).digest('hex')===pair.migrated;
}
