import { mkdir } from 'node:fs/promises'
import { test as base, expect, type Page } from '@playwright/test'
import { login, newPassword, register, startServer } from './auth'
import { fresh } from '../../src/modules/dew/progress'

const api = '/api/arcade/dew'
const button = (p: Page, name: string) => p.getByRole('button', { name, exact:true })
const field = (p: Page) => p.getByTestId('dew-canvas')
const saved = (p: Page) => p.waitForResponse(r=>r.url().endsWith(api) && r.request().method()==='PUT')
const test = base.extend<{ garden: Page }>({
  garden:async ({ page, request, baseURL },use,info) => {
    await mkdir(info.outputDir,{recursive:true})
    const server=startServer('bridge',info.outputPath('garden.sqlite3'),'fresh')
    const errors:string[]=[]
    page.on('pageerror',e=>errors.push(e.message))
    page.on('request',r=>{
      const url=new URL(r.url())
      if (url.origin!==baseURL || (url.pathname.startsWith('/api/') && !/^\/api\/(health$|auth\/|arcade\/dew$)/.test(url.pathname))) {
        errors.push(url.pathname)
      }
    })
    try {
      await server.ready(request)
      const now=Date.now()
      await page.clock.install({time:now})
      await page.clock.pauseAt(new Date(now+600_000))
      await page.goto('/')
      await use(page)
      expect(errors).toEqual([])
    } finally { await server.stop() }
  },
})

async function launch(p:Page, touch=false) {
  await p.getByRole('link',{name:'进入应用中心'}).click()
  const link=p.getByRole('link',{name:'进入露庭'})
  if (touch) await link.tap()
  else await link.click()
  await expect(p).toHaveURL('/apps/dew')
  await expect(button(p,'出战准备')).toBeEnabled()
}
async function run(p:Page, ms:number) {
  for (;ms>0;ms-=100) await p.clock.fastForward(Math.min(100,ms))
}
async function cell(p:Page, row:number,col:number,touch=false) {
  const rect=(await field(p).boundingBox())!
  const position={x:rect.width*(.148+.1*col), y:rect.height*(90+100*row)/580}
  if (touch) await field(p).tap({position})
  else await field(p).click({position})
}

