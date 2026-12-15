import type { Settings, RuleIR as Rule } from '../core/index'
export type { Settings, Rule }
export type RefreshInterval = 0 | 60 | 360 | 1440
export type Source = {
  id: string
  kind: 'local' | 'remote'
  name: string
  count: number
  enabled: boolean
  updatedAt: string
  refreshMinutes?: RefreshInterval
  lastAttemptAt?: string | null
  refreshStatus?: 'never' | 'ok' | 'error'
  nextRefreshAt?: string | null
}
export type RuleCatalog = { revision: number; enabled: boolean; updatedAt: string | null; rules: Rule[] }
export type Profile = { sourceIds: string[]; settings: Settings }
export type Publication = Pick<Source, 'id' | 'name' | 'updatedAt' | 'count'> & { profile?: Profile; revision?: number }
export type Workspace = {
  sources: Source[]
  publications: Publication[]
  settings: Settings
  ruleCatalog: RuleCatalog
  nodes: { name: string; server: string; port: number; network: string; tls: boolean; sourceId?: string }[]
  warnings: string[]
  yaml: string
  count: number
  duplicateCount: number
}
export type Session = { authenticated: boolean; remoteEnabled: boolean }
export type Templates = Record<Settings['template'], string[]>
export class RequestError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}
export async function request<T>(route: string, body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch('/api/' + route, {
      method: body === undefined ? 'GET' : 'POST',
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
    })
  } catch {
    throw new RequestError('无法连接工作区。请检查本机服务和网络后刷新状态。', 0)
  }
  const result = await res.json().catch(() => null)
  if (!res.ok || result === null) {
    throw new RequestError(typeof result?.error === 'string' ? result.error : '服务响应异常，请稍后再试。', res.status)
  }
  return result as T
}
export function downloadConfig(yaml: string) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([yaml], { type: 'application/yaml' }))
  link.download = 'subflow-mihomo.yaml'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 5000)
}
export async function copyPrivate(value: string) {
  try {
    await navigator.clipboard.writeText(value)
  } catch {
    throw new Error('无法访问剪贴板。请允许复制，或改用下载。')
  }
}
