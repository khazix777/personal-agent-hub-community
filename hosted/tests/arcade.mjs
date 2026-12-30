// Run in hosted/ after building the UI. stage() only bundles worker.js via a local dry run.
// This replay uses a virtual display clock. Its duration is not an FPS measurement.
import assert from 'node:assert/strict'
import { rmSync } from 'node:fs'
import test from 'node:test'
import { join } from 'node:path'
import {
  chromium,
  expect,
  invite,
  makeDir,
  origin as preview,
  register,
  stage,
  start,
} from './runtime.mjs'

// Optionally use an isolated local HTTPS port to run alongside other replays.
const tlsPort = process.env.HUB_ARCADE_PORT ? Number(process.env.HUB_ARCADE_PORT) : undefined
if (tlsPort !== undefined) assert(Number.isInteger(tlsPort) && tlsPort > 1023 && tlsPort < 65536)
const origin = tlsPort ? 'https://localhost:' + tlsPort : preview
const shot = (page, name) =>
  page.screenshot({
    fullPage: name === 'catalog',
    path: join(process.env.HUB_ARCADE_SHOTS || '.cache', 'arcade-' + name + '.png'),
  })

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
async function localWorker(t, baseline) {
  assert.equal(preview, 'http://localhost:8793')
  const dir = makeDir()
  let worker, browser
  t.after(async () => {
    await browser?.close()
    await worker?.stop()
    rmSync(dir, { recursive: true, force: true })
  })
  const outdir = join(dir, 'staged')
  if (!baseline) stage(outdir)
  worker = await start(join(dir, 'db'), true, {
    bundle: baseline || join(outdir, 'worker.js'),
    tlsPort,
    outbound: () => {
      faults.push('Worker attempted an outbound request')
      return new Response(null, { status: 403 })
    },
  })
  browser = await chromium.launch({
    executablePath: process.env.HUB_CHROMIUM || undefined,
    args: tlsPort ? ['--allow-insecure-localhost'] : [],
  })
  return { db: worker.db, browser }
}

async function player(browser, mobile, intercept) {
  const context = await browser.newContext({
    serviceWorkers: 'block',
    // route.fetch uses Node's TLS stack, independent of Chromium's loopback
    // flag. The route below checks the exact local origin before forwarding.
    ignoreHTTPSErrors: Boolean(tlsPort && intercept),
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
    return intercept ? intercept(route, call) : route.continue()
  })
  const page = await context.newPage()
  page.setDefaultTimeout(15000)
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
  if (id === 'dew') {
    await expect(action(page, '出战准备')).toContainText('1-1')
  } else {
    await expect(action(page, games[id].play)).toBeEnabled()
    await expect(action(page, games[id].second)).toBeDisabled()
  }
}

async function change(page, id, name, status = 200) {
  const [reply] = await Promise.all([
    page.waitForResponse(
      (response) =>
        response.url() === origin + endpoint(id) && response.request().method() === 'PUT',
    ),
    action(page, name).click(),
  ])
  assert.equal(reply.status(), status)
  return reply
}

async function tick(page, n) {
  for (let i = 0; i < n; i++) await page.clock.fastForward(100)
}

function gameCalls(from, id) {
  return calls.slice(from).filter((c) => c.path === endpoint(id))
}

