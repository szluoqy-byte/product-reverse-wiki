import {CallToolResultSchema,type Tool} from '@modelcontextprotocol/sdk/types.js';
import type {Probe} from '../shared/domain.ts';
import {fileURLToPath} from 'node:url';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {tools,legacyTools} from './wiki-tools.ts';
import {ensure,UserError} from './util.ts';

// The five current tools and the legacy profile share this envelope.
// Individual tool shapes are checked by the corresponding Zod schema.
type Reply=Record<string,unknown> & {results:import('../shared/knowledge.ts').Payload[]}
type Call=(name:string,args?:Record<string,unknown>)=>Promise<Reply>;

export function launch(port:number,library?:string,legacy=false) {
  const args=['--experimental-strip-types',fileURLToPath(new URL('../mcp.ts',import.meta.url)),'--port',String(port)];
  if(library)args.push('--library',library);
  if(legacy)args.push('--legacy');
  return {command:process.execPath,args};
}

// Exercise the same stdio command shown to the user. No shell or custom executable.
export async function withWiki<T>(port:number,library:string|undefined,use:(call:Call,tools:Tool[])=>Promise<T>,{legacy=false}={}) {
  const client=new Client({name:'wiki-check',version:'1.0.0'});
  try {
    await client.connect(new StdioClientTransport(launch(port,library,legacy)),{timeout:10000});
    const {tools:available}=await client.listTools();
    const names=Object.keys(legacy?legacyTools:tools);
    ensure(available.length===names.length&&names.every(name=>available.some(t=>t.name===name&&t.annotations?.readOnlyHint)),
      '连接缺少只读查询工具',502);
    const call:Call=async(name,args={})=>{
      const r=CallToolResultSchema.parse(await client.callTool({name,arguments:args}));
      if(r.isError)throw new UserError(r.content[0]?.type==='text'?r.content[0].text:'工具调用失败',422);
      ensure(r.structuredContent?.tool===name && Array.isArray(r.structuredContent.results),'未收到有效的知识库响应',502);
      return r.structuredContent as Reply;
    };
    return await use(call,available);
  } finally { await client.close(); }
}

export async function probe(port:number,library:string,terms:string[]=[],kind?:string):Promise<Probe> {
  const browse=Array.isArray(terms)&&!terms.length;
  const tool=browse?'wiki_browse':'wiki_search';
  const schema=tools[tool].inputSchema.shape;
  ensure(schema.kind.safeParse(kind).success,'请选择功能、对象或旅程。查明细时请填写检索词');
  const parsed=browse?null:tools.wiki_search.inputSchema.shape.terms.safeParse(terms);
  ensure(browse||parsed?.success,'请输入 1 到 6 个检索词，每词最多 180 字');
  try {
    return await withWiki(port,library,async(call,available)=>{
      const {results}=tools.wiki_list_baselines.outputSchema.parse(await call('wiki_list_baselines'));
      const version=results.find(r=>r.library_id===library&&r.current);
      ensure(version,'请先发布该库或重新选择',409);
      const request={library_id:library,build_id:version.build_id,kind,...(parsed?.success&&{terms:parsed.data})};
      const response=tools[tool].outputSchema.parse(await call(tool,request));
      return {...response,tool_count:available.length};
    });
  } catch(error) {
    if(error instanceof UserError)throw error;
    throw new UserError('无法启动本机 MCP，请检查 Node.js 和项目依赖',502);
  }
}
