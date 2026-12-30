// Only for the isolated HTTPS test fixture. The harness supplies a Chromium
// profile that trusts its temporary CA. No production or LAN addresses here.
import { campaigns } from '../frontend/tests/arcade/campaigns.mjs'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'

const require = createRequire(resolve('frontend/package.json'))
const { chromium, expect } = require('@playwright/test')
const origin = process.argv[2]
const games = { spark: '进入荒野', aero: '进入机库', dew: '进入露庭' }
const button = (page, name) => page.getByRole('button', { name, exact: true })
const link = (scope, name) => scope.getByRole('link', { name, exact: true })
const faults = []
let stage = 'startup'

async function shot(page, name) {
  if (process.env.LAN_SHOTS) {
    await page.screenshot({
      path: join(process.env.LAN_SHOTS, name + '.png'), fullPage: true, animations: 'disabled',
    })
  }
}

async function responseTo(page, method, path, action) {
  const [reply] = await Promise.all([
    page.waitForResponse(r => r.url() === origin + path && r.request().method() === method),
    action(),
  ])
  assert.equal(reply.status(), 200)
  return reply.json()
}

async function authenticate(user, register) {
  stage = register ? 'registration' : 'sign-in'
  const { page, name, password } = user
  if (register) await button(page, '注册账号').click()
  await page.getByLabel('用户名', { exact: true }).fill(name)
  await page.getByLabel('密码', { exact: true }).fill(password)
  if (register) await page.getByLabel('确认密码', { exact: true }).fill(password)
  const session = await responseTo(page, 'POST', register ? '/api/auth/register' : '/api/auth/login',
    () => button(page, register ? '注册' : '登录').click())
  assert.equal(session.role, 'user')
  assert.equal(session.username, name)
  assert(session.sessionTag && session.sessionTag !== user.tag)
  user.tag = session.sessionTag
  await expect(page.locator('nav')).toContainText(name)
  const cookie = (await page.context().cookies()).find(c => c.name === '__Host-lan_session')
  assert(cookie?.secure && cookie.httpOnly && cookie.sameSite === 'Strict' && cookie.path === '/')
  assert(!await page.evaluate(() => document.cookie.includes('__Host-lan_session')))
  await link(page, '进入应用中心').click()
  const cards = page.locator('article[data-app]')
  await expect(cards).toHaveCount(10)
  const ids = await cards.evaluateAll(els => els.map(el => el.dataset.app))
  assert.deepEqual(ids.sort(), ['aero', 'bridge', 'dew', 'ebbwatch', 'frostline', 'japanese', 'poker', 'prism', 'spark', 'tidebound'])
  await expect(page.locator('a[href^="/settings"], .update-bar')).toHaveCount(0)
  await expect(page.locator('body')).not.toContainText(/检查更新|模型设置|个人 API/)
}

async function player(browser, mobile) {
  stage = 'trusted HTTPS'
  const ctx = await browser.newContext({
    serviceWorkers: 'block', isMobile: mobile, hasTouch: mobile,
    viewport: mobile ? { width: 390, height: 844 } : { width: 1366, height: 820 },
  })
  ctx.setDefaultTimeout(12000)
  ctx.on('page', p => {
    p.on('pageerror', () => faults.push('page error'))
    p.on('console', message => {
      if (/Content Security Policy|Mixed Content/i.test(message.text())) faults.push('policy violation')
    })
  })
  await ctx.routeWebSocket('**/*', socket => {
    faults.push('socket')
    return socket.close()
  })
  await ctx.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin !== origin || /^\/api\/(?:updates|ai|admin)(?:\/|$)/.test(url.pathname)) {
      faults.push('unexpected request')
      return route.abort()
    }
    return route.continue()
  })
  ctx.on('response', r => {
    if ((r.status() >= 300 && r.status() < 400) || r.status() >= 500) faults.push('HTTP failure')
  })
  const page = await ctx.newPage()
  const initial = await page.goto(origin)
  assert.equal(initial.status(), 200)
  assert.match((await initial.securityDetails()).protocol, /^TLS 1\.[23]$/)
  const user = {
    page, mobile, name: '玩家' + randomBytes(5).toString('hex'),
    password: randomBytes(24).toString('base64url') + 'Aa1!',
  }
  await authenticate(user, true)
  await shot(page, mobile ? 'phone-hub' : 'desktop-hub')
  return user
}

