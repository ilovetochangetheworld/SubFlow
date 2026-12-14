import test from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {once} from 'node:events'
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
  assert.deepEqual(await call('state').then(r=>r.json()),state)
  remote='not valid';assert.equal((await call(upstream+'/refresh',{})).status,400)
  assert.deepEqual(await call('state').then(r=>r.json()),state)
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