async function playMission(page, id, stale = false) {
  const g = games[id]
  const from = calls.length
  await enter(page, id)
  assert.deepEqual(
    gameCalls(from, id).map((c) => c.method),
    ['GET'],
  )
  if (id === 'spark') await expect(action(page, '均衡成长')).toHaveAttribute('aria-pressed', 'true')
  if (stale) await muteInOtherTab(page, id)
  const entered = calls.length
  // Pin the starting seed. Only the live game decides damage, drops and rewards.
  await page.evaluate(() => {
    let seed = 913
    Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  })
  await action(page, g.play).click()
  const field = page.getByTestId(id + '-canvas')
  const waves = new Set()
  const phases = new Set()
  const box = await field.boundingBox()
  const steer = (x) => page.mouse.move(box.x + (x * box.width) / 480, box.y + box.height / 2)
  if (id === 'aero') {
    await steer(240)
    await page.mouse.down()
  }
  let seconds = 0
  let combat = 0
  let power = 0
  let pulses = 0
  const pulse = action(page, '脉冲')
  for (let i = 0; i < 480; i++) {
    await tick(page, 5)
    const hud = await field.evaluate((el) => ({
      ...el.dataset,
      status: el.closest('section').dataset.state ?? el.dataset.status,
    }))
    if (hud.status !== 'playing') break
    if (hud.phase === '2' && !phases.has('2')) await shot(page, id + '-boss')
    phases.add(hud.phase)
    waves.add(hud.wave)
    combat = gameCalls(entered, id).length
    assert.equal(combat, 0, 'unexpected save or polling during combat')
    assert(+hud.elapsed > seconds, 'simulation stopped during combat')
    seconds = +hud.elapsed
    if (id === 'spark') {
      assert.equal(await page.getByTestId('spark-pick').count(), 0)
    } else {
      // Sweep through pickups then follow the flagship using the mouse.
      await steer(hud.bossX ? Number(hud.bossX) : 240 + 162 * Math.sin(seconds * 1.5))
      power = Math.max(power, Number(hud.power))
      // Leave the last phase to the guns. The flagship explosion still
      // updates the HUD, but the simulation has already stopped accepting fire.
      if (seconds >= 4 && +hud.phase < 2 && (await pulse.isEnabled())) {
        await page.keyboard.press('Space')
        await tick(page, 1)
        await expect(pulse).toBeDisabled()
        pulses++
      }
    }
  }
  if (id === 'aero') await page.mouse.up()
  await expect(page.getByRole('heading', { name: g.win })).toBeVisible()
  const result = await field.evaluate((el) => ({ ...el.dataset }))
  if (id === 'spark') {
    assert.deepEqual([...waves], ['1', '2', '3', '4'])
    assert.deepEqual([...phases], ['0', '1', '2', '3'])
    assert(
      +result.elapsed > 168 && +result.kills > 900 && +result.level >= 14 && +result.bursts > 0,
    )
  } else {
    assert.deepEqual([...waves], ['1', '2', '3', '4', '5'])
    assert.deepEqual([...phases], ['0', '1', '2'])
    assert(+result.elapsed > 128 && +result.kills > 300)
    assert(pulses > 5)
    assert.equal(power, 5)
  }
  return { from, entered, field, result, pulses, combat }
}

async function mission(t, page, id) {
  const g = games[id]
  const { from, entered, field, result, pulses, combat } = await playMission(page, id)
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
        pulses: id === 'aero' ? pulses : undefined,
        friendsDuringRun: calls.slice(entered).filter((c) => c.path === '/api/friends').length,
        load: gameCalls(from, id).filter((c) => c.method === 'GET').length,
        combat,
        settlement: gameCalls(entered, id).length - combat,
        otherAPI: calls
          .slice(from)
          .filter((c) => c.path.startsWith('/api/') && c.path !== endpoint(id)).length,
      }),
  )
  await shot(page, id + '-victory')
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

async function muteInOtherTab(page, id) {
  const peer = await page.context().newPage()
  await peer.goto(origin + routeFor(id))
  await change(peer, id, '音效')
  await peer.close()
}

async function conflict(page, id) {
  await muteInOtherTab(page, id)
  await change(page, id, id === 'dew' ? '音效' : '高清画质', 409)
  await expect(page.getByText(/另一页面已更新存档/)).toBeVisible()
  await action(page, '核对存档').click()
  await expect(page.getByText(/未能核对一致/)).toBeVisible()
  await page.reload()
  await expect(action(page, '音效')).toHaveAttribute('aria-pressed', 'false')
  if (id === 'dew') await expect(action(page, '出战准备')).toContainText('1-2')
  else await expect(action(page, '高清画质')).toHaveAttribute('aria-pressed', 'true')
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
  await shot(page, id + '-phone')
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
  await shot(page, id + '-landscape')
  await action(page, '暂停').tap()
  await action(page, g.back).tap()
}

async function plot(page, row, touch = false) {
  const field = page.getByTestId('dew-canvas')
  const box = await field.boundingBox()
  const position = { x: box.width * 0.248, y: (box.height * (90 + 100 * row)) / 580 }
  if (touch) await field.tap({ position })
  else await field.click({ position })
}

