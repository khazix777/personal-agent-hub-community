import { expect, type Page } from '@playwright/test'
import { createTrack } from '../../src/modules/kart/track.ts'
import { createRace, stepRace } from '../../src/modules/kart/race.ts'
import { pilot } from '../../src/modules/kart/ai.ts'

type Capture = (name: string) => Promise<unknown>

function keyboard(page: Page) {
  let held: string[] = []
  return async (keys: string[], ms: number) => {
    for (const key of held) if (!keys.includes(key)) await page.keyboard.up(key)
    for (const key of keys) if (!held.includes(key)) await page.keyboard.down(key)
    held = keys
    // Jump only the display clock. Every fixed tick and input edge still runs.
    while (ms > 0) {
      await page.clock.fastForward(Math.min(ms, 400))
      ms -= 400
    }
  }
}

export async function driveDesktop(page: Page, capture: Capture) {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const hold = keyboard(page)
  await page.getByRole('link', { name: '进入赛场' }).click()
  await expect(button('开始竞速')).toBeEnabled({ timeout: 20000 })
  await page.clock.fastForward(100)
  await capture('menu')
  await button('操作指南').click()
  await expect(page.getByRole('dialog')).toContainText('双喷')
  await page.keyboard.press('Escape')
  await button('漂移训练').click()
  await button('开始训练').click()
  await hold(['ArrowUp'], 3000)
  await hold(['ArrowUp', 'ArrowRight'], 50)
  await hold(['ArrowUp', 'ArrowRight', 'Shift'], 200)
  const status = page.locator('.signal')
  await expect(status).toHaveText('漂移')
  await capture('drift')
  await hold(['ArrowUp', 'ArrowLeft'], 150)
  await expect(status).toContainText('松按')
  for (let n = 0; n < 2; n++) {
    await hold(['ArrowRight', 'Shift'], 117)
    await hold(['ArrowUp', 'ArrowLeft'], 150)
  }
  await hold([], 34)
  await hold(['ArrowUp'], 60)
  await expect(status).toHaveText('3 连喷')
  await capture('combo')
  await hold([], 100)
  await page.keyboard.press('r')
  await page.clock.fastForward(50)
  await expect(page.locator('.speed b')).toHaveText('0')
  await page.keyboard.press('Escape')
  await expect(button('继续驾驶')).toBeVisible()
  await button('继续驾驶').click()
  await page.clock.fastForward(100)
  await button('暂停').click()
  await button('重新开始').click()
  await hold(['ArrowUp'], 5000)
  await hold(['ArrowUp', 'ArrowRight', 'Shift'], 850)
  await expect(page.locator('.nitro .full')).toHaveCount(1)
  await hold(['ArrowUp', 'Control'], 100)
  await expect(status).toHaveText('氮气拖漂')
  await expect(page.locator('.nitro .full')).toHaveCount(0)
  await capture('nitro')
  await hold(['ArrowUp', 'ArrowLeft', 'Shift'], 50)
  await expect(status).toHaveText('断位')
  await hold([], 300)
  expect(Number(await page.locator('.speed b').textContent())).toBeLessThan(100)
  await page.keyboard.press('Escape')
  await button('返回车库').click()
  await page.getByLabel('画质').selectOption('low')
  await button('单人竞速').click()
  await button('开始竞速').click()
  await hold([], 3000)
  await capture('start')

  // Generate the replay outside the page. The browser receives keyboard
  // events only, with no test hook or state injection into the game.
  const reference = createRace(createTrack('race'), 1)
  const [me] = reference.racers
  let last: string[] = []
  let duration = 0
  for (let i = 0; i < 1000 && me.finish === null; i++) {
    const input = pilot(reference.track, me.progress, me.car, 2)
    const keys = [
      input.steer < 0 ? 'ArrowLeft' : input.steer > 0 ? 'ArrowRight' : '',
      input.throttle ? 'ArrowUp' : '', input.brake ? 'ArrowDown' : '',
      input.drift ? 'Shift' : '', input.nitro ? 'Control' : ''
    ].filter(Boolean)
    if (keys.join() !== last.join() || i === 32) {
      if (duration) await hold(last, duration)
      if (i === 32) await capture('race')
      duration = 0
    }
    last = keys
    duration += 100
    for (let j = 0; j < 12; j++) stepRace(reference, input)
  }
  await hold(last, duration)
  await expect(page.locator('.result h2')).toContainText('第 1 名')
  await hold([], 17000)
  const times = await page.locator('.result li b').allTextContents()
  expect(times).toHaveLength(5)
  expect(times.every(t => /^0\d:\d\d\.\d{3}$/.test(t))).toBe(true)
  expect(times).toEqual([...times].sort())
  expect(times).toEqual(['00:57.315', '01:08.373', '01:09.112', '01:11.009', '01:12.528'])
  await expect(page.locator('.result li.mine')).toHaveCount(1)
  await capture('finish')
  await button('返回车库').click()
  await page.getByRole('link', { name: '应用中心', exact: true }).click()
  await expect(page.locator('.kart')).toHaveCount(0)
}

export async function driveMobile(page: Page, capture: Capture) {
  await page.getByRole('link', { name: '进入赛场' }).tap()
  const play = page.getByRole('button', { name: '开始竞速' })
  await expect(play).toBeEnabled({ timeout: 20000 })
  await page.clock.fastForward(100)
  await expect(play).toBeInViewport({ ratio: 1 })
  await capture('phone')
  await page.getByRole('button', { name: '漂移训练' }).tap()
  await page.getByRole('button', { name: '开始训练' }).tap()
  await page.clock.fastForward(100)
  await capture('touch')
  await page.setViewportSize({ width: 844, height: 390 })
  await page.clock.fastForward(100)
  const cdp = await page.context().newCDPSession(page)
  const points = []
  for (const name of ['油门', '→', '漂移']) {
    const key = page.getByRole('button', { name, exact: true })
    await expect(key).toBeInViewport({ ratio: 1 })
    const rect = (await key.boundingBox())!
    points.push({ id: points.length + 1, x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: points })
    if (points.length === 1) {
      for (let i = 0; i < 6; i++) await page.clock.fastForward(300)
      expect(Number(await page.locator('.speed b').textContent())).toBeGreaterThan(90)
    }
  }
  await page.clock.fastForward(200)
  await expect(page.locator('.signal')).toHaveText('漂移')
  await capture('multitouch')
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await page.clock.fastForward(100)
  await expect(page.locator('.touch .held')).toHaveCount(0)
  await page.getByRole('button', { name: '暂停' }).tap()
  await expect(page.getByRole('button', { name: '继续驾驶' })).toBeVisible()
}
