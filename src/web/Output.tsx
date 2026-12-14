import { useState } from 'react'
import { ArrowRight, Copy, Download, KeyRound, Link as LinkIcon, Plus, ShieldCheck, Trash2 } from 'lucide-react'
import { copyPrivate, downloadConfig, request } from './api'
import { useWorkspace, templateNames } from './context'
import { Empty, Pane, Tip, formatDate, masked } from './primitives'

export function Preview() {
  const { data, go, busy, run } = useWorkspace()
  function exportFile(copy: boolean) {
    void run(async () => {
      const { yaml } = await request<{ yaml: string }>('export', {})
      if (copy) await copyPrivate(yaml); else downloadConfig(yaml)
    }, copy ? '完整配置已复制，使用后请清理剪贴板。' : '已发起下载，请妥善保管配置文件。')
  }
  if (!data.count) return <Pane><Empty title="没有可以导出的节点" note="先添加订阅，或检查已有订阅的启用状态和筛选设置。" action="检查节点" onClick={() => go('nodes')}/></Pane>
  return <div className="cols wide-left">
    <Pane title="mihomo.yaml" action={<span className="badge">已隐藏凭据</span>}>
      <pre tabIndex={0} className="code preview" aria-label="脱敏 YAML 预览">{data.yaml}</pre>
      <div className="pad actions end">
        <button className="secondary" disabled={busy} onClick={() => exportFile(true)}><Copy size={15}/>复制完整配置</button>
        <button className="primary" disabled={busy} onClick={() => exportFile(false)}><Download size={15}/>下载配置</button>
      </div></Pane>
    <div className="stack"><Pane title="配置检查" action={<ShieldCheck size={19}/>}>
      <div className="pad stack"><Tip kind="ok">YAML 结构校验通过</Tip>
        <dl className="details"><dt>目标客户端</dt><dd>Mihomo</dd><dt>输出节点</dt><dd>{data.count}</dd><dt>分流模板</dt><dd>{templateNames[data.settings.template]}</dd><dt>策略组</dt><dd>{masked(data.settings.group)}</dd></dl>
        <p>未在此页面运行客户端内核，也未检测节点连通性。复制和下载的配置包含真实凭据。</p>
        {data.warnings.map((w,i) => <Tip kind="warn" key={i}>{w}</Tip>)}
        <button className="secondary wide" onClick={() => go('publish')}>发布管理<ArrowRight size={16}/></button>
      </div>
    </Pane></div>
  </div>
}
export function Publications({ reload }: { reload: () => Promise<void> }) {
  const { data, busy, confirm, go, run, mutate } = useWorkspace()
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState('')
  const [once, setOnce] = useState('')
  const [show, setShow] = useState(false)
  function issue(id?: string) {
    void run(async () => {
      const { url } = await request<{url: string}>(id ? 'publications/' + encodeURIComponent(id) + '/rotate' : 'publications', id ? {} : { name: name.trim() })
      const full = new URL(url, window.location.origin)
      if (full.origin !== window.location.origin || full.username || full.password) throw new Error('服务返回了不同来源的链接，请联系管理员。')
      setShow(false); setOnce(full.href); setEditing(false); setName('')
      await reload()
    })
  }
  return <div className="stack">
    {once && <Pane title="保存私有链接" action={<span className="badge warning">仅显示一次</span>}>
      <div className="pad stack">
        <Tip kind="warn">持有链接的人即可读取完整配置。请先复制，再关闭此区域或离开页面。</Tip>
        <div className="actions"><input className="grow" readOnly aria-label="私有订阅链接" type={show ? 'text' : 'password'} value={once} autoComplete="off"/>
          <button className="secondary" onClick={() => setShow(!show)}>{show ? '隐藏' : '显示'}</button>
          <button className="primary" onClick={() => run(() => copyPrivate(once), '链接已复制，请妥善保存。')}><Copy size={15}/>复制链接</button>
          <button className="plain" onClick={() => { setShow(false); setOnce('') }}>完成</button>
        </div></div>
    </Pane>}
    <Pane title={'私有发布 · ' + data.publications.length} action={<button disabled={busy || !!once || !data.count || editing} className="primary" onClick={() => setEditing(true)}><Plus size={16}/>新建发布</button>}>
      {editing && <form className="pad form-row subrow" onSubmit={e => { e.preventDefault(); issue() }}>
        <label>发布名称<input autoFocus maxLength={48} value={name} placeholder="例如 个人电脑" required onChange={e => setName(e.target.value)}/></label>
        <button type="button" className="plain" onClick={() => setEditing(false)}>取消</button>
        <button className="primary" disabled={busy || !name.trim()}>生成私有链接</button></form>}
      {!editing && !data.publications.length && <Empty title="尚未发布" note={data.count ? '新建一个私有链接，让客户端获取当前工作区的最新配置。' : '先导入节点并检查配置，再生成私有链接。'} action={data.count ? '查看预览' : '导入订阅'} onClick={() => go(data.count ? 'preview' : 'convert')}/>}
      {data.publications.map(item => <div className="row flexible" key={item.id}>
        <span className="symbol"><LinkIcon size={16}/></span><div className="grow"><strong>{masked(item.name)}</strong><small>{formatDate(item.updatedAt)} · {item.count} 个节点</small></div>
        <div className="actions"><button className="secondary compact" disabled={busy || !!once} onClick={() => confirm('轮换私有链接？', '此前的链接会立即失效。生成后，请将新链接复制到客户端。', () => issue(item.id))}><KeyRound size={14}/>轮换</button>
          <button className="secondary danger compact" disabled={busy || !!once} onClick={() => confirm('撤销私有链接？','使用此链接的客户端将无法继续更新，已下载的配置不受影响。', () => { void mutate('publications/' + encodeURIComponent(item.id) + '/remove', {}, '链接已撤销。') })}><Trash2 size={14}/>撤销</button></div>
      </div>)}
    </Pane>
    <Tip>私有链接随工作区配置变化。仅限可信客户端使用。本机地址只能在同一设备访问，跨设备请通过已授权的 HTTPS 私有服务。</Tip>
  </div>
}
