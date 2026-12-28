// Run in hosted/ after building the UI. stage() only bundles worker.js via a local dry run.
// This replay uses a virtual display clock. Its duration is not an FPS measurement.
import assert from 'node:assert/strict'
import { rmSync } from 'node:fs'
import test from 'node:test'
import { chromium, expect, invite, makeDir, origin, register, stage, start } from './runtime.mjs'

const games = {
  spark: {
    play: '开始探险',
    win: '关卡胜利',
    retry: '重试',
    back: '返回营地',
    second: '夜光菌林',
    store: '装备工坊',
    strengthen: '强化电矢',
    change: '换装绯焰',
    close: '关闭工坊',
  },
  aero: {
    play: '开始出击',
    win: '航线打通',
    retry: '重新出击',
    back: '返回基地',
    second: '赤砂风眼',
    store: '机库整备',
    strengthen: '升级主炮',
    change: '聚束激光',
    close: '返回基地',
  },
}
const action = (page, name) => page.getByRole('button', { name, exact: true })
const endpoint = (id) => '/api/arcade/' + id
const routeFor = (id) => '/apps/' + id
const calls = []
const faults = []

// Run only against our loopback Worker with a disposable D1. Block outbound
// calls at both the Worker and browser boundaries, including secondary tabs.
async function localWorker(t) {
  assert.equal(origin, 'http://localhost:8793')
  stage()
  const dir = makeDir()
  let worker, browser
  t.after(async () => {
    await browser?.close()
    await worker?.stop()
    rmSync(dir, { recursive: true, force: true })
  })
  worker = await start(dir, true, {
    outbound: () => {
      faults.push('Worker attempted an outbound request')
      return new Response(null, { status: 403 })
    },
  })
  browser = await chromium.launch({ executablePath: process.env.HUB_CHROMIUM || undefined })
  return { db: worker.db, browser }
}

async function player(browser, mobile) {
  const context = await browser.newContext({
    serviceWorkers: 'block',
    isMobile: mobile,
    hasTouch: mobile,
    viewport: mobile ? { width: 390, height: 844 } : { width: 1366, height: 820 },
  })
  context.on('page', (p) => p.on('pageerror', (err) => faults.push(err.message)))
  await context.routeWebSocket('**/*', (socket) => {
    faults.push('Unexpected socket')
    return socket.close()
  })
  const requests = new WeakMap()
  context.on('response', (response) => {
    const entry = requests.get(response.request())
    if (entry) entry.status = response.status()
    if (response.status() >= 300 && response.status() < 400) faults.push('Unexpected redirect')
  })
  await context.route('**/*', (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin !== origin || request.redirectedFrom() || url.pathname.startsWith('/api/ai/')) {
      faults.push('Unexpected browser destination')
      return route.abort()
    }
    const call = { path: url.pathname, method: request.method() }
    calls.push(call)
    requests.set(request, call)
    return route.continue()
  })
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  const cdp = await context.newCDPSession(page)
  await cdp.send('WebAuthn.enable')
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  })
  const now = Date.now()
  await page.clock.install({ time: now })
  await page.clock.pauseAt(new Date(now + 60000))
  await page.goto(origin)
  return { page, cdp }
}

async function enter(page, id) {
  await page.goto(origin)
  await page.getByRole('link', { name: '进入应用中心' }).click()
  await page.locator('article[data-app="' + id + '"] a').click()
  await expect(page).toHaveURL(origin + routeFor(id))
  await expect(action(page, games[id].play)).toBeEnabled()
  await expect(action(page, games[id].second)).toBeDisabled()
}

async function change(page, id, name, status = 200) {
  const [reply] = await Promise.all([
    page.waitForResponse(
      (response) => response.url() === origin + endpoint(id) && response.request().method() === 'PUT',
    ),
    action(page, name).click(),
  ])
  assert.equal(reply.status(), status)
}

async function tick(page, n) {
  for (let i = 0; i < n; i++) await page.clock.fastForward(100)
}

function gameCalls(from, id) {
  return calls.slice(from).filter((c) => c.path === endpoint(id))
}

