import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import digests from './replay-digests.json' with {type:'json'};

// The sealed Taiga protocols name exact source files. Only the reviewed,
// matching pair can replay an older recorded digest. This never substitutes
// one hash for another when writing a build or evaluating a new algorithm.
export function matchesReplayDigest(root:string,path:string,expected:unknown) {
  const current=createHash('sha256').update(readFileSync(join(root,path.replace(/\.mjs$/,'.ts')))).digest('hex');
  const pair=Object.hasOwn(digests,path)?digests[path as keyof typeof digests]:undefined;
  return current===expected || (!!pair && pair.original===expected && pair.migrated===current);
}
