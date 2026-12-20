import {createRequire} from 'node:module'
import {mkdirSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {createDemo} from './demo.mjs'
import assert from 'node:assert/strict'
import {serve} from '../server/local.mjs'
import {closeApi} from '../server/api.mjs'
import {closeApi as closePluginApi} from '../plugin/server/api.mjs'
import {handle} from '../plugin/mcp.mjs'
const {chromium}=createRequire(import.meta.url)('playwright')
const {root,shots}=createDemo()
const {server,url}=await serve()
let browser
const errors=[]
try{
  browser=await chromium.launch({channel:'chrome',headless:true,args:['--disable-background-networking','--no-first-run']})
  const page=await browser.newPage({viewport:{width:1280,height:860},deviceScaleFactor:1.5})
  page.setDefaultTimeout(8000)
  page.on('pageerror',e=>errors.push(e.message))
  const check=async(width,height,file)=>{
    await page.setViewportSize({width,height})
    await page.waitForTimeout(150)
    await page.screenshot({path:join(shots,file+'.png'),fullPage:file==='full'})
    const extra=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)
    assert(extra<=1,'horizontal overflow '+extra+' at '+width)
  }
  const button=(name)=>page.getByRole('button',{name,exact:true})
  await page.goto(url)
  await page.locator('.stat').first().waitFor()
  if(process.argv.includes('--docs')){
    const options=await page.getByLabel('项目',{exact:true}).locator('option').allTextContents()
    assert.deepEqual(options.slice(1).sort(),['atlas-web','design-kit','docs-site','orbit-lab','studio-cli'])
    mkdirSync('docs/images',{recursive:true})
    await page.setViewportSize({width:1216,height:2400})
    for(const theme of ['dark','light']){
      if(theme==='light')await button('切换主题').click()
      await page.locator('html[data-theme="'+theme+'"]').waitFor()
      await page.waitForTimeout(280)
      const heat=await page.locator('.heat').boundingBox()
      const pair=await page.locator('.pair').boundingBox()
      const projects=await page.locator('.projects').boundingBox()
      await page.screenshot({path:'docs/images/overview-'+theme+'.png',
        clip:{x:0,y:0,width:1216,height:Math.ceil(heat.y+heat.height)+9}})
      await page.screenshot({path:'docs/images/models-'+theme+'.png',
        clip:{x:0,y:Math.floor(pair.y)-9,width:1216,height:Math.ceil(projects.y+projects.height-pair.y)+18}})
    }
    await button('切换主题').click()
  }
  await check(1280,860,'overview')
  await check(1180,760,'full')
  await check(880,850,'medium')
  await check(390,844,'narrow')
  await check(320,720,'small')
  await page.setViewportSize({width:1280,height:810})
  await page.locator('.heat .toggles button').last().click()
  await page.locator('.donut .slices button').first().click()
  await button('清除筛选').click()
  await page.getByLabel('时间范围').selectOption('week')
  await button('用量事件').click()
  await page.locator('table .link').first().click()
  await page.locator('dialog[open]').waitFor()
  await button('关闭').click()
  if(await button('下一页').isEnabled())await button('下一页').click()
  await button('错误事件').click()
  await page.locator('.pager').waitFor()
  await button('额度').click()
  await page.locator('.values').waitFor()
  await check(1200,780,'quota')
  await button('价格').click()
  await button('添加价格').click()
  await page.locator('.editor input').first().fill('local-qa')
  await button('保存').click()
  await page.getByText('local-qa',{exact:true}).waitFor()
  await button('撤销').first().click()
  await page.getByText('local-qa',{exact:true}).waitFor({state:'detached'})
  await button('设置').click()
  await page.locator('input[type=number]').fill('31.47')
  await button('保存设置').click()
  await page.locator('[role=status]').waitFor()
  await page.reload()
  await page.locator('.stat').first().waitFor()
  await button('额度').click()
  await page.getByText('$31.47',{exact:true}).waitFor()
  await button('概览').click()
  await page.getByLabel('时间范围').selectOption('custom')
  await page.getByLabel('开始日期').fill('2024-01-01')
  await page.getByLabel('结束日期').fill('2024-01-01')
  await page.locator('.empty').first().waitFor()
  console.log('browser dashboard, six tabs, responsive layout, drill-down, custom dates and saved settings OK')
  const frame=await browser.newPage({viewport:{width:1100,height:800}})
  frame.setDefaultTimeout(10000)
  frame.on('pageerror',e=>errors.push(e.message))
  await frame.exposeFunction('onTool',msg=>handle(msg))
  const {result:{resources:[{uri}]}}=await handle({id:2,jsonrpc:'2.0',method:'resources/list'})
  const resource=await handle({id:3,jsonrpc:'2.0',method:'resources/read',params:{uri}})
  await frame.setContent('<iframe width="1060" height="760"></iframe>')
  await frame.evaluate(html=>{
    const f=document.querySelector('iframe')
    window.addEventListener('message',async e=>{
      const m=e.data
      if(e.source!==f.contentWindow||!m.id)return
      const r=m.method==='ui/initialize'?{id:m.id,jsonrpc:'2.0',result:{protocolVersion:'2026-01-26'}}:await window.onTool(m)
      e.source.postMessage(r,'*')
    })
    f.srcdoc=html
  },resource.result.contents[0].text)
  const widget=frame.frameLocator('iframe')
  await widget.locator('.stat').first().waitFor()
  await widget.getByRole('button',{name:'价格',exact:true}).click()
  await widget.locator('table').waitFor()
  assert.deepEqual(errors,[])
  console.log('iframe with bundled MCP resource and real plugin tools on synthetic data OK')
} catch (err) {
  console.error(String(err.message).replace(/#[a-f0-9]{48}/g,'#...'),errors)
  process.exitCode=1
} finally {
  await browser?.close()
  await new Promise(resolve=>server.close(resolve))
  closeApi()
  closePluginApi()
  rmSync(root,{recursive:true,force:true,maxRetries:2})
}
