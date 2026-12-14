import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {compile,defaults,demo,parseSource,produce} from '../src/core/index.ts'

const bin=process.env.MIHOMO_BIN
if (!bin) throw new Error('Set MIHOMO_BIN to a trusted local Mihomo binary; no download is performed.')
const dir=mkdtempSync(join(tmpdir(),'subflow-mihomo-'))
try{
  // Old templates remain an entirely offline smoke test. To exercise actual
  // pinned MRS assets, provide the release files under their documented names.
  const assets=process.env.SUBFLOW_CHINA_MRS_DIR
  const modes=['balanced','global','direct',...(assets?['china']:[])]
  for(const template of modes){
    const cfg=compile([{id:'example',nodes:parseSource(demo())}],{...defaults,template}).config
    if (template==='china') {
      const files=[
        ['subflow-cn-domains','geosite-cn.mrs','0b8c7c4d9773471991dd65737fdb16f3bf1baf2512c8b764d4c235318f01b7c6'],
        ['subflow-cn-ips','geoip-cn.mrs','fd433638fa52f50a68faa91e2899899f51c02cf31bb300a4720e976e2873147d']
      ]
      mkdirSync(join(dir,'ruleset'))
      for(const [name, asset, sha] of files) {
        const payload=readFileSync(join(assets,asset))
        if(createHash('sha256').update(payload).digest('hex')!==sha)throw new Error('Unexpected MRS snapshot: '+asset)
        writeFileSync(join(dir,cfg['rule-providers'][name].path),payload,{mode:0o600})
      }
    }
    const file=join(dir,'config.yaml')
    writeFileSync(file,produce(cfg),{mode:0o600})
    const result=spawnSync(bin,['-t','-d',dir,'-f',file],{timeout:15000,stdio:'ignore'})
    if(result.status!==0)throw new Error('Mihomo validation failed: '+template)
    console.log('Mihomo syntax OK: '+template)
  }
}finally{rmSync(dir,{recursive:true,force:true})}