async function catalog(page) {
  await link(page.locator('nav'), '应用中心').click()
  await expect(page.locator('article[data-app]')).toHaveCount(10)
}

async function otherApps(page) {
  stage = 'poker rooms'
  await link(page, '进入牌桌').click()
  const lake = page.getByRole('article').filter({ hasText: '听潮' })
  await link(lake, '旁观').click()
  await expect(page.getByText('旁观席')).toBeVisible()
  await expect(page.locator('.seat')).toHaveCount(8)
  await catalog(page)
  stage = 'poker table'
  await link(page, '原五人桌').click()
  await responseTo(page, 'POST', '/api/poker/actions', () => button(page, '创建五人桌').click())
  await page.reload()
  await expect(page.getByRole('button', { name: /弃牌/ })).toBeEnabled()
  await shot(page, 'poker')
  await catalog(page)
  stage = 'bridge deal'
  await link(page, '进入桥牌').click()
  await page.getByRole('radio', { name: '北家 N' }).check()
  await button(page, '发第一副').click()
  await expect(page.locator('.bridge-hand button')).toHaveCount(13)
  await page.reload()
  await expect(page.locator('.bridge-hand button')).toHaveCount(13)
  await shot(page, 'bridge')
  await catalog(page)
  stage = 'Japanese review'
  await link(page, '进入学习馆').click()
  await page.getByRole('button', { name: /学习新词/ }).click()
  await page.getByRole('button', { name: /翻卡看读音/ }).click()
  await button(page, '还需复习').click()
  await expect(page.getByText('已加入今日复习')).toBeVisible()
  await shot(page, 'japanese')
  await catalog(page)
}

async function firstWave({ page, mobile }, saved) {
  stage = 'dew first wave ' + (mobile ? 'touch' : 'mouse')
  const hit = (target, options) => mobile ? target.tap(options) : target.click(options)
  await page.bringToFront()
  await hit(button(page, '出战准备'))
  await expect(page.locator('.dew .opponents')).toContainText('3 波 · 末波 6 只')
  await hit(button(page, '开始守望'))
  const field = page.getByTestId('dew-canvas')
  const seed = page.getByTestId('dew-seed-1')
  await expect(field).toBeInViewport()
  await expect(page.locator('.dew .wave strong')).toHaveText(/来袭 [1-5]s/)
  await shot(page, mobile ? 'phone-dew-warning' : 'dew-warning')
  await hit(seed)
  await expect(seed).toHaveAttribute('aria-pressed', 'true')
  const { width, height } = await field.boundingBox()
  await hit(field, { position: { x: width * .248, y: height * .5 } })
  await expect(field).toHaveAttribute('data-units', '1')
  await expect(seed).toHaveAttribute('aria-pressed', 'false')
  await hit(button(page, '暂停'))
  await expect(page.getByRole('dialog')).toContainText('右侧数字预告各路未来 5 秒的来袭数')
  await hit(button(page, '返回花园'))
  await expect(field).toHaveCount(0)
  const after = await responseTo(page, 'GET', '/api/arcade/dew', () => page.reload())
  assert.deepEqual(after, saved)
  await expect(button(page, '出战准备')).toContainText('1-1')
}

