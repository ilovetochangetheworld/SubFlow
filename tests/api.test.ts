import test from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'
import {createApp} from '../src/server/app.ts'
import {openStore} from '../src/server/store.ts'
import {allowedURL,publicAddress} from '../src/server/remote.ts'
import {defaults,demo,parseSource,InputError} from '../src/core/index.ts'
import {createServer} from 'node:net'
import type {AddressInfo} from 'node:net'

test('only explicitly opted-in HTTPS hostnames; non-public address categories are excluded offline',()=>{
  const allowed=new Set(['source.example.org'])
  assert.equal(allowedURL('https://source.example.org/list',allowed).hostname,'source.example.org')
  assert.throws(()=>allowedURL('https://source.example.org/list',new Set()),/关闭/)
  assert.throws(()=>allowedURL('https://other.example.org/list',allowed),/授权/)
  assert.throws(()=>allowedURL('http://source.example.org/list',allowed),/授权/)
  for(const addr of ['127.0.0.1','10.1.2.3','192.0.2.1','::1','2001:db8::1','fc00::1','not-an-address'])assert.equal(publicAddress(addr),false)
  assert.equal(publicAddress('1.1.1.1'),true)
})
test('snapshot encryption, version conflict, durable reopen and wrong-key rejection',t=>{
  const dir=mkdtempSync(join(tmpdir(),'sf-store-'));t.after(()=>rmSync(dir,{force:true,recursive:true}))
  const db=join(dir,'test.sqlite'),key=randomBytes(32)
  const store=openStore(db,key), a=store.read()
  a.state.settings.group='private-group-for-testing'
  store.write(a.rev,a.state)
  assert.throws(()=>store.write(a.rev,a.state),/更改/)
  store.close()
  assert.equal(readFileSync(db).includes(Buffer.from(a.state.settings.group)),false)
  const reopened=openStore(db,key);assert.deepEqual(reopened.read().state,a.state);reopened.close()
  assert.throws(()=>openStore(db,randomBytes(32)))
})
test('login, ephemeral conversion, remote fallback, aggregation, live publishing and rotation',async t=>{
  const probe=createServer();probe.listen(0,'127.0.0.1');await once(probe,'listening')
  const port=(probe.address() as AddressInfo).port
  probe.close();await once(probe,'close')
  const origin='http://127.0.0.1:'+port,password=randomBytes(20).toString('hex')
  let remote=demo()
  const app=createApp({origin,password,key:randomBytes(32),db:':memory:',hosts:new Set(['source.example.org']),
    upstream:async()=>{if(remote==='offline')throw new InputError('上游不可用');return remote}})
  app.listen(port,'127.0.0.1');await once(app,'listening')
  t.after(()=>{app.closeAllConnections();app.close()})
  let cookie=''
  const call=(route:string,body?:unknown,expectedOrigin=origin)=>fetch(origin+'/api/'+route,{
    headers:{cookie,origin:expectedOrigin,'content-type':'application/json'},method:body===undefined?'GET':'POST',body:JSON.stringify(body)
  })
  assert.equal((await call('state')).status,401)
  assert.equal((await call('login',{password},'https://other.example.org')).status,403)
  assert.equal((await call('login',{password:'wrong'})).status,401)
  const login=await call('login',{password})
  cookie=login.headers.get('set-cookie')!.split(';')[0]
  assert.match(login.headers.get('set-cookie')!,/HttpOnly; SameSite=Strict/)
  assert.equal((await call('session').then(r=>r.json())).authenticated,true)
  const input=(await call('demo').then(r=>r.json())).input
  const preview=await call('convert',{input}).then(r=>r.json())
  assert.equal(preview.count,3);assert.equal(preview.duplicateCount,1)
  const sample=parseSource(input)[0]
  assert.equal(JSON.stringify(preview).includes(sample.uuid),false)
  assert.equal(JSON.stringify(preview).includes(sample.server),false)
  assert.equal((await call('state').then(r=>r.json())).count,0)
  assert.equal((await call('publications',{name:'first'})).status,400)
  const s=await call('sources',{kind:'local',name:'demo',input}).then(r=>r.json())
  const local='sources/'+s.sources[0].id
  const state=await call('sources',{kind:'remote',name:'remote',input:'https://source.example.org/list'}).then(r=>r.json())
  assert.equal(state.count,3);assert.equal(state.duplicateCount,5);assert.equal(JSON.stringify(state).includes('source.example.org'),false)
  const upstream='sources/'+state.sources[1].id
  remote='offline';assert.equal((await call(upstream+'/refresh',{})).status,400)
  const failed=await call('state').then(r=>r.json())
  assert.equal(failed.yaml,state.yaml)
  assert.equal(failed.sources[1].refreshStatus,'error')
  assert.equal(failed.sources[1].updatedAt,state.sources[1].updatedAt)
  remote='not valid';assert.equal((await call(upstream+'/refresh',{})).status,400)
  assert.equal((await call('state').then(r=>r.json())).yaml,state.yaml)
  remote=demo().split('\n')[0];assert.equal((await call(upstream+'/refresh',{})).status,200)
  assert.equal((await call(upstream+'/toggle',{})).status,200)
  const pub=await call('publications',{name:'demo'}).then(r=>r.json())
  const privateResponse=await fetch(pub.url)
  assert.match(privateResponse.headers.get('cache-control')!,/no-store/)
  assert.ok((await privateResponse.text()).includes(sample.uuid))
  assert.equal((await call(local+'/remove',{})).status,400)
  const settings={...defaults,prefix:'Preview · ',template:'direct'}
  const updated=await call('settings',settings).then(r=>r.json())
  assert.equal(updated.count,3);assert.equal(updated.publications.length,1)
  assert.equal(JSON.stringify(updated).includes(pub.url),false)
  assert.ok((await fetch(pub.url).then(r=>r.text())).includes('MATCH,DIRECT'))
  const p='publications/'+updated.publications[0].id
  const next=await call(p+'/rotate',{}).then(r=>r.json())
  assert.equal((await fetch(pub.url)).status,404);assert.equal((await fetch(next.url)).status,200)
  assert.equal((await call(p+'/remove',{})).status,200);assert.equal((await fetch(next.url)).status,404)
  assert.ok((await call('export',{}).then(r=>r.json())).yaml.includes(sample.uuid))
  assert.equal((await call('settings',{...defaults,group:'DIRECT'})).status,400)
  assert.equal((await call('logout',{})).status,200);assert.equal((await call('state')).status,401)
})

