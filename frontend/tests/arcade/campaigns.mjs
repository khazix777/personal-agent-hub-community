// Real Vue routes and controls on both the signed-in and browser-only surfaces.
import assert from 'node:assert/strict'
import { expect } from '@playwright/test'
import { join } from 'node:path'

// Exercise touch synthesis in Chromium, including its click after a short drag.
async function touchPause(page) {
  const session = await page.context().newCDPSession(page)
  const game = page.locator('.tb-game')
  const pause = page.locator('.tb-pause')
  const touch = (type, x, y) => session.send('Input.dispatchTouchEvent', {
    type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
  })
  try {
    const { width, height } = page.viewportSize()
    const x = Math.round(width / 2), y = Math.round(height * .65)
    await touch('touchStart', x, y)
    await touch('touchMove', x, y - 75)
    await touch('touchEnd')
    await expect(game).toHaveAttribute('data-action', 'jump')
    // No second tap to rescue a suppressed synthetic click.
    await pause.tap()
    await expect(game).toHaveAttribute('data-state', 'pause')
    await page.getByRole('button', {name:'继续奔跑'}).tap()
    await expect(game).toHaveAttribute('data-state', 'play')
    const box = await pause.boundingBox()
    const edge = Math.round(box.x), mid = Math.round(box.y + box.height / 2)
    await touch('touchStart', edge + 3, mid)
    await touch('touchMove', edge - 3, mid)
    await touch('touchEnd')
    const distance = await game.getAttribute('data-distance')
    await expect(game).not.toHaveAttribute('data-distance', distance)
    await expect(game).toHaveAttribute('data-state', 'play')
    console.log('PASS upward swipe + first pause tap, resume, drag off pause remains in play')
  } finally {
    await session.detach()
  }
}

export async function campaigns(page, { guest, mobile, shots }) {
  const origin = new URL(page.url()).origin
  page.setDefaultTimeout(20000)
  await page.bringToFront()
  const hit = locator => mobile ? locator.tap() : locator.click()
  const button = name => page.getByRole('button', { name })
  const shot = async name => {
    if (shots) await page.screenshot({ path: join(shots, (guest ? 'guest' : 'worker') +
      (mobile ? '-phone-' : '-desktop-') + name + '.png'), animations: 'disabled' })
  }
  const checkWidth = async id => {
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    assert(overflow <= 1, id + ' horizontal overflow: ' + overflow)
  }
  if (!guest) await hit(page.getByRole('link', {name: '进入应用中心'}))
  const card = id => page.locator((guest ? 'a' : 'article') + '[data-app="' + id + '"]' + (guest ? '' : ' a'))
  await expect(card('ebbwatch')).toBeVisible()
  await checkWidth('catalog')
  await shot('catalog')
  for (const id of ['ebbwatch', 'prism', 'tidebound', 'frostline']) {
    await hit(card(id))
    if (id === 'prism') {
      await expect(page.locator('.cw-lobby')).toBeVisible()
      await checkWidth('wind')
      await shot('wind')
      if (guest) {
        await hit(button(/连招训练/))
        await hit(button(/开始训练/))
        await expect(page.locator('.cw-arena')).toHaveAttribute('data-state', 'live', {timeout: 15000})
        await hit(page.locator('.wind-buttons [data-key=lp]'))
        await expect(page.locator('.cw-readout')).toContainText('伤害 38')
        await checkWidth('wind training')
        await hit(button(/^暂停$/))
        await hit(button(/^返回选人$/))
      }
      await hit(button(/^合成竞技$/))
      await expect(page.locator('.cw-lobby')).toHaveCount(0)
    }
    const setting = id === 'ebbwatch' ? button('简化动态') : id === 'tidebound'
      ? page.locator(".tb-row").filter({ hasText: "音效" }).getByRole("button") : button(/^音效/)
    const open = async () => {
      if (id === 'tidebound') await hit(button(/^设置$/))
      await expect(setting).toBeVisible()
    }
    await open()
    await checkWidth(id)
    const next = (await setting.getAttribute('aria-pressed')) === 'true' ? 'false' : 'true'
    const save = guest ? null : page.waitForResponse(r => r.url() === origin + '/api/arcade/' + id &&
      r.request().method() === 'PUT')
    await hit(setting)
    await expect(setting).toHaveAttribute('aria-pressed', next)
    if (save) assert.equal((await save).status(), 200)
    else assert(await page.evaluate(id => !!localStorage.getItem('hub-guest:' + id), id))
    await page.reload()
    await open()
    await expect(setting).toHaveAttribute('aria-pressed', next)
    if (id === 'tidebound') await hit(button(/^关闭$/))
    if (id === 'ebbwatch') {
      await hit(button(/^启程/))
      await hit(button(/^进入战场/))
      await expect(page.locator('.ew-war canvas').first()).toBeVisible()
      // A turn differs from an ordinary setting: the command is replayed on load.
      const saved = guest ? null : page.waitForResponse(r => {
        const req = r.request()
        return r.url() === origin + '/api/arcade/ebbwatch' && req.method() === 'PUT' &&
          req.postDataJSON().profile.orders.length === 1
      })
      await hit(button(/^防守 ·/))
      if (saved) assert.equal((await saved).status(), 200)
      else await page.waitForFunction(() =>
        JSON.parse(localStorage.getItem('hub-guest:ebbwatch')).profile.orders.length === 1)
      await page.reload()
      await expect(page.getByRole('heading', { name: '守夜暂停' })).toBeVisible()
      await hit(button('继续战斗'))
    } else if (id === 'prism') {
      await hit(button(/^挑战第/))
      await expect(page.locator('.duel canvas')).toBeVisible()
      await hit(page.locator('.duel [data-key]').first())
    } else if (id === 'tidebound') {
      await hit(button(/^开始奔跑$/))
      await expect(page.locator('.tb-game')).not.toHaveAttribute('data-distance', '0')
      if (mobile) await touchPause(page)
      else await page.keyboard.press('ArrowUp')
    } else {
      await hit(button(/^开始速降/))
      await expect(page.locator('.fl-hud')).toBeVisible()
      await expect(page.locator('.fl-hud')).not.toHaveAttribute('data-station', '0')
      await page.keyboard.press('Space')
    }
    await checkWidth(id + ' play')
    await shot(id)
    await hit(button(/^暂停/))
    if (id === 'tidebound') await expect(page.locator('.tb-game')).toHaveAttribute('data-state', 'pause')
    await page.goto(origin + (guest ? '/' : '/apps'))
    await expect(card(id)).toBeVisible()
    console.log('PASS', guest ? 'guest' : 'account', mobile ? 'phone' : 'desktop', id, 'settings, reload, play, pause')
  }
}
