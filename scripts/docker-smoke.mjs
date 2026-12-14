// Build + run a private container with only synthetic data. No node traffic is attempted.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const inspect = (args, log = false) => spawnSync('docker', args, {stdio:log?'inherit':'pipe',encoding:'utf8',timeout:600_000})
function docker(...args){
  const result=inspect(args,true)
  if(result.error||result.status!==0)throw new Error('Docker '+args[0]+' failed; verify that a local Docker daemon is running.')
}
const suffix=randomBytes(6).toString('hex'), container='subflow-smoke-'+suffix, volume=container+'-data'
const image=process.env.SUBFLOW_SMOKE_IMAGE||'subflow:smoke'
const dir=mkdtempSync(join(tmpdir(),'subflow-docker-'))
const probe=createServer()
let madeVolume=false,createdContainer=false
try{
  probe.listen(0,'127.0.0.1')
  await once(probe,'listening')
  const port=probe.address().port, origin='http://127.0.0.1:'+port
  probe.close();await once(probe,'close')
  const password=randomBytes(24).toString('hex'), env=join(dir,'synthetic.env')
  writeFileSync(env,'SUBFLOW_ORIGIN='+origin+'\nSUBFLOW_ADMIN_PASSWORD='+password+'\nSUBFLOW_KEY='+randomBytes(32).toString('base64')+'\nSUBFLOW_UPSTREAMS=\n',{mode:0o600})
  if(!process.env.SUBFLOW_SMOKE_IMAGE)docker('build','--tag',image,'.')
  docker('volume','create',volume)
  madeVolume=true
  // The anonymous admin credentials below are ephemeral; never use a real .env in this check.
  docker('create','--pull=never','--name',container,'--env-file',env,'--read-only','--cap-drop=ALL',
    '--security-opt=no-new-privileges','--publish','127.0.0.1:'+port+':8787',
    '--mount','type=volume,src='+volume+',dst=/app/data',image)
  createdContainer=true
  docker('start',container)
  let cookie=''
  const call=(path, body)=>fetch(origin+'/api/'+path,{
    method:body===undefined?'GET':'POST',
    headers:{cookie,origin,connection:'close','content-type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(2000)
  })
  async function ready(){
    for(let i=0;i<60;i++){
      let response
      try { response=await call('session') }catch{ /* service is not ready yet */ }
      if(response?.ok)return response.json()
      await delay(250)
    }
    throw new Error('Container did not start on its published localhost port.')
  }
  assert.deepEqual(await ready(),{authenticated:false,remoteEnabled:false})
  const index=await fetch(origin+'/',{signal:AbortSignal.timeout(2000)})
  assert.equal(index.status,200)
  assert.match(await index.text(),/<title>SubFlow/)
  async function login(){
    const response=await call('login',{password})
    assert.equal(response.status,200)
    cookie=response.headers.get('set-cookie')?.split(';')[0]??''
    assert.notEqual(cookie,'')
  }
  await login()
  const {input}=await call('demo').then(r=>r.json())
  assert.equal(typeof input,'string')
  const preview=await call('convert',{input}).then(r=>r.json())
  assert.equal(preview.count,3)
  assert.equal(preview.duplicateCount,1)
  const saved=await call('sources',{kind:'local',name:'Container smoke fixture',input})
  assert.equal(saved.status,200)
  assert.equal((await saved.json()).count,3)
  const {yaml}=await call('export',{}).then(r=>r.json())
  assert.match(yaml,/proxies:[\s\S]+type: "vmess"[\s\S]+MATCH,Proxy/)
  docker('restart',container)
  assert.deepEqual(await ready(),{authenticated:false,remoteEnabled:false})
  await login()
  assert.equal((await call('state').then(r=>r.json())).sources.length,1)
  assert.equal((await call('export',{}).then(r=>r.json())).yaml===yaml,true)
  console.log('Docker smoke passed: localhost start, login, synthetic import/export and volume persistence after restart.')
} finally {
  if(probe.listening)probe.close()
  if(createdContainer)inspect(['rm','--force',container])
  if(madeVolume)inspect(['volume','rm',volume])
  rmSync(dir,{recursive:true,force:true})
}
