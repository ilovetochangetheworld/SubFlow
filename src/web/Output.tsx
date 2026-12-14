import { useState } from 'react'
import { ArrowRight, Copy, Download, FileDown, KeyRound, Link as LinkIcon, Plus, ShieldCheck, Terminal, Trash2 } from 'lucide-react'
import { copyPrivate, downloadConfig, request } from './api'
import { useWorkspace, templateNames } from './context'
import { catalogText, parseCatalog } from './Policy'
import type { Publication, Settings } from './api'
import { Empty, Pane, Tip, formatDate, masked } from './primitives'

export function Preview() {
  const { data, go, busy, run } = useWorkspace()
  const [error, setError] = useState('')
  function exportFile(copy: boolean) {
    setError('')
    void run(async () => {
      const { yaml } = await request<{ yaml: string }>('export', {})
      if (copy) await copyPrivate(yaml); else downloadConfig(yaml)
    }, copy ? '完整配置已复制，使用后请清理剪贴板。' : '已发起下载，请妥善保管配置文件。', setError)
  }
  if (!data.count) return <Pane><Empty title="没有可以导出的节点" note="先添加订阅，或检查已有订阅的启用状态和筛选设置。" action="检查节点" onClick={() => go('nodes')}/></Pane>
  return <div className="cols wide-left">
    <div className="stack">
      <Pane title="mihomo.yaml" action={<span className="badge">脱敏预览</span>}>
        <div className="pad preview-note"><p>节点凭据及部分标识已隐藏。此预览不能直接导入客户端。</p></div>
        <pre tabIndex={0} className="code preview" aria-label="脱敏 YAML 预览">{data.yaml}</pre>
      </Pane>
      <Pane title="导出完整配置" action={<FileDown size={18}/>}>
        <div className="pad stack">
          <Tip kind="warn">完整文件包含服务器地址及节点凭据，仅在可信设备上使用。导出以工作区最新配置为准。</Tip>
          {error && <Tip kind="error">{error}</Tip>}
          <div className="actions end">
            <button className="secondary" disabled={busy} onClick={() => exportFile(true)}><Copy size={15}/>复制完整配置</button>
            <button className="primary" disabled={busy} onClick={() => exportFile(false)}><Download size={15}/>下载配置</button>
          </div>
        </div>
      </Pane>
    </div>
    <div className="stack">
      <Pane title="配置检查" action={<ShieldCheck size={18}/>}>
        <div className="pad stack">
          <div className="actions check-status"><strong>结构校验</strong><span className="badge good">已通过</span></div>
          <div className="actions check-status"><strong>客户端运行校验</strong><span className="badge">未执行</span></div>
          <div className="actions check-status"><strong>节点连通性</strong><span className="badge">未检测</span></div>
          {data.warnings.map((w,i) => <Tip kind="warn" key={i}>{w}</Tip>)}
        </div>
      </Pane>
      <Pane title="在 Mihomo 中使用" action={<Terminal size={18}/>}>
        <div className="pad stack">
          <dl className="details"><dt>输出节点</dt><dd>{data.count}</dd><dt>分流模板</dt><dd>{templateNames[data.settings.template]}</dd><dt>策略组</dt><dd>{masked(data.settings.group)}</dd></dl>
          <p>下载完整配置后，可在安装 Mihomo 的设备上校验。此命令不验证节点连通性。</p>
          <pre className="code" tabIndex={0}>mihomo -t -f subflow-mihomo.yaml</pre>
          <button className="secondary wide" onClick={() => go('publish')}>发布管理<ArrowRight size={16}/></button>
        </div>
      </Pane>
    </div>
  </div>
}
export function Publications({ reload }: { reload: () => Promise<void> }) {
  const { data, busy, confirm, go, run, mutate } = useWorkspace()
  const [editing, setEditing] = useState<Publication | 'new' | null>(null)
  const [name, setName] = useState('')
  const [sources, setSources] = useState<string[]>([])
  const [template, setTemplate] = useState<Settings['template']>('balanced')
  const [ruleText, setRuleText] = useState('')
  const [once, setOnce] = useState('')
  const [show, setShow] = useState(false)
  const [issueError, setIssueError] = useState('')
  function start(entry: Publication | 'new') {
    const profile = entry === 'new' ? undefined : entry.profile
    setEditing(entry); setIssueError(''); setName(entry === 'new' ? '' : entry.name)
    setSources(profile ? [...profile.sourceIds] : [])
    setTemplate(profile?.settings.template ?? data.settings.template)
    setRuleText(profile ? catalogText(profile.settings.rules) : '')
  }
  async function rememberLink(url: string) {
    const full = new URL(url, window.location.origin)
    if (full.origin !== window.location.origin || full.username || full.password) throw new Error('服务返回了不同来源的链接，请联系管理员。')
    setShow(false); setOnce(full.href); setEditing(null)
    await reload()
  }
  function saveProfile() {
    if (!editing) return
    setIssueError('')
    void run(async () => {
      const previous = editing === 'new' ? undefined : editing.profile?.settings
      const profile = { sourceIds: sources, settings: {
        filter: previous?.filter ?? '', prefix: previous?.prefix ?? '',
        group: previous?.group ?? 'Proxy', template, rules: parseCatalog(ruleText)
      } }
      const body = { name: name.trim(), profile }
      if (editing === 'new') await rememberLink((await request<{url:string}>('publications', body)).url)
      else {
        await request('publications/' + editing.id + '/update', {...body, revision: editing.revision})
        setEditing(null); await reload()
      }
    }, editing === 'new' ? undefined : '已保存，原订阅链接不变。', setIssueError)
  }
  function rotate(id: string) {
    setIssueError('')
    void run(async () => { await rememberLink((await request<{url:string}>('publications/' + id + '/rotate', {})).url) }, undefined, setIssueError)
  }
  function download(id: string) {
    void run(async () => { downloadConfig((await request<{yaml:string}>('publications/' + id + '/export', {})).yaml) }, '已开始下载配置。')
  }
  return <div className="stack">
    {once && <Pane title="保存私有链接" action={<span className="badge warning">仅显示一次</span>}>
      <div className="pad stack">
        <Tip kind="warn">把 URL 导入 Clash Verge Rev 或其他 Mihomo 客户端的远程配置。持有链接即可读取完整配置，请先复制再关闭。</Tip>
        <div className="actions"><input className="grow" readOnly aria-label="私有订阅链接" type={show ? 'text' : 'password'} value={once} autoComplete="off"/>
          <button className="secondary" onClick={() => setShow(!show)}>{show ? '隐藏' : '显示'}</button>
          <button className="primary" onClick={() => run(() => copyPrivate(once), '链接已复制，请妥善保存。')}><Copy size={15}/>复制链接</button>
          <button className="plain" onClick={() => { setShow(false); setOnce('') }}>完成</button>
        </div></div>
    </Pane>}
    <Pane title={'私有发布 · ' + data.publications.length} action={<button disabled={busy || !!once || !data.sources.length || !!editing} className="primary" onClick={() => start('new')}><Plus size={16}/>新建发布</button>}>
      {editing && <form className="pad stack subrow" onSubmit={e => { e.preventDefault(); saveProfile() }}>
        <label>发布名称<input autoFocus maxLength={64} value={name} placeholder="例如 家用设备" required onChange={e => setName(e.target.value)}/></label>
        <fieldset className="profile-sources">
          <legend>订阅来源（可多选）</legend>
          {data.sources.map(s => <label className="check-line" key={s.id}><input type="checkbox" checked={sources.includes(s.id)} onChange={e => {
            const checked = e.target.checked
            setSources(previous => checked ? [...previous, s.id] : previous.filter(id => id !== s.id))
          }}/>{masked(s.name)} · {s.count} 个节点</label>)}
        </fieldset>
        <label>独立分流模板<select value={template} onChange={e => setTemplate(e.target.value as Settings['template'])}>{Object.entries(templateNames).map(([id,title]) => <option value={id} key={id}>{title}</option>)}</select></label>
        <label>独立自定义规则（可选）<textarea value={ruleText} rows={3} maxLength={60000} placeholder="DOMAIN-SUFFIX,example.invalid,DIRECT" onChange={e => setRuleText(e.target.value)}/></label>
        <p>每行一条，格式为「类型,匹配值,目标」，先于本配置的模板匹配。不继承工作区规则库。</p>
        {template === 'china' && <Tip>首次导入时，Mihomo 客户端需通过可用的代理节点下载固定版本的 MetaCubeX 规则。</Tip>}
        {editing !== 'new' && <Tip>保存后，当前 URL 不变；使用这条 URL 的客户端下次刷新时会更新。</Tip>}
        <div className="actions"><button type="button" className="plain" disabled={busy} onClick={() => { setEditing(null); setIssueError('') }}>取消</button>
          <button className="primary" disabled={busy || !name.trim() || !sources.length}>{editing === 'new' ? '生成私有链接' : '保存配置'}</button></div>
      </form>}
      {issueError && <div className="pad"><Tip kind="error">{issueError}</Tip></div>}
      {!editing && !data.publications.length && <Empty title="尚未发布" note={data.sources.length ? '选择一个或多个来源，设置本链接独有的分流规则。' : '先导入节点，再发布独立订阅。'} action={data.sources.length ? undefined : '导入订阅'} onClick={() => go('convert')}/>}
      {data.publications.map(item => <div className="row flexible" key={item.id}>
        <span className="symbol"><LinkIcon size={16}/></span><div className="grow"><strong>{masked(item.name)}</strong><small>{formatDate(item.updatedAt)} · {item.count} 个节点</small>
          <small>{item.profile ? item.profile.sourceIds.length + ' 个来源 · ' + templateNames[item.profile.settings.template] : '旧版链接 · 跟随工作区'}</small></div>
        <div className="actions">
          {item.profile && <button className="secondary compact" disabled={busy || !!once || !!editing} onClick={() => start(item)}>编辑配置</button>}
          <button className="secondary compact" disabled={busy || !!once || !!editing} onClick={() => download(item.id)}><Download size={14}/>下载 YAML</button>
          <button className="secondary compact" disabled={busy || !!once || !!editing} onClick={() => confirm('轮换私有链接？', '此前的链接会立即失效。生成后，请将新链接复制到客户端。', () => rotate(item.id))}><KeyRound size={14}/>轮换</button>
          <button className="secondary danger compact" disabled={busy || !!once || !!editing} onClick={() => confirm('撤销私有链接？','使用此链接的客户端将无法继续更新，已下载的配置不受影响。', () => { void mutate('publications/' + item.id + '/remove', {}, '链接已撤销。') })}><Trash2 size={14}/>撤销</button></div>
      </div>)}
    </Pane>
    <Tip>新链接只用自己选中的来源与规则。共用同一来源的配置会一起收到该来源的新节点；工作区启停不移除独立配置所选来源。旧版链接仍跟随工作区。</Tip>
  </div>
}
