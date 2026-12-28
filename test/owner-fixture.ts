import type {Generation} from '../src/production/document.ts'

// Stand-in for the assignment review only. The existing mapping fixtures
// exercise the same data and structural rejection paths as before.
export function assignments(prompt:string){
  return prompt.split('\n').filter(s=>s.startsWith('{"key":')).map(s=>
    JSON.parse(s) as {key:string;source:string[];target:string})
}
export function acceptOwners(g:Pick<Generation,'name'|'prompt'>) {
  if(g.name.startsWith('ownership-'))return assignments(g.prompt).map(a=>a.key+'|Y').join('\n')
}
