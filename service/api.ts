import type {FastifyInstance,FastifyRequest} from 'fastify';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {routes} from '../shared/http.ts';
import type {Body,Responses,WriteRoute,RouteId} from '../shared/http.ts';
import type {Library} from '../shared/domain.ts';
import type {Workspace} from './workspace.ts';
import {inputs} from '../shared/inputs.ts';
import {ensure,find,number,UserError,errorMessage} from './util.ts';
import {loadBuild} from '../src/build.ts';
import {query} from '../src/views.ts';
import { glossary, readWiki } from './wiki-reader.ts';
import type {Discovery} from './wiki-discovery.ts';
import { tools } from './wiki-tools.ts';
import { launch, probe } from './wiki-client.ts';

const commands=['search','describe','related','journey','trace','impact','explain'];
function lookup(db:Workspace,lib:Library,params:URLSearchParams) {
  const version=find(lib.versions,params.get('build')||lib.current,'已发布版本');
  ensure(version.label,'该版本未发布',404);
  const {knowledge,evidence}=loadBuild(db.dir(lib),version.id);
  const command=params.get('command')||'search';
  ensure(commands.includes(command),'查询命令无效');
  try {
    const options={
      limit:number(Number(params.get('limit')??10),1,100,'返回条数'),
      start:number(Number(params.get('start')??1),1,1000000,'起始位置'),
      stage:params.get('stage')||undefined,focus:params.get('focus')||undefined
    };
    return query(knowledge,evidence,command,params.get('term'),options);
  } catch(error) {throw new UserError(errorMessage(error));}
}


export const isAgentQuery=(path:string)=>/^\/api\/agent\/wiki_[a-z_]+$/.test(path);

type Params={Params:{id:string}};
type Result<K extends keyof Responses>=Responses[K]|Promise<Responses[K]>;
const path=(key:keyof Responses)=>'/api/'+routes[key];
// The transport guard has checked Host against the connection's local address.
const origin=(req:FastifyRequest)=>'http://'+req.headers.host;

export function api(app:FastifyInstance, db:Workspace, root:string, terms:ReturnType<typeof glossary>,rank?:Discovery) {
  function post<K extends WriteRoute>(key:K,handle:(body:Body<K>,id:RouteId<K>,req:FastifyRequest)=>Result<K>) {
    app.post<{Params:{id:RouteId<K>}}>(path(key),async req=>{
      const parsed=inputs[key].safeParse(req.body);
      ensure(parsed.success,'请求参数格式有误，请核对「'+(parsed.error?.issues[0]?.path.join('.')||'参数')+'」');
      // TypeScript loses the correlation between a schema and its key on indexed access.
      return handle(parsed.data as Body<K>,req.params.id,req);
    });
  }
  app.get(path('workspace'),():Responses['workspace']=>db.info());
  app.get(path('guide'),(req):Responses['guide']=>{
    const port=req.socket.localPort!;
    const skillName='read-product-wiki';
    const skill=join(root,'.agents','skills',skillName,'SKILL.md');
    return {launch:launch(port),skill,skillName,skillText:readFileSync(skill,'utf8'),
      examples:Object.fromEntries(db.state.libraries.filter(l=>l.current&&!l.archived).map(l=>[l.id,terms.get(l.id)?.keys().next().value])),
      tools:Object.entries(tools).map(([name,t])=>({name,title:t.title,description:t.description}))};
  });
  post('probe',async (data,_,req)=>{
    const lib=db.library(data.library_id);
    ensure(!lib.archived&&lib.current,'请选择已发布的知识库',409);
    const result=await probe(req.socket.localPort!,lib.id,data.terms,data.kind);
    // The MCP process uses loopback even when the browser is on a different machine.
    const link=(address:string)=>{
      const {pathname,search,hash}=new URL(address);
      return origin(req)+pathname+search+hash;
    };
    for(const row of result.results) {
      if(row.reader)row.reader=link(row.reader);
      if(row.readers)row.readers=row.readers.map(link);
    }
    return result;
  });
  app.post<{Params:{tool:string}}>('/api/agent/:tool',req=>{
    ensure(isAgentQuery(req.url.split('?')[0]),'找不到该接口',404);
    return readWiki(db,req.params.tool,req.body,terms,origin(req),req.headers['x-wiki-profile']==='legacy',rank);
  });

  post('choose',()=>db.choose());
  post('revoke',data=>db.revoke(data.path));
  post('directory',data=>db.access.directory(data.path,data.manifests));
  post('manifest',data=>db.access.manifest(data.path));
  post('refs',data=>db.access.refs(data.path));
  post('tree',data=>db.access.tree(data.path,data.ref,data.sub,data.expectedCommit));

  app.get<Params>('/api/libraries/:id/query',req=>lookup(db,db.library(req.params.id),new URL(req.url,'http://localhost').searchParams));
  post('create',data=>db.create(data));
  post('edit',(data,id)=>db.edit(db.library(id),data));
  post('check',(data,id)=>db.jobs.check(db.library(id),data));
  post('run',(data,id)=>db.jobs.start(db.library(id),data.ticket));
  post('publish',(data,id)=>db.publish(db.library(id),data));
  post('compare',(data,id)=>db.compare(db.library(id),data.from,data.to));

  const connection=(id:string,revision:number)=>{
    const model=find(db.state.models,id,'连接');
    ensure(model.revision===revision,'连接已更新，请刷新后再操作',409);
    return model;
  };
  app.get<Params>(path('model'),(req):Responses['model']=>db.models.detail(find(db.state.models,req.params.id,'连接')));
  post('saveModel',data=>db.models.save(data));
  post('testNew',data=>db.models.testNew(data));
  post('test',({revision,stream},id)=>db.models.test(connection(id,revision),stream));
  post('default',({revision},id)=>db.models.setDefault(connection(id,revision)));
  post('remove',({revision},id)=>db.models.remove(connection(id,revision)));

  const job=(id:string)=>find(db.state.jobs,id,'任务');
  app.get<Params>(path('job'),(req):Responses['job']=>job(req.params.id));
  post('pause',(_,id)=>{db.jobs.pause(job(id));return {ok:true};});
  post('resume',(_,id)=>{db.jobs.resume(job(id));return {ok:true};});
  post('deleteJob',(_,id)=>db.jobs.remove(job(id)));
  post('cancel',async(_,id)=>{await db.jobs.cancel(job(id));return {ok:true};});
  post('retry',({resume},id)=>db.jobs.retry(job(id),resume));
  post('history',(_,id)=>db.jobs.compareDrafts(job(id)));
}
