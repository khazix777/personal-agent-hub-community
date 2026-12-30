// Browser part of the local, loopback-only guest verification.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'

const require = createRequire(resolve('frontend/package.json'))
const { chromium, expect } = require('@playwright/test')
const origin = process.argv[2]
const games = {
  spark: ['开始探险', '返回营地'],
  aero: ['开始出击', '返回基地'],
  dew: ['出战准备', '返回花园'],
}
import { campaigns } from '../frontend/tests/arcade/campaigns.mjs'
import { images } from '../frontend/arcadeFiles.mjs'
const entry = ['/', '/assets/games.js', '/assets/games.css', '/assets/engine.js', '/assets/athlete.js']
const assets = [...entry, '/assets/Crosswind.js', ...images.map(i => '/assets/' + i)]
const button = (page, name) => page.getByRole('button', { name, exact: true })
const faults = []
let stage = 'launch'

async function shot({ page, device }, name) {
  if (process.env.GUEST_SHOTS) {
    await page.screenshot({
      path: join(process.env.GUEST_SHOTS, device + '-' + name + '.png'),
      fullPage: true, animations: 'disabled',
    })
  }
}

async function home(page) {
  const cards = page.locator('[data-app]')
  await expect(cards).toHaveCount(7)
  assert.deepEqual(await cards.evaluateAll(els => els.map(el => el.dataset.app).sort()), ['aero', 'dew', 'ebbwatch', 'frostline', 'prism', 'spark', 'tidebound'])
  await expect(page.locator('input, form, iframe, a[href*="/api/"]')).toHaveCount(0)
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
}

async function player(browser, mobile) {
  const device = mobile ? 'phone' : 'desktop'
  stage = device + ' homepage'
  const context = await browser.newContext({
    serviceWorkers: 'block', isMobile: mobile, hasTouch: mobile,
    viewport: mobile ? { width: 390, height: 844 } : { width: 1366, height: 820 },
  })
  context.setDefaultTimeout(10000)
  context.on('page', tab => {
    tab.on('pageerror', () => faults.push('page error'))
    tab.on('console', message => {
      if (message.type() === 'error' || /Content Security Policy/i.test(message.text())) faults.push('console error')
    })
  })
  await context.routeWebSocket('**/*', socket => {
    faults.push('socket')
    return socket.close()
  })
  const seen = new Set()
  await context.route('**/*', async route => {
    const request = route.request()
    const headers = await request.allHeaders()
    const url = new URL(request.url())
    if (request.method() !== 'GET' || url.origin !== origin || url.search || !assets.includes(url.pathname)
      || !(url.pathname.endsWith('.webp') ? ['image'] : ['document', 'stylesheet', 'script']).includes(request.resourceType())
      || headers.authorization || headers.cookie) {
      faults.push('unexpected request')
      return route.abort()
    }
    seen.add(url.pathname)
    return route.continue()
  })
  context.on('response', res => {
    if (res.status() !== 200 || res.headers()['set-cookie']) faults.push('unexpected response')
  })
  const page = await context.newPage()
  const response = await page.goto(origin)
  assert.equal(response.status(), 200)
  assert.match(response.headers()['content-security-policy'] || '', /connect-src 'none'/)
  await home(page)
  for (const path of entry) assert(seen.has(path), path)
  assert(!seen.has('/assets/Crosswind.js'))
  assert(![...seen].some(s => /\/assets\/(?:[pf][0-5]|moon)\.webp$/.test(s)))
  assert.equal(await page.evaluate(() => localStorage.length), 0)
  const user = { page, device, hit: (target, options) => mobile ? target.tap(options) : target.click(options) }
  await shot(user, 'home')
  return user
}

