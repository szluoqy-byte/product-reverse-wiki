import {QueryClient,QueryClientProvider} from '@tanstack/react-query'
import {BrowserRouter,Navigate,Routes,Route,useParams} from 'react-router'
import {useEffect} from 'react'
import {createRoot} from 'react-dom/client'
import {BookOpen, Check, LibraryBig, ListChecks, Plug, Settings2} from 'lucide-react'
import {Alert, AppContext, busy, Empty, libUrl, Link, setupUrl, Spinner, useApp, useWorkspace} from './core'
import {Libraries} from './Libraries'
import {Manage} from './Manage'
import {TaskSetup} from './TaskSetup'
import {Models} from './Models'
import {AgentAccess} from './AgentAccess'
import {Task, Tasks} from './Tasks'
import './style.css'
import './models.css'

const navigation=[
  ['libraries','知识库','/',LibraryBig],
  ['tasks','解析任务','/tasks',ListChecks],
  ['agent','Agent 接入','/agent',Plug],
  ['models','模型配置','/models',Settings2]
] as const

function Header({section,running}:{section:string;running:number}) {
  return <>
    <header className="top">
      <Link className="brand" to="/"><BookOpen/>产品知识库</Link>
      {running>0&&<Link className="queue" to="/tasks?filter=active"><Spinner/>{running} 个任务进行中</Link>}
    </header>
    <nav className="sidebar" aria-label="主导航">{navigation.map(([id,label,url,Icon])=>
      <Link key={id} to={url} aria-current={section===id?'page':undefined}><Icon/>{label}</Link>)}</nav>
  </>
}
function Page({section,id,tab}:{section:string;id?:string;tab?:string}) {
  const {info}=useApp()
  if(section==='models')return <Models/>
  if(section==='agent')return <AgentAccess/>
  if(section==='tasks')return id==='new'?<TaskSetup/>:id?<Task key={id} id={id}/>:<Tasks/>
  if(!id)return <Libraries/>
  const lib=info.libraries.find(item=>item.id===id)
  if(!lib)return <Empty title="未找到知识库" actions={<Link to="/">返回列表</Link>}/>
  if(tab==='settings')return <Navigate replace to={lib.archived?libUrl(lib,'versions'):setupUrl(lib)} state={{origin:libUrl(lib)}}/>
  return <Manage key={lib.id} lib={lib} tab={tab||'sources'}/>
}
function App() {
  const app=useWorkspace()
  const {section='libraries',id,tab}=useParams()
  const {info}=app
  const title=section==='tasks'&&id?(id==='new'?'新建解析任务':'任务详情'):
    info?.libraries.find(l=>l.id===id)?.name??navigation.find(n=>n[0]===section)?.[1]??'知识库'
  useEffect(()=>{document.title=title+' · 产品知识库'},[title])
  return <>
    <Header section={section} running={info?.jobs.filter(busy).length??0}/>
    <main>
      {app.error&&<Alert message={app.error}><button className="text" onClick={app.refresh}>重试</button></Alert>}
      {info?<AppContext.Provider value={{...app,info}}>
        <Page section={section} id={id} tab={tab}/>
      </AppContext.Provider>:!app.error&&<div className="loading"><Spinner/>正在读取知识库</div>}
    </main>
    {app.toast&&<div role="status" className="toast"><Check/>{app.toast}</div>}
  </>
}
const client=new QueryClient({defaultOptions:{queries:{
  networkMode:'always',retry:false,refetchOnReconnect:false,refetchOnWindowFocus:false
}}})
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={client}>
    <BrowserRouter><Routes><Route path="/:section?/:id?/:tab?" element={<App/>}/></Routes></BrowserRouter>
  </QueryClientProvider>
)
