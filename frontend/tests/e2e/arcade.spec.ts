import { mkdir } from 'node:fs/promises'
import { test as base, expect, type Page } from '@playwright/test'
import { newPassword, register, startServer } from './auth'

const games = {
  spark: {
    title: '霆芽荒野', launch: '进入荒野', play: '开始探险', resume: '继续探险', retry: '重试',
    back: '返回营地', next: '夜光菌林', workshop: '装备工坊', upgrade: '强化电矢', equip: '装备霜矛',
    win: '关卡胜利', loss: '探险失败'
  },
  aero: {
    title: '星隼航线', launch: '进入机库', play: '开始出击', resume: '继续飞行', retry: '重新出击',
    back: '返回基地', next: '赤砂风眼', workshop: '机库整备', upgrade: '升级主炮', equip: '聚束激光',
    win: '航线打通', loss: '战机坠落'
  }
}
type Game = keyof typeof games
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const canvas = (page: Page, game: Game) => page.getByTestId(game + '-canvas')

const test = base.extend<{ player: Page }>({
  player: async ({ page, request, baseURL }, use, info) => {
    await mkdir(info.outputDir, { recursive: true })
    const server = startServer('bridge', info.outputPath('arcade.sqlite3'), 'fresh')
    const issues: string[] = []
    page.on('pageerror', error => issues.push(error.message))
    page.on('request', request => {
      const url = new URL(request.url())
      if (url.origin !== baseURL || (url.pathname.startsWith('/api/') && !/^\/api\/(health$|(auth|arcade)\/)/.test(url.pathname))) {
        issues.push(url.pathname)
      }
    })
    try {
      await server.ready(request)
      const now = Date.now()
      await page.clock.install({ time: now })
      await page.clock.pauseAt(new Date(now + 600_000))
      await use(page)
      expect(issues).toEqual([])
    } finally { await server.stop() }
  }
})
test.use({ actionTimeout: 10000 })

async function launch(page: Page, game: Game, touch = false) {
  await page.getByRole('link', { name: '进入应用中心' }).click()
  const link = page.getByRole('link', { name: games[game].launch })
  if (touch) await link.tap()
  else await link.click()
  await expect(page).toHaveURL('/apps/' + game)
  await expect(button(page, games[game].play)).toBeEnabled()
  await expect(button(page, games[game].next)).toBeDisabled()
}

async function leave(page: Page, game: Game, touch = false) {
  const nav = game === 'spark' ? page.locator('main') : page.getByRole('navigation', { name: '主导航' })
  const exit = nav.getByRole('link', { name: '应用中心', exact: true })
  if (touch) await exit.tap()
  else await exit.click()
  await expect(page).toHaveURL('/apps')
  await expect(canvas(page, game)).toHaveCount(0)
}

// Advance just the display clock. The running game still processes its own fixed
// ticks, collisions, rewards and saves. These replays are not FPS measurements.
async function advance(page: Page, ms: number) {
  for (; ms > 0; ms -= 100) await page.clock.fastForward(Math.min(ms, 100))
}

async function start(page: Page, game: Game) {
  await button(page, '休闲').click()
  await page.evaluate(() => {
    let seed = 913
    Math.random = () => (seed = seed * 16807 % 2147483647) / 2147483647
  })
  await button(page, games[game].play).click()
  await advance(page, 200)
  await expect(canvas(page, game)).toBeVisible()
}

