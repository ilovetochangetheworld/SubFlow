import {mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {compile,defaults,demo,parseSource,produce} from '../src/core/index.ts'

const bin=process.env.MIHOMO_BIN
if (!bin) throw new Error('Set MIHOMO_BIN to a trusted local Mihomo binary; no download is performed.')
const dir=mkdtempSync(join(tmpdir(),'subflow-mihomo-'))
try{
  for(const template of ['balanced','global','direct']){
    const cfg=compile([{id:'example',nodes:parseSource(demo())}],{...defaults,template}).config
    const file=join(dir,'config.yaml')
    writeFileSync(file,produce(cfg),{mode:0o600})
    const result=spawnSync(bin,['-t','-d',dir,'-f',file],{timeout:15000,stdio:'ignore'})
    if(result.status!==0)throw new Error('Mihomo validation failed: '+template)
    console.log('Mihomo syntax OK: '+template)
  }
}finally{rmSync(dir,{recursive:true,force:true})}
