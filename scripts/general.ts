import type * as Wiki from '../shared/knowledge.ts';
import {execFileSync} from 'node:child_process';
import {sample} from './samples.ts';

function check({portal,contract}:Wiki.Payload,paths:Wiki.Payload) {
  const pinned=execFileSync('git',['--no-replace-objects','-C',paths.portal,'ls-tree',portal.commit,'realworld'],{encoding:'utf8'});
  if(pinned.trim()!=='160000 commit '+contract.commit+'\trealworld')
    throw Error('前端声明的契约子模块和样例版本不一致');
}

const results=process.argv.includes('--host')
  ? {oscar:await sample('oscar/project','oscar',{host:true})}
  : {conduit:await sample('conduit/project','conduit',{check}),
      petclinic:await sample('petclinic/general','petclinic-general')};
console.log(JSON.stringify(results,null,2));