async function move(page: Page, game: Game, touch: boolean, pickWhileMoving = false) {
  const field = canvas(page, game)
  const readX = async () => Number(await field.getAttribute('data-x'))
  const initial = await readX()
  const rect = (await field.boundingBox())!
  const from = { x: rect.x + rect.width * .55, y: rect.y + rect.height * .56 }
  // When a card arrives the roaming hero may already be against the left edge.
  const dragRight = game === 'spark' && touch && initial < 400
  const to = { x: from.x + (dragRight ? .28 : -.28) * rect.width, y: from.y }
  if (touch) {
    const cdp = await page.context().newCDPSession(page)
    // CDP timestamps use wall-clock seconds. Include the hold after dragging so
    // Chromium does not classify a fast synthetic swipe as a fling and eat the next tap.
    const end = Date.now() / 1000
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', timestamp: end - .45, touchPoints: [from] })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', timestamp: end - .3, touchPoints: [to] })
    if (pickWhileMoving) {
      await advance(page, 100)
      const first = await page.getByTestId('spark-pick').first().boundingBox()
      const finger = { x: first!.x + first!.width / 2, y: first!.y + first!.height / 2, id: 1 }
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart', timestamp: end - .2, touchPoints: [{ ...to, id: 0 }, finger]
      })
      await expect(page.getByTestId('spark-pick')).toHaveCount(0)
      const selected = await readX()
      await advance(page, 200)
      expect((await readX() - selected) * (dragRight ? 1 : -1)).toBeGreaterThan(15)
    } else await advance(page, 300)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', timestamp: end, touchPoints: [] })
    await cdp.detach()
    if (dragRight) expect(await readX()).toBeGreaterThan(initial)
    else expect(await readX()).toBeLessThan(initial)
  } else {
    await page.keyboard.down('ArrowRight')
    await advance(page, 300)
    await page.keyboard.up('ArrowRight')
    const right = await readX()
    expect(right).toBeGreaterThan(initial)
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(to.x, to.y)
    await advance(page, 300)
    await page.mouse.up()
    expect(await readX()).toBeLessThan(right)
  }
}

async function completeStage(page: Page, game: Game, finale = false) {
  const g = games[game]
  const field = canvas(page, game)
  const pick = page.getByTestId('spark-pick')
  const pulse = button(page, '脉冲')
  const outcome = page.getByText(g.win, { exact: true }).or(page.getByText(g.loss, { exact: true }))
  const waves = new Set<string>()
  let elapsed = 0
  let highestPower = 0
  const phases = new Set<string>()
  const bossMoves = new Set<string>()
  const bossAt = finale ? 258 : 168
  const halfSeconds = game === 'spark' ? (bossAt + 72) * 2 : 400
  const box = (await field.boundingBox())!
  const steer = (x: number) => page.mouse.move(box.x + x * box.width / 480, box.y + box.height * .5)
  if (game === 'aero') {
    await steer(240)
    await page.mouse.down()
  }
  for (let half = 0; half < halfSeconds; half++) {
    await advance(page, 500)
    if (await outcome.isVisible()) break
    const data = await field.evaluate(el => ({ ...el.dataset }))
    waves.add(data.wave!)
    if (game === 'spark') {
      // A complete run with no input after retry. Even a pending choice
      // that accidentally stops the clock must fail the replay immediately.
      expect(await pick.count()).toBe(0)
      expect(Number(data.elapsed)).toBeGreaterThan(elapsed)
      elapsed = Number(data.elapsed)
      phases.add(data.phase!)
      if (data.wave === '4') {
        expect(elapsed).toBeGreaterThanOrEqual(bossAt)
        const cue = page.locator('.spark .boss-move strong')
        await expect(cue).toBeInViewport()
        await expect(page.locator('.spark .clock')).toContainText('阶段 ' + data.phase + ' / 3')
        const move = await cue.innerText()
        if (move !== '蓄势') bossMoves.add(move)
      }
    } else {
      expect(Number(data.elapsed)).toBeGreaterThan(elapsed)
      elapsed = Number(data.elapsed)
      const x = data.bossX ? Number(data.bossX) : 240 + 162 * Math.sin(elapsed * 1.5)
      await steer(x)
      phases.add(data.phase!)
      highestPower = Math.max(highestPower, Number(data.power))
      if (elapsed >= 4 && await pulse.isEnabled()) {
        await page.keyboard.press('Space')
        await advance(page, 100)
        await expect(pulse).toBeDisabled()
      }
    }
  }
  if (game === 'aero') await page.mouse.up()
  await expect(page.getByText(g.loss, { exact: true })).toHaveCount(0)
  await expect(page.getByText(g.win, { exact: true })).toBeVisible()
  expect([...waves]).toEqual(game === 'spark' ? ['1', '2', '3', '4'] : ['1', '2', '3', '4', '5'])
  if (game === 'spark') {
    const result = await field.evaluate(el => ({ ...el.dataset }))
    expect(Number(result.elapsed)).toBeGreaterThan(bossAt)
    expect([...phases]).toEqual(['0', '1', '2', '3'])
    expect([...bossMoves]).toEqual(finale ? ['裂隙凝视', '吞星旋涡', '天穹终焉'] : ['锈甲冲锋', '钉锤裂地', '红线暴走'])
    expect(Number(result.kills)).toBeGreaterThan(900)
    expect(Number(result.level)).toBeGreaterThanOrEqual(14)
    expect(Number(result.bestCombo)).toBeGreaterThanOrEqual(60)
    expect(Number(result.bursts)).toBeGreaterThanOrEqual(1)
    await expect(page.locator('.spark .results')).toContainText('击破 ' + result.kills)
    await expect(page.locator('.spark .results')).toContainText(/吸血回复 [1-9]\d* 生命 · 掉落 [1-9]\d* 个血包/)
  } else {
    expect([...phases]).toEqual(['0', '1', '2'])
    expect(highestPower).toBe(5)
    expect(elapsed).toBeGreaterThan(128)
    expect(Number(await field.getAttribute('data-kills'))).toBeGreaterThan(300)
  }
}

