// Optional hardware probe. Run separately from the E2E suite so CPU contention,
// injected clocks and Playwright's test artifacts cannot affect the sample.
import { mkdtemp } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from '@playwright/test'
import { createServer } from 'vite'
import { newPassword, register, root, startServer } from '../e2e/auth.ts'

const output = await mkdtemp(join(root, '.cache/arcade-'))
const fixture = startServer('bridge', join(output, 'probe.sqlite3'), 'fresh')
let browser, vite
try {
  process.env.HUB_API_PORT = '8775'
  const frontend = join(root, 'frontend')
  vite = await createServer({ root: frontend, server: { port: 5183 } })
  await vite.listen()
  browser = await chromium.launch({ executablePath: process.env.HUB_CHROMIUM })
  const page = await browser.newPage({ baseURL: 'http://127.0.0.1:5183', viewport: { width: 1366, height: 820 } })
  await fixture.ready(page.request)
  await page.goto('/')
  await register(page, '帧率测试', newPassword())
  console.log('Chromium', browser.version(), await page.evaluate(() => ({
    width: innerWidth, height: innerHeight, dpr: devicePixelRatio,
  })))
  const games = ['spark', 'aero']
  const selected = games.filter(game => process.argv.includes('--' + game))
  for (const game of selected.length ? selected : games) {
    const spark = game === 'spark'
    await page.getByRole('link', { name: '进入应用中心' }).click()
    await page.getByRole('link', { name: spark ? '进入荒野' : '进入机库' }).click()
    await page.getByRole('button', { name: spark ? '开始探险' : '开始出击' }).click()
    const field = page.getByTestId(game + '-canvas')
    await field.waitFor()
    await page.waitForTimeout(1500)
    console.log(game, 'opening', await field.evaluate(measure, false))
    await page.goto('/')
    // Render a separate throw-away world with the same Canvas code and
    // clock. This fixture cannot change the loaded game or its saved profile.
    const probe = await page.evaluateHandle(() => {
      const canvas = document.createElement('canvas')
      canvas.style.cssText = 'position:fixed;top:0;left:0;max-height:100vh;z-index:99'
      document.body.appendChild(canvas)
      return canvas
    })
    console.log(game, 'stress', await probe.evaluate(measure, game))
    await probe.evaluate(el => el.remove())
    await probe.dispose()
  }
} finally {
  await browser?.close()
  await vite?.close()
  await fixture.stop()
}

// Serialized into the browser. Count real RAF intervals in a ten-second
// window. These are browser render opportunities, not physical display scans.
async function measure(canvas, stress) {
  const { ArcadeClock, STEP } = await import('/src/modules/arcade/clock.ts')
  const clock = new ArcadeClock()
  let tick, draw, world
  let enemies = 0, bullets = 0
  if (stress === 'spark') {
    const { Wilds } = await import('/src/modules/spark/world.ts')
    const { freshProfile, regions } = await import('/src/modules/spark/camp.ts')
    const { arena } = await import('/src/modules/spark/paint.ts')
    const g = world = new Wilds({ ...freshProfile(), mode: 2 }, regions.length - 1, 913)
    const paint = arena(canvas, g.region, 0)
    draw = () => paint(g, true)
    tick = dt => {
      // Keep a weak starter to maintain a crowd through the final boss.
      g.invulnerable = 1
      if (g.cards.length) g.pick(g.cards[0])
      g.ranks.fill(0)
      g.ranks[0] = 1
      g.step(dt, { x: 0, y: 0 }, true)
    }
  } else if (stress === 'aero') {
    const { Flight } = await import('/src/modules/aero/flight.ts')
    const { freshProfile, routes } = await import('/src/modules/aero/hangar.ts')
    const { createRenderer } = await import('/src/modules/aero/renderer.ts')
    const g = world = new Flight({ ...freshProfile(), hard: true }, routes.length - 1, 913)
    draw = createRenderer(canvas, g)
    tick = dt => {
      g.invincible = 1
      g.step(dt, { dx: 0, dy: 0 })
    }
  }
  if (stress) {
    // Match the actual last wave duration even when the campaign is rebalanced.
    const warmup = stress === 'spark' ? world.countdown : world.length + 24
    for (let i = 0; i < warmup * 120; i++) tick(STEP)
    draw()
  }
  const frame = () => new Promise(resolve => requestAnimationFrame(resolve))
  const start = await frame()
  let now = start
  const intervals = []
  const running = () => true
  while (now - start < 10000) {
    const previous = now
    now = await frame()
    intervals.push(now - previous)
    if (stress) {
      clock.advance(now, tick, running)
      draw()
      enemies = Math.max(enemies, world.enemies.length)
      bullets = Math.max(bullets, world.shots.length + (world.barrage?.length ?? 0))
    } else {
      document.querySelector('[data-testid=spark-pick]')?.click()
    }
  }
  intervals.sort((a, b) => a - b)
  if (!canvas.isConnected || (!stress && !Number(canvas.dataset.kills))) throw new Error('No combat')
  if (stress && !world.boss) throw new Error('Did not reach the final boss')
  return {
    frames: intervals.length, fps: +(intervals.length * 1000 / (now - start)).toFixed(2),
    p95ms: +intervals[Math.floor(intervals.length * .95)].toFixed(2),
    ...(stress ? { enemies, bullets } : { kills: +canvas.dataset.kills })
  }
}
