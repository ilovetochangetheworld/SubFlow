import {DatabaseSync} from 'node:sqlite'
import {createCipheriv, createDecipheriv, randomBytes} from 'node:crypto'
import {defaults,ensure} from '../core/index.ts'
import type {Settings,NodeIR,RuleIR} from '../core/index.ts'

export type RefreshMinutes=0|60|360|1440
export type RefreshStatus='never'|'ok'|'error'
export type Source={id:string; name:string;kind:'local'|'remote';nodes:NodeIR[];enabled:boolean;updatedAt:string;url?:string;refreshMinutes?:RefreshMinutes;refreshBaseAt?:string;lastAttemptAt?:string;refreshStatus?:RefreshStatus}
export type Profile={sourceIds:string[];settings:Settings}
export type Publication={profile?:Profile;revision?:number;id:string;name:string;updatedAt:string;hash:string}
export type Catalog={revision:number;enabled:boolean;updatedAt:string|null;rules:RuleIR[]}
export const emptyCatalog=():Catalog=>({revision:0,enabled:false,updatedAt:null,rules:[]})
export type State={sources:Source[];publications:Publication[];settings:Settings;ruleCatalog:Catalog}
const aad=Buffer.from('subflow:single-tenant:workspace:v1','utf8')
export function seal(value:State,key:Buffer){
  const iv=randomBytes(12)
  const cipher=createCipheriv('aes-256-gcm',key,iv)
  cipher.setAAD(aad)
  const encrypted=Buffer.concat([cipher.update(JSON.stringify(value),'utf8'),cipher.final()])
  return Buffer.concat([iv,cipher.getAuthTag(),encrypted])
}
export function unseal(data:Buffer,key:Buffer):State{
  const decipher=createDecipheriv('aes-256-gcm',key,data.subarray(0,12))
  decipher.setAAD(aad);decipher.setAuthTag(data.subarray(12,28))
  const state=JSON.parse(Buffer.concat([decipher.update(data.subarray(28)),decipher.final()]).toString('utf8')) as State
  return {...state,ruleCatalog:state.ruleCatalog??emptyCatalog()}
}
export function openStore(filename:string,key:Buffer){
  const db=new DatabaseSync(filename)
  db.exec('PRAGMA busy_timeout=3000; CREATE TABLE IF NOT EXISTS workspace (id INTEGER PRIMARY KEY CHECK(id=1), rev INTEGER NOT NULL, body BLOB NOT NULL)')
  db.prepare('INSERT OR IGNORE INTO workspace VALUES (1,0,?)').run(seal({sources:[],publications:[],settings:defaults,ruleCatalog:emptyCatalog()},key))
  function read(){
    const row=db.prepare('SELECT rev,body FROM workspace WHERE id=1').get()!
    return {rev:Number(row.rev),state:unseal(Buffer.from(row.body as Uint8Array),key)}
  }
  read()
  return {read,write(rev:number,state:State){
    const body=seal(state,key)
    ensure(body.length<=4*1024*1024,'工作区数据超过 4 MiB，请先移除不再使用的订阅')
    const result=db.prepare('UPDATE workspace SET body=?, rev=rev+1 WHERE id=1 AND rev=?').run(body,rev)
    ensure(result.changes===1,'工作区已更改，请刷新后重新操作')
  },close(){db.close()}}
}