async function saveClick(page: Page, game: Game, name: string) {
  const [response] = await Promise.all([
    page.waitForResponse(r => r.url().endsWith('/api/arcade/' + game) && r.request().method() === 'PUT'),
    button(page, name).click()
  ])
  expect(response.status()).toBe(200)
}

async function waitForCards(page: Page) {
  const cards = page.getByTestId('spark-pick')
  for (let i = 0; i < 60 && !await cards.first().isVisible(); i++) await advance(page, 500)
  await expect(cards).toHaveCount(3)
  await expect(page.locator('.spark')).toHaveAttribute('data-state', 'playing')
  await expect(cards.locator('kbd')).toHaveText(['J', 'K', 'L'])
  const field = (await canvas(page, 'spark').boundingBox())!
  for (const card of await cards.all()) {
    await expect(card).toBeInViewport({ ratio: .99 })
    const box = (await card.boundingBox())!
    expect(box.y + box.height).toBeLessThanOrEqual(field.y)
  }
  return cards
}

test('霆芽荒野 · 手动三选一不中断战斗，暂停切换成长策略，保存策略与难度', async ({ player: page }, info) => {
  test.setTimeout(90000)
  await page.goto('/')
  await register(page, '探险者丁', newPassword())
  await launch(page, 'spark')
  await expect(page.locator('.spark .supplies')).toContainText(/吸血初阶 5%.*血包 0\.8%/)
  await saveClick(page, 'spark', '标准')
  await expect(page.locator('.spark .supplies')).toContainText('血包 0.4%')
  await saveClick(page, 'spark', '手动选择')
  await start(page, 'spark')
  const field = canvas(page, 'spark')
  const bounds = await field.boundingBox()
  const cards = await waitForCards(page)
  expect(await field.boundingBox()).toEqual(bounds)
  await page.screenshot({ path: info.outputPath('manual.png') })
  const before = await field.evaluate(el => ({ ...el.dataset }))
  const direction = Number(before.x) < 400 ? 'ArrowRight' : 'ArrowLeft'
  await page.keyboard.down(direction)
  await advance(page, 500)
  await page.keyboard.up(direction)
  expect(Math.abs(Number(await field.getAttribute('data-x')) - Number(before.x))).toBeGreaterThan(20)
  await page.keyboard.press('Space')
  await advance(page, 1500)
  await expect(button(page, '雷暴')).toBeDisabled()
  expect(Number(await field.getAttribute('data-elapsed'))).toBeGreaterThan(Number(before.elapsed) + 1.8)
  expect(Number(await field.getAttribute('data-kills'))).toBeGreaterThan(Number(before.kills))
  await expect(cards).toHaveCount(3)

  // Each hotkey commits only its column, while both movement keys remain held.
  await page.keyboard.press('Control+j')
  await expect(cards).toHaveCount(3)
  for (const key of ['j', 'k', 'l', '2', '1', '3']) {
    const index = 'jkl'.includes(key) ? 'jkl'.indexOf(key) : Number(key) - 1
    const title = (await cards.nth(index).locator('strong').innerText()).slice(1).trim()
    const choice = title.startsWith('吸血') ? await cards.nth(index).locator('small').innerText() : title
    const x = Number(await field.getAttribute('data-x'))
    const y = Number(await field.getAttribute('data-y'))
    const horiz = x < 400 ? 'd' : 'a'
    const vert = y < 350 ? 's' : 'w'
    await page.keyboard.down(horiz)
    await page.keyboard.down(vert)
    await page.keyboard.down(key)
    await expect(cards).toHaveCount(0)
    await expect(page.locator('.spark .history span').first()).toHaveText('升级 · ' + choice)
    expect(await field.boundingBox()).toEqual(bounds)
    await advance(page, 300)
    await page.keyboard.up(horiz)
    await page.keyboard.up(vert)
    expect((Number(await field.getAttribute('data-x')) - x) * (horiz === 'd' ? 1 : -1)).toBeGreaterThan(20)
    expect((Number(await field.getAttribute('data-y')) - y) * (vert === 's' ? 1 : -1)).toBeGreaterThan(20)
    await waitForCards(page)
    // Repeated keydown with no intervening keyup must not spend the next choice.
    await page.keyboard.down(key)
    await expect(cards).toHaveCount(3)
    await page.keyboard.up(key)
  }
  await cards.last().click()
  await expect(cards).toHaveCount(0)
  await waitForCards(page)
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await expect(button(page, games.spark.resume)).toBeVisible()
  const frozen = await field.getAttribute('data-elapsed')
  await expect(page.locator('.spark .choices button')).toHaveCount(3)
  await page.keyboard.press('k')
  await advance(page, 500)
  await expect(page.locator('.spark .choices button')).toHaveCount(0)
  await expect(field).toHaveAttribute('data-elapsed', frozen!)
  await button(page, games.spark.resume).click()
  await waitForCards(page)
  await page.keyboard.press('Escape')
  await expect(button(page, '手动选择')).toHaveAttribute('aria-pressed', 'true')
  const paused = await field.getAttribute('data-elapsed')
  await saveClick(page, 'spark', '范围清场')
  await saveClick(page, 'spark', '音效')
  await advance(page, 500)
  await expect(field).toHaveAttribute('data-elapsed', paused!)
  await button(page, games.spark.resume).click()
  await advance(page, 2000)
  await expect(cards).toHaveCount(0)
  expect(Number(await field.getAttribute('data-elapsed'))).toBeGreaterThan(Number(paused) + 1.7)
  await button(page, '暂停').click()
  await expect(button(page, '范围清场')).toHaveAttribute('aria-pressed', 'true')
  await saveClick(page, 'spark', '首领猎手')
  await button(page, games.spark.back).click()
  await saveClick(page, 'spark', '风暴')
  await expect(page.locator('.spark .supplies')).toContainText('血包 0.15%')
  await page.reload()
  for (const name of ['首领猎手', '风暴']) {
    await expect(button(page, name)).toHaveAttribute('aria-pressed', 'true')
  }
  await expect(button(page, '音效')).toHaveAttribute('aria-pressed', 'false')
  await button(page, games.spark.play).click()
  await advance(page, 1000)
  await expect(page.locator('.spark .panel')).toContainText('风暴')
  await expect(cards).toHaveCount(0)
})