async function playGarden(page) {
  const from = calls.length
  await enter(page, 'dew')
  await shot(page, 'dew-menu')
  await action(page, '出战准备').click()
  await expect(page.locator('.dew .opponents')).toContainText('末波 6 只')
  await action(page, '岩鳞果').click()
  await change(page, 'dew', '开始守望')
  const field = page.getByTestId('dew-canvas')
  const seed = action(page, '绯羽草')
  const entered = calls.length
  // Race the first wave without a defense, then retry with one seed per lane.
  await action(page, '切换速度').click()
  await tick(page, 260)
  await expect(page.getByRole('dialog')).toContainText('温室失守')
  await action(page, '重试').click()
  await expect(field).toHaveAttribute('data-time', '0')
  await page.keyboard.press('2')
  await plot(page, 2)
  await expect(seed).toHaveAttribute('aria-pressed', 'false')
  await tick(page, 21)
  await plot(page, 1)
  await expect(field).toHaveAttribute('data-units', '1')
  await expect(page.locator('.dew .tip')).toContainText('请先选择种子')
  for (const row of [1, 3]) {
    await seed.click()
    await plot(page, row)
    await expect(seed).toHaveAttribute('aria-pressed', 'false')
    await tick(page, 21)
  }
  await expect(field).toHaveAttribute('data-units', '3')
  await action(page, '切换速度').click()
  await tick(page, 42)
  await shot(page, 'dew-defense')
  assert.equal(gameCalls(entered, 'dew').length, 0)
  await tick(page, 170)
  await expect(page.getByRole('dialog')).toContainText('守望成功')
  await expect(field).toHaveAttribute('data-kills', '9')
  return { from }
}

async function garden(t, page) {
  const { from } = await playGarden(page)
  await expect(page.getByRole('dialog')).toContainText('解锁 霜鬓菊')
  await expect
    .poll(() => gameCalls(from, 'dew').map((c) => [c.method, c.status]))
    .toEqual([
      ['GET', 200],
      ['PUT', 200],
      ['PUT', 200],
    ])
  t.diagnostic('dew first clear: 9 kills, 1 load, 1 deck change, 0 combat saves, 1 settlement')
  await shot(page, 'dew-victory')
  await action(page, '下一关').click()
  await expect(action(page, '霜鬓菊')).toBeVisible()
  await page.reload()
  await expect(action(page, '出战准备')).toContainText('1-2')
  await expect(action(page, '升级温室')).toContainText('35')
  await action(page, '出战准备').click()
  await expect(action(page, '岩鳞果')).toHaveAttribute('aria-pressed', 'false')
  await action(page, '关闭').click()
}

async function gardenTouch(page) {
  await page.setViewportSize({ width: 390, height: 844 })
  await enter(page, 'dew')
  await action(page, '出战准备').tap()
  await action(page, '开始守望').tap()
  const field = page.getByTestId('dew-canvas')
  for (const [width, height, row] of [
    [390, 844, 2],
    [844, 390, 1],
  ]) {
    await page.setViewportSize({ width, height })
    await tick(page, 2)
    await expect(field).toBeInViewport({ ratio: 0.99 })
    await expect(page.locator('.dew .tools')).toBeInViewport({ ratio: 0.99 })
    await page.getByTestId('dew-seed-1').tap()
    await plot(page, row, true)
    await expect(field).toHaveAttribute('data-units', '1')
    await expect(action(page, '绯羽草')).toHaveAttribute('aria-pressed', 'false')
    await shot(page, width === 390 ? 'dew-phone' : 'dew-landscape')
    await action(page, '移除植物').tap()
    await plot(page, row, true)
    await expect(field).toHaveAttribute('data-units', '0')
    await tick(page, 22)
  }
  await action(page, '暂停').tap()
  await action(page, '返回花园').tap()
  await expect(field).toHaveCount(0)
}

