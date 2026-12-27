import {QueryClient,QueryClientProvider} from '@tanstack/react-query'
import {BrowserRouter,Routes,Route,useParams} from 'react-router'
import {useEffect} from 'react'
import {createRoot} from 'react-dom/client'
import {BookOpen, Check} from 'lucide-react'
import {Alert, AppContext, Empty, Link, Spinner, useApp, useWorkspace} from './core'
import {Libraries} from './Libraries'
import {Manage} from './Manage'
import {Models} from './Models'
import {AgentAccess} from './AgentAccess'
import {Task, Tasks} from './Tasks'
import './style.css'

const navigation=[['libraries','知识库','/'],['tasks','解析任务','/tasks'],['models','模型连接','/models'],['agent','Agent 接入','/agent']]
function Header({section}:{section:string}) {
  return <header className="top"><div className="top-inner">
    <Link className="brand" to="/"><BookOpen/>产品知识库</Link>
    <nav aria-label="主导航">{navigation.map(([id,label,url])=>
      <Link key={id} to={url} aria-current={section===id?'page':undefined}>{label}</Link>)}</nav>
  </div></header>
}
function Page({section,id,tab}:{section:string;id?:string;tab?:string}) {
  const {info}=useApp()
  if(section==='models')return <Models/>
  if(section==='agent')return <AgentAccess/>
  if(section==='tasks')return id?<Task key={id} id={id}/>:<Tasks/>
  if(!id)return <Libraries/>
  const lib=info.libraries.find(item=>item.id===id)
  if(!lib)return <Empty title="未找到知识库" actions={<Link to="/">返回列表</Link>}/>
  return <Manage key={lib.id} lib={lib} tab={tab||'sources'}/>
}
function App() {
  const app=useWorkspace()
  const {section='libraries',id,tab}=useParams()
  const {info}=app
  const title=app.info?.libraries.find(l=>l.id===id)?.name??navigation.find(n=>n[0]===section)?.[1]??'知识库'
  useEffect(()=>{document.title=title+' · 产品知识库'},[title])
  return <>
    <Header section={section}/>
    <main>
      {app.error&&<Alert message={app.error}><button className="text" onClick={app.refresh}>重试</button></Alert>}
      {info?<AppContext.Provider value={{...app,info}}>
        <Page section={section} id={id} tab={tab}/>
      </AppContext.Provider>:!app.error&&<div className="loading"><Spinner/>正在读取知识库</div>}
    </main>
    {app.toast&&<div role="status" className="toast"><Check/>{app.toast}</div>}
  </>
}
// A loopback service remains available when the computer is offline.
const client=new QueryClient({defaultOptions:{queries:{
  networkMode:'always',retry:false,refetchOnReconnect:false,refetchOnWindowFocus:false
}}})
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={client}>
    <BrowserRouter><Routes><Route path="/:section?/:id?/:tab?" element={<App/>}/></Routes></BrowserRouter>
  </QueryClientProvider>
)
