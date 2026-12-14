// Offline, synthetic browser smoke test. Intentionally no screenshots, traces or credential output.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {randomBytes} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {createServer as probePort} from 'node:net'
import {chromium,expect} from '@playwright/test'
import {parse} from 'yaml'
import {createApp} from '../src/server/app.ts'

async function trial(browser,width,height){
  const probe=probePort()
  probe.listen(0,'127.0.0.1');await once(probe,'listening')
  const port=probe.address().port
  probe.close();await once(probe,'close')
  const origin='http://127.0.0.1:'+port
  const password=randomBytes(24).toString('base64url')
  const server=createApp({origin,password,key:randomBytes(32),db:':memory:',hosts:new Set()})
  server.listen(port,'127.0.0.1')
  await once(server,'listening')
  const context=await browser.newContext({viewport:{width,height},acceptDownloads:true,serviceWorkers:'block'})
  try {
    const page=await context.newPage()
    page.setDefaultTimeout(7500)
    let errors=0,externalRequests=0
    page.on('pageerror',()=>{errors++})
    await context.route('**/*',route=>{
      const url=new URL(route.request().url())
      if(url.origin===origin||url.protocol==='blob:'||url.protocol==='data:')return route.continue()
      externalRequests++
      return route.abort()
    })
    const button=name=>page.getByRole('button',{name,exact:true})
    const heading=async name=>{
      await expect(page.getByRole('heading',{name,exact:true,level:1})).toBeVisible()
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'horizontal overflow')
    }
    async function nav(name){
      const menu=page.getByRole('navigation',{name:'主导航'})
      if(!await menu.isVisible())await button('打开导航').click()
      await menu.getByRole('button',{name:new RegExp('^'+name)}).first().click()
      await heading(name)
    }
    await page.goto(origin)
    const admin=page.getByLabel('管理密码')
    await admin.fill(password);await admin.press('Enter')
    await heading('快速转换')
    await button('载入示例').click()
    await button('仅转换').click()
    await expect(page.getByRole('heading',{name:'临时配置'})).toBeVisible()
    await button('解析节点').click()
    await heading('代理节点')
    await expect(page.getByRole('heading',{name:'输出节点 · 3'})).toBeVisible()
    await page.getByLabel('统一名称前缀').fill('Demo · ')
    await button('应用设置').click()
    await expect(page.getByText('Demo · Harbor · Tokyo',{exact:true})).toBeVisible()
    await nav('规则中心')
    await button('添加规则').click()
    await page.getByLabel('匹配值').fill('example.invalid')
    await page.getByRole('combobox',{name:'目标'}).selectOption('REJECT')
    await button('保存规则').click()
    await expect(page.getByText('example.invalid',{exact:true}).first()).toBeVisible()
    await nav('配置预览')
    const masked=await page.getByLabel('脱敏 YAML 预览').innerText()
    assert.ok(masked.includes('••••••••')&&!masked.includes('tokyo.example.org'))
    const downloading=page.waitForEvent('download')
    await button('下载配置').click()
    const yaml=readFileSync(await (await downloading).path(),'utf8')
    const parsed=parse(yaml)
    assert.equal(parsed.proxies.length,3)
    assert.equal(parsed.rules[0],'DOMAIN-SUFFIX,example.invalid,REJECT')
    await nav('发布管理')
    await button('新建发布').click()
    await page.getByLabel('发布名称').fill('Synthetic')
    await button('生成私有链接').click()
    const link=page.getByLabel('私有订阅链接')
    await expect(link).toHaveAttribute('type','password')
    const url=await link.inputValue()
    assert.ok(url.startsWith(origin+'/s/'))
    const response=await fetch(url,{redirect:'error'})
    assert.ok(response.ok && await response.text()===yaml,'published configuration did not match export')
    await button('完成').click()
    await button('撤销').click()
    await button('确认').click()
    await expect(page.getByText('尚未发布')).toBeVisible()
    assert.equal((await fetch(url,{redirect:'error'})).status,404)
    await button('退出登录').click()
    await expect(admin).toBeVisible()
    assert.equal(errors,0);assert.equal(externalRequests,0)
    console.log('PASS '+width+'x'+height+': login, temporary and saved conversion, rename, rule, preview, export, publish, revoke, logout, no external app requests')
  }finally{
    await context.close()
    server.closeAllConnections()
    server.close()
  }
}
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM?{executablePath:process.env.CHROMIUM}:{})})
try{
  for (const [w,h] of [[1440,960],[390,844]])await trial(browser,w,h)
}finally{await browser.close()}