for (const game of ['spark', 'aero'] as const) {
  const g = games[game]
  test(g.title + ' · 应用中心、键鼠、完整首关、重试、强化、刷新存档和账户隔离', async ({ player: page }, info) => {
    test.setTimeout(game === 'spark' ? 180000 : 120000)
    await page.goto('/apps/' + game)
    await expect(button(page, '注册账号')).toBeVisible()
    await expect(canvas(page, game)).toHaveCount(0)
    await page.goto('/')
    await register(page, '探险者甲', newPassword())
    await launch(page, game)
    if (game === 'spark') await expect(button(page, '均衡成长')).toHaveAttribute('aria-pressed', 'true')
    await start(page, game)
    await move(page, game, false)
    await page.keyboard.press('Escape')
    await expect(button(page, g.resume)).toBeVisible()
    const before = await canvas(page, game).getAttribute('data-x')
    await advance(page, 1000)
    await expect(canvas(page, game)).toHaveAttribute('data-x', before!)
    await button(page, g.resume).click()
    await page.evaluate(() => window.dispatchEvent(new Event('blur')))
    await expect(button(page, g.resume)).toBeVisible()
    await button(page, g.retry).click()
    await advance(page, 200)
    await expect(canvas(page, game)).toHaveAttribute('data-wave', '1')
    await completeStage(page, game)
    await page.screenshot({ path: info.outputPath('victory.png') })
    await button(page, g.retry).click()
    await advance(page, 200)
    await expect(canvas(page, game)).toHaveAttribute('data-kills', '0')
    if (game === 'spark') {
      await expect(canvas(page, game)).toHaveAttribute('data-level', '1')
      await expect(canvas(page, game)).toHaveAttribute('data-bursts', '0')
    }
    await button(page, '暂停').click()
    await button(page, g.back).click()
    await expect(button(page, g.next)).toBeEnabled()
    for (const name of ['音效', '高清画质']) {
      await expect(button(page, name)).toHaveAttribute('aria-pressed', 'true')
      await saveClick(page, game, name)
    }
    await button(page, g.workshop).click()
    await saveClick(page, game, g.upgrade)
    await saveClick(page, game, g.equip)
    await saveClick(page, game, game === 'spark' ? '换装绯焰' : '苍刃')
    await page.reload()
    await expect(button(page, g.next)).toBeEnabled()
    for (const name of ['音效', '高清画质']) {
      await expect(button(page, name)).toHaveAttribute('aria-pressed', 'false')
    }
    await button(page, g.workshop).click()
    await expect(button(page, g.equip)).toHaveAttribute('aria-pressed', 'true')
    if (game === 'spark') {
      await expect(page.getByText('电矢 +1', { exact: true })).toBeVisible()
      await expect(button(page, '换装绯焰')).toHaveAttribute('aria-pressed', 'true')
      await button(page, '关闭工坊').click()
    } else {
      await expect(button(page, g.upgrade)).toContainText('Lv.2')
      await expect(button(page, '苍刃')).toHaveAttribute('aria-pressed', 'true')
      await button(page, g.back).click()
    }
    await leave(page, game)
    await button(page, '退出登录').click()
    await register(page, '探险者乙', newPassword())
    await launch(page, game)
    await button(page, g.workshop).click()
    await expect(button(page, g.equip)).toHaveAttribute('aria-pressed', 'false')
  })

  test.describe(g.title + ' · 移动端', () => {
    test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } })
    test('竖屏触摸移动、横屏暂停和退出', async ({ player: page }, info) => {
      await page.goto('/')
      await register(page, '探险者丙', newPassword())
      // Count executed animation callbacks without changing their timestamps or handles.
      const resources = await page.evaluateHandle(() => {
        const request = window.requestAnimationFrame.bind(window)
        let frames = 0
        window.requestAnimationFrame = fn => request(time => { frames++; fn(time) })
        const audio: AudioContext[] = []
        window.AudioContext = class extends AudioContext {
          constructor(options?: AudioContextOptions) { super(options); audio.push(this) }
        }
        return () => ({ frames, open: audio.filter(context => context.state !== 'closed').length })
      })
      await launch(page, game, true)
      if (game === 'spark') {
        const chapters = page.getByRole('group', { name: '章节' }).getByRole('button')
        await expect(chapters).toHaveCount(8)
        await expect(chapters.last()).toBeInViewport({ ratio: 1 })
        await expect(chapters.last()).toBeDisabled()
        await page.screenshot({ path: info.outputPath('camp.png') })
        await button(page, '手动选择').tap()
        await page.evaluate(() => { Math.random = () => 913 / 2 ** 32 })
      }
      await button(page, g.play).tap()
      await advance(page, 200)
      const field = canvas(page, game)
      const screens = [[390, 844], [844, 390]]
      if (game === 'spark') screens.push([320, 568], [568, 320])
      for (const [width, height] of screens) {
        await page.setViewportSize({ width, height })
        await advance(page, 200)
        await expect(field).toBeInViewport({ ratio: .99 })
        await expect(button(page, '暂停')).toBeInViewport({ ratio: 1 })
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
        if (game === 'spark') {
          const cards = await waitForCards(page)
          const bounds = await field.boundingBox()
          await expect(button(page, '雷暴')).toBeInViewport({ ratio: .99 })
          await page.screenshot({ path: info.outputPath('cards-' + width + '.png') })
          const multi = width === 390 || width === 568
          await move(page, game, true, multi)
          if (!multi) await cards.first().tap()
          await expect(cards).toHaveCount(0)
          expect(await field.boundingBox()).toEqual(bounds)
        }
        await page.screenshot({ path: info.outputPath('touch-' + width + '.png') })
        if (game === 'aero') {
          const priority = button(page, '优先导弹')
          await expect(priority).toBeInViewport({ ratio: .99 })
          await priority.tap()
          await expect(priority).toHaveAttribute('aria-pressed', String(width === 390))
          if (width === 390) await move(page, game, true)
        }
      }
      const active = await resources.evaluate(read => read())
      expect(active.open).toBe(1)
      await advance(page, 300)
      expect(await resources.evaluate(read => read().frames)).toBeGreaterThan(active.frames)
      await button(page, '暂停').tap()
      await expect(button(page, g.resume)).toBeVisible()
      await button(page, g.back).tap()
      await leave(page, game, true)
      await advance(page, 300)
      const exited = await resources.evaluate(read => read())
      expect(exited.open).toBe(0)
      await advance(page, 500)
      expect(await resources.evaluate(read => read())).toEqual(exited)
    })
  })
}

