import {randomBytes} from 'node:crypto'
import {writeFileSync} from 'node:fs'
const config=[
  '# Keep this file private and back up SUBFLOW_KEY separately.',
  'SUBFLOW_ORIGIN=http://127.0.0.1:8787',
  'SUBFLOW_ADMIN_PASSWORD='+randomBytes(20).toString('base64url'),
  'SUBFLOW_KEY='+randomBytes(32).toString('base64'),
  'SUBFLOW_UPSTREAMS=',''
]
try{
  writeFileSync('.env',config.join('\n'),{mode:0o600,flag:'wx'})
  console.log('Created .env. Read SUBFLOW_ADMIN_PASSWORD locally to sign in. Do not share this file.')
}catch(e){
  if(e.code!=='EEXIST')throw e
  console.log('Existing .env was kept unchanged.')
}
