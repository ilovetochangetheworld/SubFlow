import { useState } from 'react'
import { ArrowDown, ArrowRight, ArrowUp, Check, ChevronRight, Lock, Pencil, Plus, Server, Trash2 } from 'lucide-react'
import type { Rule, Settings } from './api'
import { templateNames, targetNames, useWorkspace } from './context'
import { Empty, Pane, Tip, masked } from './primitives'

export function Nodes() {
  const { data, go, save, busy } = useWorkspace()
  const [filter, setFilter] = useState(data.settings.filter)
  const [prefix, setPrefix] = useState(data.settings.prefix)
  const dirty = filter !== data.settings.filter || prefix !== data.settings.prefix
  return <div className="stack">
    <Pane title="节点处理"><form className="form-row pad" onSubmit={e => { e.preventDefault(); void save({ ...data.settings, filter, prefix }, '已更新输出节点。') }}>
      <label>仅保留匹配的节点<input placeholder="名称或服务器地址包含…" value={filter} maxLength={80} onChange={e => setFilter(e.target.value)}/></label>
      <label>统一名称前缀<input placeholder="例如 Work · " maxLength={32} value={prefix} onChange={e => setPrefix(e.target.value)}/></label>
      <button className="primary" disabled={busy || !dirty}>应用设置</button>
    </form></Pane>
    {data.sources.length > 0 && data.warnings.map((w,i) => <Tip key={i} kind={w.includes('重复') ? 'info' : 'warn'}>{w}</Tip>)}
    <Pane title={'输出节点 · ' + data.count} action={<button className="link" onClick={() => go('convert')}><Plus size={16}/>添加订阅</button>}>
      {data.count ? <div className="table" role="table" aria-label="已处理的节点">
        <div role="row" className="tr header"><div role="columnheader">节点名称</div><div role="columnheader">来源</div><div role="columnheader">传输</div><div role="columnheader">端口</div><div role="columnheader">加密</div></div>
        {data.nodes.map(n => <div role="row" key={n.name} className="tr">
          <div role="cell" className="node-label"><span className="symbol"><Server size={16}/></span><span><strong>{masked(n.name)}</strong><small>VMess</small></span></div>
          <div role="cell" className="source-column">{masked(data.sources.find(s => s.id === n.sourceId)?.name || '未命名')}</div>
          <div role="cell">{n.network.toUpperCase()}</div><div role="cell">{n.port}</div>
          <div role="cell"><span className={n.tls ? 'badge good' : 'badge warning'}>{n.tls && <Lock size={12}/>}{n.tls ? 'TLS' : '无 TLS'}</span></div>
        </div>)}
      </div> : <Empty title="暂无可用节点" note={data.sources.length ? '检查筛选条件与订阅的启用状态。' : '先从本地文本、文件或已获准的远程来源导入。'} action={data.sources.length ? '订阅管理' : '导入订阅'} onClick={() => go(data.sources.length ? 'sources' : 'convert')}/>}
    </Pane>
    {data.count > 0 && <div className="actions end"><button className="secondary" onClick={() => go('preview')}>跳到预览</button><button className="primary" onClick={() => go('rules')}>下一步：分流规则<ArrowRight size={16}/></button></div>}
  </div>
}

export function Groups() {
  const { data, save, busy, go } = useWorkspace()
  const [group, setGroup] = useState(data.settings.group)
  return <div className="cols"><Pane title="手动选择策略组" action={<span className="badge">select</span>}>
    <form className="pad stack" onSubmit={e => { e.preventDefault(); void save({ ...data.settings, group }, '策略组及规则引用已同步。') }}>
      <label>策略组名称<input required maxLength={80} value={group} onChange={e => setGroup(e.target.value)}/></label>
      <p>所有目标为“代理”的规则都指向这个组。导入配置后，在客户端选择具体节点。</p>
      <button className="primary start" disabled={busy || !group.trim() || group === data.settings.group}>保存策略组</button>
    </form>
  </Pane>
  <Pane title={'组内节点 · ' + data.count} action={<button className="link" onClick={() => go('nodes')}>节点设置<ChevronRight size={15}/></button>}>
    {data.nodes.length ? data.nodes.map(n => <div className="row" key={n.name}><Server size={15}/><strong className="grow">{masked(n.name)}</strong><span className="badge">{n.network.toUpperCase()}</span></div>) :
      <Empty title="组内尚无节点" note="先启用订阅或调整筛选条件。" action="处理节点" onClick={() => go('nodes')}/>}
  </Pane></div>
}