async function fixtureOrigin(){
  const probe=createServer()
  probe.listen(0,'127.0.0.1');await once(probe,'listening')
  const port=(probe.address() as AddressInfo).port
  probe.close();await once(probe,'close')
  return {port,origin:'http://127.0.0.1:'+port}
}

test('catalog validation, stale revisions and optional ordered application preserve the last good revision',async t=>{
  const password=randomBytes(20).toString('hex'),{port,origin}=await fixtureOrigin()
  const app=createApp({origin,password,key:randomBytes(32),db:':memory:',hosts:new Set()})
  app.listen(port,'127.0.0.1');await once(app,'listening')
  t.after(()=>{app.closeAllConnections();app.close()})
  let cookie=''
  const call=(route:string,body?:unknown)=>fetch(origin+'/api/'+route,{
    headers:{cookie,origin,connection:'close','content-type':'application/json'},method:body===undefined?'GET':'POST',body:JSON.stringify(body)
  })
  const local={type:'DOMAIN',value:'override.example.org',target:'DIRECT'}
  const catalog={type:'DOMAIN',value:'fixture.example.org',target:'PROXY'}
  const payload={revision:0,enabled:true,rules:[catalog]}
  assert.equal((await call('rule-catalog',payload)).status,401)
  const login=await call('login',{password}); cookie=login.headers.get('set-cookie')!.split(';')[0]
  const fresh=await call('state').then(r=>r.json())
  assert.deepEqual(fresh.ruleCatalog,{revision:0,enabled:false,updatedAt:null,rules:[]})
  assert.equal((await call('sources',{kind:'local',name:'catalog fixture',input:demo()})).status,200)
  assert.equal((await call('settings',{...defaults,rules:[local]})).status,200)
  const published=await call('publications',{name:'catalog fixture'}).then(r=>r.json())
  const saved=await call('rule-catalog',payload).then(r=>r.json())
  assert.equal(saved.ruleCatalog.revision,1)
  assert.equal(saved.ruleCatalog.enabled,true)
  assert.ok(saved.ruleCatalog.updatedAt)
  assert.match(saved.yaml,/override\.example\.org[\s\S]+fixture\.example\.org[\s\S]+MATCH/)
  const good=await fetch(published.url).then(r=>r.text())
  assert.match(good,/override\.example\.org[\s\S]+fixture\.example\.org[\s\S]+MATCH/)
  assert.equal((await call('rule-catalog',payload)).status,400)
  assert.equal((await call('rule-catalog',{...payload,revision:1,rules:[catalog,{...catalog,value:'FIXTURE.EXAMPLE.ORG'}]})).status,400)
  assert.equal((await call('rule-catalog',{...payload,revision:1,rules:[{...catalog,value:'fixture.example.org EXTRA'}]})).status,400)
  assert.equal((await call('rule-catalog',{...payload,revision:1,rules:[]})).status,400)
  assert.equal(await fetch(published.url).then(r=>r.text()),good)
  assert.deepEqual((await call('state').then(r=>r.json())).ruleCatalog,saved.ruleCatalog)
  const ephemeral=await call('convert',{input:demo(),settings:defaults}).then(r=>r.json())
  assert.match(ephemeral.yaml,/DOMAIN,fixture\.example\.org,Proxy/)
  assert.match((await call('export',{input:demo(),catalogRevision:ephemeral.ruleCatalog.revision}).then(r=>r.json())).yaml,/fixture\.example\.org/)
  const off=await call('rule-catalog',{...payload,revision:1,enabled:false}).then(r=>r.json())
  assert.equal(off.ruleCatalog.revision,2)
  assert.deepEqual(off.ruleCatalog.rules,[catalog])
  assert.equal((await call('export',{input:demo(),catalogRevision:ephemeral.ruleCatalog.revision})).status,400)
  assert.doesNotMatch(await fetch(published.url).then(r=>r.text()),/fixture\.example\.org/)
})

