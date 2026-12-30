// Run from hosted after the production build: node tests/frostline.mjs
// Only the display clock is stepped. The browser still handles input, draws
// WebGL frames, settles the run, and writes through the signed-in UI.
import assert from 'node:assert/strict'
import { rmSync } from 'node:fs'
import { chromium, device, expect, invite, makeDir, origin, register, stage, start } from './runtime.mjs'
import { fresh } from '../../frontend/src/modules/frostline/profile.ts'
import { Run } from '../../frontend/src/modules/frostline/run.ts'
import { Trail } from '../../frontend/src/modules/frostline/trail.ts'
import { createPilot } from '../../frontend/tests/frostline/pilot.mjs'

const url = origin + '/api/arcade/frostline'
const open = async (page, mobile) => {
  const activate = locator => mobile ? locator.tap() : locator.click()
  await activate(page.getByRole('link', { name: '进入应用中心' }))
  await activate(page.locator('article[data-app="frostline"] a'))
  await expect(page.locator('.fl-go').first()).toBeEnabled()
}
async function api(page) {
  const { sessionTag } = await (await page.request.get(origin + '/api/auth/session')).json()
  const headers = { Origin: origin, 'X-Hub-Session': sessionTag }
  return {
    read: async () => (await page.request.get(url, { headers })).json(),
    put: (revision, profile) => page.request.put(url, { headers, data: { revision, profile } }),
  }
}

// One display update per 12 game ticks, the same cadence as the route tests.
// No access to component data, game objects, or storage inside the page.
function clock() {
  const real = requestAnimationFrame.bind(window), cancel = cancelAnimationFrame.bind(window)
  const frames = new Map()
  let key = 1000000000, now = 0
  // Chromium can coalesce touch moves until its next native display tick.
  let start, drag = 0
  const events = new AbortController()
  document.addEventListener('pointerdown', e => {
    if (e.target.tagName === 'CANVAS') start = e.clientX
  }, { signal: events.signal })
  document.addEventListener('pointermove', e => {
    if (e.target.tagName === 'CANVAS' && start !== undefined) drag = e.clientX - start
  }, { signal: events.signal })
  document.addEventListener('click', () => {
    window.requestAnimationFrame = cb => { frames.set(++key, cb); return key }
    window.cancelAnimationFrame = id => { if (!frames.delete(id)) cancel(id) }
  }, { capture: true, once: true })
  window.advance = async (dx = 0) => {
    for (let i = 0; drag !== dx && i < 3; i++) await new Promise(real)
    if (Math.abs(drag - dx) > 0.001) throw Error('Missing drag ' + dx + ' got ' + drag)
    const callbacks = Array.from(frames.values())
    frames.clear()
    for (const cb of callbacks) cb(now)
    now += 100
    await Promise.resolve()
    return document.querySelector('.fl-hud')?.dataset.station
  }
  window.restore = () => {
    events.abort()
    window.requestAnimationFrame = real
    window.cancelAnimationFrame = cancel
    for (const cb of frames.values()) real(cb)
    frames.clear()
  }
}

