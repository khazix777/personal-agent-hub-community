import { login, newPassword, register, startServer } from './auth'
import { mkdir } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'

const bridgeAPI = '/api/bridge/state'

async function ai(page: Page, rev: number) {
  const seen = page.waitForResponse(r => r.url().endsWith('/api/bridge/ai'), { timeout: 5000 })
  await page.clock.fastForward(2200)
  expect((await seen).status()).toBe(200)
  await expect(page.locator('.bridge')).toHaveAttribute('data-rev',String(rev+1))
}

for (const role of ['管理员', '普通用户']) test(role + '从应用中心打完一副、刷新续局、复盘并发下一副', async ({ page, context, request }, info) => {
  test.setTimeout(90_000)
  await mkdir(info.outputDir, { recursive: true })
  const database = info.outputPath('hub.sqlite3')
  let server = startServer('bridge', database, 'fresh')
  const external: string[] = []
  try {
    await server.ready(request)
    await page.clock.install({time:new Date('2026-06-01T10:00:00Z')})
    await page.clock.pauseAt(new Date('2026-06-01T10:00:01Z'))
    await context.routeWebSocket(/.*/, socket => {
      if (new URL(socket.url()).origin === 'ws://127.0.0.1:5183') socket.connectToServer()
      else { external.push(socket.url()); socket.close() }
    })
    await context.route('**/*', route => {
      const url = route.request().url()
      if (new URL(url).origin === 'http://127.0.0.1:5183') return route.continue()
      external.push(url)
      return route.abort()
    })
    await page.goto('/')
    const username = role === '管理员' ? 'khazix777' : '桥牌新手'
    const password = role === '管理员' ? server.password : newPassword()
    let headers = role === '管理员' ? await login(page, password) : await register(page, username, password)
    await expect(page.locator('.overview')).toContainText('合约桥牌')
    const data = async () => {
      const response = await page.request.get(bridgeAPI, { headers })
      expect(response.status()).toBe(200)
      return response.json()
    }
    await page.getByRole('link', { name:'进入应用中心' }).click()
    await expect(page.getByRole('article').filter({hasText:'合约桥牌'}).getByRole('link')).toHaveCount(1)
    await page.getByRole('article').filter({hasText:'合约桥牌'}).getByRole('link').click()
    await expect(page).toHaveURL('/apps/bridge')
    await expect(page.getByRole('heading',{name:/合约桥牌/})).toBeVisible()
    await expect(page.getByRole('radio',{name:'南家 S'})).toBeChecked()
    await expect(page.locator('.bridge-hand')).toHaveCount(0)
    await page.clock.fastForward(5000)
    expect(await data()).toEqual({phase:'ready',seat:2,level:'club',rev:0})
    await page.screenshot({path:info.outputPath('bridge-seat.png'), fullPage:true})
    await page.getByRole('button',{name:'发第一副'}).click()
    await expect(page.getByRole('radio')).toHaveCount(0)
    await expect(page.locator('.bridge-hand button')).toHaveCount(13)
    await page.clock.fastForward(700)
    await page.getByRole('button', {name:'新手玩法'}).click()
    await expect(page.locator('#bridge-rules')).toContainText('四张牌算一墩')
    await expect(page.locator('.bridge-status')).toContainText('已暂停')
    await expect(page.locator('.bridge-status')).not.toContainText(/行动|正在叫牌/)
    await page.clock.fastForward(5000)
    expect((await data()).rev).toBe(1)
    await page.getByRole('button', {name:'收起并继续'}).click()
    await page.clock.fastForward(1499)
    expect((await data()).rev).toBe(1)
    await ai(page,1); await ai(page,2)
    await page.screenshot({path:info.outputPath('bridge-desktop.png'), fullPage:true})
    await page.getByRole('button',{name:'1无将',exact:true}).click()
    await expect(page.locator('.bridge-side-note')).toContainText('南北需赢 7 墩')
    await page.getByRole('button',{name:/确认叫牌/}).click()
    await expect(page.locator('.bridge')).toHaveAttribute('data-rev','4')
    for (const rev of [4,5,6]) await ai(page,rev)
    expect((await data()).dummy).toBeNull()
    await ai(page,7)
    const opening = await data()
    expect(opening.current).toEqual([[3, '5D']])
    expect(opening.dummy).toBe(0)
    expect(opening.human).toBe(true)
    expect(opening.legal_cards).toEqual(['AD','7D','4D'])
    const lead = page.locator('.bridge-played.west')
    await expect(lead).toHaveAttribute('aria-label','西家方块5')
    await expect(page.locator('.bridge-meta')).toContainText('打牌中')
    await expect(page.locator('.bridge-meta')).not.toContainText('已完成')
    await expect(page.locator('.bridge-hint')).toContainText('有方块就必须跟')
    await expect(page.locator('.bridge-hand button:enabled')).toHaveCount(3)
    expect((await page.request.get('/api/bridge/history/1', { headers })).status()).toBe(404)
    await page.reload()
    await expect(lead).toHaveAttribute('aria-label','西家方块5')
    expect(await data()).toEqual(opening)
    await server.stop()
    server = startServer('bridge', database, 'restart')
    await server.ready(request)
    await page.reload()
    await expect(lead).toHaveAttribute('aria-label','西家方块5')
    expect(await data()).toEqual(opening)
    await page.getByRole('button', {name:'退出登录'}).click()
    await expect(page.locator('.bridge')).toHaveCount(0)
    headers = await login(page, password, username)
    await page.getByRole('link', {name:'进入应用中心'}).click()
    await page.getByRole('link', {name:'进入桥牌'}).click()
    await expect(lead).toHaveAttribute('aria-label','西家方块5')
    await expect(page.locator('.bridge-hand')).toHaveCount(2)
    expect(await data()).toEqual(opening)
    await page.setViewportSize({width:320,height:740})
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.setViewportSize({width:375,height:812})
    await expect(page.locator('.bridge-review')).toHaveCount(0)
    await expect(page.locator('.bridge-contract')).toContainText('南庄 · 北明手')
    await page.locator('.bridge-played').first().evaluate(card => Promise.all(card.getAnimations().map(a => a.finished)).then(() => true))
    await page.screenshot({path:info.outputPath('bridge-mobile.png'),fullPage:true})
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    for (let i=0;i<55;i++) {
      const g = await data()
      if (g.phase === 'done') break
      if (g.human) {
        await page.clock.fastForward(700)
        await page.locator('.bridge-hands button:enabled').first().click()
        await expect(page.locator('.bridge')).toHaveAttribute('data-rev',String(g.rev+1))
      } else {
        // Tick the trick pause separately; the AI timer starts only after it ends.
        await page.clock.fastForward(700)
        await ai(page,g.rev)
      }
    }
    const finished = await data()
    expect(finished.tricks).toHaveLength(13)
    expect(finished.tricks[0].cards[0]).toEqual([3, '5D'])
    expect(new Set(finished.review.flat()).size).toBe(52)
    expect(finished.score_ns).toBe(finished.won[0] >= 7 ? 90 + 30*(finished.won[0]-7) : -50*(7-finished.won[0]))
    await expect(page.getByText('南北方牌分',{exact:true})).toBeVisible()
    await page.getByRole('button',{name:/第 1 副/}).click()
    await expect(page.getByText('查看本副原始手牌')).toBeVisible()
    async function checkStep(step: number) {
      const ns = finished.tricks.slice(0,step).filter((t: {winner:number}) => t.winner%2===0).length
      await expect(page.locator('.bridge-team b')).toHaveText([String(ns),String(step-ns)])
      await expect(page.locator('.bridge-score strong')).toContainText(String(finished.score_ns))
      await expect(page.locator('.bridge-review .bridge-card')).toHaveCount(52-step*4)
      await expect(page.locator('.bridge-played')).toHaveCount(step ? 4 : 0)
      if (step) {
        const seat = ['north','east','south','west'][finished.tricks[step-1].winner]
        await expect(page.locator('.bridge-played.winner.'+seat)).toHaveCount(1)
      }
    }
    await checkStep(0)
    await expect(page.getByRole('button',{name:'上一墩'})).toBeDisabled()
    await page.getByRole('button',{name:'下一墩'}).click()
    await checkStep(1)
    await page.getByRole('button',{name:/第 8 墩，/}).click()
    await checkStep(8)
    await page.getByRole('button',{name:'上一墩'}).click()
    await checkStep(7)
    const cardsClearOfSeats = () => page.locator('.bridge-played').evaluateAll(cards => {
      const seats = Array.from(document.querySelectorAll('.bridge-seat'), seat => seat.getBoundingClientRect())
      return cards.every(card => {
        const r = card.getBoundingClientRect()
        return seats.every(s => s.right <= r.left || s.left >= r.right || s.bottom <= r.top || s.top >= r.bottom)
      })
    })
    expect(await cardsClearOfSeats()).toBe(true)
    await page.screenshot({path:info.outputPath('bridge-replay-mobile.png'),fullPage:true})
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.setViewportSize({width:1280,height:900})
    expect(await cardsClearOfSeats()).toBe(true)
    await page.screenshot({path:info.outputPath('bridge-replay.png'),fullPage:true})
    await page.getByRole('button',{name:/第 13 墩，/}).click()
    await checkStep(13)
    await expect(page.getByRole('button',{name:'下一墩'})).toBeDisabled()
    await page.getByRole('button',{name:'起点'}).click()
    await checkStep(0)
    await page.getByRole('button',{name:'返回牌桌'}).click()
    await page.getByLabel('下副难度').selectOption('casual')
    await expect(page.getByRole('radio',{name:'南家 S'})).toBeChecked()
    await page.getByRole('radio',{name:'西家 W'}).check()
    expect(await data()).toEqual(finished)
    await page.getByRole('button',{name:'发下一副'}).click()
    await expect(page.locator('.bridge')).toHaveAttribute('data-rev',String(finished.rev+1))
    expect((await data()).number).toBe(2)
    expect((await data()).level).toBe('casual')
    const live = await data()
    expect(live.seat).toBe(3)
    expect(live.history).toEqual(finished.history)
    await expect(page.locator('.bridge-seat.mine.west')).toHaveCount(1)
    await expect(page.locator('.bridge-seat.partner.east')).toHaveCount(1)
    expect(live.review).toBeUndefined()
    expect((await page.request.get('/api/bridge/history/2', { headers })).status()).toBe(404)
    await page.getByRole('button',{name:/第 1 副/}).click()
    await expect(page.locator('.bridge-seat.mine.south')).toHaveCount(1)
    await checkStep(0)
    await page.clock.fastForward(5000)
    expect((await data()).rev).toBe(live.rev)
    await page.getByRole('button',{name:'返回牌桌'}).click()
    await expect(page.locator('.bridge-review')).toHaveCount(0)
    await expect(page.locator('.bridge-seat.mine.west')).toHaveCount(1)
    await ai(page,live.rev)
    await page.getByRole('link',{name:'‹ 应用中心'}).click()
    await expect(page).toHaveURL('/apps')
    const rev = (await data()).rev
    await page.clock.fastForward(10000)
    expect((await data()).rev).toBe(rev)
    await page.getByRole('link', {name:'进入桥牌'}).click()
    await page.getByRole('button',{name:/第 1 副/}).click()
    await checkStep(0)
    const other = await context.newPage()
    await other.goto('/')
    await other.getByRole('button',{name:'退出登录'}).click()
    await expect(page.getByRole('button',{name:'登录',exact:true})).toBeVisible()
    await expect(page.locator('.bridge')).toHaveCount(0)
    expect((await page.request.get('/api/bridge/history/1', {headers})).status()).toBe(401)
    expect(external).toEqual([])
  } finally {
    await server.stop()
  }
})

