import { createServer } from 'node:http'
import type {IncomingMessage,ServerResponse} from 'node:http'
import { readFileSync } from 'node:fs'
import { resolve, extname } from 'node:path'
import { randomBytes,createHash,timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import {compile,parseSource,demo,InputError,ensure,produce,readSettings,defaults,templates,maxBytes,visibleLabel} from '../core/index.ts'
import {openStore} from './store.ts'
import type {State} from './store.ts'
import {fetchSource} from './remote.ts'

const token=()=>randomBytes(32).toString('base64url')
const digest=(x:string)=>createHash('sha256').update(x).digest('hex')
const id=()=>randomBytes(12).toString('hex')
const text=z.string().trim().min(1).max(64).regex(/^[^\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]+$/u)
const sourceForm=z.strictObject({kind:z.enum(['local','remote']),name:text,input:z.string().min(1)})
const now=()=>new Date().toISOString()
const pathId=/^\/api\/(sources|publications)\/([a-f0-9]{24})\/(remove|refresh|toggle|rotate)$/
function json(res:ServerResponse,value:unknown,status=200){
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'})
  res.end(JSON.stringify(value))
}
async function body(req:IncomingMessage){
  ensure((req.headers['content-type']??'').split(';')[0].trim().toLowerCase()==='application/json','请提交 JSON 数据')
  let size=0;const chunks:Buffer[]=[]
  for await(const buf of req){size+=buf.length;ensure(size<=maxBytes*2,'请求过大');chunks.push(buf)}
  try{
    const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)))
    if(!data||typeof data!=='object'||Array.isArray(data)) throw new Error()
    return data as Record<string,unknown>
  }catch{throw new InputError('JSON 数据格式无效')}
}
function workspace(state:State){
  const output=compile(state.sources.filter(s=>s.enabled),state.settings)
  const count=output.nodes.length
  return {
    sources:state.sources.map(s=>({id:s.id,kind:s.kind,name:visibleLabel(s.name,'已隐藏的订阅'),count:s.nodes.length,enabled:s.enabled,updatedAt:s.updatedAt})),
    publications:state.publications.map(p=>({id:p.id,name:visibleLabel(p.name,'已隐藏的发布'),updatedAt:p.updatedAt,count})),
    settings:state.settings,nodes:output.nodes.map((n,i)=>({...n,name:visibleLabel(n.name,'节点 '+(i+1)+' · 隐藏',n.server),server:'••••••••'})),warnings:output.warnings,count,duplicateCount:output.duplicateCount,
    yaml:count?produce(output.config,true):''
  }
}
function actual(state:State){return produce(compile(state.sources.filter(s=>s.enabled),state.settings).config)}
const types:Record<string,string>={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.woff2':'font/woff2','.png':'image/png','.ico':'image/x-icon'}
function serveAsset(path:string,res:ServerResponse){
  const asset=/^\/assets\/[\w.-]+$/.test(path)||/^\/[\w-]+\.(?:svg|ico|png)$/.test(path)
  const name=asset?path.slice(1):'index.html'
  try{
    const file=readFileSync(resolve('dist',name))
    res.writeHead(200,{'Content-Type':types[extname(name)]??'application/octet-stream'})
    res.end(file)
  }catch{json(res,{error:'尚未构建前端。请先执行 npm run build。'},404)}
}
type Options={origin:string;password:string;key:Buffer;db:string;hosts:Set<string>;upstream?:typeof fetchSource}
export function createApp(opts:Options){
  const origin=new URL(opts.origin)
  ensure(origin.origin===opts.origin && (origin.protocol==='https:' || (origin.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(origin.hostname))),'SUBFLOW_ORIGIN 需为 HTTPS 来源或 HTTP 回环地址，不含路径及末尾 /')
  ensure(opts.key.length===32 && opts.password.length>=16 && opts.password.length<=256,'请先执行 npm run setup，或设置有效密钥和至少 16 位管理员密码')
  const store=openStore(opts.db,opts.key)
  const sessions=new Map<string,number>()
  const cookieFlags='; Path=/; HttpOnly; SameSite=Strict'+(origin.protocol==='https:'?'; Secure':'')
  const buckets=new Map<string,{until:number;n:number}>()
  function limit(key:string,max:number){
    const time=Date.now()
    if(buckets.size>4096)for(const [k,v] of buckets)if(v.until<time)buckets.delete(k)
    if(!buckets.has(key)&&buckets.size>4096)return false
    const v=buckets.get(key)
    if(!v||v.until<=time){buckets.set(key,{until:time+60_000,n:1});return true}
    return ++v.n<=max
  }
  const handle=async(req:IncomingMessage,res:ServerResponse)=>{
    res.setHeader('Cache-Control','private, no-store')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('X-Frame-Options','DENY')
    res.setHeader('Cross-Origin-Resource-Policy','same-origin')
    res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'")
    const path=req.url?.split('?')[0]??'/'
    const ip=req.socket.remoteAddress??'unknown'
    if(req.headers.host!==origin.host || (req.headers.origin!==undefined&&req.headers.origin!==origin.origin))return json(res,{error:'请求来源不匹配'},403)
    if(!limit('all:'+ip,300))return json(res,{error:'请求过于频繁，请稍后再试'},429)
    const post=req.method==='POST'
    if(!post&&req.method!=='GET')return json(res,{error:'不支持该方法'},405)
    if(post&&req.headers.origin!==origin.origin)return json(res,{error:'写入请求需要同源验证'},403)
    if(!post&&path.startsWith('/s/')){
      const link=path.slice(3)
      if(!/^[\w-]{43}$/.test(link))return json(res,{error:'链接不可用'},404)
      const {state}=store.read()
      if(!state.publications.some(p=>p.hash===digest(link)))return json(res,{error:'链接不可用'},404)
      const yaml=actual(state)
      res.writeHead(200,{'Content-Type':'application/yaml; charset=utf-8','Content-Disposition':'attachment; filename="subflow.yaml"'})
      res.end(yaml);return
    }
    if(!path.startsWith('/api/'))return post?json(res,{error:'路径不存在'},404):serveAsset(path,res)
    const sid=digest(req.headers.cookie?.match(/(?:^|;\s*)sf=([a-zA-Z0-9_-]{43})(?:;|$)/)?.[1]??'')
    const authenticated=(sessions.get(sid)??0)>Date.now(), remoteEnabled=opts.hosts.size>0
    if(!post&&path==='/api/session')return json(res,{authenticated,remoteEnabled})
    if(!post&&path==='/api/demo')return json(res,{input:demo()})
    if(!post&&path==='/api/templates')return json(res,templates)
    if(post&&path==='/api/login'){
      if(!limit('login:'+ip,12))return json(res,{error:'登录尝试过于频繁，请稍后再试'},429)
      const data=await body(req)
      if(typeof data.password!=='string'||!timingSafeEqual(Buffer.from(digest(opts.password)),Buffer.from(digest(data.password))))return json(res,{error:'管理员密码不正确'},401)
      const session=token()
      sessions.delete(sid)
      for(const [k,v] of sessions)if(v<Date.now())sessions.delete(k)
      if(sessions.size>=32)sessions.delete(sessions.keys().next().value!)
      sessions.set(digest(session),Date.now()+8*3_600_000)
      res.setHeader('Set-Cookie','sf='+session+cookieFlags+'; Max-Age=28800')
      return json(res,{authenticated:true,remoteEnabled})
    }
    if(!authenticated)return json(res,{error:'请先登录工作区'},401)
    if(post&&path==='/api/logout'){
      sessions.delete(sid);res.setHeader('Set-Cookie','sf='+cookieFlags+'; Max-Age=0')
      return json(res,{authenticated:false,remoteEnabled})
    }
    const data=post?await body(req):{}
    const {rev,state}=store.read()
    if(!post&&path==='/api/state')return json(res,workspace(state))
    if(!post)return json(res,{error:'路径不存在'},404)
    if(path==='/api/convert'||path==='/api/export'){
      const snapshot:State=data.input!==undefined?{
        settings:readSettings(data.settings??defaults),publications:[],
        sources:[{id:'sample',name:'临时输入',kind:'local',nodes:parseSource(data.input as string),enabled:true,updatedAt:now()}]
      }:state
      if(path==='/api/convert')ensure(data.input!==undefined,'请先提供一份订阅')
      if(data.input===undefined)ensure(Object.keys(data).length===0,'持久化导出只接受空对象')
      return json(res,path==='/api/convert'?workspace(snapshot):{yaml:actual(snapshot)})
    }
    const match=path.match(pathId)
    const sync=opts.upstream??fetchSource
    let link=''
    if(path==='/api/sources'){
      const form=sourceForm.safeParse(data)
      ensure(form.success,'请检查订阅名、类型和内容')
      ensure(state.sources.length<32,'最多可保存 32 份订阅')
      const {kind,name,input}=form.data
      const nodes=parseSource(kind==='local'?input:await sync(input,opts.hosts))
      state.sources.push({id:id(),kind,name,nodes,enabled:true,updatedAt:now(),...(kind==='remote'?{url:input}:{})})
    }else if(match?.[1]==='sources'){
      const entry=state.sources.find(s=>s.id===match[2])
      ensure(entry,'订阅不存在，请刷新')
      if(match[3]==='remove')state.sources=state.sources.filter(s=>s.id!==entry.id)
      else if(match[3]==='toggle')entry.enabled=!entry.enabled
      else if(match[3]==='refresh'){
        ensure(entry.kind==='remote'&&entry.url,'本地订阅不能远程刷新')
        entry.nodes=parseSource(await sync(entry.url,opts.hosts))
        entry.updatedAt=now()
      }else throw new InputError('不支持的订阅操作')
    }else if(path==='/api/settings'){
      state.settings=readSettings(data)
    }else if(path==='/api/publications'){
      const parsed=text.safeParse(data.name)
      ensure(parsed.success,'请填写发布名称')
      ensure(state.publications.length<32,'最多可创建 32 条私有链接')
      actual(state)
      link=token()
      state.publications.push({id:id(),name:parsed.data,hash:digest(link),updatedAt:now()})
    }else if(match?.[1]==='publications'){
      const entry=state.publications.find(p=>p.id===match[2])
      ensure(entry,'发布记录不存在，请刷新')
      if(match[3]==='remove')state.publications=state.publications.filter(p=>p.id!==entry.id)
      else if(match[3]==='rotate'){
        actual(state)
        link=token();entry.hash=digest(link);entry.updatedAt=now()
      }else throw new InputError('不支持的发布操作')
    }else return json(res,{error:'路径不存在'},404)
    const rendered=workspace(state)
    ensure(!state.publications.length || rendered.count>0,'此修改会使已发布配置没有可用节点。请先撤销发布或调整筛选。')
    ensure((sessions.get(sid)??0)>Date.now(),'会话已过期')
    store.write(rev,state)
    return json(res,link?{url:origin.origin+'/s/'+link}:rendered)
  }
  const server=createServer({requestTimeout:15_000,headersTimeout:10_000,maxHeaderSize:8192},(req,res)=>{
    handle(req,res).catch(err=>{
      if(res.headersSent||res.destroyed){res.destroy();return}
      if(err instanceof InputError)return json(res,{error:err.message},400)
      json(res,{error:'操作未完成，请检查服务和存储状态。'},500)
    })
  })
  server.on('close',()=>store.close())
  return server
}