const emptyRule: Rule = { type: 'DOMAIN-SUFFIX', value: '', target: 'PROXY' }
const ruleNames = { 'DOMAIN-SUFFIX':'域名后缀', DOMAIN:'完整域名', 'DOMAIN-KEYWORD':'域名关键词', 'IP-CIDR':'IPv4 网段' }
const explanations = { balanced: '本地地址直连，其他走代理', global: '未匹配流量走代理', direct: '未匹配流量直连' }

function ipv4(s: string) {
  const parts = s.split('.')
  return parts.length === 4 && parts.every(x => /^(0|[1-9][0-9]{0,2})$/.test(x) && Number(x) <= 255)
    ? parts.reduce((n, x) => (n << 8) | Number(x), 0) : null
}
function matchRule(input: string, line: string) {
  const [kind, value] = line.split(',')
  if (kind === 'MATCH') return true
  if (kind === 'IP-CIDR') {
    const ip = ipv4(input)
    const [base, prefix] = value.split('/')
    const network = ipv4(base)
    const mask = Number(prefix) === 0 ? 0 : -1 << (32 - Number(prefix))
    return ip !== null && network !== null && (ip & mask) === (network & mask)
  }
  if (ipv4(input) !== null) return false
  const v = value.toLowerCase()
  if (kind === 'DOMAIN') return input === v
  if (kind === 'DOMAIN-KEYWORD') return input.includes(v)
  return kind === 'DOMAIN-SUFFIX' && (input === v || input.endsWith('.' + v))
}
function Inspector() {
  const { data, templates } = useWorkspace()
  const [value, setValue] = useState('')
  const q = value.trim().toLowerCase().replace(/\.$/, '')
  const valid = q.length <= 253 && !q.includes(':') && (ipv4(q) !== null || (!/^[.0-9]+$/.test(q) && q.split('.').every(s => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(s))))
  const custom = data.settings.rules.map(r => [r.type,r.value,r.target].join(','))
  const lines = [...custom, ...templates[data.settings.template]]
  const idx = lines.findIndex(line => matchRule(q,line))
  const hit = lines[idx]?.split(',')
  const target = hit?.[hit[0] === 'MATCH' ? 1 : 2] as Rule['target']
  return <Pane title="规则检查器" action={<span className="badge">本地推演</span>}>
    <div className="pad stack"><label>域名或 IPv4 地址<input placeholder="www.example.org" value={value} onChange={e => setValue(e.target.value)} autoComplete="off" spellCheck={false}/></label>
      {q && (valid && hit ? <Tip kind="ok"><b>{idx < custom.length ? '自定义规则 ' + (idx + 1) : '模板规则 ' + (idx + 1 - custom.length)} · {targetNames[target]}</b><br/>{hit[0]} {hit[0] !== 'MATCH' && hit[1]}</Tip> : <Tip kind="warn">请输入域名或 IPv4 地址，不带协议、路径或端口。</Tip>)}
      <p>按当前规则顺序匹配，不发起 DNS 查询或网络连接。客户端的实际结果以运行环境为准。</p></div>
  </Pane>
}

