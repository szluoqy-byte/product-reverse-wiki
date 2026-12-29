import Fastify from 'fastify';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import {readFileSync,existsSync} from 'node:fs';
import {join,resolve,delimiter} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {Workspace,type Picker} from './workspace.ts';
import type {EnvironmentModel} from './model-store.ts';
import {ensure,find,number,UserError,errorCode,errorMessage} from './util.ts';
import {loadBuild} from '../src/build.ts';
import {renderReader} from '../scripts/reader.ts';
import {glossary} from './wiki-reader.ts';
import type {Discovery} from './wiki-discovery.ts';
import {api,isAgentQuery} from './api.ts';

const root=fileURLToPath(new URL('../',import.meta.url));
const defaultRoots=[root,join(root,'.local','inputs')].filter(existsSync);
const contentTypes:Record<string,string>={js:'text/javascript',css:'text/css',html:'text/html',svg:'image/svg+xml'};

function guard(req:FastifyRequest,bindHost:string) {
  const host=req.headers.host,{localAddress,localPort}=req.socket;
  const suffix=localPort===80?'':':'+localPort;
  // Validate Host against the connection's destination even on a wildcard listener.
  const localAlias=localAddress==='127.0.0.1' && (host==='localhost'+suffix || host===bindHost+suffix);
  ensure(localAddress && (host===localAddress+suffix || localAlias),'请使用服务所在机器的 IP 地址和端口访问',403);
  const origin='http://'+host;
  ensure(!req.headers.origin || req.headers.origin===origin,'不允许跨站请求',403);
  ensure(['GET','HEAD','POST'].includes(req.method),'不支持此请求方式',405);
  const url=new URL(req.url,origin);
  ensure(url.origin===origin && url.pathname===req.url.split('?')[0],'请求地址无效',400);
  const path=url.pathname;
  if(!path.startsWith('/api/'))return ensure(req.method!=='POST','只允许读取',405);
  const client=req.headers['x-wiki-client'];
  if(isAgentQuery(path)){
    ensure(client==='agent'||client==='workspace','请使用知识查询客户端',403);
    ensure(req.method==='POST','查询参数请通过 POST 提交',405);
  } else ensure(client==='workspace','请从管理页面访问',403);
  if(req.method==='POST')ensure(req.headers['content-type']?.split(';')[0]==='application/json','只接受 JSON 请求',415);
}

function transport(app:FastifyInstance,host:string) {
  app.addHook('onRequest',async (req,reply)=>{
    reply.headers({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
      'X-Frame-Options':'DENY','Cross-Origin-Resource-Policy':'same-origin'});
    guard(req,host);
  });
  app.addHook('preValidation',async req=>{
    if(req.method==='POST')ensure(req.body && typeof req.body==='object' && !Array.isArray(req.body),'请提交 JSON 对象');
  });
  app.setNotFoundHandler(()=>{throw new UserError('找不到该接口',404);});
  app.setErrorHandler((error,_req,reply)=>{
    if(error instanceof UserError)return reply.code(error.status).send({error:error.message});
    if(errorCode(error)==='FST_ERR_CTP_BODY_TOO_LARGE')return reply.code(413).send({error:'请求过大'});
    if(error instanceof Error&&'statusCode' in error&&error.statusCode===400)return reply.code(400).send({error:'请求格式有误'});
    console.error('服务内部错误',errorCode(error)|| (error instanceof Error?error.name:'unknown'));
    return reply.code(500).send({error:'数据读取或校验失败，请检查服务工作区与构建的完整性'});
  });
}