async function saveAndPlay(user, id, changes) {
  const { device, page, hit } = user
  await page.bringToFront()
  stage = device + ' ' + id + ' settings'
  const [start, back] = games[id]
  await hit(page.locator('[data-app="' + id + '"]'))
  const sound = button(page, '音效')
  await expect(sound).toHaveAttribute('aria-pressed', 'true')
  const read = () => page.evaluate(game => JSON.parse(localStorage.getItem('hub-guest:' + game)), id)
  assert.equal(await read(), null)
  for (let i = 1; i <= changes; ++i) {
    await hit(sound)
    await expect.poll(async () => (await read())?.revision).toBe(i)
  }
  const saved = await read()
  assert.equal(saved.game, id)
  assert.equal(saved.version, 1)
  assert.equal(saved.profile.sound, changes === 2)
  await page.reload()
  await expect(sound).toHaveAttribute('aria-pressed', String(saved.profile.sound))
  assert.deepEqual(await read(), saved)

  stage = device + ' ' + id + ' battle'
  await hit(button(page, start))
  if (id === 'dew') {
    await expect(page.locator('.dew .opponents')).toContainText('末波 6 只')
    await hit(button(page, '开始守望'))
  }
  const field = page.getByTestId(id + '-canvas')
  await expect(field).toBeVisible()
  const clock = id === 'dew' ? 'data-time' : 'data-elapsed'
  await expect.poll(async () => Number(await field.getAttribute(clock))).toBeGreaterThan(.5)
  if (id === 'dew') {
    stage = device + ' dew opening warning and single planting'
    await expect(page.locator('.dew .wave')).toContainText(/来袭 [1-5]s/)
    await expect(field).toHaveAttribute('data-enemies', '0')
    const seed = page.getByTestId('dew-seed-1')
    const { width, height } = await field.boundingBox()
    const plant = row => hit(field, { position: { x: width * .248, y: height * (90 + 100 * row) / 580 } })
    await hit(seed)
    await expect(seed).toHaveAttribute('aria-pressed', 'true')
    await plant(2)
    await expect(field).toHaveAttribute('data-units', '1')
    await expect(seed).toHaveAttribute('aria-pressed', 'false')
    // Once off cooldown the second tile is affordable, valid and still needs a new choice.
    await expect(seed.locator('b')).toHaveCount(0)
    await plant(1)
    await expect(page.locator('.dew .tip')).toContainText('请先选择种子')
    await expect(field).toHaveAttribute('data-units', '1')
  }
  await shot(user, id)
  stage = device + ' ' + id + ' pause'
  await hit(button(page, '暂停'))
  if (id === 'dew') {
    await expect(page.getByRole('dialog')).toContainText('各路未来 5 秒的来袭数，红色表示首领')
    console.log('PASS ' + device + ' dew final wave 6, warning and single planting after cooldown')
  }
  stage = device + ' ' + id + ' to menu'
  await hit(button(page, back))
  await expect(field).toHaveCount(0)
  stage = device + ' ' + id + ' to home'
  await hit(page.getByRole('link', { name: '返回主页', exact: true }).or(button(page, '返回主页')))
  await home(page)
  assert.deepEqual(await read(), saved)
  return saved
}

async function verify(user, saves) {
  const { page, device } = user
  stage = device + ' isolated storage'
  await page.reload()
  await home(page)
  const values = await page.evaluate(() => Object.fromEntries(
    Object.keys(localStorage).map(key => [key, JSON.parse(localStorage.getItem(key))])))
  assert.deepEqual(values, saves)
  assert.equal(await page.evaluate(() => sessionStorage.length), 0)
  assert.deepEqual(await page.context().cookies(), [])
  assert.equal(page.context().pages().length, 1)
}

async function run() {
  assert(/^http:\/\/127\.0\.0\.1:[1-9]\d{3,4}$/.test(origin) && new URL(origin).origin === origin)
  const browser = await chromium.launch({ executablePath: process.env.HUB_CHROMIUM || undefined, args: ['--enable-unsafe-swiftshader'] })
  try {
    const desktop = await player(browser, false)
    const phone = await player(browser, true)
    console.log('PASS desktop and mobile guest homepages, only seven games')
    const a = {}, b = {}
    for (const id of Object.keys(games)) {
      a['hub-guest:' + id] = await saveAndPlay(desktop, id, 1)
      b['hub-guest:' + id] = await saveAndPlay(phone, id, 2)
      console.log('PASS ' + id + ' both settings, reload, battle clock, pause and home')
    }
    await verify(desktop, a)
    await verify(phone, b)
    for (const user of [desktop, phone]) {
      stage = user.device + ' new campaigns'
      await campaigns(user.page, {guest:true, mobile:user === phone, shots:process.env.GUEST_SHOTS})
      assert.equal(await user.page.evaluate(() => localStorage.length), 7)
      assert.deepEqual(await user.page.context().cookies(), [])
    }
    assert.deepEqual(faults, [])
    console.log('PASS isolated local saves, only static assets, no credentials, external requests or page errors')
  } finally {
    await browser.close()
  }
}

run().catch(error => {
  const line = /browser\.mjs:(\d+)/.exec(error.stack)?.[1] ?? '?'
  console.error('FAIL ' + stage + ' at browser.mjs:' + line, [...new Set(faults)].join(', '))
  process.exitCode = 1
})
