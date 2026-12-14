import { createContext, useContext } from 'react'
import type { Session, Settings, Templates, Workspace } from './api'

export const titles = {
  home: '工作区概览', convert: '快速转换', sources: '订阅管理', nodes: '代理节点',
  rules: '规则中心', groups: '策略组', preview: '配置预览', publish: '发布管理', settings: '设置',
}
export type Page = keyof typeof titles
export type ErrorHandler = (message: string) => void
export type AppContext = {
  data: Workspace
  session: Session
  templates: Templates
  go: (page: Page) => void
  busy: boolean
  reload: () => Promise<void>
  confirm: (title: string, note: string, action: () => void) => void
  run: (work: () => Promise<void>, success?: string, showError?: ErrorHandler) => Promise<boolean>
  mutate: (route: string, body: unknown, success: string, next?: Page, showError?: ErrorHandler) => Promise<boolean>
  save: (settings: Settings, success: string, next?: Page, showError?: ErrorHandler) => Promise<boolean>
}
export const Context = createContext<AppContext | null>(null)
export function useWorkspace() {
  const value = useContext(Context)
  if (!value) throw new Error('工作区尚未载入')
  return value
}
export const templateNames = { balanced: '日常分流', china: '国内直连 / 海外代理', global: '默认代理', direct: '默认直连' }
export const targetNames = { DIRECT: '直连', PROXY: '代理', REJECT: '拒绝' }
