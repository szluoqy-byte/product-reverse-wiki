import type * as Wiki from '../shared/knowledge.ts';
import {readFileSync} from 'node:fs';
import {dimensions} from './source.ts';
import {fieldDefinition} from './schema.ts';
import {guidance,purpose} from './boundary.ts';

const resource=(path:string)=>readFileSync(new URL('../.agents/skills/reverse-product-knowledge/'+path,import.meta.url),'utf8');

// Host runtimes without native Skill discovery can use the same instructions.
// Keep the code itself out of this response. The host requests only what it needs.
export function brief(project:Wiki.Project) {
  const {snapshot,sources}=project;
  if(snapshot.profile!=='general') throw Error('Agent 取证请使用默认 general 模式');
  const fields:Wiki.Payload={};
  for(const d of dimensions.filter(d=>d!=='journeys')) {
    const def=fieldDefinition(d);
    fields[d]=Object.fromEntries(Object.entries<Wiki.Payload>(def.properties)
      .filter(([key])=>!['id','basis','evidence_ids','gaps'].includes(key))
      .map(([key,v])=>[key+(def.required.includes(key)?'':'?'),v.items?.properties?Object.keys(v.items.properties):v.enum ??
        (v.type==='array'?(v.items.type??v.items.$ref?.split('/').at(-1))+'[]':v.type??v.$ref?.split('/').at(-1))]));
  }
  return {
    product:snapshot.product,snapshot_id:snapshot.snapshot_id,purpose,boundary:guidance,
    formats:{discovery:'discovery.v3',input:'semantic.v2',revision:'revision.v2',knowledge:'product-wiki.v0.3'},
    repos:Object.fromEntries(Object.entries(sources).map(([key,s])=>[key,{...s.meta,...s.coverage}])),
    instructions:resource('SKILL.md').split('---\n').slice(2).join('---\n').trim(),
    trace:resource('references/trace.md'),submission:resource('references/submission.md'),
    product_workflow:resource('references/product.md'),
    inspection:resource('references/inspect.md'),facts:resource('references/facts.md'),
    fields,schemas:['schemas/discovery.schema.json','schemas/semantic-input.schema.json','schemas/product-wiki.schema.json','schemas/revision.schema.json']
  };
}
