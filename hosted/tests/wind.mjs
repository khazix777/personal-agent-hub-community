// Run after npm run build from hosted: node --test tests/wind.mjs
// The training drills step the display clock. Inputs still go through Chromium
// and the unmodified production component. Verify impacts by HP and combo damage.
import assert from 'node:assert/strict'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import saves from '../../frontend/tests/arcade/campaign-saves.json' with { type:'json' }
import { chromium, device, expect, invite, makeDir, origin, register, stage, start } from './runtime.mjs'

function clock() {
  const raf = requestAnimationFrame.bind(window), cancel = cancelAnimationFrame.bind(window)
  const frames = new Map()
  let id = 1000000, t = 1000
  document.addEventListener('click', () => {
    window.requestAnimationFrame = cb => { frames.set(++id, cb); return id }
    window.cancelAnimationFrame = n => { if (!frames.delete(n)) cancel(n) }
  }, { capture: true, once: true })
  window.advance = async count => {
    for (let i = 0; i < count; i++) {
      const callbacks = [...frames.values()]
      frames.clear()
      for (const fn of callbacks) fn(t)
      t += 16.6667
      await Promise.resolve()
    }
    return Number(document.querySelector('.cw-hud.cpu').dataset.hp)
  }
  window.restoreClock = () => {
    window.requestAnimationFrame = raf
    window.cancelAnimationFrame = cancel
    for (const fn of frames.values()) raf(fn)
    frames.clear()
  }
}

const advance = (p, n) => p.evaluate(count => window.advance(count), n)
// Count through impact freezes too. A command has to land before the window closes.
const impact = async (p, hp) => {
  const actual = await p.evaluate(async hp => {
    for (let n = 0; n < 32; n++) if (await window.advance(1) === hp) return hp
    return document.querySelector('.cw-lab').textContent
  }, hp)
  assert.equal(actual, hp)
}
const shot = async (p, name) => {
  if (process.env.HUB_ARCADE_SHOTS) await p.screenshot({ path: join(process.env.HUB_ARCADE_SHOTS, name + '.png') })
}

async function keyboard(p) {
  const motion = async key => {
    await p.keyboard.down('ArrowDown')
    await advance(p, 1)
    await p.keyboard.down('ArrowRight')
    await advance(p, 1)
    await p.keyboard.up('ArrowDown')
    await p.keyboard.press(key)
    await p.keyboard.up('ArrowRight')
  }
  await p.keyboard.press('KeyJ')
  await impact(p, 962)
  await p.keyboard.press('KeyU')
  await impact(p, 888)
  await motion('KeyJ')
  await impact(p, 803)
  await expect(p.locator('.cw-hint.done')).toContainText('197')
  await shot(p, 'wind-keyboard')
  const button = await p.locator('.cw-sequence button').boundingBox()
  for (let i = 0; i < 2; i++) await p.mouse.click(button.x + 12, button.y + 12)
  await expect(p.locator('.cw-sequence button')).toContainText('穿云')
  await p.keyboard.press('KeyU')
  await impact(p, 916)
  await motion('KeyJ')
  await impact(p, 817)
  await motion('KeyU')
  await impact(p, 586)
  await expect(p.locator('.cw-hint.done')).toContainText('414')
  const click = async label => {
    const box = await p.getByRole('button', { name: label, exact: true }).boundingBox()
    await p.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  }
  for (const [code, hp] of [['KeyK', 952], ['KeyI', 904]]) {
    await click('重置')
    await p.keyboard.press(code)
    await impact(p, hp)
  }
  await click('木桩')
  await p.keyboard.press('KeyJ')
  assert.equal(await advance(p, 8), 1000)
  await expect(p.locator('.cw-hint')).toContainText('被防住')
  await click('重置')
  await p.keyboard.press('KeyO')
  await expect(p.getByRole('button', { name: '站防' })).toBeVisible()
  assert.ok(await advance(p, 20) < 1000)
}

