import type {CallToolResult} from '@modelcontextprotocol/sdk/types.js';
import type {ZodObject} from 'zod';
import {parseArgs} from 'node:util';
import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js';
import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js';
import {instructions,tools,legacyTools} from './service/wiki-tools.ts';

const {values:{port,library,legacy}}=parseArgs({options:{port:{type:'string',default:'4180'},library:{type:'string'},legacy:{type:'boolean'}}});
if(!/^\d{1,5}$/.test(port)||Number(port)<1||Number(port)>65535)throw Error('无效的本机服务端口');
if(library!==undefined&&!/^[a-z0-9-]{1,100}$/.test(library))throw Error('无效的知识库 ID');

const server=new McpServer({name:'product-wiki',version:legacy?'1.0.0':'2.0.0'},{instructions});
const failure=(text:string):CallToolResult=>({isError:true,content:[{type:'text',text}]});
type Definition={title:string;description:string;inputSchema:ZodObject;outputSchema?:ZodObject};
const definitions:Record<string,Definition>=legacy?legacyTools:tools;
for(const [name,definition] of Object.entries(definitions)) {
  server.registerTool(name,{
    ...definition,annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}
  },async(args,{signal})=>{
    if(library&&args.library_id&&args.library_id!==library)return failure('该连接未开放此库，请使用 wiki_list_baselines 查看可读版本。');
    try {
      const response=await fetch('http://127.0.0.1:'+port+'/api/agent/'+name,{
        method:'POST',redirect:'error',headers:{'X-Wiki-Client':'agent','Content-Type':'application/json',
          ...(legacy&&{'X-Wiki-Profile':'legacy'})},
        body:JSON.stringify(library?{...args,library_id:library}:args),
        signal:AbortSignal.any([signal,AbortSignal.timeout(20000)])
      });
      const data:Record<string,unknown>=await response.json();
      if(!response.ok)return failure(typeof data.error==='string'?data.error:'查询失败，请检查发布版本。');
      if(data.tool!==name || (args.build_id&&(data.build_id!==args.build_id||data.library_id!==args.library_id)))
        return failure('知识库响应与请求不一致，请重新核对基线。');
      return {structuredContent:data,content:[{type:'text',text:JSON.stringify(data)}]};
    } catch(error) {
      return failure(error instanceof Error&&error.name==='TimeoutError'?'本机查询超时，请缩小范围重试。':'无法读取本机知识库，请确认服务与端口 '+port+'。');
    }
  });
}
await server.connect(new StdioServerTransport());
