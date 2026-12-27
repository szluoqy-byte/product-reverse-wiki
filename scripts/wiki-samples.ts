import type * as Wiki from '../shared/knowledge.ts';
// Disposable catalog for testing the consumer. Never publish in the user's workspace.
import {cpSync,mkdtempSync,readdirSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Workspace} from '../service/workspace.ts';
import {startServer} from '../service/server.ts';
import {describeBuild} from '../service/versions.ts';
import {loadBuild} from '../src/build.ts';

const root=fileURLToPath(new URL('..',import.meta.url));
export async function sampleWiki(options:Wiki.Payload={}) {
  const storage=mkdtempSync(join(tmpdir(),'wiki-samples-'));
  const clean=()=>rmSync(storage,{recursive:true,force:true});
  try {
    const db=new Workspace({root,storage,roots:[root],samples:true,picker:null});
    try {
      for(const lib of db.state.libraries) {
        if(!lib.current&&lib.versions.length)db.publish(lib,{
          id:lib.versions[0].id,label:'隔离验证',expected:lib.current,release:lib.release
        });
        const from=join(root,'out','petclinic-facts');
        if(lib.id!=='petclinic-general'||!existsSync(join(from,'builds')))continue;
        for(const id of readdirSync(join(from,'builds')).sort().reverse()) {
          if(!/^B-[0-9a-f]{24}$/.test(id)||lib.versions.some(v=>v.id===id))continue;
          const bundle=loadBuild(from,id,{checkPages:true});
          if(bundle.knowledge.purpose!=='existing_product_behavior')continue;
          cpSync(join(from,'builds',id),join(db.dir(lib),'builds',id),{recursive:true});
          lib.versions.unshift(describeBuild(bundle));
          db.publish(lib,{id,label:'就诊取证示例',expected:lib.current,release:lib.release});
          break;
        }
      }
    } finally {await db.close();}
    const app=await startServer({...options,storage,port:0,picker:null,samples:false});
    return {url:app.url,port:new URL(app.url).port,async close(){try{await app.close();}finally{clean();}}};
  } catch(error) {clean();throw error;}
}