test('露庭 · 应用中心、单次种植与采集、失败重试、通关解锁、跨账号恢复',async ({ garden:p },info)=>{
  test.setTimeout(90000)
  const password=newPassword()
  const headers=await register(p,'雨后山林',password)
  await launch(p)
  await button(p,'月影林地').click()
  await expect(button(p,'出战准备')).toBeDisabled()
  await button(p,'蜜光花圃').click()
  await button(p,'出战准备').click()
  await expect(p.locator('.choose .hint')).toContainText('种下后要重新选种')
  await button(p,'绯羽草').click()
  await expect(button(p,'开始守望')).toBeDisabled()
  await button(p,'推荐卡组').click()
  await button(p,'岩鳞果').click()
  const [selection]=await Promise.all([saved(p),button(p,'开始守望').click()])
  expect(selection.status()).toBe(200)
  expect(selection.request().postDataJSON().profile.deck).toEqual([0,1])
  await expect(p.getByTestId('dew-seed-2')).toHaveCount(0)
  await p.keyboard.press('1')
  await cell(p,0,0)
  await expect(p.locator('.tip')).toContainText('未开放')
  await expect(button(p,'蜜铃兰')).toHaveAttribute('aria-pressed','true')
  await cell(p,2,0)
  await expect(button(p,'蜜铃兰')).toHaveAttribute('aria-pressed','false')
  await run(p,8300)
  await expect(button(p,'收集露滴')).toContainText('150')
  await p.keyboard.press('e')
  await expect(button(p,'收集露滴')).toContainText('175')
  await p.keyboard.press('q')
  await cell(p,2,0)
  await expect(field(p)).toHaveAttribute('data-units','0')
  await expect(button(p,'移除植物')).toHaveAttribute('aria-pressed','false')
  await p.keyboard.press('Space')
  const time=await field(p).getAttribute('data-time')
  await run(p,1500)
  expect(await field(p).getAttribute('data-time')).toBe(time)
  await expect(button(p,'继续守望')).toBeFocused()
  await p.keyboard.press('Space')
  await expect(p.locator('.fight')).toHaveAttribute('data-state','playing')
  await p.keyboard.press('p')
  await button(p,'继续守望').click()
  await button(p,'切换速度').click()
  await run(p,21000)
  await expect(p.getByRole('dialog')).toContainText('温室失守')
  await button(p,'重试').click()
  await expect(field(p)).toHaveAttribute('data-time','0')
  const seed=button(p,'绯羽草')
  await p.keyboard.down('2')
  await p.mouse.move(0,0)
  await p.keyboard.press('Enter')
  await expect(field(p)).toHaveAttribute('data-units','1')
  await expect(seed).toHaveAttribute('aria-pressed','false')
  // Key repeat must not arm the seed again after Enter planted it.
  await p.keyboard.down('2')
  await p.keyboard.up('2')
  await p.keyboard.press('w')
  await p.keyboard.press('f')
  await expect(p.locator('.tip')).toContainText('请先选择种子')
  await seed.click()
  await cell(p,1,1)
  await expect(p.locator('.tip')).toContainText('冷却')
  await expect(seed).toHaveAttribute('aria-pressed','true')
  await run(p,2000)
  await cell(p,2,1)
  await expect(p.locator('.tip')).toContainText('已有植物')
  await expect(seed).toHaveAttribute('aria-pressed','true')
  await cell(p,1,1)
  await expect(seed).toHaveAttribute('aria-pressed','false')
  await run(p,2000)
  // The next tile is valid, affordable and off cooldown. It still needs a new choice.
  const energy=await button(p,'收集露滴').innerText()
  await cell(p,3,1)
  await expect(field(p)).toHaveAttribute('data-units','2')
  await expect(p.locator('.tip')).toContainText('请先选择种子')
  expect(await button(p,'收集露滴').innerText()).toBe(energy)
  await p.screenshot({path:info.outputPath('single-plant.png')})
  await p.keyboard.press('2')
  await p.keyboard.press('f')
  await expect(field(p)).toHaveAttribute('data-units','3')
  await expect(seed).toHaveAttribute('aria-pressed','false')
  await button(p,'蜜铃兰').click()
  await cell(p,3,0)
  await expect(p.locator('.tip')).toContainText('露水不足')
  await expect(button(p,'蜜铃兰')).toHaveAttribute('aria-pressed','true')
  await p.keyboard.press('Escape')
  await expect(button(p,'蜜铃兰')).toHaveAttribute('aria-pressed','false')
  await button(p,'切换速度').click()
  const [victory]=await Promise.all([saved(p),run(p,21000)])
  expect(victory.status()).toBe(200)
  await expect(p.getByRole('dialog')).toContainText('解锁 霜鬓菊')
  await expect(field(p)).toHaveAttribute('data-kills','9')
  await button(p,'下一关').click()
  await expect(button(p,'霜鬓菊')).toBeVisible()
  await p.reload()
  await expect(button(p,'出战准备')).toContainText('1-2')
  await expect(button(p,'升级温室')).toContainText('35')
  await button(p,'退出登录').click()
  await register(p,'另一座花园',newPassword())
  await launch(p)
  await expect(button(p,'出战准备')).toContainText('1-1')
  expect((await p.request.get(api,{headers})).status()).toBe(401)
  await button(p,'退出登录').click()
  await login(p,password,'雨后山林')
  await launch(p)
  await expect(button(p,'出战准备')).toContainText('1-2')
  await button(p,'出战准备').click()
  await expect(button(p,'岩鳞果')).toHaveAttribute('aria-pressed','false')
})

