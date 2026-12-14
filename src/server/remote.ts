import {lookup} from 'node:dns/promises'
import {request} from 'node:https'
import {isIP} from 'node:net'
import ipaddr from 'ipaddr.js'
import {ensure,InputError,maxBytes} from '../core/index.ts'

export function allowedURL(value:string,hosts:Set<string>){
  ensure(hosts.size>0,'远程导入已关闭，请先由部署者配置允许的 HTTPS 域名')
  let url:URL
  try{url=new URL(value)}catch{throw new InputError('订阅地址格式不正确')}
  ensure(value.length<=4096 && url.protocol==='https:' && !url.username && !url.password && !url.hash && !url.port
    && !isIP(url.hostname) && /^[a-z0-9.-]+$/.test(url.hostname) && hosts.has(url.hostname),'仅允许已授权的 HTTPS 域名和默认端口')
  return url
}
export function publicAddress(address:string):boolean {
  if(!ipaddr.isValid(address))return false
  const ip=ipaddr.parse(address)
  if(ip.range()!=='unicast')return false
  if(ip.kind()==='ipv6')return (ip.toByteArray()[0]&0xe0)===0x20
  return true
}
let active=0
export async function fetchSource(value:string,hosts:Set<string>){
  const url=allowedURL(value,hosts)
  ensure(active<3,'正在更新的订阅过多，请稍后再试')
  active++
  const signal=AbortSignal.timeout(8500)
  try{
    const addresses=await Promise.race([lookup(url.hostname,{all:true,verbatim:true}),
      new Promise<never>((_,reject)=>signal.addEventListener('abort',()=>reject(new Error()),{once:true}))])
    ensure(addresses.length && addresses.every(x=>publicAddress(x.address)),'该来源的网络地址不在允许范围')
    const target=addresses.find(x=>x.family===4)??addresses[0]
    // Dial a validated literal only. Preserve the allowlisted domain for Host, SNI and cert validation.
    return await new Promise<string>((resolve,reject)=>{
      const req=request({
        protocol:'https:', hostname:target.address, family:target.family, port:443, method:'GET',
        path:url.pathname+url.search, servername:url.hostname,rejectUnauthorized:true,agent:false,signal,
        headers:{Host:url.hostname,Accept:'text/plain, application/octet-stream','Accept-Encoding':'identity','User-Agent':'SubFlow/0.1'}
      },res=>{
        if(res.statusCode!==200 || (res.headers['content-encoding'] && res.headers['content-encoding']!=='identity')
           || Number(res.headers['content-length']??0)>maxBytes){res.destroy();reject(new Error());return}
        const chunks:Buffer[]=[];let size=0
        res.on('data',(chunk:Buffer)=>{size+=chunk.length;if(size>maxBytes){res.destroy();reject(new Error())}else chunks.push(chunk)})
        res.once('end',()=>{try{resolve(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)))}catch{reject(new Error())}})
        res.once('error',reject)
        res.once('aborted',()=>reject(new Error()))
      })
      req.once('error',reject)
      req.end()
    })
  }catch{throw new InputError('无法安全读取上游订阅，已保留原有数据。请检查来源、格式及大小。')}
  finally{active--}
}
