import { useState } from 'react'
import { ArrowRight, ChevronRight, ClipboardList, Cloud, Download, FileUp, FileText, FlaskConical, Globe, Layers, LockKeyhole, Plus, RefreshCw, Server, Trash2 } from 'lucide-react'
import { downloadConfig, request } from './api'
import type { RefreshInterval, Settings, Source, Workspace } from './api'
import { templateNames, useWorkspace } from './context'
import { Empty, Loading, Modal, Pane, Tip, formatDate, masked } from './primitives'

export function Summary() {
  const { data, go } = useWorkspace()
  return <div className="stack">
    <Pane title="配置摘要" action={<span className="badge">Mihomo</span>}>
      <div className="pad stack">
        <div className="network">
          <div className="network-body"><span className="eyebrow">当前工作区</span><div><strong>{data.count}</strong> 个可用节点</div></div>
          <svg viewBox="0 0 180 104" width="180" height="104" aria-hidden="true">
            <g fill="none" stroke="currentColor" strokeWidth="1.6">
              <path d="M4 22H45Q55 22 62 33L69 44Q74 52 84 52H128Q136 52 143 40L162 10"/>
              <path d="M4 84H45Q55 84 62 73L69 60Q74 52 84 52H128Q136 52 143 64L162 94"/>
              <path d="M16 52H171" strokeDasharray="3 4"/>
              <g fill="var(--sf-surface)"><circle cx="37" cy="22" r="4"/><circle cx="37" cy="84" r="4"/><circle cx="101" cy="52" r="11"/><circle cx="156" cy="52" r="4"/></g>
              <circle cx="101" cy="52" r="5" fill="currentColor"/>
            </g>
          </svg>
        </div>
        <dl className="details"><dt>已启用订阅</dt><dd>{data.sources.filter(s => s.enabled).length} / {data.sources.length}</dd>
          <dt>去重节点</dt><dd>{data.duplicateCount}</dd><dt>分流模板</dt><dd>{templateNames[data.settings.template]}</dd>
          <dt>自定义规则</dt><dd>{data.settings.rules.length} 条</dd></dl>
        <button className="secondary wide" onClick={() => go('preview')}>查看配置预览<ChevronRight size={16}/></button>
      </div>
    </Pane>
    <div className="privacy"><LockKeyhole size={17}/><div><strong>注意保护节点凭据</strong><p>预览默认隐藏凭据。复制或下载的完整配置含有密钥，请只在可信设备上使用。</p></div></div>
  </div>
}
export function Overview() {
  const { data, go } = useWorkspace()
  return <div className="cols"><div className="stack">
    <Pane title="订阅来源" action={<button className="link" onClick={() => go('sources')}>管理订阅<ChevronRight size={15}/></button>}>
      {data.sources.length ? data.sources.slice(0, 5).map(source => <div className="row" key={source.id}>
        <span className="symbol">{source.kind === 'remote' ? <Cloud/> : <FileText/>}</span><div className="grow"><strong>{masked(source.name)}</strong><small>{formatDate(source.updatedAt)}</small></div>
        <span>{source.count} 个节点</span><span className={'badge ' + (source.enabled ? 'good' : '')}>{source.enabled ? '已启用' : '已停用'}</span>
      </div>) : <Empty title="尚无订阅" note="从一个合成示例开始，或添加自己的订阅。" action="快速转换" onClick={() => go('convert')}/>}
    </Pane>
    <Pane title="继续配置">{([
      ['nodes', Server, '处理节点', '查看去重结果，按名称筛选'],
      ['rules', Layers, '调整规则', '选择模板，安排自定义优先级'],
      ['publish', Globe, '管理发布', '创建或撤销私有订阅链接'],
    ] as const).map(([view, Icon, label, desc]) => <button key={view} className="row jump" onClick={() => go(view)}><span className="symbol"><Icon/></span><span className="grow"><strong>{label}</strong><small>{desc}</small></span><ChevronRight size={16}/></button>)}</Pane>
  </div><Summary/></div>
}
export function Import() {
  const { data, session, busy, run, mutate } = useWorkspace()
  const [mode, setMode] = useState<'paste'|'url'|'file'>('paste')
  const [name, setName] = useState('')
  const [input, setInput] = useState('')
  const [fileName, setFileName] = useState('')
  const [temp, setTemp] = useState<{ result: Workspace; input: string; settings: Settings; catalogRevision: number } | null>(null)
  const [working, setWorking] = useState<'save' | 'convert' | null>(null)
  const [error, setError] = useState('')
  const [downloadError, setDownloadError] = useState('')
  const catalogMatches = temp?.catalogRevision === data.ruleCatalog?.revision
  const clearResult = () => { setTemp(null); setError(''); setDownloadError('') }
  const canUse = mode !== 'url' || session.remoteEnabled
  const available = !!input.trim() && canUse && !busy
  const sample = () => run(async () => {
    const demo = await request<{ input: string }>('demo')
    setMode('paste'); setName('示例订阅 ' + (data.sources.length + 1)); setInput(demo.input); setFileName(''); clearResult()
  }, '示例已载入，使用的是合成数据。', setError)
  function readFile(file?: File) {
    if (!file) return
    setFileName('')
    setInput('')
    clearResult()
    void run(async () => {
      if (file.size > 512 * 1024) throw new Error('文件超过 512 KiB，请拆分后导入。')
      const content = await file.text()
      if (!content.trim()) throw new Error('文件内容为空。')
      setFileName(file.name)
      setInput(content)
    }, undefined, setError)
  }
  const fallback = (mode === 'url' ? '远程订阅 ' : '本地订阅 ') + (data.sources.length + 1)
  async function process(save: boolean) {
    if (!available) return
    setError('')
    setDownloadError('')
    setWorking(save ? 'save' : 'convert')
    try {
      if (save) {
        await mutate('sources', { input: input.trim(), kind: mode === 'url' ? 'remote' : 'local', name: name.trim() || fallback }, '订阅已保存。以下是合并后的输出节点。', 'nodes', setError)
      } else {
        setTemp(null)
        await run(async () => {
          const submitted = { input: input.trim(), settings: data.settings }
          const result = await request<Workspace>('convert', submitted)
          setTemp({ result, ...submitted, catalogRevision: result.ruleCatalog?.revision ?? data.ruleCatalog?.revision ?? 0 })
        }, '临时配置已生成，工作区未更改。', setError)
      }
    } finally { setWorking(null) }
  }
  return <div className="cols"><div className="stack">
    <Pane title="导入订阅" action={<button className="link" disabled={busy} onClick={sample}><FlaskConical size={15}/>载入示例</button>}>
      <form className="pad stack" aria-busy={!!working} onSubmit={e => { e.preventDefault(); void process(true) }}>
        <div className="segmented" role="group" aria-label="导入方式">
          {([['paste',ClipboardList,'粘贴内容'],['url',Cloud,'远程订阅'],['file',FileUp,'导入文件']] as const).map(([id,Icon,label]) =>
            <button type="button" key={id} disabled={busy} aria-pressed={mode === id} onClick={() => {
              if (mode !== id) { setMode(id); setInput(''); setName(''); clearResult(); setFileName('') }
            }}><Icon size={16}/>{label}</button>)}
        </div>
        <label>订阅名称 <small>选填</small><input disabled={busy} value={name} onChange={e => setName(e.target.value)} maxLength={48} placeholder={fallback} autoComplete="off"/></label>
        {mode === 'paste' && <label>订阅内容<textarea className="secret" disabled={busy} aria-invalid={!!error} aria-describedby={error ? "import-error" : undefined} value={input} onChange={e => { setInput(e.target.value); clearResult() }}
          rows={8} spellCheck={false} autoCapitalize="off" autoComplete="off" placeholder="粘贴 VMess URI，每行一条，或粘贴 Base64 订阅内容"/></label>}
        {mode === 'url' && (canUse ? <label>订阅地址<input type="password" disabled={busy} aria-invalid={!!error} aria-describedby={error ? "import-error" : undefined} value={input} placeholder="https://…" onChange={e => { setInput(e.target.value); clearResult() }} autoComplete="off" spellCheck={false}/><small>只支持管理员允许的 HTTPS 来源。</small></label> :
          <Tip kind="warn">当前部署未启用远程导入。请联系管理员配置允许的订阅来源，或改用粘贴、文件导入。</Tip>)}
        {mode === 'file' && <label className="filebox"><FileUp size={26}/>{fileName ? masked(fileName) : '选择文本订阅文件'}<small>UTF-8 文本 · 最大 512 KiB</small>
          <input type="file" disabled={busy} aria-invalid={!!error} aria-describedby={error ? "import-error" : undefined} aria-label="选择文本订阅文件" onChange={e => { readFile(e.target.files?.[0]); e.target.value = '' }}/></label>}
        {error && <div id="import-error"><Tip kind="error">{error}</Tip></div>}
        <p className="hint">{mode === 'url'
          ? '解析成功后才保存远程订阅，并与已启用订阅合并。服务端只请求管理员允许的来源。'
          : '两种操作都在本服务端解析。仅转换不写入工作区；解析并保存会将订阅加入合并配置。'}</p>
        <div className="actions end convert-actions">
          {mode !== 'url' && <button type="button" className="secondary" disabled={!available} onClick={() => void process(false)}>仅转换，不保存</button>}
          <button className="primary" disabled={!available}>解析并保存<ArrowRight size={16}/></button>
        </div>
      </form>
    </Pane>
    {working && <Pane><div className="pad"><Loading title={working === 'save' ? '正在解析并保存' : '正在转换临时配置'} note={working === 'save' ? '验证输入后提交到工作区。' : '本次转换不会改动工作区。'}/></div></Pane>}
    {temp && <Pane title="临时配置" action={<span className="badge good">{temp.result.count} 个节点</span>}>
      <div className="pad stack">
        <Tip kind="ok">已生成脱敏预览，没有保存为订阅。下载的完整配置包含节点凭据。</Tip>
        {temp.result.warnings.map((w, i) => <Tip kind="warn" key={i}>{w}</Tip>)}
        <pre className="code" tabIndex={0} aria-label="临时脱敏 YAML">{temp.result.yaml}</pre>
        {!catalogMatches && <Tip kind="warn">规则库已变动。请重新转换，确保下载和预览一致。</Tip>}
        {downloadError && <Tip kind="error">{downloadError}</Tip>}
        <button className="primary" disabled={busy || !temp.result.count || !catalogMatches} onClick={() => {
          setDownloadError('')
          void run(async () => {
            const { yaml } = await request<{ yaml: string }>('export', { input: temp.input, settings: temp.settings, catalogRevision: temp.catalogRevision })
            downloadConfig(yaml)
          }, '已发起下载，请妥善保管配置文件。', setDownloadError)
        }}><Download size={16}/>下载临时配置</button>
      </div></Pane>}
  </div><Summary/></div>
}

