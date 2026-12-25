import { login, startServer } from './auth'
import { mkdir, truncate, writeFile } from 'node:fs/promises'
import { test, expect } from '@playwright/test'

test('应用中心进入牌室、买入退座、离席结账、再次买入和原桌复盘', async ({ page, request }, info) => {
  test.setTimeout(90000)
  await mkdir(info.outputDir, { recursive:true })
  const clock = info.outputPath('clock')
  await writeFile(clock, '')
  const server = startServer('room', info.outputDir)
  try {
    await server.ready(request)
    await page.setViewportSize({width:390,height:844})
    await page.goto('/')
    const headers = await login(page, server.password)
    await expect(page.locator('a[href^="/apps/poker"]')).toHaveCount(0)
    await page.getByRole('link',{name:'进入应用中心'}).click()
    await page.getByRole('link',{name:'进入牌桌'}).click()
    const wallet = page.getByRole('definition') // Wallet values are shown in the same order on both pages.
    await expect(wallet).toHaveText(['5000','0','0','5000'])
    const lake = page.getByRole('article').filter({hasText:'听潮'})
    await expect(page.locator('.room-list article')).toHaveCount(3)
    await lake.getByRole('link',{name:'旁观'}).click()
    await expect(page.getByText('旁观席')).toBeVisible()
    await expect(page.locator('.seat')).toHaveCount(8)
    await expect(page.locator('.pocket[role=group]')).toHaveCount(0)
    await page.getByRole('link',{name:'返回牌室'}).click()
    await lake.getByRole('link',{name:'前往入座'}).click()
    await expect(wallet).toHaveText(['5000','0','0','5000'])
    await page.getByRole('button',{name:'买入 500 并入座'}).click()
    await expect(wallet).toHaveText(['4500','500','0','5000'])
    await page.getByRole('button',{name:'取消候座'}).click()
    await expect(wallet).toHaveText(['5000','0','0','5000'])
    await page.getByRole('button',{name:'买入 500 并入座'}).click()
    await expect(page.getByText('等待中 · 下一手入座',{exact:true})).toBeVisible()
    const read = async () => (await page.request.get('/api/poker/rooms/lake', { headers })).json()
    let table = await read()
    let time = 0
    async function step() {
      const prior = table.version
      time += 1500
      await truncate(clock,time)
      await expect.poll(async () => (await read()).version, {intervals:[25,50]}).toBeGreaterThan(prior)
      table = await read()
    }
    for(let i=0;i<100 && table.room.member==='waiting';i++) await step()
    expect(table.room.member).toBe('active')
    while(table.hand.actor!==0) await step()
    await expect(page.getByRole('group',{name:'你的底牌'})).toBeVisible()
    await expect(page.getByRole('button',{name:/弃牌/})).toBeEnabled()
    const beforeRefresh = (await read()).hand
    await page.reload()
    await expect(page.getByRole('button',{name:/弃牌/})).toBeEnabled()
    expect((await read()).hand).toEqual(beforeRefresh)
    const posts: string[] = []
    page.on('request', r => { if (r.method() === 'POST') posts.push(r.url()) })
    for(const width of [390,1100]) {
      await page.setViewportSize({width,height:844})
      await expect(page.locator('.action-dock fieldset')).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      const rects = await page.locator('.seat,.center-board,.croupier').evaluateAll(ns=>ns.map(n=>n.getBoundingClientRect().toJSON()))
      for(const [i,a] of rects.entries()) {
        expect(a.left).toBeGreaterThanOrEqual(0)
        expect(a.right).toBeLessThanOrEqual(width)
        for(const b of rects.slice(i+1)) {
          expect(a.right<=b.left || b.right<=a.left || a.bottom<=b.top || b.bottom<=a.top,JSON.stringify({width,i,a,b})).toBe(true)
        }
      }
    }
    expect(posts).toEqual([])
    await page.getByRole('button',{name:'本手后离席'}).click()
    await expect(page.getByText('已预约离席，请打完本手')).toBeVisible()
    await page.getByRole('button',{name:/弃牌/}).click()
    await expect(page.locator('fieldset')).toHaveCount(0)
    table = await read()
    for(let i=0;i<100 && !table.hand.done;i++) await step()
    expect(table.room.member).toBe('away')
    const cashed = 4500 + table.hand.seats[0].stack
    await expect(wallet).toHaveText([String(cashed),'0','0',String(cashed)])
    await page.getByRole('button',{name:'买入 500 并入座'}).click()
    await expect(wallet).toHaveText([String(cashed-500),'500','0',String(cashed)])
    table = await read()
    await step()
    expect(table.room.member).toBe('active')
    expect(table.hand.seats[0].stack + table.hand.seats[0].paid).toBe(500)
    await expect(wallet).toHaveText([String(cashed-500),'0',String(table.hand.seats[0].stack),String(cashed-500+table.hand.seats[0].stack)])
    await page.getByRole('link',{name:'返回牌室'}).click()
    await page.getByRole('link',{name:/原五人桌/}).click()
    await expect(page.getByText(/练习亮牌（非摊牌）/)).toBeVisible()
    const gift = page.getByRole('region',{name:'2–7 杂色礼金'})
    await expect(gift).toContainText('松跟 独赢主池，获得 352 枚礼金筹码')
    await expect(gift.getByRole('listitem')).toHaveCount(4)
    await expect(gift.getByRole('listitem').first()).toContainText('你 支付 88 枚')
    const board = page.getByRole('group',{name:'公共牌'})
    await expect(board.getByRole('img')).toHaveCount(3)
    await expect(page.locator('.review .card-face')).toHaveCount(0)
    const before = await page.locator('.poker details').textContent()
    await page.getByRole('button',{name:'看看后续牌'}).click()
    await expect(page.locator('.review .card-face')).toHaveCount(2)
    await expect(page.locator('.review')).toContainText('未发出的牌 · 仅供复盘，不计入结果')
    await expect(board.getByRole('img')).toHaveCount(3)
    expect(await page.locator('.poker details').textContent()).toBe(before)
    await page.getByRole('link',{name:/离席 · 保留五人桌进度/}).click()
    await expect(page.locator('.room-list article')).toHaveCount(3)
  } finally {await server.stop()}
})