test('opt-in refresh runs on time, retains last good data, pauses, and resumes settings after restart',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'sf-timer-'))
  t.after(()=>rmSync(dir,{force:true,recursive:true}))
  const password=randomBytes(20).toString('hex'),key=randomBytes(32),{port,origin}=await fixtureOrigin()
  const url='https://upstream.example.org/list',db=join(dir,'timer.sqlite')
  let time=Date.parse('2026-01-01T00:00:00Z'), attempts=0, sample=demo()
  let hold:Promise<void>|undefined
  const opts={origin,password,key,db,hosts:new Set(['upstream.example.org']),refreshTickMs:10,clock:()=>time,
    upstream:async(input:string)=>{assert.equal(input,url);attempts++;await hold;return sample}}
  let app=createApp(opts)
  const open=async()=>{app.listen(port,'127.0.0.1');await once(app,'listening')}
  const close=()=>new Promise<void>((resolve,reject)=>{app.close(err=>err?reject(err):resolve());app.closeAllConnections()})
  await open()
  t.after(async()=>{if(app.listening)await close()})
  let cookie=''
  const call=(route:string,body?:unknown)=>fetch(origin+'/api/'+route,{
    headers:{cookie,origin,connection:'close','content-type':'application/json'},method:body===undefined?'GET':'POST',body:JSON.stringify(body)
  })
  const login=async()=>{const result=await call('login',{password});cookie=result.headers.get('set-cookie')!.split(';')[0]}
  const waitFor=async(test:()=>Promise<boolean>|boolean)=>{
    for(let i=0;i<150;i++){if(await test())return;await delay(15)}
    assert.fail('scheduled refresh state did not settle')
  }
  await login()
  const initial=await call('sources',{kind:'remote',name:'timed fixture',input:url}).then(r=>r.json())
  const route='sources/'+initial.sources[0].id
  const get=async()=>(await call('state').then(r=>r.json())).sources[0]
  assert.equal(initial.sources[0].refreshMinutes,0)
  assert.equal(initial.sources[0].nextRefreshAt,null)
  assert.equal(initial.sources[0].refreshStatus,'ok')
  assert.equal(JSON.stringify(initial).includes(url),false)
  time+=24*3_600_000
  await delay(40)
  assert.equal(attempts,1)
  assert.equal((await call(route+'/schedule',{minutes:1})).status,400)
  const due=await call(route+'/schedule',{minutes:60}).then(r=>r.json())
  assert.equal(due.sources[0].nextRefreshAt,new Date(time+3_600_000).toISOString())
  assert.equal(due.sources[0].refreshMinutes,60)
  const published=await call('publications',{name:'timed fixture'}).then(r=>r.json())
  const good=await fetch(published.url).then(r=>r.text())
  time+=3_600_000-1
  await delay(40)
  assert.equal(attempts,1)
  sample='not a valid subscription';time++
  await waitFor(async()=>((await get()).refreshStatus==='error'))
  assert.equal(attempts,2)
  assert.equal((await get()).updatedAt,initial.sources[0].updatedAt)
  assert.equal((await get()).lastAttemptAt,new Date(time).toISOString())
  assert.equal(await fetch(published.url).then(r=>r.text()),good)
  // Valid source content that fails the active publish filter also leaves the previous export intact.
  sample=demo().split('\n')[1]
  assert.equal((await call('settings',{...defaults,filter:'Tokyo'})).status,200)
  const filteredGood=await fetch(published.url).then(r=>r.text())
  time+=3_600_000
  await waitFor(async()=>((await get()).lastAttemptAt===new Date(time).toISOString()))
  assert.equal((await get()).refreshStatus,'error')
  assert.equal(await fetch(published.url).then(r=>r.text()),filteredGood)
  assert.equal((await call('settings',defaults)).status,200)
  const state=await call('state').then(r=>r.json())
  assert.equal((await call('publications/'+state.publications[0].id+'/remove',{})).status,200)
  // A source disabled while a scheduled fetch is in flight must not commit its new nodes.
  let release=()=>{}
  hold=new Promise<void>(resolve=>{release=resolve})
  time+=3_600_000
  await waitFor(()=>attempts===4)
  assert.equal((await call(route+'/toggle',{})).status,200)
  hold=undefined;release()
  time+=24*3_600_000
  await delay(50)
  assert.equal(attempts,4)
  assert.equal((await get()).count,4)
  assert.equal((await get()).nextRefreshAt,null)
  assert.equal((await call(route+'/toggle',{})).status,200)
  await close()
  time+=3_600_000
  app=createApp(opts);await open();await login()
  await waitFor(async()=>((await get()).count===1))
  assert.equal(attempts,5)
  assert.equal((await get()).refreshStatus,'ok')
  assert.equal((await get()).refreshMinutes,60)
  assert.equal((await call(route+'/schedule',{minutes:0})).status,200)
  time+=24*3_600_000
  await delay(40)
  assert.equal(attempts,5)
})

