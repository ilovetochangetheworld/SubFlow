// Framework-independent, fail-closed conversion. Never put raw input in a diagnostic.
import { isIP } from 'node:net'
import { parseDocument, stringify } from 'yaml'
import { z } from 'zod'

export class InputError extends Error {}
export function ensure(condition: unknown, text: string): asserts condition {
  if (!condition) throw new InputError(text)
}
export const maxBytes = 512 * 1024
export const maxNodes = 1000
const plain = /^[^\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]*$/u
const reserved = /^(DIRECT|REJECT|REJECT-DROP|PASS|COMPATIBLE|GLOBAL|MATCH|DNS|REJECT-TINYGIF|REJECT-NO-DROP)$/i
const label = z.string().trim().min(1).max(80).regex(plain).refine(x=>!x.includes(','))
const domain = (v: string) => v.length <= 253 && v.split('.').every(s => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(s))
const cidr = (v:string) => {
  const [ip, bits, ...rest] = v.split('/')
  return !rest.length && isIP(ip) === 4 && /^(?:[0-9]|[12][0-9]|3[0-2])$/.test(bits)
}
export const ruleSchema = z.strictObject({
  type: z.enum(['DOMAIN','DOMAIN-SUFFIX','DOMAIN-KEYWORD','IP-CIDR']),
  value: z.string().trim().min(1).max(253).regex(plain),
  target: z.enum(['DIRECT','PROXY','REJECT'])
}).refine(r => r.type === 'IP-CIDR' ? cidr(r.value) : r.type === 'DOMAIN-KEYWORD' ? /^[a-z0-9._-]+$/i.test(r.value) : domain(r.value))
export const settingsSchema = z.strictObject({
  filter:z.string().trim().max(80).regex(plain),
  prefix:z.string().max(32).regex(plain).refine(s=>!s.includes(',')),
  template:z.enum(['balanced','china','global','direct']),
  group:label.refine(s=>!reserved.test(s)),
  rules:z.array(ruleSchema).max(200)
})
export type Settings=z.infer<typeof settingsSchema>
export type RuleIR=z.infer<typeof ruleSchema>
export type PolicyIR={name:string;type:'select';proxies:string[]}
export const defaults: Settings={filter:'',prefix:'',template:'balanced',group:'Proxy',rules:[]}
const localRules=['DOMAIN-SUFFIX,local,DIRECT','DOMAIN-SUFFIX,localhost,DIRECT','IP-CIDR,10.0.0.0/8,DIRECT,no-resolve','IP-CIDR,172.16.0.0/12,DIRECT,no-resolve','IP-CIDR,192.168.0.0/16,DIRECT,no-resolve','IP-CIDR,127.0.0.0/8,DIRECT,no-resolve','IP-CIDR6,::1/128,DIRECT,no-resolve','IP-CIDR6,fc00::/7,DIRECT,no-resolve']
export const chinaRulesRevision='113ba83fab9e7ac20a4ea7608764270ec7baa662'
const chinaRulesBase='https://raw.githubusercontent.com/MetaCubeX/meta-rules-dat/'+chinaRulesRevision+'/geo/'
export const chinaRuleSets={
  'subflow-cn-domains':{behavior:'domain', url:chinaRulesBase+'geosite/cn.mrs'},
  'subflow-cn-ips':{behavior:'ipcidr', url:chinaRulesBase+'geoip/cn.mrs'}
} as const
type RuleProvider={type:'http';format:'mrs';behavior:'domain'|'ipcidr';url:string;path:string;interval:number;proxy:string}
export const templates={
  balanced:[...localRules,'MATCH,PROXY'],
  china:[...localRules,'RULE-SET,subflow-cn-domains,DIRECT','RULE-SET,subflow-cn-ips,DIRECT,no-resolve','MATCH,PROXY'],
  global:['MATCH,PROXY'], direct:['MATCH,DIRECT']
}
export const ClientCapabilities = {mihomo:{protocols:['vmess'],networks:['tcp','ws','grpc'],ciphers:['auto','aes-128-gcm','chacha20-poly1305','none','zero']}}
const uuid=/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i
const rawNode=z.strictObject({
  v:z.union([z.literal('2'),z.literal(2)]).optional(), ps: z.string().trim().max(80).regex(plain).optional(),
  add: z.string().trim().min(1).max(253).regex(plain), port:z.union([z.string().regex(/^\d{1,5}$/),z.int()]).transform(Number).pipe(z.int().min(1).max(65535)),
  id:z.string().regex(uuid), aid:z.union([z.string().regex(/^\d{1,5}$/),z.int()]).optional().transform(v=>Number(v??0)).pipe(z.int().min(0).max(65535)),
  scy:z.enum(['','auto','aes-128-gcm','chacha20-poly1305','none','zero']).optional(),
  net:z.enum(['','tcp','ws','grpc']).optional(), type:z.enum(['','none','gun']).optional(),
  tls:z.enum(['','none','tls']).optional(), sni:z.string().max(253).regex(plain).optional(),
  host:z.string().max(253).regex(plain).optional(), path:z.string().max(2048).regex(plain).optional(),
  alpn:z.string().max(120).regex(plain).optional(), fp:z.string().max(32).regex(plain).optional()
})
export type NodeIR={
  name:string; type:'vmess'; server:string; port:number; uuid:string; alterId:number;
  cipher:string; network:'tcp'|'ws'|'grpc'; tls:boolean; servername?:string; alpn?:string[]; 'client-fingerprint'?:string;
  'ws-opts'?:{path:string;headers?:{Host:string}}; 'grpc-opts'?:{'grpc-service-name':string}
}
export type ConfigIR={mode:'rule';'allow-lan':false;'mixed-port':number;proxies:NodeIR[];'proxy-groups':PolicyIR[];rules:string[];'rule-providers'?:Record<string,RuleProvider>}
function fromBase64(text:string): string {
  const clean=text.replace(/[\r\n\t ]/g,'').replaceAll('-','+').replaceAll('_','/')
  ensure(/^[a-zA-Z0-9+/]+={0,2}$/.test(clean) && clean.length%4!==1, 'Base64 格式无效')
  const data=Buffer.from(clean,'base64')
  ensure(data.toString('base64').replace(/=+$/,'')===clean.replace(/=+$/,''),'Base64 编码不完整')
  try { return new TextDecoder('utf-8',{fatal:true}).decode(data).trim() }
  catch { throw new InputError('输入必须为 UTF-8 文本') }
}

