import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowRight, Check, ChevronRight, Cloud, CodeXml, Files, FolderOpen, Home, Layers3, LockKeyhole, LogOut, Menu, Moon, Network, RefreshCw, Send, Server, Settings2, ShieldCheck, Sun, Waypoints, X, type LucideIcon } from 'lucide-react'
import type { Session, Templates, Workspace } from './api'
import { request, RequestError } from './api'
import { Context, titles } from './context'
import type { ErrorHandler, Page } from './context'
import { Import, Overview, Sources } from './Import'
import { Nodes, Rules, Groups } from './Policy'
import { Publications, Preview } from './Output'
import { Brand, Modal, Loading, Pane, Tip } from './primitives'
import './tokens.css'
import './style.css'

const navigation: { title: string; items: [Page, LucideIcon][] }[] = [
  { title:'工作区', items:[['home', Home], ['convert', Waypoints], ['sources', Files], ['nodes', Server]] },
  { title:'配置', items:[['rules', Layers3], ['groups', Network], ['preview', CodeXml]] },
  { title:'管理', items:[['publish', Send], ['settings', Settings2]] },
]
const descriptions: Record<Page, string> = {
  home: '查看订阅状态，继续上次的配置。',
  convert: '合并 VMess 订阅，生成适用于 Mihomo 的配置。',
  sources: '管理多个订阅来源，启用的节点会自动合并。',
  nodes: '调整筛选与重命名规则，检查合并后的节点。',
  rules: '从上到下依次匹配，第一条命中的规则生效。',
  groups: '为代理流量指定可供选择的节点。',
  preview: '检查生成结果，确认无误后再导入客户端。',
  publish: '为客户端创建、轮换或撤销私有订阅链接。',
  settings: '查看此工作区的运行边界与外观选项。',
}
const steps: [Page, string][] = [['convert','导入订阅'],['nodes','处理节点'],['rules','分流规则'],['preview','配置预览']]
type Confirmation = { title: string; note: string; action: () => void }
const root = document.getElementById('root')!
function App() {
  const [session, setSession] = useState<Session>()
  const [data, setData] = useState<Workspace>()
  const [templates, setTemplates] = useState<Templates>()
  const [page, setPage] = useState<Page>('convert')
  const [dark, setDark] = useState(() => { try { return localStorage.getItem('sf-theme') === 'dark' } catch { return false } })
  const [drawer, setDrawer] = useState(false)
  const [pending, setPending] = useState<Confirmation | null>(null)
  const [busy, setBusy] = useState(false)
  const locked = useRef(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const pwd = useRef<HTMLInputElement>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const step = steps.findIndex(([id]) => id === page)
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    try { localStorage.setItem('sf-theme', dark ? 'dark' : 'light') } catch { /* Theme remains in memory. */ }
  }, [dark])
  useEffect(() => {
    if (!notice) return
    const timeout = setTimeout(() => setNotice(''), 4000)
    return () => clearTimeout(timeout)
  }, [notice])
  useEffect(() => {
    document.title = (data ? titles[page] : '登录') + ' · SubFlow'
    title.current?.focus({ preventScroll: true })
    window.scrollTo(0,0)
  }, [page, !!data])
  useEffect(() => {
    const onHide = (e: PageTransitionEvent) => { if (e.persisted) window.location.reload() }
    window.addEventListener('pageshow', onHide)
    return () => window.removeEventListener('pageshow', onHide)
  }, [])
  function go(next: Page) {
    if (!locked.current) navigate(next)
  }
  function navigate(next: Page) {
    setPage(next); setDrawer(false); setError(''); setNotice('')
  }
  function reset() {
    setSession({ authenticated: false, remoteEnabled: false }); setData(undefined)
    setTemplates(undefined); setPending(null); setDrawer(false); setPage('convert')
  }
  async function run(work: () => Promise<void>, success?: string, showError?: ErrorHandler) {
    if (locked.current) return false
    locked.current = true
    setBusy(true); setError(''); setNotice('')
    try {
      await work()
      if (success) setNotice(success)
      return true
    } catch (e) {
      const message = e instanceof Error ? e.message : '未能完成操作，请重试。'
      if (e instanceof RequestError && e.status === 401) { reset(); setError(message) }
      else if (showError) showError(message)
      else setError(message)
      return false
    } finally {
      locked.current = false
      setBusy(false)
    }
  }
  async function load(auth?: Session) {
    const state = auth || await request<Session>('session')
    if (state.authenticated) {
      const [workspace, presets] = await Promise.all([request<Workspace>('state'), request<Templates>('templates')])
      setTemplates(presets); setData(workspace); setPage(workspace.sources.length ? 'home' : 'convert')
    }
    setSession(state)
  }
  useEffect(() => { void run(() => load()) }, [])
  const toggle = <button className="icon" aria-label={dark ? '切换浅色模式' : '切换深色模式'} onClick={() => setDark(!dark)}>{dark ? <Sun size={18}/> : <Moon size={18}/>}</button>
  if (!session?.authenticated || !data || !templates) return <div className="login">
    <div className="auth-theme">{toggle}</div>
    <div className="auth-shell">
      <Brand/>
      <Pane><div className="pad stack">
        {session ? <>
          <div><h1>登录私有工作区</h1><p>使用部署时设置的管理密码，继续管理你的订阅。</p></div>
          <form className="stack" onSubmit={e => {
            e.preventDefault()
            const password = pwd.current?.value
            if (pwd.current) pwd.current.value = ''
            if (password) void run(async () => load(await request<Session>('login', { password })))
          }}>
            <label>管理密码<input type="password" ref={pwd} autoComplete="current-password" required placeholder="请输入管理密码"/></label>
            {error && <Tip kind="error">{error}</Tip>}
            <button className="primary wide" disabled={busy}>{busy ? '正在验证…' : '进入工作区'}<ArrowRight size={16}/></button>
          </form></> : error ? <><Tip kind="error">{error}</Tip><button className="secondary" onClick={() => run(() => load())}>重试连接</button></> :
          <Loading title="正在连接工作区" note="载入会话和当前配置…"/>}
      </div></Pane>
      <span className="auth-note"><LockKeyhole size={14}/>One Subscription. Every Client.</span>
    </div>
  </div>
  const reload = async () => { setData(await request<Workspace>('state')) }
  const logout = () => run(async () => { await request('logout', {}); reset() })
  const mutate = (route: string, body: unknown, success: string, next?: Page, showError?: ErrorHandler) => run(async () => {
    const result = await request<Workspace>(route, body)
    setData(result)
    if (next) navigate(next)
  }, success, showError)
  const nav = <nav aria-label="主导航">{navigation.map(group => <section key={group.title}><h2>{group.title}</h2>
    {group.items.map(([id, Icon]) => <button key={id} disabled={busy} aria-current={id === page ? 'page' : undefined} onClick={() => go(id)}>
      <Icon size={18}/>{titles[id]}{id === 'nodes' && data.count > 0 && <span>{data.count}</span>}
    </button>)}</section>)}</nav>
  return <Context.Provider value={{ data, templates, session, go, busy, run, mutate, reload,
    confirm: (heading,note,action) => setPending({ title: heading, note, action }),
    save: (settings, success, next, showError) => mutate('settings', settings, success, next, showError),
  }}>
    <div className="shell">
      <aside><div className="logo"><Brand/></div>{nav}<div className="aside-foot"><ShieldCheck size={18}/><span>私有工作区<small>单管理员模式</small></span></div></aside>
      <div className="workspace">
        <header><div className="actions"><button className="icon mobile" aria-label="打开导航" onClick={() => setDrawer(true)}><Menu size={21}/></button>
          <span className="desktop path"><FolderOpen size={17}/>私人空间<ChevronRight size={14}/></span><strong>{titles[page]}</strong></div>
          <div className="actions"><button className="icon" aria-label="刷新状态" disabled={busy} onClick={() => run(reload,'工作区已刷新。')}><RefreshCw size={17} className={busy?'spin':''}/></button>{toggle}
            <span className="separator"/><button className="icon" disabled={busy} onClick={logout} aria-label="退出登录"><LogOut size={18}/></button></div>
        </header>
        <main className="content" id="workspace-content">
          <div className="heading"><div><h1 tabIndex={-1} ref={title}>{titles[page]}</h1><p>{descriptions[page]}</p></div>
            {page === 'home' && <button className="primary" onClick={() => go('convert')}>快速转换<ArrowRight size={16}/></button>}</div>
          {error && <Tip kind="error">{error}<button className="icon inline-dismiss" aria-label="关闭错误提示" onClick={() => setError('')}><X size={15}/></button></Tip>}
          {step >= 0 && <div className="steps" role="group" aria-label="配置流程">
            {steps.map(([p,name],i) => <button key={p} disabled={busy} aria-current={i===step?'step':undefined} onClick={() => go(p)}>
              <span className="index">{i+1}</span>{name}</button>)}
          </div>}
          {page === 'home' && <Overview/>}{page === 'convert' && <Import/>}{page === 'sources' && <Sources/>}
          {page === 'nodes' && <Nodes key={JSON.stringify([data.settings.filter,data.settings.prefix])}/>}
          {page === 'rules' && <Rules/>}{page === 'groups' && <Groups key={data.settings.group}/>}
          {page === 'preview' && <Preview/>}{page === 'publish' && <Publications reload={reload}/>}
          {page === 'settings' && <div className="stack">
            <Pane title="工作区设置"><div className="row"><span className="symbol"><Moon/></span><div className="grow"><strong>外观</strong><small>仅在此浏览器保存主题偏好。</small></div>
              <button className="secondary" onClick={() => setDark(!dark)}>{dark ? '切换浅色' : '切换深色'}</button></div>
              <div className="row"><span className="symbol"><Cloud/></span><div className="grow"><strong>远程订阅</strong><small>由部署环境的来源允许列表控制。</small></div><span className="badge">{session.remoteEnabled ? '已启用' : '未启用'}</span></div>
              <div className="row"><span className="symbol"><LockKeyhole/></span><div className="grow"><strong>管理员会话</strong><small>仅在可信设备上访问此工作区。</small></div><button className="secondary" disabled={busy} onClick={logout}>退出登录</button></div>
            </Pane><Tip>当前版本支持 VMess 输入和 Mihomo 输出。服务端设置请在部署环境中管理。</Tip></div>}
        </main>
      </div>
    </div>
    {drawer && <Modal title="导航" close={() => setDrawer(false)}>{nav}</Modal>}
    {pending && <Modal title={pending.title} close={() => setPending(null)}><p>{pending.note}</p><div className="actions end">
      <button className="secondary" onClick={() => setPending(null)}>取消</button><button className="primary" onClick={() => { setPending(null); pending.action() }}>确认</button>
    </div></Modal>}
    {notice && <div className="toast ok" role="status"><Check size={17}/><span>{notice}</span>
      <button className="icon" onClick={() => { setNotice(''); setError('') }} aria-label="关闭提示"><X size={15}/></button></div>}
  </Context.Provider>
}
createRoot(root).render(<App/>)
