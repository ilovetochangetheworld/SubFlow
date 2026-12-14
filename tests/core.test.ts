import test from 'node:test'
import assert from 'node:assert/strict'
import {parse} from 'yaml'
import {compile,defaults,demo,maxBytes,parseSource,produce,readSettings} from '../src/core/index.ts'
const encode=(s:string)=>Buffer.from(s).toString('base64')
const uri=(patch:Record<string,unknown>={})=>'vmess://'+encode(JSON.stringify({
  v:'2',add:'edge.example.org',port:'443',id:'00000000-0000-4000-8000-000000000100',ps:'测试 · α',...patch
}))
const fixture=(input=demo())=>[{id:'local',nodes:parseSource(input)}]

test('URI / standard Base64 / Base64URL / line wrapping / UTF-8',()=>{
  const input=uri()
  const expected=parseSource(input)
  assert.equal(expected[0].name,'测试 · α')
  assert.deepEqual(parseSource(encode(input)),expected)
  assert.deepEqual(parseSource(Buffer.from(input).toString('base64url')),expected)
  assert.deepEqual(parseSource(encode(input).replace(/.{30}/g,'$&\n')),expected)
  assert.deepEqual(parseSource(input.replace(/=+$/,'')),expected)
  assert.equal(parseSource(uri({ps:'',port:80,aid:0}))[0].name,'VMess')
  assert.equal(parseSource(uri({add:'[2001:db8::1]'}))[0].server,'2001:db8::1')
})
test('deduplicate by normalized transport, filter by name/host; never merge distinct credentials',()=>{
  const output=compile(fixture())
  assert.equal(output.duplicateCount,1);assert.equal(output.nodes.length,3)
  const settings={...defaults,prefix:'My ',filter:'tokyo'}
  const query=compile(fixture(),settings)
  assert.equal(query.nodes.length,1);assert.equal(query.nodes[0].name,'My Harbor · Tokyo')
  assert.equal(compile(fixture(),{...defaults,filter:'sg.example'}).nodes.length,1)
  const two=compile(fixture(uri()+'\n'+uri({id:'00000000-0000-4000-8000-000000000101'})))
  assert.equal(two.nodes.length,2);assert.notEqual(two.nodes[0].name,two.nodes[1].name)
  assert.ok(two.warnings.some(w=>w.includes('TLS')))
  assert.equal(compile(fixture(uri({ps:'DIRECT'}))).nodes[0].name,'DIRECT · 2')
  assert.equal(compile(fixture(uri({ps:'Proxy'}))).nodes[0].name,'Proxy · 2')
  assert.throws(()=>produce(compile([]).config),/节点/)
})
test('WebSocket host, TLS SNI, ALPN, fingerprint and service name preserved independently',()=>{
  const sample=uri({tls:'tls',net:'ws',host:'ws.example.org',path:'/private',sni:'sni.example.org',alpn:'h2, http/1.1',fp:'chrome',scy:'auto'})
  const config=compile(fixture(sample)).config
  const n=config.proxies[0]
  assert.equal(n['ws-opts']?.headers?.Host,'ws.example.org')
  assert.equal(n.servername,'sni.example.org')
  assert.deepEqual(n.alpn,['h2','http/1.1'])
  assert.equal(n['client-fingerprint'],'chrome')
  assert.equal(parseSource(uri({net:'ws'}))[0]['ws-opts']?.path,'/')
  assert.equal(parseSource(uri({net:'grpc',type:'gun',path:'Service'}))[0]['grpc-opts']?.['grpc-service-name'],'Service')
  const preview=produce(config,true)
  for(const text of [n.uuid,'/private','ws.example.org','sni.example.org','edge.example.org'])assert.ok(!preview.includes(text))
  assert.ok(!produce(compile(fixture(uri({net:'grpc',path:'Service'}))).config,true).includes('Service'))
  assert.deepEqual(parse(produce(config)),config)
})
test('user rule order before presets, safe quoting, IPv4 prefix and reserved names',()=>{
  const s=readSettings({...defaults,group:'My group',rules:[
    {type:'DOMAIN',value:'a.example.org',target:'REJECT'},{type:'DOMAIN-SUFFIX',value:'example.org',target:'PROXY'},
    {type:'DOMAIN-KEYWORD',value:'docs',target:'DIRECT'},{type:'IP-CIDR',value:'192.0.2.0/24',target:'PROXY'}
  ]})
  const cfg=compile(fixture(uri({ps:'foo: "test" #'})),s).config
  assert.deepEqual(cfg.rules.slice(0,4),['DOMAIN,a.example.org,REJECT','DOMAIN-SUFFIX,example.org,My group','DOMAIN-KEYWORD,docs,DIRECT','IP-CIDR,192.0.2.0/24,My group,no-resolve'])
  assert.equal(cfg.rules.at(-1),'MATCH,My group')
  assert.deepEqual(parse(produce(cfg)),cfg)
  assert.deepEqual(compile(fixture(),{...defaults,template:'direct'}).config.rules,['MATCH,DIRECT'])
  assert.deepEqual(compile(fixture(),{...defaults,template:'global'}).config.rules,['MATCH,Proxy'])
  for(const group of ['','REJECT','a,b','DIRECT','GLOBAL'])assert.throws(()=>readSettings({...defaults,group}))
  for(const value of ['192.0.2.0/59','abc','192.0.2.0/24/3'])assert.throws(()=>readSettings({...defaults,rules:[{type:'IP-CIDR',value,target:'PROXY'}]}))
  assert.throws(()=>readSettings({...defaults,rules:[{type:'DOMAIN',value:'a,foo',target:'DIRECT'}]}))
})
test('reject unsupported fields instead of quietly losing transport or credentials',()=>{
  const invalid=[{net:'future-transport'},{id:'not-valid'},{tls:'other'},{port:0},{port:90000},{aid:-1},{add:'bad host'},{path:'/unexpected'},
    {net:'ws',path:'invalid'},{net:'grpc',path:''},{type:'gun'},{host:'host.example.org'},{sni:'sni.example.org'},
    {tls:'tls',sni:'not valid'},{net:'ws',host:'not valid'},{tls:'tls',fp:'unknown'},{tls:'tls',alpn:'unknown'},{unknown:'confidential'}]
  for(const patch of invalid)assert.throws(()=>parseSource(uri(patch)),/第 1 行/)
  assert.throws(()=>parseSource(uri()+'\ntrojan://example'),/第 2 行/)
  for(const s of ['','not a subscription!','vmess://invalid',Buffer.from([0xff]).toString('base64'),'a'.repeat(maxBytes+1),Array(1002).fill('vmess://').join('\n')])assert.throws(()=>parseSource(s))
})
test('a node alias cannot echo endpoint/credential labels into projection or YAML group membership',()=>{
  for(const ps of ['edge.example.org','00000000-0000-4000-8000-000000000100','https://subscription.example.org/fixture','api-key=private','2001:db8::1']){
    const config=compile(fixture(uri({ps}))).config
    const safe=produce(config,true)
    assert.ok(!safe.includes(ps))
    assert.ok(produce(config).includes(ps))
    const view=parse(safe)
    assert.equal(view.proxies[0].name,view['proxy-groups'][0].proxies[0])
  }
})
test('China template injects pinned domain and IP providers only on opt-in',()=>{
  const catalog=[{type:'DOMAIN' as const,value:'catalog.example.org',target:'DIRECT' as const}]
  const options={...defaults,template:'china' as const,group:'Selected nodes',rules:[
    {type:'DOMAIN' as const,value:'exception.example.org',target:'PROXY' as const}
  ]}
  const base=compile(fixture()).config
  assert.equal(base['rule-providers'],undefined)
  const cfg=compile(fixture(),options,catalog).config
  assert.deepEqual(cfg.rules.slice(0,2),['DOMAIN,exception.example.org,Selected nodes','DOMAIN,catalog.example.org,DIRECT'])
  assert.ok(cfg.rules.slice(2,-3).includes('IP-CIDR,192.168.0.0/16,DIRECT,no-resolve'))
  assert.deepEqual(cfg.rules.slice(-3),['RULE-SET,subflow-cn-domains,DIRECT','RULE-SET,subflow-cn-ips,DIRECT,no-resolve','MATCH,Selected nodes'])
  const sets=cfg['rule-providers']!
  assert.deepEqual(Object.keys(sets),['subflow-cn-domains','subflow-cn-ips'])
  assert.equal(sets['subflow-cn-domains'].behavior,'domain')
  assert.equal(sets['subflow-cn-ips'].behavior,'ipcidr')
  for(const s of Object.values(sets)){
    assert.equal(s.proxy,'Selected nodes')
    assert.equal(s.type,'http');assert.equal(s.format,'mrs')
    assert.match(s.url,/^https:\/\/raw\.githubusercontent\.com\/MetaCubeX\/meta-rules-dat\/[a-f0-9]{40}\/geo\/(geoip|geosite)\/cn\.mrs$/)
    assert.match(s.path,/^\.\/ruleset\/subflow-cn-(domains|ips)-[a-f0-9]{12}\.mrs$/)
  }
  assert.deepEqual(parse(produce(cfg)),cfg)
  assert.deepEqual(parse(produce(cfg,true))['rule-providers'],sets)
  assert.equal(compile(fixture(),{...options,template:'balanced'},catalog).config['rule-providers'],undefined)
})
