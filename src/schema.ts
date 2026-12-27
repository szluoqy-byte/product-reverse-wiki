import type * as Wiki from '../shared/knowledge.ts';
// Each version is closed. Choose it from the explicitly requested protocol,
// never by detecting a forbidden field and silently relaxing validation.
import Ajv2020 from 'ajv/dist/2020.js';
import current from '../schemas/product-wiki.schema.json' with {type:'json'};
import semantic from '../schemas/semantic-input.schema.json' with {type:'json'};
import revision from '../schemas/revision.schema.json' with {type:'json'};
import oldWiki from '../schemas/product-wiki.v0.2.schema.json' with {type:'json'};
import oldInput from '../schemas/semantic-input.v1.schema.json' with {type:'json'};

export const isCurrent=(k:Wiki.Payload)=>k?.format==='product-wiki.v0.3';
export const isNewPlan=(plan:Wiki.Payload)=>plan?.format==='discovery.v3';
export const semanticFormat=(plan:Wiki.Payload)=>isNewPlan(plan)?'semantic.v2':'semantic.v1';
const ajv=new Ajv2020();
const legacy=new Ajv2020();
legacy.addSchema(oldInput,semantic.$id);
const checkWiki=ajv.compile(current);
const checkInput=ajv.compile(semantic);
const checkRevision=ajv.compile(revision);
const checkOldWiki=legacy.compile(oldWiki);
const checkOldInput=legacy.getSchema(semantic.$id);
const checkOldRevision=legacy.compile({...revision,properties:{...revision.properties,format:{const:'revision.v1'}}});
export const wikiShape=(k:Wiki.Payload)=>isCurrent(k)?checkWiki:checkOldWiki;
export const inputShape=(format:string)=>format==='semantic.v1'?checkOldInput:checkInput;
export const revisionShape=(format:string)=>format==='semantic.v1'?checkOldRevision:checkRevision;

const shapes=new Map();
export function fieldDefinition(dimension:Wiki.Dimension,modern:boolean=true) {
  const schema:Wiki.Payload=modern?current:oldWiki;
  const kind=schema.properties[dimension].items.$ref.split('/').at(-1);
  if(modern)return schema.$defs[kind+'Fields'];
  const {properties:{id,basis,evidence_ids,gaps,...properties},required}=schema.$defs[kind];
  return {type:'object',properties,required:required.filter((k:string)=>Object.hasOwn(properties,k))};
}

export function fieldsShape(dimension:Wiki.Dimension,modern:boolean) {
  const key=modern+'-'+dimension;
  if(!shapes.has(key)) {
    const schema=modern?current:oldWiki;
    const def=fieldDefinition(dimension,modern);
    shapes.set(key,new Ajv2020().compile({...def,additionalProperties:false,$defs:schema.$defs}));
  }
  return shapes.get(key);
}
