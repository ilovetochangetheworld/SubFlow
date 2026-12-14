import { useState } from 'react'
import { ArrowRight, Check, ChevronRight, ClipboardList, Cloud, Download, FileUp, FileText, FlaskConical, Globe, Layers, LockKeyhole, Plus, RefreshCw, Server, Trash2 } from 'lucide-react'
import { downloadConfig, request } from './api'
import type { Workspace } from './api'
import { templateNames, useWorkspace } from './context'
import { Empty, Pane, Tip, formatDate, masked } from './primitives'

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
  const [temp, setTemp] = useState<Workspace | null>(null)
  const canUse = mode !== 'url' || session.remoteEnabled
  const available = !!input.trim() && canUse && !busy
  const sample = () => run(async () => {
    const demo = await request<{ input: string }>('demo')
    setMode('paste'); setName('示例订阅 ' + (data.sources.length + 1)); setInput(demo.input); setTemp(null)
  }, '示例已载入，使用的是合成数据。')
  function readFile(file?: File) {
    if (!file) return
    setFileName('')
    setInput('')
    setTemp(null)
    void run(async () => {
      if (file.size > 512 * 1024) throw new Error('文件超过 512 KiB，请拆分后导入。')
      const content = await file.text()
      if (!content.trim()) throw new Error('文件内容为空。')
      setFileName(file.name)
      setInput(content)
    })
  }
  const fallback = (mode === 'url' ? '远程订阅 ' : '本地订阅 ') + (data.sources.length + 1)
  return <div className="cols"><div className="stack">
    <Pane title="导入订阅" action={<button className="link" disabled={busy} onClick={sample}><FlaskConical size={15}/>载入示例</button>}>
      <form className="pad stack" onSubmit={e => {
        e.preventDefault()
        if (available) void mutate('sources', { input: input.trim(), kind: mode === 'url' ? 'remote' : 'local', name: name.trim() || fallback }, '已加入工作区，列表按当前设置处理。', 'nodes')
      }}>
        <div className="segmented" role="group" aria-label="导入方式">
          {([['paste',ClipboardList,'粘贴内容'],['url',Cloud,'远程订阅'],['file',FileUp,'导入文件']] as const).map(([id,Icon,label]) =>
            <button type="button" key={id} aria-pressed={mode === id} onClick={() => {
              if (mode !== id) { setMode(id); setInput(''); setName(''); setTemp(null); setFileName('') }
            }}><Icon size={16}/>{label}</button>)}
        </div>
        <label>订阅名称 <small>选填</small><input value={name} onChange={e => setName(e.target.value)} maxLength={48} placeholder={fallback} autoComplete="off"/></label>
        {mode === 'paste' && <label>订阅内容<textarea className="secret" value={input} onChange={e => { setInput(e.target.value); setTemp(null) }}
          rows={8} spellCheck={false} autoCapitalize="off" autoComplete="off" placeholder="粘贴 VMess URI，每行一条，或粘贴 Base64 订阅内容"/></label>}
        {mode === 'url' && (canUse ? <label>订阅地址<input type="password" value={input} placeholder="https://…" onChange={e => setInput(e.target.value)} autoComplete="off" spellCheck={false}/><small>只支持管理员允许的 HTTPS 来源。</small></label> :
          <Tip kind="warn">当前部署未启用远程导入。请联系管理员配置允许的订阅来源，或改用粘贴、文件导入。</Tip>)}
        {mode === 'file' && <label className="filebox"><FileUp size={26}/>{fileName ? masked(fileName) : '选择文本订阅文件'}<small>UTF-8 文本 · 最大 512 KiB</small>
          <input type="file" aria-label="选择文本订阅文件" onChange={e => { readFile(e.target.files?.[0]); e.target.value = '' }}/></label>}
        <p className="hint">“解析节点”会将订阅保存到此私有工作区，并与已启用订阅合并。{mode !== 'url' && '仅转换会提交给当前服务处理，但不保存为订阅。'}</p>
        <div className="actions end">
          {mode !== 'url' && <button type="button" className="secondary" disabled={!available} onClick={() => run(async () => {
            setTemp(await request<Workspace>('convert', { input, settings: data.settings }))
          })}>仅转换</button>}
          <button className="primary" disabled={!available}>解析节点<ArrowRight size={16}/></button>
        </div>
      </form>
    </Pane>
    {temp && <Pane title="临时配置" action={<span className="badge good">{temp.count} 个节点</span>}>
      <div className="pad stack">{temp.warnings.map((w, i) => <Tip kind="warn" key={i}>{w}</Tip>)}
        <pre className="code">{temp.yaml}</pre><button className="primary" disabled={busy || !temp.count} onClick={() => run(async () => {
          const { yaml } = await request<{ yaml: string }>('export', { input, settings: data.settings }); downloadConfig(yaml)
        })}><Download size={16}/>下载临时配置</button></div>
    </Pane>}
  </div><Summary/></div>
}
export function Sources() {
  const { data, go, busy, mutate, confirm } = useWorkspace()
  const [open, setOpen] = useState('')
  if (!data.sources.length) return <Pane><Empty title="添加第一个订阅" note="可将多个已启用的本地和远程订阅合并为一份配置。" action="导入订阅" onClick={() => go('convert')}/></Pane>
  return <div className="stack">
    <Pane title={'全部订阅 · ' + data.sources.length} action={<button className="primary" onClick={() => go('convert')}><Plus size={16}/>添加订阅</button>}>
      {data.sources.map(s => {
        const nodes = data.nodes.filter(n => n.sourceId === s.id)
        const route = 'sources/' + encodeURIComponent(s.id) + '/'
        return <div key={s.id}><div className="row flexible"><button className="source" aria-expanded={open === s.id} onClick={() => setOpen(open === s.id ? '' : s.id)}>
          <span className="symbol">{s.kind === 'remote' ? <Cloud/> : <FileText/>}</span>
          <span className="grow"><strong>{masked(s.name)}</strong><small>{s.kind === 'remote' ? '远程' : '本地'} · {s.count} 个节点 · {formatDate(s.updatedAt)}</small></span>
          <ChevronRight size={15} className={open === s.id ? 'rotate' : ''}/></button>
          <div className="actions">
            {s.kind === 'remote' && <button className="secondary compact" disabled={busy} onClick={() => mutate(route + 'refresh', {}, '已刷新订阅。')}><RefreshCw size={14}/>更新</button>}
            <button className="secondary compact" disabled={busy} onClick={() => mutate(route + 'toggle', {}, s.enabled ? '订阅已停用。' : '订阅已启用。')}>{s.enabled ? <><Check size={15}/>已启用</> : '已停用'}</button>
            <button className="icon danger" aria-label={'删除订阅 ' + masked(s.name)} disabled={busy} onClick={() => confirm('删除订阅？', '此操作会移除订阅及其节点，并影响已发布的配置。', () => { void mutate(route + 'remove', {}, '已删除订阅。') })}><Trash2 size={17}/></button>
          </div>
        </div>
        {open === s.id && <div className="subrow"><strong>当前输出中的节点</strong><p>{nodes.length ? nodes.map(n => masked(n.name)).join('、') : '没有来自此订阅的可见节点，请检查启用状态、去重和筛选条件。'}</p></div>}</div>
      })}
    </Pane>
    <Tip>点击订阅名称查看详情。调整启用状态会同时改变配置预览和已发布的订阅。</Tip>
  </div>
}
