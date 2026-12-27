import {routes,type Route,type RequestData,type Responses} from '../../shared/http'

export async function api<K extends Route>(key:K, {id,body}:RequestData<K>, signal?:AbortSignal):Promise<Responses[K]> {
  const path=id===undefined?routes[key]:routes[key].replace(':id',encodeURIComponent(id))
  const response=await fetch('/api/'+path,{
    method:body===undefined?'GET':'POST',signal,
    headers:{'X-Wiki-Client':'workspace',...(body!==undefined?{'Content-Type':'application/json'}:{})},
    body:body===undefined?undefined:JSON.stringify(body)
  }).catch(e=>{if(e.name==='AbortError')throw e;throw Error('无法连接本机管理服务，请检查服务是否在运行')})
  const data=await response.json()
  if(!response.ok)throw Error(data.error||'请求失败，请重试')
  return data
}