async function play(page, mode, mobile) {
  const title = { style: '花式连招', hunt: '限时采晶', race: '经典速降' }[mode]
  const click = name => {
    const item = page.getByRole('button', { name })
    return mobile ? item.tap() : item.click()
  }
  await click(title)
  await page.evaluate(clock)
  await click(/^开始速降/)
  assert.equal(await page.evaluate(() => window.advance()), '0')
  const cdp = mobile && await page.context().newCDPSession(page)
  const { width, height } = page.viewportSize()
  const x = Math.floor(width / 2), y = Math.floor(height / 2)
  let move
  if (mobile) {
    const tuck = await page.locator('[data-cmd="tuck"]').boundingBox()
    const touch = (type, dx) => cdp.send('Input.dispatchTouchEvent', {
      type, touchPoints: [
        { x: x + dx, y, id: 1 },
        { x: tuck.x + tuck.width / 2, y: tuck.y + tuck.height / 2, id: 2 },
      ],
    })
    await touch('touchStart', 0)
    move = dx => touch('touchMove', dx)
  } else {
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.keyboard.down('ArrowUp')
    move = dx => page.mouse.move(x + dx, y)
  }
  const trail = new Trail(0, mode), run = new Run(trail, false, [0, 0, 0])
  const pilot = createPilot(trail, mode === 'style')
  let pose, offset = 0
  const saved = page.waitForResponse(r => r.url() === url && r.request().method() === 'PUT', { timeout: 180000 })
  saved.catch(() => {})
  for (let frame = 0; run.status === 'race' && frame < 1000; frame++) {
    const input = pilot(run)
    const dx = Math.round(input.steer * 72)
    if (dx !== offset) await move(dx)
    input.steer = dx / 72
    offset = dx
    if (mode !== 'style') delete input.pose
    const next = input.pose && (input.pose === 'cross' ? 'KeyX' : 'KeyZ')
    if (pose !== next) {
      if (pose) await page.keyboard.up(pose)
      if (next) await page.keyboard.down(next)
      pose = next
    }
    if (input.spin) await page.keyboard.press(input.spin > 0 ? 'KeyE' : 'KeyQ')
    if (input.action) await page.keyboard.press('Space')
    for (let j = 0; j < 12; j++) {
      run.step(1 / 120, input)
      input.action = false
      input.spin = undefined
    }
    const station = await page.evaluate(x => window.advance(x), dx)
    if (!run.win) assert.equal(Number(station), Math.floor(run.s), 'HUD at frame ' + frame)
  }
  await page.evaluate(() => window.restore())
  if (mobile) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  else {
    await page.mouse.up()
    await page.keyboard.up('ArrowUp')
  }
  if (mobile) await cdp.detach()
  assert.ok(run.win)
  await expect(page.locator('.fl-card')).toContainText('成功冲线')
  const result = await page.locator('.fl-card').innerText()
  console.log(mode, run.s, result.replace(/\n/g, ' '))
  assert.match(result, /碰撞 0 次/)
  const response = await saved
  assert.equal(response.status(), 200)
  const { profile } = response.request().postDataJSON()
  const scores = profile.scores
  assert.equal(scores.length, 42)
  if (mode === 'style') {
    assert.deepEqual([scores[6], scores[12], scores[18]], [run.tricks.points, run.tricks.best, 3])
    assert.ok(run.tricks.pro > 0 && scores[12] >= 4)
  } else if (mode === 'hunt') {
    assert.deepEqual([scores[24], scores[30], scores[36]], [12, Math.round(run.time * 1000), 3])
  } else assert.equal(scores[0], run.score)
  await click('返回雪场')
  return { revision: (await response.json()).revision, profile }
}

stage()
const dir = makeDir()
const browser = await chromium.launch({ executablePath: process.env.HUB_CHROMIUM, args: ['--enable-unsafe-swiftshader'] })
let runtime
try {
  runtime = await start(dir)
  const users = []
  for (const mobile of [true, false]) {
    const { page, context, credentials, errors } = await device(browser, mobile)
    const name = mobile ? '采晶乙' : '花式甲'
    await register(page, name, await invite(runtime.db))
    const credential = await credentials()
    const client = await api(page)
    assert.deepEqual(await client.read(), { revision: 0, profile: null })
    const legacy = { ...fresh(), high: false, sound: false }
    legacy.scores[0] = 120
    assert.equal((await client.put(0, legacy)).status(), 200)
    await open(page, mobile)
    assert.deepEqual(await client.read(), { revision: 1, profile: legacy })
    let record = await play(page, mobile ? 'hunt' : 'style', mobile)
    assert.deepEqual(record.profile.scores.slice(0, 6), legacy.scores)
    assert.equal((await client.put(1, legacy)).status(), 409)
    await page.reload()
    await expect(page.locator('.fl-go').first()).toBeEnabled()
    assert.deepEqual(await client.read(), record)
    if (mobile) {
      const replay = await play(page, 'race', mobile)
      assert.deepEqual(replay.profile.scores.slice(6), record.profile.scores.slice(6))
      record = replay
    }
    users.push({ name, mobile, record, credential })
    assert.deepEqual(errors, [])
    await context.close()
  }
  await runtime.stop()
  runtime = await start(dir, false)
  for (const { name, mobile, record, credential } of users) {
    const { page, context, errors } = await device(browser, !mobile, credential)
    await page.getByRole('button', { name: '使用通行密钥登录' }).click()
    await expect(page.locator('.account strong')).toHaveText(name)
    await open(page, !mobile)
    assert.deepEqual(await (await api(page)).read(), record)
    assert.deepEqual(errors, [])
    console.log(name, 'D1 restart and second browser verified', record.revision)
    await context.close()
  }
} finally {
  await browser.close()
  await runtime?.stop()
  rmSync(dir, { recursive: true, force: true })
}