const refreshOptions: Record<RefreshInterval, string> = { 0: '仅手动刷新', 60: '每 1 小时', 360: '每 6 小时', 1440: '每 24 小时' }

function refreshLabel(source: Source) {
  if (source.refreshStatus === 'error') return '刷新失败'
  if (source.refreshStatus === 'ok') return '已有可用数据'
  return '尚未刷新'
}

function SubscriptionDetail({ source, close }: { source: Source; close: () => void }) {
  const { data, session, busy, mutate, reload, run } = useWorkspace()
  const minutes = source.refreshMinutes ?? 0
  const [schedule, setSchedule] = useState<RefreshInterval>(minutes)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState('')
  const nodes = data.nodes.filter(n => n.sourceId === source.id)
  const route = 'sources/' + encodeURIComponent(source.id) + '/'
  async function refresh() {
    setError('')
    setRefreshing(true)
    try {
      await run(async () => {
        try { await request<Workspace>(route + 'refresh', {}) }
        catch (e) { await reload().catch(() => undefined); throw e }
        await reload()
      }, '已刷新订阅。', setError)
    } finally { setRefreshing(false) }
  }
  return <Modal title="订阅详情" close={close} busy={busy} roomy>
    <div className="actions"><span className="symbol">{source.kind === 'remote' ? <Cloud/> : <FileText/>}</span><strong className="grow">{masked(source.name)}</strong><span className={'badge ' + (source.enabled ? 'good' : '')}>{source.enabled ? '已启用' : '已停用'}</span></div>
    <dl className="details detail-grid">
      <dt>订阅类型</dt><dd>{source.kind === 'remote' ? '受管远程订阅' : '本地内容或文件'}</dd>
      <dt>已保存 / 输出节点</dt><dd>{source.count} / {nodes.length}</dd>
      <dt>{source.kind === 'remote' ? '最近成功' : '导入时间'}</dt><dd>{formatDate(source.updatedAt)}</dd>
      {source.kind === 'remote' && <><dt>刷新状态</dt><dd><span className={'badge ' + (source.refreshStatus === 'error' ? 'warning' : source.refreshStatus === 'ok' ? 'good' : '')}>{refreshLabel(source)}</span></dd>
        <dt>最近尝试</dt><dd>{source.lastAttemptAt ? formatDate(source.lastAttemptAt) : '暂无记录'}</dd>
        <dt>下次刷新</dt><dd>{!source.enabled ? '已随订阅停用' : source.nextRefreshAt ? formatDate(source.nextRefreshAt) : '未安排'}</dd></>}
    </dl>
    {source.kind === 'remote' && <>
      {!session.remoteEnabled && <Tip kind="warn">部署已关闭远程订阅。已保存的节点仍可用，刷新需要管理员配置来源。</Tip>}
      {source.refreshStatus === 'error' && <Tip kind="warn">本次刷新未替换已保存的节点，输出继续使用上次成功的数据。</Tip>}
      {error && <Tip kind="error">{error}</Tip>}
      {refreshing && <Loading title="正在刷新订阅" note="旧节点在新数据通过校验前继续可用。"/>}
      <form className="form-row" onSubmit={e => {
        e.preventDefault(); setError('')
        void mutate(route + 'schedule', { minutes: schedule }, '刷新计划已保存。', undefined, setError)
      }}>
        <label>自动刷新<select value={schedule} disabled={busy || !session.remoteEnabled} onChange={e => setSchedule(Number(e.target.value) as RefreshInterval)}>
          {(Object.entries(refreshOptions)).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <button className="secondary" disabled={busy || !session.remoteEnabled || minutes === schedule}>保存刷新计划</button>
        <button className="primary" type="button" disabled={busy || !session.remoteEnabled} onClick={refresh}><RefreshCw size={15}/>立即刷新</button>
      </form>
      <p>停用订阅后会暂停自动刷新；手动刷新不改变启用状态。这里不会显示原始订阅链接。</p>
    </>}
    <section className="stack detail-list" aria-label="当前输出节点"><h3>当前输出节点</h3>
      {nodes.length ? <ul>{nodes.map(n => <li key={n.name}><span>{masked(n.name)}</span><span className="badge">{n.network.toUpperCase()}</span></li>)}</ul>
        : <p>当前输出没有来自此订阅的节点。启用状态、去重及筛选都会影响输出。</p>}
    </section>
  </Modal>
}

export function Sources() {
  const { data, go, busy, mutate, confirm } = useWorkspace()
  const [selected, setSelected] = useState('')
  const source = data.sources.find(s => s.id === selected)
  if (!data.sources.length) return <Pane><Empty title="添加第一个订阅" note="启用的订阅将合并为一份配置。可以先用合成示例试用。" action="导入订阅" onClick={() => go('convert')}/></Pane>
  return <div className="stack">
    <Pane title={'全部订阅 · ' + data.sources.length} action={<button className="primary" onClick={() => go('convert')}><Plus size={16}/>添加订阅</button>}>
      {data.sources.map(s => {
        const route = 'sources/' + encodeURIComponent(s.id) + '/'
        return <div key={s.id} className="row flexible">
          <span className="symbol">{s.kind === 'remote' ? <Cloud/> : <FileText/>}</span>
          <div className="grow"><strong id={'source-' + s.id}>{masked(s.name)}</strong><small>{s.kind === 'remote' ? '远程' : '本地'} · {s.count} 个节点 · {formatDate(s.updatedAt)}</small></div>
          {s.refreshStatus === 'error' && <span className="badge warning">刷新失败 · 保留上次数据</span>}
          <span className={'badge ' + (s.enabled ? 'good' : '')}>{s.enabled ? '已启用' : '已停用'}</span>
          <div className="actions">
            <button className="link" aria-describedby={'source-' + s.id} disabled={busy} onClick={() => setSelected(s.id)}>查看详情<ChevronRight size={15}/></button>
            <button className="secondary compact" disabled={busy} aria-describedby={'source-' + s.id} onClick={() => mutate(route + 'toggle', {}, s.enabled ? '订阅已停用。' : '订阅已启用。')}>{s.enabled ? '停用' : '启用'}</button>
            <button className="icon danger" aria-label={'删除订阅 ' + masked(s.name)} disabled={busy} onClick={() => confirm('删除订阅？', '此操作会移除订阅及其节点，并影响已发布的配置。', () => { void mutate(route + 'remove', {}, '已删除订阅。') })}><Trash2 size={17}/></button>
          </div>
        </div>
      })}
    </Pane>
    <Tip>启用状态与刷新结果会影响导出和已发布的订阅。订阅详情仅显示状态和脱敏节点，不显示原始内容。</Tip>
    {source && <SubscriptionDetail key={source.id} source={source} close={() => setSelected('')}/>}
  </div>
}
