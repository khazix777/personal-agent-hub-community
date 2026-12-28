// After npm --prefix frontend run build, run this independently of Playwright
// tests (ports 5183 / 8775). Pass 1 or 4 to fly just one route.
import { mkdir, mkdtemp } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { newPassword, register, root, startServer } from '../e2e/auth.ts'

const baseURL = 'http://127.0.0.1:5183'
const url = '/api/arcade/aero'
const legacy = {
  credits: 80, best: [12000, 32800, 49200], frame: 0, cannon: 0,
  hull: 3, gun: 3, wing: 3, rocket: 3, hard: false, sound: true, high: true,
}
const routes = process.argv[2] ? [Number(process.argv[2])] : [1, 4]
await mkdir(join(root, '.cache'), { recursive: true })
const output = await mkdtemp(join(root, '.cache/aero-'))
const fixture = startServer('bridge', join(output, 'flight.sqlite3'), 'fresh')
let browser, server
try {
  process.env.HUB_API_PORT = '8775'
  server = await preview({ root: join(root, 'frontend'), preview: { port: 5183, strictPort: true } })
  browser = await chromium.launch({ executablePath: process.env.HUB_CHROMIUM })
  console.log('Chromium', browser.version(), output)
  for (const route of routes) {
    expect([1, 4]).toContain(route)
    const page = await browser.newPage({ baseURL, viewport: { width: 1366, height: 820 }, serviceWorkers: 'block' })
    await fixture.ready(page.request)
    await fly(page, route)
    await page.close()
  }
} finally {
  await browser?.close()
  await server?.close()
  await fixture.stop()
}

async function fly(page, route) {
  const errors = []
  const button = name => page.getByRole('button', { name, exact: true })
  const capture = name => page.screenshot({ path: join(output, route + '-' + name + '.png') })
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/*', intercepted => {
    const { origin } = new URL(intercepted.request().url())
    if (origin === baseURL) return intercepted.continue()
    errors.push(origin)
    return intercepted.abort()
  })
  await page.goto('/')
  const headers = await register(page, '实飞员' + route, newPassword())
  const read = async () => (await page.request.get(url, { headers })).json()
  if (route === 4) {
    const setup = await page.request.put(url, {
      headers: { ...headers, Origin: baseURL }, data: { revision: 0, profile: legacy },
    })
    expect(setup.status()).toBe(200)
  }
  await page.getByRole('link', { name: '进入应用中心' }).click()
  await page.getByRole('link', { name: '进入机库' }).click()
  await expect(button('休闲')).toHaveAttribute('aria-pressed', 'true')
  await expect(button(route === 4 ? '翡翠裂谷' : '朝汐云海')).toHaveAttribute('aria-pressed', 'true')
  if (route === 4) expect(await read()).toEqual({ revision: 1, profile: legacy })
  await capture('hangar')
  await button('开始出击').click()
  const field = page.getByTestId('aero-canvas')
  await expect(field).toHaveAttribute('data-status', 'playing')
  const sample = await field.evaluateHandle(recordFrames)
  const box = await field.boundingBox()
  const move = x => page.mouse.move(box.x + x * box.width / 480, box.y + box.height / 2)
  await move(240)
  await page.mouse.down()
  let pulses = 0, checkpoint = 0, moved = false, data
  const phases = new Set(), waves = new Set()
  const deadline = Date.now() + 8 * 60_000
  while (Date.now() < deadline) {
    data = await field.evaluate(el => ({ ...el.dataset }))
    if (data.status !== 'playing') break
    const t = Number(data.elapsed)
    if (Math.abs(Number(data.x) - 240) > 100) moved = true
    const target = data.bossX ? Number(data.bossX) + 34 * Math.sin(t * 3) : 240 + 155 * Math.sin(t * 1.4)
    await move(target)
    if (t >= 4 && await button('脉冲').and(page.locator(':enabled')).count()) {
      await page.keyboard.press('Space')
      pulses++
    }
    if (t >= checkpoint) {
      console.log({ route, t, kills: data.kills, hp: data.hp, shield: data.shield, pulses })
      checkpoint += 30
    }
    if (data.phase === '2' && !phases.has('2')) await capture('boss')
    if (data.wave === '2' && !waves.has('2')) await capture('wave')
    phases.add(data.phase)
    waves.add(data.wave)
    await page.waitForTimeout(170)
  }
  await page.mouse.up()
  const timing = await sample.evaluate(report => report())
  await capture('result')
  console.log({ route, ...timing, ...data, waves: [...waves], phases: [...phases], pulses })
  expect(errors).toEqual([])
  expect(['victory', 'lost']).toContain(data.status)
  expect(Number(data.kills)).toBeGreaterThan(0)
  expect(moved).toBe(true)
  expect(pulses).toBeGreaterThan(0)
  await expect.poll(async () => (await read()).revision).toBe(route === 4 ? 2 : 1)
  const { profile } = await read()
  expect(profile.best).toHaveLength(7)
  expect(profile.best[route - 1] > 0).toBe(data.status === 'victory')
  if (route === 4) {
    expect(profile.best.slice(0, 3)).toEqual(legacy.best)
    expect(profile).toEqual({ ...legacy, best: profile.best, credits: profile.credits })
  }
  console.log('Saved', profile.best)
}

// One independent native RAF observer. Never replace the application clock
// or advance game state. Include frame stalls, even on screenshot frames.
function recordFrames(field) {
  const intervals = []
  let start, previous
  function frame(now) {
    if (field.dataset.status !== 'playing') return
    if (previous !== undefined) intervals.push(now - previous)
    start ??= now
    previous = now
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
  return () => {
    intervals.sort((a, b) => a - b)
    const seconds = (previous - start) / 1000
    return {
      wallSeconds: +seconds.toFixed(2), frames: intervals.length, dpr: devicePixelRatio,
      fps: +(intervals.length / seconds).toFixed(2),
      p95ms: +intervals[Math.floor(intervals.length * .95)].toFixed(2),
    }
  }
}