async function touch(p) {
  const cdp = await p.context().newCDPSession(p)
  const dial = await p.locator('[data-stick]').boundingBox()
  const lp = await p.locator('.wind-buttons [data-key=lp]').boundingBox()
  const point = (x, y) => ({ x: dial.x + dial.width * (.5 + x), y: dial.y + dial.height * (.5 + y), id: 1 })
  const move = (type, ...touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
  await move('touchStart', point(0, .38))
  await advance(p, 1)
  await move('touchMove', point(.26, .26))
  await advance(p, 1)
  await move('touchMove', point(.38, 0))
  await move('touchStart', point(.38, 0), { x:lp.x + lp.width / 2, y:lp.y + lp.height / 2, id:2 })
  await move('touchEnd')
  await impact(p, 888)
  await expect(p.locator('.cw-readout')).toContainText('燧火')
  await expect(p.locator('.cw-readout')).toContainText('112')
  await shot(p, 'wind-touch')
  await cdp.detach()
}

test('Wind uses two active atlases, preserves the forge and separates local controls from the account', {timeout:180000}, async t => {
  stage()
  const dir = makeDir(), rt = await start(dir)
  t.after(async () => { await rt.stop(); rmSync(dir, {recursive:true, force:true}) })
  const browser = await chromium.launch({ executablePath: process.env.HUB_CHROMIUM, args:['--enable-unsafe-swiftshader'] })
  t.after(() => browser.close())
  const url = origin + '/api/arcade/prism'
  for (const mobile of [false, true]) {
    const { page:p, context, errors } = await device(browser, mobile)
    p.setDefaultTimeout(15000)
    if (!mobile) await p.setViewportSize({width:1600,height:840})
    const load = [], writes = []
    p.on('request', req => {
      const path = new URL(req.url()).pathname
      if (/\/assets\/f[0-5]-/.test(path)) load.push(path.slice(8,10))
      if (req.method() === 'PUT' && req.url() === url) writes.push(path)
    })
    const hit = el => mobile ? el.tap() : el.click()
    const button = name => hit(p.getByRole('button', { name }))
    await register(p, mobile ? '练习玩家乙' : '练习玩家甲', await invite(rt.db))
    const {sessionTag} = await (await p.request.get(origin+'/api/auth/session')).json()
    const headers = {Origin:origin,'X-Hub-Session':sessionTag}
    const read = async () => (await p.request.get(url, {headers})).json()
    assert.deepEqual(await read(), {revision:0,profile:null})
    const profile = {...saves.prism.profile, sound:false}
    assert.equal((await p.request.put(url, {headers,data:{revision:0,profile}})).status(), 200)
    await hit(p.getByRole('link',{name:'进入应用中心'}))
    await hit(p.locator('article[data-app=prism] a'))
    await expect(p.locator('.cw-lobby')).toBeVisible()
    await shot(p, mobile ? 'wind-phone' : 'wind-desktop')
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
    assert.deepEqual(load, [])
    for (const level of ['宗师','争锋','习武']) {
      await button(level)
      await expect(p.getByRole('button',{name:level})).toHaveAttribute('aria-pressed','true')
    }
    await button(/连招训练/)
    await p.evaluate(clock)
    await button(/开始训练/)
    await p.waitForFunction(() => document.querySelector('.cw-arena')?.dataset.state === 'live', null, {polling:30})
    assert.deepEqual(load.slice().sort(), ['f0','f3'])
    assert.equal(await advance(p, 1), 1000)
    if (mobile) await touch(p)
    else await keyboard(p)
    await p.evaluate(() => window.restoreClock())
    await button('暂停')
    await button('返回选人')
    await button('设置')
    const key = p.locator('[data-bind=lp]')
    await expect(key).toContainText('J')
    await hit(key)
    await p.keyboard.press('KeyL')
    await expect(key).toContainText('L')
    await button('完成')
    await p.reload()
    await button('设置')
    await expect(key).toContainText('L')
    await button('恢复默认键位')
    await button('完成')
    await button('合成竞技')
    await expect(p.locator('.pf-top')).toBeVisible()
    await expect(p.locator('.cw-lobby')).toHaveCount(0)
    await p.reload()
    await expect(p.locator('.pf-top')).toBeVisible()
    await button('街机格斗')
    await expect(p.locator('.cw-lobby')).toBeVisible()
    await expect(p.locator('.pf-top')).toHaveCount(0)
    if (!mobile) {
      // Fail one local asset request. A retry must start a fresh, playable round.
      await p.route(/\/assets\/f0-[0-9a-f]{8}\.webp$/, route => route.fulfill({status:503}), {times:1})
      await button(/开始对战/)
      const arena = p.locator('.cw-arena')
      await expect(arena).toHaveAttribute('data-state', 'failed')
      await button('重试')
      await expect(arena).toHaveAttribute('data-state', 'live', {timeout:15000})
      await button('暂停')
      await button('返回选人')
    }
    assert.deepEqual(writes, [])
    assert.deepEqual(await read(), {revision:1,profile})
    assert.deepEqual(errors, [])
    await context.close()
  }
})