async function mission(t, page, id) {
  const g = games[id]
  const from = calls.length
  await enter(page, id)
  assert.deepEqual(
    gameCalls(from, id).map((c) => c.method),
    ['GET'],
  )
  if (id === 'spark') await expect(action(page, '均衡成长')).toHaveAttribute('aria-pressed', 'true')
  const entered = calls.length
  // Pin the starting seed. Only the live game decides damage, drops and rewards.
  await page.evaluate(() => {
    Math.random = () => 913 / 4294967296
  })
  await action(page, g.play).click()
  const field = page.getByTestId(id + '-canvas')
  const waves = new Set()
  const phases = new Set()
  let seconds = 0
  let combat = 0
  for (let i = 0; i < 240; i++) {
    await tick(page, 10)
    const hud = await field.evaluate((el) => ({
      ...el.dataset,
      status: el.closest('section').dataset.state ?? el.dataset.status,
    }))
    waves.add(hud.wave)
    if (hud.status !== 'playing') break
    combat = gameCalls(entered, id).length
    assert.equal(combat, 0, 'unexpected save or polling during combat')
    if (id === 'spark') {
      assert.equal(await page.getByTestId('spark-pick').count(), 0)
      assert(+hud.elapsed > seconds, 'automatic growth interrupted combat')
      seconds = +hud.elapsed
    } else {
      phases.add(hud.phase)
      if (await action(page, '脉冲').isEnabled()) await page.keyboard.press('Space')
    }
  }
  await expect(page.getByRole('heading', { name: g.win })).toBeVisible()
  assert.deepEqual([...waves], ['1', '2', '3', '4'])
  const result = await field.evaluate((el) => ({ ...el.dataset }))
  if (id === 'spark') {
    assert(+result.elapsed > 168 && +result.kills > 900 && +result.level >= 14 && +result.bursts > 0)
  } else {
    assert.deepEqual([...phases], ['0', '1', '2'])
    assert(+result.power > 1)
  }
  await expect
    .poll(() => gameCalls(from, id).map((c) => [c.method, c.status]))
    .toEqual([
      ['GET', 200],
      ['PUT', 200],
    ])
  t.diagnostic(
    id +
      ' first clear ' +
      JSON.stringify({
        kills: result.kills,
        level: result.level ?? result.power,
        elapsed: result.elapsed,
        bursts: result.bursts,
        bestCombo: result.bestCombo,
        friendsDuringRun: calls.slice(entered).filter((c) => c.path === '/api/friends').length,
        load: gameCalls(from, id).filter((c) => c.method === 'GET').length,
        combat,
        settlement: gameCalls(entered, id).length - combat,
        otherAPI: calls
          .slice(from)
          .filter((c) => c.path.startsWith('/api/') && c.path !== endpoint(id)).length,
      }),
  )
  await page.screenshot({ path: '.cache/arcade-' + id + '-victory.png' })
  await action(page, g.retry).click()
  await tick(page, 2)
  await expect(field).toHaveAttribute('data-kills', '0')
  await page.keyboard.press('Escape')
  await action(page, g.back).click()
  await expect(action(page, g.second)).toBeEnabled()
  await action(page, g.store).click()
  await change(page, id, g.strengthen)
  await change(page, id, g.change)
  await page.reload()
  await expect(action(page, g.second)).toBeEnabled()
  await action(page, g.store).click()
  await expect(action(page, g.change)).toHaveAttribute('aria-pressed', 'true')
  if (id === 'spark') await expect(page.getByText('电矢 +1', { exact: true })).toBeVisible()
  else await expect(action(page, g.strengthen)).toContainText('Lv.2')
  await action(page, g.close).click()
}

async function conflict(page, id) {
  const peer = await page.context().newPage()
  await peer.goto(origin + routeFor(id))
  await change(peer, id, '音效')
  await peer.close()
  await change(page, id, '高清画质', 409)
  await expect(page.getByText(/刷新后/)).toBeVisible()
  await page.reload()
  await expect(action(page, '音效')).toHaveAttribute('aria-pressed', 'false')
  await expect(action(page, '高清画质')).toHaveAttribute('aria-pressed', 'true')
}