test('露庭 · 首关存档异常 · 已入库但丢失响应，主动核对后只领一次奖励',async ({ garden:p },info)=>{
  test.setTimeout(90000)
  const headers=await register(p,'归来花匠',newPassword())
  await launch(p)
  await button(p,'出战准备').click()
  await button(p,'开始守望').click()
  const calls:string[]=[]
  let committed=0
  await p.route('**'+api,async route=>{
    const method=route.request().method()
    calls.push(method)
    if (method==='PUT') {
      // Forward the original save to the real server, but drop the browser response.
      const response=await route.fetch()
      committed=response.status()
      await route.abort('connectionreset')
    } else await route.continue()
  })
  for (const row of [2,1,3]) {
    await button(p,'绯羽草').click()
    await cell(p,row,1)
    await run(p,2000)
  }
  await button(p,'切换速度').click()
  await run(p,21000)
  const dialog=p.getByRole('dialog')
  const check=button(p,'核对存档')
  await expect(dialog).toContainText('守望成功')
  await expect(dialog).toContainText('未确认保存')
  await expect(check).toBeEnabled()
  expect(committed).toBe(200)
  const read=async ()=>(await p.request.get(api,{ headers })).json()
  const stored=await read()
  expect(stored.revision).toBe(1)
  expect(stored.profile).toMatchObject({amber:35,cleared:1})
  expect(stored.profile.stars[0]).toBe(3)
  await p.keyboard.press('Escape')
  await run(p,6000)
  for (const name of ['下一关','重试','返回花园']) await expect(button(p,name)).toHaveCount(0)
  expect(calls).toEqual(['PUT'])
  await p.screenshot({path:info.outputPath('lost-response.png')})
  await check.click()
  await expect(button(p,'下一关')).toBeEnabled()
  await expect(check).toHaveCount(0)
  await expect(dialog).toContainText('解锁 霜鬓菊')
  await expect(dialog).toContainText('+35')
  await p.screenshot({path:info.outputPath('confirmed.png')})
  await button(p,'下一关').click()
  await expect(button(p,'霜鬓菊')).toBeVisible()
  await p.reload()
  await expect(button(p,'出战准备')).toContainText('1-2')
  await expect(button(p,'升级温室')).toContainText('35')
  expect(calls).toEqual(['PUT','GET','GET'])
  expect(await read()).toEqual(stored)
})

test.describe('露庭 · 触屏',()=>{
  test.use({hasTouch:true,isMobile:true})
  test('全卡组与挑战、横竖屏种植、温室与失焦暂停',async ({ garden:p,baseURL },info)=>{
    test.setTimeout(60000)
    await p.setViewportSize({width:390,height:844})
    const headers=await register(p,'霜林花房',newPassword())
    const seed={ ...fresh(), amber:120, cleared:25, stars:[...Array(25).fill(3),0] }
    const setup=await p.request.put(api,{headers:{...headers, Origin:baseURL!},data:{revision:0,profile:seed}})
    expect(setup.status()).toBe(200)
    await launch(p,true)
    await p.screenshot({path:info.outputPath('portrait.png'),fullPage:true})
    await button(p,'升级温室').tap()
    const [upgrade]=await Promise.all([saved(p),p.locator('.upgrade .primary').tap()])
    expect(upgrade.request().postDataJSON().profile).toMatchObject({rank:1,amber:80})
    await button(p,'关闭').tap()
    await button(p,'图鉴').tap()
    await button(p,'变异兽 15').tap()
    await button(p,'霜棘鹿').tap()
    await expect(p.locator('.entry')).toContainText('寒甲')
    await button(p,'关闭').tap()
    await button(p,'极限挑战').tap()
    await button(p,'出战准备').tap()
    await expect(p.locator('.collection button')).toHaveCount(16)
    await p.screenshot({path:info.outputPath('seeds.png')})
    await button(p,'开始守望').tap()
    await expect(p.locator('.tools .card')).toHaveCount(6)
    for (const [width,height,row] of [[390,844,2],[844,390,1],[360,740,3]]) {
      await p.setViewportSize({width,height})
      await p.getByTestId('dew-seed-1').tap()
      await cell(p,row,1,true)
      await expect(field(p)).toHaveAttribute('data-units','1')
      await expect(p.getByTestId('dew-seed-1')).toHaveAttribute('aria-pressed','false')
      await run(p,2200)
      await cell(p,row,2,true)
      await expect(p.locator('.tip')).toContainText('请先选择种子')
      await expect(field(p)).toHaveAttribute('data-units','1')
      await expect(p.locator('.tools')).toBeInViewport({ratio:1})
      await expect(field(p)).toBeInViewport({ratio:1})
      await p.screenshot({path:info.outputPath('touch-'+width+'.png')})
      await button(p,'移除植物').tap()
      await cell(p,row,1,true)
      await expect(field(p)).toHaveAttribute('data-units','0')
    }
    await p.evaluate(()=>window.dispatchEvent(new Event('blur')))
    await expect(p.getByRole('dialog')).toContainText('守望暂停')
    await button(p,'返回花园').tap()
    await expect(field(p)).toHaveCount(0)
    await p.reload()
    await expect(button(p,'升级温室')).toContainText('80')
  })
})