async function settings(user, id, changes) {
  stage = id + ' save and refresh'
  const { page } = user
  const path = '/api/arcade/' + id
  const before = await responseTo(page, 'GET', path, () => link(page, games[id]).click())
  assert.deepEqual(before, { revision: 0, profile: null })
  const sound = button(page, '音效')
  const change = () => user.mobile ? sound.tap() : sound.click()
  await expect(sound).toHaveAttribute('aria-pressed', 'true')
  for (let revision = 1; revision <= changes; revision++) {
    const reply = await responseTo(page, 'PUT', path, change)
    assert.equal(reply.revision, revision)
  }
  const saved = await responseTo(page, 'GET', path, () => page.reload())
  assert.equal(saved.revision, changes)
  assert.equal(saved.profile.sound, changes === 2)
  await expect(sound).toHaveAttribute('aria-pressed', String(saved.profile.sound))
  if (changes === 1 || id === 'dew') await shot(page, user.mobile ? 'phone-' + id : id)
  if (id === 'dew') await firstWave(user, saved)
  await catalog(page)
  return saved
}

// Send the other player's tag with the current browser's real cookie and a
// well-formed update at the current revision. Both operations must fail.
async function wrongSession(user, tag, save) {
  stage = 'cross-account session mismatch'
  const statuses = await user.page.evaluate(async ({ tag, save }) => {
    const path = '/api/arcade/dew'
    const headers = { 'X-Hub-Session': tag, 'Content-Type': 'application/json' }
    const read = await fetch(path, { headers })
    save.profile.sound = !save.profile.sound
    const write = await fetch(path, { headers, method: 'PUT', body: JSON.stringify(save) })
    return [read.status, write.status]
  }, { tag, save })
  assert.deepEqual(statuses, [401, 401])
}

async function restore(user, saves) {
  stage = 'sign-out and restore'
  const { page } = user
  await button(page, '退出登录').click()
  await expect(button(page, '登录')).toBeVisible()
  assert(!(await page.context().cookies()).some(c => c.name === '__Host-lan_session'))
  await authenticate(user, false)
  for (const [id, save] of Object.entries(saves)) {
    stage = id + ' restore'
    const restored = await responseTo(page, 'GET', '/api/arcade/' + id, () => link(page, games[id]).click())
    assert.deepEqual(restored, save)
    await expect(button(page, '音效')).toHaveAttribute('aria-pressed', String(save.profile.sound))
    await catalog(page)
  }
}

async function run() {
  assert(/^https:\/\/127\.0\.0\.1:[1-9]\d{3,4}$/.test(origin) && new URL(origin).origin === origin)
  const browser = await chromium.launch({ executablePath: process.env.HUB_CHROMIUM || undefined })
  try {
    const a = await player(browser, false)
    const b = await player(browser, true)
    assert.notEqual(a.tag, b.tag)
    console.log('PASS 2 browser contexts, trusted TLS, ordinary accounts, secure cookies, ten cards')
    await otherApps(a.page)
    console.log('PASS poker rooms and table, bridge deal and reload, Japanese study')
    const first = {}, second = {}
    for (const id of Object.keys(games)) {
      first[id] = await settings(a, id, 1)
      second[id] = await settings(b, id, 2)
      console.log('PASS ' + id + ' separate saves and reload')
    }
    await wrongSession(a, b.tag, first.dew)
    await wrongSession(b, a.tag, second.dew)
    await restore(a, first)
    await restore(b, second)
    for (const { page, mobile } of [a, b]) {
      stage = 'campaigns ' + (mobile ? 'touch' : 'mouse')
      await page.goto(origin)
      await campaigns(page, { guest: false, mobile })
    }
    stage = 'network and page errors'
    assert.equal(faults.length, 0)
    console.log('PASS cross-account read/write denied, both re-login restores, no page errors or external requests')
  } finally {
    await browser.close()
  }
}

run().catch(error => {
  // Playwright errors may include page snapshots or credentials. Only emit
  // the test phase, a source line and a non-sensitive numeric status.
  const line = /browser\.mjs:(\d+)/.exec(error.stack)?.[1] ?? '?'
  const status = Number.isInteger(error.actual) ? ' (' + error.actual + ')' : ''
  console.error('FAIL ' + stage + ' at browser.mjs:' + line + status, [...new Set(faults)].join(', '))
  process.exitCode = 1
})