function pages(app:FastifyInstance, db:Workspace, dist:string) {
  app.get('/*',(req,reply)=>{
    const path=req.url.split('?')[0];
    if(path==='/favicon.ico')return reply.code(204).send();
    const read=path.match(/^\/read\/([a-z0-9-]+)(?:\/(B-[a-f0-9]{24}))?\/?$/);
    if(read) {
      const lib=db.library(read[1]);
      if(!read[2]) {
        ensure(lib.current,'此库还没有已发布版本',404);
        return reply.redirect('/read/'+lib.id+'/'+lib.current);
      }
      const version=find(lib.versions,read[2],'知识版本');
      const bundle=loadBuild(db.dir(lib),version.id,{checkPages:true});
      return reply.type('text/html; charset=utf-8').send(renderReader(bundle,{library:lib.id,version:version.label}));
    }
    const asset=path.match(/^\/assets\/[a-zA-Z0-9_-]+\.(js|css|svg)$/);
    if(asset) {
      const file=join(dist,path);
      ensure(existsSync(file),'资源已更新，请刷新页面',404);
      return reply.type(contentTypes[asset[1]]+'; charset=utf-8').send(readFileSync(file));
    }
    ensure(/^\/(?:libraries(?:\/[a-z0-9-]+(?:\/(?:sources|settings|jobs|versions))?)?|models|agent|tasks(?:\/[a-z0-9-]+)?)?\/?$/.test(path),
      '页面不存在',404);
    reply.header('Content-Security-Policy',"default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    const index=join(dist,'index.html');
    ensure(existsSync(index),'请先运行 pnpm run build:web',503);
    return reply.type('text/html; charset=utf-8').send(readFileSync(index));
  });
}

interface Options {
  host?:string; port?:number; storage?:string; roots?:string[]; samples?:boolean; dist?:string; picker?:Picker; termsFile?:string
  environmentModel?:EnvironmentModel
  rank?:Discovery
}
export async function startServer({host='127.0.0.1',port=4180,storage=join(root,'.local','workspace'),roots=defaultRoots,
  samples=true,dist=join(root,'web','dist'),picker,termsFile,rank,environmentModel}:Options={}) {
  ensure(host==='127.0.0.1'||host==='0.0.0.0','HOST 仅支持 127.0.0.1 或 0.0.0.0');
  const terms=glossary(termsFile);
  const app=Fastify({logger:false,bodyLimit:1024*1024,forceCloseConnections:true});
  const db=new Workspace({root,storage,roots,samples,picker,environmentModel});
  try {
    app.addHook('onClose',async()=>db.close());
    transport(app,host);
    api(app,db,root,terms,rank);
    pages(app,db,dist);
    const url=await app.listen({port,host});
    return {url,close:()=>app.close()};
  } catch(error) {await app.close();throw error;}
}

export async function main() {
  const env=process.env;
  const opts:Options={host:env.HOST,port:number(Number(env.PORT??4180),1,65535,'端口'),samples:env.WIKI_SAMPLES!=='0'};
  if(env.WIKI_HOME) opts.storage=resolve(env.WIKI_HOME);
  if(env.WIKI_MODEL&&env.OPENAI_BASE_URL)opts.environmentModel={
    endpoint:env.OPENAI_BASE_URL,model:env.WIKI_MODEL,apiKey:env.OPENAI_API_KEY,stream:env.WIKI_MODEL_STREAM?.toLowerCase()==='true'
  };
  if(env.WIKI_TERMS) opts.termsFile=resolve(env.WIKI_TERMS);
  if(env.WIKI_REPO_ROOTS) opts.roots=[...defaultRoots,...env.WIKI_REPO_ROOTS.split(delimiter).filter(Boolean)];
  try {
    const app=await startServer(opts);
    console.log('产品知识库管理服务  '+app.url);
    if(opts.host==='0.0.0.0') {
      console.warn('正在监听 0.0.0.0:'+opts.port+'，其他设备可通过 http://<服务器局域网 IP>:'+opts.port+'/ 访问。');
      console.warn('管理服务没有登录认证，能访问端口的设备均可操作工作区。请仅在可信网络使用。');
    }
    const stop=async()=>{ await app.close();process.exit(0); };
    process.once('SIGTERM',stop);
    process.once('SIGINT',stop);
  } catch(error) {
    console.error(errorCode(error)==='EADDRINUSE'?'端口已占用，请更改 PORT':errorMessage(error));
    process.exitCode=1;
  }
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) await main();
