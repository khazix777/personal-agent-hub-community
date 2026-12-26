import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, rmSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { driveDesktop, driveMobile } from '../../frontend/tests/kart/driving.ts'
import { chromium, device, expect, invite, makeDir, origin, register, stage, start } from './runtime.mjs'

// Measure only the interval from opening the kart entry to returning to the
// catalog. Never record headers, credentials, invitation codes or payloads.
function monitor(page) {
  const platform = { '/api/auth/session': 0, '/api/friends': 0 }
  const other = []
  const assets = []
  page.on('request', (req) => {
    const url = new URL(req.url())
    if (req.method() === 'GET' && url.origin === origin && !url.search) {
      if (Object.hasOwn(platform, url.pathname)) {
        platform[url.pathname]++
        return
      }
      if (/^\/assets\/[\w.-]+\.(js|css)$/.test(url.pathname)) {
        assets.push(req)
        return
      }
    }
    other.push(req.method() + ' ' + url.pathname)
  })
  return { platform, other, assets }
}

async function play(t, browser, db, mobile) {
  const { page, context, errors, credentials } = await device(browser, mobile)
  try {
    page.on('console', (msg) => {
      if (/WebGL: INVALID|THREE.WebGLProgram/.test(msg.text())) errors.push(msg.text())
    })
    const now = Date.now()
    await page.clock.install({ time: now })
    await page.clock.pauseAt(new Date(now + 600000))
    // A direct browser visit must serve the shell but still require a passkey.
    const response = await page.goto(origin + '/apps/kart')
    assert.equal(response.status(), 200)
    await expect(page.getByRole('button', { name: '注册账号' })).toBeVisible()
    await expect(page.locator('.kart')).toHaveCount(0)
    await page.goto(origin)
    await register(page, mobile ? '晴湾车手' : '海风车手', await invite(db))
    assert.ok(await credentials())
    await expect(page.getByRole('status')).toHaveText('服务在线')
    await page.getByRole('link', { name: '进入应用中心' }).click()
    await expect(page.locator('article[data-app="kart"] a')).toHaveAttribute('href', '/apps/kart')

    // Observe actual callback execution without changing scheduling or exposing
    // any game internals. A detached canvas alone would not prove cancellation.
    const frames = await page.evaluateHandle(() => {
      let count = 0
      const request = window.requestAnimationFrame.bind(window)
      window.requestAnimationFrame = (callback) => request((time) => {
        count++
        callback(time)
      })
      return () => count
    })
    const { platform, other, assets } = monitor(page)
    let loaded
    async function capture(name) {
      loaded ??= assets.length
      await page.screenshot({ path: '.cache/kart/' + name + '.png' })
    }
    if (mobile) {
      await driveMobile(page, capture)
      await page.getByRole('button', { name: '返回车库' }).tap()
      await page.getByRole('link', { name: '应用中心', exact: true }).tap()
    } else {
      await driveDesktop(page, capture)
    }
    await expect(page.locator('.kart')).toHaveCount(0)
    await expect(page.getByRole('link', { name: '进入赛场' })).toBeVisible()
    const before = await frames.evaluate((read) => read())
    assert.ok(before >= 8, 'animation frames were observed during play')
    for (let i = 0; i < 3; i++) await page.clock.fastForward(200)
    const after = await frames.evaluate((read) => read())
    assert.equal(after, before, 'frame loop must stop after leaving kart')
    await frames.dispose()

    assert.equal(assets.length, loaded, 'no additional assets while driving')
    const sizes = await Promise.all(assets.map(async (req) => {
      const res = await req.response()
      assert.equal(res?.status(), 200)
      const body = await res.body()
      return { file: new URL(req.url()).pathname, bytes: body.length, gzip: gzipSync(body).length }
    }))
    t.diagnostic(JSON.stringify({ platform, otherRequests: other.length, assets: sizes,
      frames: before, afterExit: after - before }))
    assert.ok(sizes.some((asset) => asset.file.endsWith('.js')))
    assert.ok(sizes.some((asset) => asset.file.endsWith('.css')))
    assert.deepEqual(other, [])
    assert.ok(platform['/api/friends'] <= 2 && platform['/api/auth/session'] <= 2)
    assert.deepEqual(errors, [])
  } finally {
    await context.close()
  }
}

test('local workerd + D1 + WebAuthn kart', { timeout: 360000 }, async (t) => {
  stage()
  mkdirSync('.cache/kart', { recursive: true })
  const dir = makeDir()
  let runtime, browser, outbound = 0
  t.after(async () => {
    await browser?.close()
    await runtime?.stop()
    rmSync(dir, { recursive: true, force: true })
  })
  runtime = await start(dir, true, {
    outbound() {
      outbound++
      return new Response(null, { status: 403 })
    },
  })
  browser = await chromium.launch({
    executablePath: process.env.HUB_CHROMIUM || undefined,
    args: ['--enable-unsafe-swiftshader'],
  })
  await t.test('keyboard drift, triple mini, nitro and five finishers', (sub) =>
    play(sub, browser, runtime.db, false))
  await t.test('portrait, landscape and three-finger drift', (sub) =>
    play(sub, browser, runtime.db, true))
  assert.equal(outbound, 0, 'no worker egress')
})