function parseURI(line:string):NodeIR {
  ensure(/^vmess:\/\//i.test(line), '仅支持 vmess:// Base64 JSON 节点')
  let json:unknown
  try { json=JSON.parse(fromBase64(line.slice(8))) }
  catch { throw new InputError('VMess URI 的 Base64 或 JSON 格式不正确') }
  const result=rawNode.safeParse(json)
  if(!result.success){
    const issue=result.error.issues[0]
    const field=issue.code==='unrecognized_keys'?'存在未支持的扩展字段':String(issue.path[0]||'节点')
    throw new InputError(field+'：不兼容或值无效，未导入')
  }
  const v=result.data
  const network=v.net||'tcp', tls=v.tls==='tls'
  const server=v.add.replace(/^\[([a-f\d:]+)\]$/i,'$1').toLowerCase()
  ensure(isIP(server)||domain(server),'服务器地址无效')
  ensure(!v.sni||domain(v.sni),'SNI 无效')
  ensure(!v.host||domain(v.host),'Host 仅支持单个主机名')
  ensure(tls||(!v.sni&&!v.alpn&&!v.fp),'非 TLS 节点不能设置 SNI、ALPN 或指纹')
  ensure(network==='grpc'||v.type!=='gun','不支持此传输类型')
  ensure(network==='ws'||!v.host,'仅 WebSocket 支持 Host')
  ensure(network!=='tcp'||!v.path,'TCP 不支持路径')
  const n: NodeIR={name:v.ps||'VMess',type:'vmess',server,port:v.port,uuid:v.id.toLowerCase(),alterId:v.aid,cipher:v.scy||'auto',network,tls}
  if(v.sni)n.servername=v.sni
  if(v.alpn){
    const list=v.alpn.split(',').map(x=>x.trim())
    ensure(list.every(x=>['h2','http/1.1'].includes(x)), '不支持此 ALPN')
    n.alpn=list
  }
  if(v.fp){
    ensure(['chrome','firefox','safari','edge','ios','android'].includes(v.fp),'不支持此 TLS 指纹')
    n['client-fingerprint']=v.fp
  }
  if(network==='ws'){
    ensure(!v.path||v.path.startsWith('/'),'WebSocket 路径必须以 / 开头')
    n['ws-opts']={path:v.path||'/',...(v.host?{headers:{Host:v.host}}:{})}
  }
  if(network==='grpc'){
    ensure(!!v.path&&/^[a-z0-9._-]+$/i.test(v.path),'gRPC 服务名缺失或不兼容')
    n['grpc-opts']={'grpc-service-name':v.path}
  }
  return n
}

export function parseSource(raw:string):NodeIR[]{
  ensure(typeof raw==='string' && Buffer.byteLength(raw)<=maxBytes && raw.trim(), '请提供 512 KiB 以内的订阅')
  const text=raw.trim().includes('://')?raw.trim():fromBase64(raw)
  const lines=text.split(/\r?\n/).map(x=>x.trim()).filter(Boolean)
  ensure(lines.length>0&&lines.length<=maxNodes,'每份订阅限 1 至 1000 个节点')
  return lines.map((line,i)=>{
    try{return parseURI(line)}
    catch(e){throw new InputError('第 '+(i+1)+' 行：'+(e instanceof InputError?e.message:'无法解析'))}
  })
}
export function readSettings(input:unknown):Settings {
  const r=settingsSchema.safeParse(input)
  ensure(r.success,'设置无效：请检查策略组名称、规则类型及匹配值')
  return r.data
}
export function compile(sources:{id:string;nodes:NodeIR[]}[],rawSettings:Settings=defaults,catalogRules:readonly RuleIR[]=[]){
  const settings=readSettings(rawSettings)
  const names=new Set([settings.group.toLowerCase()])
  const seen=new Set<string>(), proxies:NodeIR[]=[], origin:string[]=[], warnings:string[]=[]
  let duplicateCount=0, filtered=0
  const query=settings.filter.toLowerCase()
  for(const source of sources)for(const n of source.nodes){
    if(query&&!n.name.toLowerCase().includes(query)&&!n.server.includes(query)){filtered++;continue}
    const key=JSON.stringify({...n,name:''})
    if(seen.has(key)){duplicateCount++;continue}
    seen.add(key)
    const display=(settings.prefix+n.name).trim()
    let name=display, i=1
    while(names.has(name.toLowerCase())||reserved.test(name))name=display+' · '+(++i)
    names.add(name.toLowerCase());proxies.push({...n,name}); origin.push(source.id)
  }
  ensure(proxies.length<=maxNodes,'聚合结果超过 1000 个节点，请减少启用的订阅')
  if(filtered)warnings.push('过滤已排除 '+filtered+' 个节点')
  if(duplicateCount)warnings.push('已合并 '+duplicateCount+' 个重复节点')
  if(proxies.some(n=>!n.tls))warnings.push('包含未启用 TLS 的节点，请确认符合预期。')
  if(!proxies.length)warnings.push('没有符合条件的可用节点，不能发布或导出。')
  const custom=[...settings.rules,...catalogRules].map(r=>r.type+','+r.value+','+(r.target==='PROXY'?settings.group:r.target)+(r.type==='IP-CIDR'?',no-resolve':''))
  const rules=[...custom,...templates[settings.template].map(r=>r==='MATCH,PROXY'?'MATCH,'+settings.group:r)]
  const ruleProviders:Record<string,RuleProvider>|undefined=settings.template==='china'
    ? Object.fromEntries(Object.entries(chinaRuleSets).map(([name, rule])=>[name,{
      ...rule, type:'http', format:'mrs', path:'./ruleset/'+name+'-'+chinaRulesRevision.slice(0,12)+'.mrs',
      interval:86400, proxy:settings.group
    }])) : undefined
  const config:ConfigIR={mode:'rule','allow-lan':false,'mixed-port':7890,proxies,
    'proxy-groups':[{name:settings.group,type:'select',proxies:proxies.map(n=>n.name)}],
    ...(ruleProviders?{'rule-providers':ruleProviders}:{}),rules}
  return {config,warnings,duplicateCount,nodes:proxies.map((n,i)=>({name:n.name,server:n.server,port:n.port,network:n.network,tls:n.tls,sourceId:origin[i]}))}
}
export function visibleLabel(name:string, fallback:string, host?:string){
  const sensitive=/(:\/\/|[\w.-]+@|[a-f0-9]{8}-[a-f0-9-]{27,}|\b(?:token|password|key|secret)=|[a-z0-9_-]{24,}|(?:[a-z0-9-]+\.)+[a-z0-9-]{1,63}|(?:[\da-f]+:){2})/i
  return sensitive.test(name)||(host&&name.toLowerCase().includes(host.toLowerCase()))?fallback:name
}
export function produce(config:ConfigIR,mask=false){
  ensure(config.proxies.length>0,'没有可导出的节点')
  const aliases=new Map(config.proxies.map((n,i)=>[n.name,visibleLabel(n.name,'节点 '+(i+1)+' · 隐藏',n.server)]))
  const data=mask?{...config,'proxy-groups':config['proxy-groups'].map(g=>({...g,proxies:g.proxies.map(x=>aliases.get(x)??x)})),proxies:config.proxies.map(n=>({...n,name:aliases.get(n.name)!,uuid:'••••••••',server:'••••••••',
    ...(n.servername?{servername:'••••••••'}:{}),...(n['ws-opts']?{'ws-opts':{path:'••••••••'}}:{}),
    ...(n['grpc-opts']?{'grpc-opts':{'grpc-service-name':'••••••••'}}:{})}))}:config
  const yaml=stringify(data,{aliasDuplicateObjects:false,lineWidth:0,defaultStringType:'QUOTE_DOUBLE',defaultKeyType:'PLAIN'})
  // Parse only our own restricted output, never client-supplied YAML.
  const doc=parseDocument(yaml,{schema:'core',uniqueKeys:true,strict:true})
  ensure(!doc.errors.length&&JSON.stringify(doc.toJS({maxAliasCount:0}))===JSON.stringify(data),'生成的 YAML 未通过结构校验')
  return yaml
}
export function demo(){
  return ['Harbor · Tokyo','Harbor · Singapore','Harbor · Frankfurt','Harbor · Tokyo Copy'].map((ps,index)=>{
    const i=index%3
    const node={v:'2',ps,add:['tokyo','sg','fra'][i]+'.example.org',port:'443',id:'00000000-0000-4000-8000-00000000000'+i,aid:'0',net:i===1?'ws':'tcp',tls:'tls',...(i===1?{path:'/example'}:{})}
    return 'vmess://'+Buffer.from(JSON.stringify(node)).toString('base64')
  }).join('\n')
}