for (const game of ['spark', 'aero'] as const) {
  const g = games[game]
  const conflict = game === 'aero'
  test(g.title + ' · 首关存档异常 · ' + (conflict ? '旧标签页冲突' : '写入前断网'), async ({ player: page, context }, info) => {
    test.setTimeout(180000)
    await page.goto('/')
    const headers = await register(page, '归途旅人', newPassword())
    await launch(page, game)
    const url = '/api/arcade/' + game
    const read = async () => (await page.request.get(url, { headers })).json()
    if (conflict) {
      // Keep this tab at revision zero. A second tab commits an actual settings change.
      const peer = await context.newPage()
      await peer.goto('/apps/' + game)
      await saveClick(peer, game, '音效')
      await peer.close()
    }
    const baseline = await read()
    if (conflict) expect(baseline).toMatchObject({ revision: 1, profile: { sound: false, credits: 25 } })
    else expect(baseline).toEqual({ revision: 0, profile: null })
    const requests: string[] = []
    const statuses: number[] = []
    page.on('response', r => {
      if (r.url().endsWith(url) && r.request().method() === 'PUT') statuses.push(r.status())
    })
    await page.route('**' + url, route => {
      const method = route.request().method()
      requests.push(method)
      if (!conflict && method === 'PUT') return route.abort('connectionreset')
      return route.continue()
    })
    await start(page, game)
    await completeStage(page, game)
    const verify = button(page, '核对存档')
    const frozen = async () => {
      await expect(verify).toBeEnabled()
      await expect(button(page, g.retry)).toHaveCount(0)
      await expect(button(page, conflict ? '下一航线' : '下一关')).toHaveCount(0)
      await expect(button(page, g.back)).toHaveCount(0)
    }
    await frozen()
    await expect(page.getByText(conflict ? /另一页面已更新存档/ : /未确认保存/)).toBeVisible()
    await page.keyboard.press('Escape')
    await advance(page, 6000)
    await frozen()
    expect(requests).toEqual(['PUT'])
    expect(statuses).toEqual(conflict ? [409] : [])
    await page.screenshot({ path: info.outputPath('unconfirmed.png'), animations: 'disabled' })
    const [check] = await Promise.all([
      page.waitForResponse(r => r.url().endsWith(url) && r.request().method() === 'GET'),
      verify.click()
    ])
    expect(await check.json()).toEqual(baseline)
    await frozen()
    expect(requests).toEqual(['PUT', 'GET'])
    await page.reload()
    await expect(button(page, g.play)).toBeEnabled()
    await expect(button(page, g.next)).toBeDisabled()
    await expect(button(page, '音效')).toHaveAttribute('aria-pressed', String(!conflict))
    expect(await read()).toEqual(baseline)
    expect(requests).toEqual(['PUT', 'GET', 'GET'])
  })
}

