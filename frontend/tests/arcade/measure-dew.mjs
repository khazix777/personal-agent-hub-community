// Run separately from E2E. No game hooks, throttling, virtual clock or saved
// campaign are needed to measure browser RAF on the actual game renderer.
import { mkdir, mkdtemp } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from '@playwright/test'
import { createServer } from 'vite'
import { newPassword, register, root, startServer } from '../e2e/auth.ts'

await mkdir(join(root, '.cache'), { recursive: true })
const output = await mkdtemp(join(root, '.cache/dew-probe-'))
const fixture = startServer('bridge', join(output, 'probe.sqlite3'), 'fresh')
let browser, vite
try {
  process.env.HUB_API_PORT = '8775'
  vite = await createServer({ root: join(root, 'frontend'), server: { port: 5183, strictPort: true } })
  await vite.listen()
  browser = await chromium.launch({ executablePath: process.env.HUB_CHROMIUM })
  const page = await browser.newPage({ baseURL: 'http://127.0.0.1:5183', viewport: { width: 1366, height: 820 } })
  await fixture.ready(page.request)
  await page.goto('/')
  await register(page, '露庭帧率测试', newPassword())
  console.log('Chromium', browser.version(), await page.evaluate(() => ({
    width: innerWidth, height: innerHeight, dpr: devicePixelRatio,
  })))
  await page.getByRole('link', { name: '进入应用中心' }).click()
  await page.getByRole('link', { name: '进入露庭' }).click()
  await page.getByRole('button', { name: '出战准备', exact: true }).click()
  await page.getByRole('button', { name: '开始守望', exact: true }).click()
  await page.getByTestId('dew-seed-1').click()
  const field = page.getByTestId('dew-canvas')
  const position = await field.evaluate(el => ({ x: el.clientWidth * .248, y: el.clientHeight * .5 }))
  await field.click({ position })
  await page.waitForTimeout(1500)
  console.log('dew opening', await field.evaluate(measure, 0))

  // The UI battle is unmounted. The detached simulation has no profile or API.
  await page.goto('/')
  for (const density of [1, 6]) {
    const probe = await page.evaluateHandle(() => {
      const canvas = document.createElement('canvas')
      canvas.style.cssText = 'position:fixed;top:0;left:0;width:1000px;z-index:99'
      document.body.appendChild(canvas)
      return canvas
    })
    console.log('dew challenge', await probe.evaluate(measure, density))
    await probe.evaluate(el => el.remove())
    await probe.dispose()
  }
} finally {
  await browser?.close()
  await vite?.close()
  await fixture.stop()
}

async function measure(canvas, density) {
  const { ArcadeClock, STEP } = await import('/src/modules/arcade/clock.ts')
  const clock = new ArcadeClock()
  let world, tick, draw
  if (density) {
    const { createBattle, plant, step } = await import('/src/modules/dew/battle.ts')
    const { levels, beasts } = await import('/src/modules/dew/catalog.ts')
    const { renderer } = await import('/src/modules/dew/render.ts')
    const deck = [15, 5, 1, 7, 2]
    const stage = levels[25]
    world = createBattle(25, deck, 0, 913)
    // Preplant 25 units without waiting for income or cooldowns. From tick
    // one, all HP, targeting, movement and damage use the real simulation.
    world.energy = 10000
    for (const row of stage.rows) {
      for (const [col, id] of deck.entries()) {
        world.cd[id] = 0
        if (!plant(world, id, row, col)) throw new Error('Could not set up probe formation')
      }
    }
    // Test both the regular spawn schedule and a synthetic crowd. Only repeat
    // ordinary creatures in the final two waves, never the bosses.
    if (density > 1) {
      world.schedule = world.schedule.flatMap(s => {
        if (s.wave < stage.waves.length - 1 || beasts[s.id].boss) return [s]
        return Array.from({ length: density }, (_, i) => ({ ...s, at: s.at + i * .33 }))
      }).sort((a, b) => a.at - b.at)
    }
    tick = dt => step(world, dt)
    for (let i = 0; i < stage.waves.at(-1).at / STEP; i++) tick(STEP)
    if (world.wave !== stage.waves.length || !world.enemies.some(e => beasts[e.id].boss)) {
      throw new Error('Probe failed to reach the final boss')
    }
    draw = renderer(canvas, world)
    draw(-1)
  }
  const frame = () => new Promise(resolve => requestAnimationFrame(resolve))
  const running = () => world.status === 'playing'
  const intervals = []
  const start = await frame()
  let now = start, enemies = 0, shots = 0, units = 0
  if (density) clock.advance(now, tick, running)
  while (now - start < 10000) {
    const previous = now
    now = await frame()
    intervals.push(now - previous)
    if (density) {
      clock.advance(now, tick, running)
      if (!running()) throw new Error('Probe ended during the measurement')
      draw(-1)
      enemies = Math.max(enemies, world.enemies.length)
      shots = Math.max(shots, world.shots.length)
      units = Math.max(units, world.units.length)
    }
  }
  intervals.sort((a, b) => a - b)
  if (!canvas.isConnected || (!density && !Number(canvas.dataset.kills))) throw new Error('No combat')
  return {
    frames: intervals.length, fps: +(1000 * intervals.length / (now - start)).toFixed(2),
    p50ms: +intervals[Math.floor(intervals.length * .5)].toFixed(2),
    p95ms: +intervals[Math.floor(intervals.length * .95)].toFixed(2),
    ...(density ? { density, enemies, shots, units, wave: world.wave } : { kills: +canvas.dataset.kills })
  }
}