export function Rules() {
  const { data, go, busy, save, templates, confirm } = useWorkspace()
  const options = data.settings
  const rules = options.rules
  const [edit, setEdit] = useState<number|null>(null)
  const [rule, setRule] = useState<Rule>(emptyRule)
  const update = (list: Rule[]) => save({ ...options, rules: list }, '分流规则已保存。')
  function move(i: number, offset: number) {
    const result = rules.slice()
    result.splice(i + offset, 0, ...result.splice(i, 1))
    void update(result)
  }
  return <div className="stack">
    <Pane title="分流模板" action={<button className="link" onClick={() => go('groups')}>策略组 · {masked(options.group)}<ChevronRight size={15}/></button>}>
      <div className="cards pad">{(Object.keys(templateNames) as Settings['template'][]).map(id =>
        <button className="template" key={id} disabled={busy} aria-pressed={id === options.template} onClick={() => save({ ...options, template: id }, '已切换分流模板。')}>
          <strong>{templateNames[id]}{id === options.template && <Check size={16}/>}</strong><small>{explanations[id]}</small>
        </button>)}</div></Pane>
    <div className="cols wide-left"><div className="stack">
      <Pane title={'自定义规则 · ' + rules.length} action={<button className="secondary compact" disabled={busy || edit !== null} onClick={() => { setEdit(-1); setRule(emptyRule) }}><Plus size={15}/>添加规则</button>}>
        {edit !== null && <form className="pad stack subrow" onSubmit={async e => {
          e.preventDefault()
          const list = rules.slice()
          if (edit < 0) list.push(rule); else list[edit] = rule
          if (await update(list)) setEdit(null)
        }}>
          <div className="form-row"><label>匹配方式<select value={rule.type} onChange={e => setRule({ ...rule, type: e.target.value as Rule['type'] })}>
            {(Object.keys(ruleNames) as Rule['type'][]).map(id => <option key={id} value={id}>{ruleNames[id]}</option>)}</select></label>
            <label>匹配值<input required autoFocus value={rule.value} onChange={e => setRule({ ...rule, value: e.target.value })} placeholder={rule.type === 'IP-CIDR' ? '192.0.2.0/24' : 'example.org'}/></label>
            <label>目标<select value={rule.target} onChange={e => setRule({ ...rule, target: e.target.value as Rule['target'] })}>
              {(Object.keys(targetNames) as Rule['target'][]).map(id => <option key={id} value={id}>{targetNames[id]}</option>)}</select></label></div>
          <div className="actions end"><button className="plain" type="button" onClick={() => setEdit(null)}>取消</button><button className="primary" disabled={busy || !rule.value.trim()}>保存规则</button></div>
        </form>}
        {!rules.length && edit === null && <Empty title="沿用模板规则" note="添加需要优先处理的域名或网段。自定义规则会先于模板生效。"/>}
        {rules.map((r, i) => <div key={i} className="row flexible"><span className="index">{i+1}</span><div className="grow"><strong>{r.value}</strong><small>{ruleNames[r.type]} · {targetNames[r.target]}</small></div>
          <div className="actions tight"><button className="icon" aria-label={'上移规则 ' + (i+1)} disabled={busy || edit !== null || !i} onClick={() => move(i,-1)}><ArrowUp size={16}/></button>
            <button className="icon" aria-label={'下移规则 ' + (i+1)} disabled={busy || edit !== null || i === rules.length - 1} onClick={() => move(i,1)}><ArrowDown size={16}/></button>
            <button className="icon" aria-label={'编辑规则 ' + (i+1)} disabled={busy || edit !== null} onClick={() => { setRule(r); setEdit(i) }}><Pencil size={15}/></button>
            <button className="icon danger" aria-label={'删除规则 ' + (i+1)} disabled={busy || edit !== null} onClick={() => confirm('删除此规则？','下一个匹配项将接管对应流量。', () => { void update(rules.filter((_, j) => i !== j)) })}><Trash2 size={15}/></button></div></div>)}
        <details><summary>查看模板规则（{templates[options.template].length}）</summary><pre className="code">{templates[options.template].join('\n')}</pre></details>
      </Pane>
    </div><Inspector/></div>
    <div className="actions end"><button className="primary" onClick={() => go('preview')}>配置预览<ArrowRight size={16}/></button></div>
  </div>
}