test('另一标签页先更换主炮，旧页面强化被拒绝，刷新读回新存档', async ({ player: page, context }) => {
  const g = games.aero
  await page.goto('/')
  await register(page, '试飞员', newPassword())
  await launch(page, 'aero')
  await button(page, g.workshop).click()
  const peer = await context.newPage()
  await peer.goto('/apps/aero')
  await button(peer, g.workshop).click()
  await saveClick(peer, 'aero', g.equip)
  await peer.close()
  const [conflict] = await Promise.all([
    page.waitForResponse(r => r.url().endsWith('/api/arcade/aero') && r.request().method() === 'PUT'),
    button(page, g.upgrade).click()
  ])
  expect(conflict.status()).toBe(409)
  await expect(page.getByText(/另一页面已更新存档/)).toBeVisible()
  await page.reload()
  await button(page, g.workshop).click()
  await expect(button(page, g.equip)).toHaveAttribute('aria-pressed', 'true')
  await expect(button(page, g.upgrade)).toContainText('Lv.1')
})

test('霆芽荒野 · 旧存档默认连续成长，失败后重试保留装备和偏好', async ({ player: page, baseURL }) => {
  test.setTimeout(90000)
  await page.goto('/')
  const session = await register(page, '旧营地', newPassword())
  const url = '/api/arcade/spark'
  const old = {
    coins: 96, cleared: 4, skin: 2, starter: 0, forge: [0, 0, 0, 1, 0], best: [354, 410, 502, 619],
    sound: false, high: false, mode: 2, auto: false,
  }
  const setup = await page.request.put(url, {
    headers: { ...session, Origin: baseURL! }, data: { revision: 0, profile: old }
  })
  expect(setup.status()).toBe(200)
  await page.getByRole('link', { name: '进入应用中心' }).click()
  await page.getByRole('link', { name: '进入荒野' }).click()
  await expect(button(page, '均衡成长')).toHaveAttribute('aria-pressed', 'true')
  await expect(button(page, games.spark.next)).toBeEnabled()
  await expect(button(page, '齿轮船坞')).toBeEnabled()
  await expect(button(page, '极昼冰海')).toBeDisabled()
  await expect(page.getByText('最高击破 354')).toBeVisible()
  const read = async () => (await page.request.get(url, { headers: session })).json()
  expect(await read()).toEqual({ revision: 1, profile: old })
  await saveClick(page, 'spark', '手动选择')
  expect(await read()).toEqual({ revision: 2, profile: { ...old, strategy: 3, best: [...old.best, 0, 0, 0, 0] } })
  // No movement, no cards and no active ability. Let enemies defeat the player normally.
  await page.evaluate(() => { Math.random = () => 913 / 2 ** 32 })
  await button(page, games.spark.play).click()
  const lost = page.getByText(games.spark.loss, { exact: true })
  for (let i = 0; i < 90 && !await lost.isVisible(); i++) await advance(page, 1000)
  await expect(lost).toBeVisible()
  await button(page, games.spark.retry).click()
  await advance(page, 300)
  const field = canvas(page, 'spark')
  await expect(field).toHaveAttribute('data-level', '1')
  await expect(field).toHaveAttribute('data-kills', '0')
  await expect(button(page, '自动走位')).toHaveAttribute('aria-pressed', 'false')
  await button(page, '暂停').click()
  await expect(button(page, '手动选择')).toHaveAttribute('aria-pressed', 'true')
  await button(page, games.spark.back).click()
  await page.reload()
  await button(page, '齿轮船坞').click()
  await expect(page.locator('.spark .mission')).toContainText('双钳督造者')
  await expect(button(page, '极昼冰海')).toBeDisabled()
  await button(page, games.spark.workshop).click()
  await expect(button(page, '换装星河')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText('震环 +1', { exact: true })).toBeVisible()
})

