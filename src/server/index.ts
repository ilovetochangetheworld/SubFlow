import {mkdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {createApp} from './app.ts'
import {InputError} from '../core/index.ts'
const env=process.env
const dir=resolve(env.SUBFLOW_DATA_DIR||'data')
const origin=env.SUBFLOW_ORIGIN??'http://127.0.0.1:8787'
const port=Number(env.PORT||8787)
const host=env.SUBFLOW_BIND||'127.0.0.1'
process.umask(0o077)
try{
  mkdirSync(dir,{recursive:true,mode:0o700})
  const server=createApp({origin,password:env.SUBFLOW_ADMIN_PASSWORD??'',key:Buffer.from(env.SUBFLOW_KEY??'','base64'),db:resolve(dir,'workspace.sqlite'),
    hosts:new Set((env.SUBFLOW_UPSTREAMS??'').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean))})
  server.once('error',()=>{console.error('SubFlow: could not bind to the configured address.');process.exitCode=1})
  server.listen(port,host,()=>console.log('SubFlow ready at '+new URL(origin).origin))
  for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>server.close())
}catch(error){console.error(error instanceof InputError?error.message:'SubFlow: startup failed; verify configuration, database access and encryption key.');process.exitCode=1}