test('露庭 · 从旧进度进入 5-5、守住多路末波、读回挑战解锁', async ({garden:p,baseURL},info)=>{
  test.setTimeout(120000)
  const headers=await register(p,'晚霜守望',newPassword())
  const profile={ ...fresh(), cleared:24, stars:[...Array(24).fill(3),0,0] }
  const setup=await p.request.put(api,{headers:{...headers,Origin:baseURL!},data:{revision:0,profile}})
  expect(setup.status()).toBe(200)
  await launch(p)
  await expect(button(p,'出战准备')).toContainText('5-5')
  await button(p,'出战准备').click()
  await expect(p.locator('.opponents')).toContainText('末波 25 只')
  await button(p,'开始守望').click()
  await expect(p.locator('.tip')).toContainText('未来 5 秒')
  await button(p,'切换速度').click()
  // Use the real buttons, cooldowns, resources and canvas. No injected world state.
  const order=[
    [0,2,0],[15,2,1],[7,1,2],[7,3,2],[0,1,0],[0,3,0],[15,1,1],[0,0,0],[0,4,0],
    [15,3,1],[15,0,1],[8,2,3],[15,4,1],[8,2,4],[13,2,5],[13,1,5],[13,3,5],[13,0,5],[13,4,5],
  ]
  const result=p.waitForResponse(r=>r.url().endsWith(api) && r.request().method()==='PUT',{timeout:110000})
  let peak=0, final=false
  for (let second=0; second<150 && !(await p.getByRole('dialog').count()); second++) {
    await p.keyboard.press('e')
    if (order.length) {
      const [id,row,col]=order[0]
      const card=p.getByTestId('dew-seed-'+id)
      if (!await card.locator('b').count() && !await card.evaluate(e=>e.classList.contains('dim'))) {
        if (await card.getAttribute('aria-pressed')!=='true') await card.click()
        await cell(p,row,col)
        // A moving enemy can occupy the target for several ticks. Keep the
        // chosen seed in that case and retry the same tile on the next beat.
        if ((await p.locator('.tip').innerText()).includes('变异兽占据了这里')) {
          await expect(card).toHaveAttribute('aria-pressed','true')
        } else {
          await expect(card).toHaveAttribute('aria-pressed','false')
          await expect(card.locator('b')).toBeVisible()
          order.shift()
        }
      }
    }
    await run(p,500)
    const alive=Number(await field(p).getAttribute('data-enemies'))
    peak=Math.max(peak,alive)
    if (!final && await field(p).getAttribute('data-wave')==='6' && alive>=8) {
      await p.screenshot({path:info.outputPath('final-rush.png')})
      final=true
    }
  }
  expect(final).toBe(true)
  await expect(p.getByRole('dialog')).toContainText('守望成功')
  const stored=await result
  expect(stored.status()).toBe(200)
  expect(stored.request().postDataJSON().profile).toMatchObject({cleared:25,amber:60})
  console.log('5-5', {peak,kills:await field(p).getAttribute('data-kills'),seconds:await field(p).getAttribute('data-time')})
  await p.reload()
  await button(p,'极限挑战').click()
  await expect(button(p,'出战准备')).toBeEnabled()
})