test('星隼航线 · 三关旧存档解锁第四关，键鼠指定升级不中断，失败保留进度', async ({ player: page, baseURL }) => {
  test.setTimeout(90000)
  await page.goto('/')
  const headers = await register(page, '老飞行员', newPassword())
  const url = '/api/arcade/aero'
  const original = {
    credits: 123, best: [200, 123, 456], frame: 1, cannon: 1,
    hull: 2, gun: 1, wing: 1, rocket: 1, hard: true, sound: false, high: false,
  }
  const setup = await page.request.put(url, {
    headers: { ...headers, Origin: baseURL! }, data: { revision: 0, profile: original },
  })
  expect(setup.status()).toBe(200)
  await page.getByRole('link', { name: '进入应用中心' }).click()
  await page.getByRole('link', { name: games.aero.launch }).click()
  await expect(button(page, '翡翠裂谷')).toHaveAttribute('aria-pressed', 'true')
  await expect(button(page, '极光冰港')).toBeDisabled()
  const read = async () => (await page.request.get(url, { headers })).json()
  expect(await read()).toEqual({ revision: 1, profile: original })
  await page.evaluate(() => { Math.random = () => 913 / 2 ** 32 })
  await button(page, games.aero.play).click()
  const field = canvas(page, 'aero')
  await page.keyboard.down('KeyD')
  for (const [key, name] of [['j', '主炮'], ['k', '僚机'], ['l', '导弹']]) {
    await page.keyboard.press(key)
    await advance(page, 200)
    await expect(button(page, '优先' + name)).toHaveAttribute('aria-pressed', 'true')
  }
  await page.keyboard.up('KeyD')
  expect(Number(await field.getAttribute('data-x'))).toBeGreaterThan(340)
  await button(page, '优先主炮').click()
  await page.keyboard.press('Space')
  await advance(page, 500)
  await expect(button(page, '脉冲')).toBeDisabled()
  expect(Number(await field.getAttribute('data-elapsed'))).toBeGreaterThan(.9)
  const lost = page.getByText(games.aero.loss, { exact: true })
  for (let i = 0; i < 120 && !await lost.isVisible(); i++) await advance(page, 1000)
  await expect(lost).toBeVisible()
  await expect.poll(async () => (await read()).revision).toBe(2)
  const { profile } = await read()
  expect(profile.credits).toBeGreaterThan(original.credits)
  expect(profile).toEqual({ ...original, best: [...original.best, 0, 0, 0, 0], credits: profile.credits })
  await button(page, games.aero.retry).click()
  await advance(page, 200)
  await expect(field).toHaveAttribute('data-power', '1')
  await expect(button(page, '优先主炮')).toHaveAttribute('aria-pressed', 'false')
})

