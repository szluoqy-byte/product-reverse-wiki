import {sample} from './samples.ts';
console.log(JSON.stringify(await sample('petclinic/project','petclinic'),null,2));