test('local Worker, D1, passkeys and three arcade campaigns', { timeout: 420000 }, async (t) => {
  const { browser, db } = await localWorker(t)
  const { page } = await player(browser, false)
  const name = '星港旅人'
  await register(page, name, await invite(db))
  await action(page, '退出登录').click()
  await action(page, '使用通行密钥登录').click()
  await expect(page.locator('.account strong')).toHaveText(name)
  await page.getByRole('link', { name: '进入应用中心' }).click()
  await expect(page.getByRole('article')).toHaveCount(12)
  await expect(page.locator('article h2')).toHaveText([
    '德州扑克',
    '合约桥牌',
    '日语学习馆',
    '霆芽荒野',
    '星隼航线',
    '露庭守望',
    '霜线疾降',
    '潮碑守夜',
    '星炉对决',
    '潮痕',
    'AI 新闻角',
    'Code Atlas',
  ])
  await shot(page, 'catalog')
  await t.test('dew defeat, retry, planting, win and reload', () => garden(t, page))
  await t.test('dew stale tab conflict', () => conflict(page, 'dew'))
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
  await enter(page, 'dew')
  await expect(action(page, '音效')).toHaveAttribute('aria-pressed', 'true')
  await expect(action(page, '升级温室')).toContainText('0')
  await action(page, '出战准备').click()
  await expect(action(page, '岩鳞果')).toHaveAttribute('aria-pressed', 'true')
  const phone = await player(browser, true)
  await register(phone.page, '远航旅人', await invite(db))
  for (const id of Object.keys(games)) await t.test(id + ' mobile', () => touch(phone, id))
  await t.test('dew mobile', () => gardenTouch(phone.page))
  assert.deepEqual(faults, [])
  for (const id of [...Object.keys(games), 'dew']) {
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

// Limit fault injection to first-clear writes. The deck change, competing tab
// and all reads go to the same Worker, with the active browser's credentials.
async function settlementFault(route, call) {
  if (call.method !== 'PUT' || !call.path.startsWith('/api/arcade/')) return route.continue()
  const body = route.request().postDataJSON()
  if (!body.profile.cleared && !body.profile.best?.[0]) return route.continue()
  call.attempt = body
  if (call.path === endpoint('aero')) return route.continue()
  if (call.path === endpoint('dew')) {
    const result = await route.fetch({ maxRedirects: 0 })
    call.receipt = [result.status(), await result.json()]
  }
  call.status = 'dropped'
  return route.abort('internetdisconnected')
}

async function readWith(page, id, trigger) {
  const [reply] = await Promise.all([
    page.waitForResponse(
      (r) => r.url() === origin + endpoint(id) && r.request().method() === 'GET',
    ),
    trigger(),
  ])
  assert.equal(reply.status(), 200)
  return reply.json()
}

async function checkSettlement(t, db, page, id) {
  const dew = id === 'dew'
  const aero = id === 'aero'
  const { from } = dew ? await playGarden(page) : await playMission(page, id, aero)
  const next = action(page, aero ? '下一航线' : '下一关')
  const check = action(page, '核对存档')
  await expect(page.getByText('未确认保存', { exact: true })).toBeVisible()
  await expect(check).toBeEnabled()
  await expect(next).toHaveCount(0)
  if (aero) await expect(page.getByText(/另一页面已更新存档/)).toBeVisible()
  await shot(page, id + '-unconfirmed')
  await tick(page, 60)
  const trace = () => gameCalls(from, id).map((c) => [c.method, c.status])
  const requests = [['GET', 200]]
  if (aero) requests.push(['GET', 200], ['PUT', 200]) // other tab
  if (dew) requests.push(['PUT', 200]) // deck
  requests.push(['PUT', aero ? 409 : 'dropped'])
  assert.deepEqual(trace(), requests)
  const { attempt, receipt } = gameCalls(from, id).at(-1)
  assert.equal(attempt.revision, dew ? 1 : 0)
  const stored = () =>
    db.prepare('SELECT version, state, result FROM saves WHERE app=?').bind(id).first()
  const row = await stored()
  if (dew) {
    assert.deepEqual(receipt, [200, { revision: 2 }])
    assert.equal(row.version, 2)
    assert.deepEqual(JSON.parse(row.state), attempt.profile)
    assert.equal(attempt.profile.amber, 35)
    assert.equal(attempt.profile.cleared, 1)
    assert(attempt.profile.stars[0] > 0)
  } else if (aero) {
    assert(attempt.profile.credits > 25 && attempt.profile.best[0] > 0 && attempt.profile.sound)
    assert.equal(row.version, 1)
    const peer = JSON.parse(row.state)
    assert.equal(peer.sound, false)
    assert.equal(peer.credits, 25)
    assert.deepEqual(peer.best, [0, 0, 0])
    assert.deepEqual(JSON.parse(row.result).best, [0, 0, 0, 0])
  } else {
    assert(attempt.profile.coins > 40 && attempt.profile.best[0] > 0)
    assert.equal(attempt.profile.cleared, 1)
    assert.equal(row, null)
  }

  const verified = await readWith(page, id, () => check.click())
  if (dew) {
    assert.deepEqual(verified, { revision: 2, profile: attempt.profile })
    await expect(check).toHaveCount(0)
    await expect(next).toBeEnabled()
    await expect(page.getByRole('dialog')).toContainText('解锁 霜鬓菊')
  } else {
    if (aero) {
      assert.equal(verified.revision, 1)
      assert.deepEqual(verified.profile, { ...JSON.parse(row.state), best: Array(7).fill(0) })
    } else assert.deepEqual(verified, { revision: 0, profile: null })
    await expect(page.getByText(aero ? /未能核对一致/ : /暂未查到此次保存/)).toBeVisible()
    await expect(check).toBeEnabled()
    await expect(next).toHaveCount(0)
  }
  await shot(page, id + '-checked')
  await tick(page, 60)
  requests.push(['GET', 200])
  assert.deepEqual(trace(), requests)
  assert.deepEqual(await stored(), row)

  assert.deepEqual(await readWith(page, id, () => page.reload()), verified)
  if (dew) {
    await expect(action(page, '出战准备')).toContainText('1-2')
    await expect(action(page, '升级温室')).toContainText('35')
  } else {
    await expect(action(page, games[id].second)).toBeDisabled()
    await expect(action(page, '音效')).toHaveAttribute('aria-pressed', aero ? 'false' : 'true')
    await expect(page.getByText(aero ? '◆ 25 晶片' : '金币 40', { exact: true })).toBeVisible()
  }
  await shot(page, id + '-reloaded')
  await tick(page, 60)
  requests.push(['GET', 200])
  assert.deepEqual(trace(), requests)
  assert.deepEqual(await stored(), row)
  t.diagnostic(
    id +
      ' first clear ' +
      JSON.stringify({
        requests,
        revision: verified.revision,
        attempted: attempt.profile.amber ?? attempt.profile.coins ?? attempt.profile.credits,
      }),
  )
}

test('first clear recovery on local Worker and D1', { timeout: 420000 }, async (t) => {
  const { browser, db } = await localWorker(t)
  const { page } = await player(browser, false, settlementFault)
  await register(page, '晨风旅人', await invite(db))
  for (const [id, scenario] of Object.entries({
    dew: 'response lost after commit',
    spark: 'offline before commit',
    aero: 'settings saved in another tab',
  })) {
    await t.test(id + ' first clear ' + scenario, () => checkSettlement(t, db, page, id))
  }
  assert.deepEqual(faults, [])
})

// Optional rollback check. Point HUB_ARCADE_BASELINE at a local worker.js built
// with Wrangler --dry-run from the previous two-game release. Keep the new
// dist/ mounted and use separate, disposable D1 data for this replay.
if (process.env.HUB_ARCADE_BASELINE) {
  test(
    'baseline Worker refuses expanded saves without overwriting progress',
    { timeout: 90000 },
    async (t) => {
      const { browser, db } = await localWorker(t, process.env.HUB_ARCADE_BASELINE)
      const { page } = await player(browser, false)
      await register(page, '星空旅人', await invite(db))
      await page.getByRole('link', { name: '进入应用中心' }).click()
      await expect(page.getByRole('article')).toHaveCount(5)
      await expect(page.locator('[data-app="dew"]')).toHaveCount(0)
      const old = {
        spark: {
          coins: 78,
          cleared: 0,
          skin: 0,
          starter: 0,
          forge: [1, 0, 0, 0, 0],
          best: [81, 0, 0, 0],
          auto: true,
          mode: 0,
          strategy: 0,
          sound: true,
          high: true,
        },
        aero: {
          credits: 72,
          best: [0, 0, 0],
          frame: 0,
          cannon: 1,
          hull: 1,
          gun: 2,
          wing: 1,
          rocket: 1,
          hard: false,
          sound: true,
          high: true,
        },
      }
      for (const [id, profile] of Object.entries(old)) {
        const status = await page.evaluate(
          async ([url, profile]) => {
            const { sessionTag } = await (await fetch('/api/auth/session')).json()
            const saved = await fetch(url, {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json', 'X-Hub-Session': sessionTag },
              body: JSON.stringify({ revision: 0, profile }),
            })
            return saved.status
          },
          [endpoint(id), profile],
        )
        assert.equal(status, 200)
        const from = calls.length
        await enter(page, id)
        const reply = await change(page, id, '音效', 422)
        const attempted = reply.request().postDataJSON()
        assert.equal(attempted.revision, 1)
        assert.equal(attempted.profile.best.length, id === 'spark' ? 8 : 7)
        await expect(page.getByText('未确认保存', { exact: true })).toBeVisible()
        await expect(action(page, '核对存档')).toBeEnabled()
        await shot(page, id + '-baseline')
        await action(page, '核对存档').click()
        await expect(page.getByText(/暂未查到此次保存/)).toBeVisible()
        await tick(page, 60)
        assert.deepEqual(
          gameCalls(from, id).map((c) => [c.method, c.status]),
          [
            ['GET', 200],
            ['PUT', 422],
            ['GET', 200],
          ],
        )
        const row = await db.prepare('SELECT state,version FROM saves WHERE app=?').bind(id).first()
        assert.equal(row.version, 1)
        assert.deepEqual(JSON.parse(row.state), profile)
        await page.reload()
        await expect(action(page, '音效')).toHaveAttribute('aria-pressed', 'true')
        t.diagnostic(id + ' rejected expansion with 422, retained version 1, no retry')
      }
      assert.equal((await page.goto(origin + routeFor('dew'))).status(), 404)
      assert.deepEqual(faults, [])
    },
  )
}
