// Offline, synthetic browser smoke test. Intentionally no screenshots, traces or credential output.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {randomBytes} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {createServer as probePort} from 'node:net'
import {chromium,expect} from '@playwright/test'
import {parse} from 'yaml'
import {createApp} from '../src/server/app.ts'
const upstreamFixture='vmess://'+Buffer.from(JSON.stringify({v:'2',ps:'Remote demo',add:'relay.example.org',port:443,id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',net:'tcp',tls:'tls'})).toString('base64')

async function trial(browser,width,height){
  const probe=probePort()
  probe.listen(0,'127.0.0.1');await once(probe,'listening')
  const port=probe.address().port
  probe.close();await once(probe,'close')
  const origin='http://127.0.0.1:'+port
  const password=randomBytes(24).toString('base64url')
  let refreshFails=false
  let upstreamCalls=0
  const server=createApp({origin,password,key:randomBytes(32),db:':memory:',hosts:new Set(['provider.example.org']),upstream:async()=>{
    upstreamCalls++
    if(refreshFails)throw new Error('synthetic upstream outage')
    return upstreamFixture
  }})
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
    await page.getByLabel('订阅内容').fill('not-a-VMess-subscription')
    await button('解析并保存').click()
    await expect(page.getByRole('alert')).toBeVisible()
    await button('载入示例').click()
    await button('仅转换，不保存').click()
    await expect(page.getByRole('heading',{name:'临时配置'})).toBeVisible()
    const stateBeforeSave=await page.request.get(origin+'/api/state')
    assert.equal((await stateBeforeSave.json()).sources.length,0)
    const ephemeral=page.waitForEvent('download')
    await button('下载临时配置').click()
    assert.equal(parse(readFileSync(await (await ephemeral).path(),'utf8')).proxies.length,3)
    await button('解析并保存').click()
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
    await button('编辑规则库').click()
    const catalog=page.getByLabel('规则库内容')
    await catalog.fill('MATCH,DIRECT')
    await button('保存规则库').click()
    await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(button('编辑规则库')).toBeFocused()
    await button('编辑规则库').click()
    await catalog.fill('DOMAIN-SUFFIX,example.invalid,DIRECT\nDOMAIN,static.example.org,DIRECT')
    await page.getByLabel('启用规则库').check()
    await button('保存规则库').click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await page.getByLabel('域名或 IPv4 地址').fill('static.example.org')
    await expect(page.getByText('规则库规则 2 · 直连')).toBeVisible()
    await page.getByLabel('域名或 IPv4 地址').fill('www.example.invalid')
    await expect(page.getByText('自定义规则 1 · 拒绝')).toBeVisible()
    await nav('配置预览')
    await expect(page.getByText('结构校验',{exact:true})).toBeVisible()
    await expect(page.getByText('未执行',{exact:true})).toBeVisible()
    const masked=await page.getByLabel('脱敏 YAML 预览').innerText()
    assert.ok(masked.includes('••••••••')&&!masked.includes('tokyo.example.org'))
    const downloading=page.waitForEvent('download')
    await button('下载配置').click()
    const yaml=readFileSync(await (await downloading).path(),'utf8')
    const parsed=parse(yaml)
    assert.equal(parsed.proxies.length,3)
    assert.equal(parsed.rules[0],'DOMAIN-SUFFIX,example.invalid,REJECT')
    assert.equal(parsed.rules[1],'DOMAIN-SUFFIX,example.invalid,DIRECT')
    assert.equal(parsed.rules[2],'DOMAIN,static.example.org,DIRECT')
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
    await nav('快速转换')
    await button('远程订阅').click()
    await page.getByLabel('订阅名称').fill('Managed demo')
    const sourceURL=page.getByLabel('订阅地址')
    await expect(sourceURL).toHaveAttribute('type','password')
    await sourceURL.fill('https://provider.example.org/sample')
    await expect(button('仅转换，不保存')).toHaveCount(0)
    await button('解析并保存').click()
    await heading('代理节点')
    await nav('订阅管理')
    const seeDetail=page.locator('.row').filter({hasText:'Managed demo'}).getByRole('button',{name:'查看详情'})
    await seeDetail.click()
    const detail=page.getByRole('dialog',{name:'订阅详情'})
    await expect(detail.getByText('已有可用数据')).toBeVisible()
    await detail.getByRole('combobox',{name:'自动刷新'}).selectOption('60')
    await button('保存刷新计划').click()
    await expect(button('保存刷新计划')).toBeDisabled()
    const syncState=(await (await page.request.get(origin+'/api/state')).json()).sources.find(s=>s.name==='Managed demo')
    assert.equal(syncState.refreshMinutes,60)
    assert.ok(syncState.nextRefreshAt)
    refreshFails=true
    await button('立即刷新').click()
    await expect(detail.getByText('本次刷新未替换已保存的节点，输出继续使用上次成功的数据。')).toBeVisible()
    await expect(detail.getByRole('alert')).toContainText('已保留上次成功数据')
    assert.equal(upstreamCalls,2)
    assert.equal((await (await page.request.get(origin+'/api/state')).json()).count,4)
    await expect(detail).not.toContainText('provider.example.org')
    await button('关闭').click()
    await expect(seeDetail).toBeFocused()
    await button('退出登录').click()
    await expect(admin).toBeVisible()
    assert.equal(errors,0);assert.equal(externalRequests,0)
    console.log('PASS '+width+'x'+height+': login, input recovery, ephemeral no-write, save, rename, rule precedence, export, publish/revoke, managed refresh rollback, logout, no external app requests')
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