test('霆芽荒野 · 八章营地、终章首领三阶段、结局和刷新记录', async ({ player: page, baseURL }, info) => {
  test.setTimeout(240000)
  await page.goto('/')
  const session = await register(page, '灯塔守望者', newPassword())
  // A returning player on a disposable database. Play the entire finale through the UI.
  const profile = {
    coins: 70, cleared: 7, skin: 3, starter: 3, forge: [2, 2, 2, 2, 2],
    best: [1200, 1800, 2100, 2330, 3000, 3500, 4200, 0],
    sound: false, high: false, mode: 0, auto: true, strategy: 0,
  }
  const url = '/api/arcade/spark'
  const setup = await page.request.put(url, {
    headers: { ...session, Origin: baseURL! }, data: { revision: 0, profile }
  })
  expect(setup.status()).toBe(200)
  await page.getByRole('link', { name: '进入应用中心' }).click()
  await page.getByRole('link', { name: '进入荒野' }).click()
  const map = page.getByRole('group', { name: '章节' })
  await expect(map.getByRole('button')).toHaveCount(8)
  for (const place of ['齿轮船坞', '极昼冰海', '星砂钟塔', '裂隙天穹']) {
    await button(page, place).click()
    await expect(button(page, place)).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('.spark .chapter-title')).toContainText(place)
  }
  await expect(page.locator('.spark .mission')).toContainText('噬星之眼')
  await page.screenshot({ path: info.outputPath('final-camp.png') })
  await page.evaluate(() => { Math.random = () => 913 / 2 ** 32 })
  await button(page, games.spark.play).click()
  await completeStage(page, 'spark', true)
  await expect(page.locator('.spark .results')).toContainText('灯塔亮了')
  await expect(button(page, '下一关')).toHaveCount(0)
  await page.screenshot({ path: info.outputPath('ending.png'), animations: 'disabled' })
  const kills = Number(await canvas(page, 'spark').getAttribute('data-kills'))
  const saved = await (await page.request.get(url, { headers: session })).json()
  expect(saved.profile.cleared).toBe(8)
  expect(saved.profile.best).toEqual([...profile.best.slice(0, 7), kills])
  await page.reload()
  await button(page, '裂隙天穹').click()
  await expect(button(page, '裂隙天穹')).toContainText('✓')
  await expect(page.locator('.spark .chapter-title')).toContainText('最高击破 ' + kills)
})