test('窄屏换座，东家坐庄、西家当明手、北家防守，复盘保留各副视角', async ({ page, request }, info) => {
  test.setTimeout(90_000)
  await mkdir(info.outputDir, { recursive: true })
  const server = startServer('bridge', info.outputPath('hub.sqlite3'), 'fresh')
  try {
    await server.ready(request)
    await page.clock.install({time:new Date('2026-06-01T10:00:00Z')})
    await page.clock.pauseAt(new Date('2026-06-01T10:00:01Z'))
    await page.setViewportSize({width:320,height:740})
    await page.goto('/')
    const headers = await register(page, '四方牌友', newPassword())
    await page.getByRole('link',{name:'进入应用中心'}).click()
    await page.getByRole('link',{name:'进入桥牌'}).click()
    const state = async () => (await page.request.get(bridgeAPI,{headers})).json()
    const seats = ['北家 N','东家 E','南家 S','西家 W']
    const radio = (i:number) => page.getByRole('radio',{name:seats[i]})
    const noOverflow = async () => {
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    }
    await expect(radio(2)).toBeChecked()
    await noOverflow()
    for (const [number, seat, declarer, manualCards] of [[1,1,1,26],[2,3,1,0],[3,0,3,13]]) {
      await radio(seat).check()
      if (number === 1) {
        await expect(page.getByRole('button',{name:'发第一副'})).toBeInViewport({ratio:1})
        await page.screenshot({path:info.outputPath('bridge-seat-mobile.png'),fullPage:true})
      }
      await page.getByRole('button',{name:number===1?'发第一副':'发下一副'}).click()
      await expect(page.locator('.bridge-seat.mine')).toHaveAttribute('data-seat',String(seat))
      await expect(page.locator('.bridge-seat.partner')).toHaveAttribute('data-seat',String((seat+2)%4))
      await expect(page.getByRole('radio')).toHaveCount(0)
      await expect(page.locator('.bridge-hand button')).toHaveCount(13)
      await expect(page.locator('.bridge-hand')).toHaveAttribute('data-seat',String(seat))
      await expect(page.locator('.bridge-order span')).toHaveText(
        [0,1,2,3].map(offset => {
          const i = (number-1+offset)%4
          return seats[i][0]+(seat===i?'（你）':'')
        })
      )
      await noOverflow()
      let moves = 0
      let g = await state()
      expect(g.number).toBe(number)
      for (let i=0; i<70 && g.phase!=='done'; i++) {
        // Finish the dealing or trick animation before advancing the AI timer.
        await page.clock.fastForward(700)
        const played = 4*g.tricks.length + g.current.length
        if (played===1) {
          expect(g.contract.declarer).toBe(declarer)
          expect(g.dummy).toBe((declarer+2)%4)
          await expect(page.locator('.bridge-hand')).toHaveCount(g.dummy===seat?1:2)
          await expect(page.locator('.bridge-side-note')).toContainText(
            seat===declarer?'你是庄家':seat===g.dummy?'你是明手':'防守')
          await expect(page.locator('.bridge-seat.active')).toHaveAttribute('data-seat',String(g.turn))
          await page.locator('.bridge-played').evaluate(card => Promise.all(card.getAnimations().map(a => a.finished)).then(() => true))
          await noOverflow()
          await page.screenshot({path:info.outputPath('bridge-turn-'+seat+'.png'),fullPage:true})
          await page.reload()
          await expect(page.locator('.bridge-seat.mine')).toHaveAttribute('data-seat',String(seat))
          expect(await state()).toEqual(g)
        }
        if (!g.human) {
          await expect(page.locator('.bridge-hands button:enabled')).toHaveCount(0)
          await ai(page,g.rev)
        } else {
          if (g.phase==='auction') {
            await page.getByRole('button',{name:number===1?'1无将':'不叫',exact:true}).click()
            if (number===1) await expect(page.locator('.bridge-side-note')).toContainText('东西需赢 7 墩')
            await page.getByRole('button',{name:/确认叫牌/}).click()
          } else {
            const options = page.locator(`.bridge-hand[data-seat="${g.turn}"] button:enabled`)
            await expect(options).toHaveCount(g.legal_cards.length)
            expect(g.turn===seat || (seat===declarer && g.turn===g.dummy)).toBe(true)
            await options.first().click({timeout:5000})
            moves++
          }
          await expect(page.locator('.bridge')).toHaveAttribute('data-rev',String(g.rev+1))
        }
        g = await state()
      }
      expect(g.tricks).toHaveLength(13)
      expect(moves).toBe(manualCards)
      expect(g.history).toHaveLength(number)
      expect(g.history[0].seat).toBe(seat)
      await expect(radio(seat)).toBeChecked()
      await expect(page.locator('.bridge-score strong')).toContainText(String(g.score_ns))
      const score = seat%2 ? -g.score_ns : g.score_ns
      const signed = (score>0?'+':'') + score
      await expect(page.locator('.bridge-result b')).toHaveText(signed+' 分')
      await expect(page.locator('.bridge-history').first()).toContainText('我方 '+signed)
      await expect(page.locator('.bridge-history').first()).toContainText(seat%2?'东西方':'南北方')
      await page.locator('.bridge-played').evaluateAll(cards =>
        Promise.all(cards.flatMap(c => c.getAnimations().map(a => a.finished))).then(() => true)
      )
      expect(await page.locator('.bridge-setup').evaluate(panel =>
        panel.getBoundingClientRect().bottom <= document.querySelector('.bridge-review')!.getBoundingClientRect().top
      )).toBe(true)
      await noOverflow()
      await page.screenshot({path:info.outputPath('bridge-score-'+seat+'.png'),fullPage:true})
    }
    await page.getByRole('button',{name:/第 1 副/}).click()
    await expect(page.locator('.bridge-seat.mine.east')).toHaveCount(1)
    await expect(page.locator('.bridge-review .bridge-card')).toHaveCount(52)
    await page.getByRole('button',{name:'返回牌桌'}).click()
    await expect(page.locator('.bridge-seat.mine.north')).toHaveCount(1)
    await expect(radio(0)).toBeChecked()
  } finally {
    await server.stop()
  }
})
