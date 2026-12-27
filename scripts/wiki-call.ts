// Small stdio client for smoke checks, including hosts without a built-in MCP UI.
import {parseArgs} from 'node:util';
import {withWiki} from '../service/wiki-client.ts';
import {tools,legacyTools} from '../service/wiki-tools.ts';

const {values,positionals}=parseArgs({allowPositionals:true,options:{
  port:{type:'string',default:'4180'},library:{type:'string'},legacy:{type:'boolean'}
}});
const [tool='wiki_list_baselines',body='{}']=positionals;
try {
  if(positionals.length>2||!Object.hasOwn(values.legacy?legacyTools:tools,tool))
    throw Error('pnpm wiki:call [--legacy] [--port 4180] [--library ID] <工具名> <JSON>');
  const args=JSON.parse(body);
  const data=await withWiki(Number(values.port),values.library,call=>call(tool,args),values);
  console.log(JSON.stringify(data,null,2));
} catch(error) {
  console.error((error instanceof Error?error.message:String(error)));
  process.exitCode=1;
}