test('independent URLs isolate source selection and rules, preserve legacy behavior and reject stale edits',async t=>{
  const {port,origin}=await fixtureOrigin()
  const password=randomBytes(20).toString('hex')
  const sample=(n:number)=>'vmess://'+Buffer.from(JSON.stringify({v:'2',ps:'Fixture '+n,add:'node'+n+'.example.org',port:443,id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa'+n,net:'tcp',tls:'tls'})).toString('base64')
  const app=createApp({origin,password,key:randomBytes(32),db:':memory:',hosts:new Set()})
  app.listen(port,'127.0.0.1');await once(app,'listening')
  t.after(()=>{app.closeAllConnections();app.close()})
  let cookie=''
  async function call(route:string,data?:unknown){
    return fetch(origin+'/api/'+route,{method:data===undefined?'GET':'POST',headers:{cookie,origin,'content-type':'application/json'},body:JSON.stringify(data)})
  }
  async function get(route:string){return (await call(route)).json()}
  async function post(route:string,data:unknown){const r=await call(route,data);assert.equal(r.status,200);return r.json()}
  cookie=(await call('login',{password})).headers.get('set-cookie')!.split(';')[0]
  for(const n of [1,2,3])await post('sources',{kind:'local',name:'Source '+n,input:sample(n)})
  const [s1,s2,s3]=(await get('state')).sources.map((s:{id:string})=>s.id)
  const legacy=(await post('publications',{name:'Legacy'})).url
  const a={sourceIds:[s1,s2],settings:{...defaults,template:'china'}}
  const b={sourceIds:[s3],settings:{...defaults,template:'direct'}}
  assert.equal((await call('publications',{name:'Invalid',profile:{...a,sourceIds:[s1,s1]}})).status,400)
  const linkA=(await post('publications',{name:'A',profile:a})).url
  const linkB=(await post('publications',{name:'B',profile:b})).url
  assert.notEqual(linkA,linkB)
  const fetchYaml=async(url:string)=>(await fetch(url)).text()
  const [firstA,firstB,firstLegacy]=await Promise.all([linkA,linkB,legacy].map(fetchYaml))
  assert.match(firstA,/node1\.example\.org/);assert.match(firstA,/node2\.example\.org/)
  assert.doesNotMatch(firstA,/node3\.example\.org/);assert.match(firstA,/RULE-SET,subflow-cn-domains,DIRECT/)
  assert.match(firstB,/node3\.example\.org/);assert.doesNotMatch(firstB,/node[12]\.example\.org/)
  assert.match(firstB,/MATCH,DIRECT/)
  const state=await get('state')
  const [idA,idB]=state.publications.slice(1).map((p:{id:string})=>p.id)
  assert.equal(JSON.stringify(state).includes(linkA),false)
  assert.equal((await post('publications/'+idA+'/export',{})).yaml,firstA)
  const change={name:'A edited',revision:1,profile:{sourceIds:[s2],settings:{...defaults,template:'global',rules:[{type:'DOMAIN',value:'exception.example.org',target:'REJECT'}]}}}
  await post('publications/'+idA+'/update',change)
  const modified=await fetchYaml(linkA)
  assert.match(modified,/DOMAIN,exception\.example\.org,REJECT/)
  assert.doesNotMatch(modified,/node1\.example\.org|rule-providers/)
  assert.equal(await fetchYaml(linkB),firstB);assert.equal(await fetchYaml(legacy),firstLegacy)
  assert.equal((await call('publications/'+idA+'/update',change)).status,400)
  await post('settings',{...defaults,template:'direct'})
  assert.match(await fetchYaml(legacy),/MATCH,DIRECT/)
  assert.equal(await fetchYaml(linkB),firstB);assert.equal(await fetchYaml(linkA),modified)
  await post('sources/'+s2+'/toggle',{})
  assert.equal(await fetchYaml(linkA),modified)
  assert.equal((await call('sources/'+s2+'/remove',{})).status,400)
  const rotated=(await post('publications/'+idB+'/rotate',{})).url
  assert.equal((await fetch(linkB)).status,404)
  assert.equal(await fetchYaml(rotated),firstB);assert.equal(await fetchYaml(linkA),modified)
})