async function touch({ page, cdp }, id) {
  const g = games[id]
  await page.setViewportSize({ width: 390, height: 844 })
  await enter(page, id)
  if (id === 'spark') await action(page, '手动选择').tap()
  await action(page, g.play).tap()
  const field = page.getByTestId(id + '-canvas')
  await tick(page, 3)
  await expect(field).toBeInViewport({ ratio: 0.99 })
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.screenshot({ path: '.cache/arcade-' + id + '-phone.png' })
  const x = Number(await field.getAttribute('data-x'))
  const box = await field.boundingBox()
  const end = Date.now() / 1000
  const point = (fraction) => ({ x: box.x + box.width * fraction, y: box.y + box.height * 0.5 })
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    timestamp: end - 0.5,
    touchPoints: [point(0.5)],
  })
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchMove',
    timestamp: end - 0.3,
    touchPoints: [point(0.8)],
  })
  await tick(page, 3)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', timestamp: end, touchPoints: [] })
  assert(Number(await field.getAttribute('data-x')) > x)
  if (id === 'spark') {
    const choices = page.getByTestId('spark-pick')
    for (let i = 0; i < 30 && !(await choices.count()); i++) await tick(page, 5)
    await expect(choices).toHaveCount(3)
    await choices.first().tap()
    await expect(choices).toHaveCount(0)
  }
  await page.setViewportSize({ width: 844, height: 390 })
  await tick(page, 3)
  await expect(field).toBeInViewport({ ratio: 0.99 })
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await expect(action(page, '暂停')).toBeInViewport({ ratio: 1 })
  await page.screenshot({ path: '.cache/arcade-' + id + '-landscape.png' })
  await action(page, '暂停').tap()
  await action(page, g.back).tap()
}

test('local Worker, D1, passkeys and two arcade campaigns', { timeout: 300000 }, async (t) => {
  const { browser, db } = await localWorker(t)
  const { page } = await player(browser, false)
  const name = '星港旅人'
  await register(page, name, await invite(db))
  await action(page, '退出登录').click()
  await action(page, '使用通行密钥登录').click()
  await expect(page.locator('.account strong')).toHaveText(name)
  for (const id of Object.keys(games)) {
    await t.test(id + ' clear, replay, equipment and reload', () => mission(t, page, id))
    await t.test(id + ' stale tab conflict', () => conflict(page, id))
  }
  await page.goto(origin)
  await action(page, '退出登录').click()
  await register(page, '流星旅人', await invite(db))
  for (const [id, g] of Object.entries(games)) {
    await enter(page, id)
    await expect(action(page, '音效')).toHaveAttribute('aria-pressed', 'true')
    await action(page, g.store).click()
    await expect(action(page, g.change)).toHaveAttribute('aria-pressed', 'false')
  }
  const phone = await player(browser, true)
  await register(phone.page, '远航旅人', await invite(db))
  for (const id of Object.keys(games)) await t.test(id + ' mobile', () => touch(phone, id))
  assert.deepEqual(faults, [])
  for (const id of Object.keys(games)) {
    const log = gameCalls(0, id)
    const count = (method, status) =>
      log.filter((c) => c.method === method && c.status === status).length
    t.diagnostic(
      id +
        ' all scenarios ' +
        JSON.stringify({
          reads: count('GET', 200),
          writes: count('PUT', 200),
          conflicts: count('PUT', 409),
        }),
    )
    assert.equal(count('PUT', 409), 1)
    assert.equal(log.length, count('GET', 200) + count('PUT', 200) + 1)
  }
  const byPath = Object.groupBy(
    calls.filter((c) => c.path.startsWith('/api/')),
    (c) => c.path,
  )
  t.diagnostic(
    JSON.stringify(
      Object.fromEntries(Object.entries(byPath).map(([path, requests]) => [path, requests.length])),
    ),
  )
  t.diagnostic('Local browser requests including assets and account services: ' + calls.length)
})
