import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { ArrowRight, CircleAlert, CircleCheck, Info, X } from 'lucide-react'

export function Brand() {
  return <span className="brand"><img src={new URL('./mark.svg', import.meta.url).href} width="32" height="32" alt="" />SubFlow</span>
}
export function Pane({ title, action, children, className = '' }: { title?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={'pane ' + className}>
    {title && <div className="pane-head"><h2>{title}</h2>{action}</div>}
    {children}
  </section>
}
export function Tip({ children, kind = 'info' }: { children: ReactNode; kind?: 'info' | 'warn' | 'ok' | 'error' }) {
  const Icon = kind === 'info' ? Info : kind === 'ok' ? CircleCheck : CircleAlert
  return <div className={'tip ' + kind} role={kind === 'error' ? 'alert' : 'note'}><Icon size={17} /><div>{children}</div></div>
}
export function Empty({ title, note, action, onClick }: { title: string; note: string; action?: string; onClick?: () => void }) {
  return <div className="empty"><div className="empty-glyph" aria-hidden="true"><i/><i/><i/></div><h3>{title}</h3><p>{note}</p>
    {action && <button className="secondary" onClick={onClick}>{action}<ArrowRight size={15}/></button>}</div>
}
export function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const node = dialog.current
    node?.showModal()
    return () => node?.close()
  }, [])
  return <dialog ref={dialog} aria-label={title} onCancel={e => { e.preventDefault(); close() }}>
    <div className="pane-head"><h2>{title}</h2><button className="icon" aria-label="关闭" onClick={close}><X size={19}/></button></div>
    <div className="pad stack">{children}</div>
  </dialog>
}
export function formatDate(date: string) {
  const d = new Date(date)
  return Number.isNaN(d.getTime()) ? '未知' : new Intl.DateTimeFormat('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(d)
}
export function masked(name: string) {
  return /:\/\/|[\w.-]+@|[0-9a-f]{8}-[0-9a-f-]{27,}|\btoken=/i.test(name) ? '名称已隐藏' : name
}
