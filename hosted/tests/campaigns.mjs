import assert from 'node:assert/strict'
import { test } from 'node:test'
import { rmSync } from 'node:fs'
import { device, register, invite, start, stage, makeDir, chromium } from './runtime.mjs'
import { campaigns } from '../../frontend/tests/arcade/campaigns.mjs'

test('signed-in campaigns from the application center on desktop and phone', {timeout:300000}, async t => {
  stage()
  const dir = makeDir()
  const runtime = await start(dir)
  t.after(async () => { await runtime.stop(); rmSync(dir,{recursive:true,force:true}) })
  const browser = await chromium.launch({executablePath:process.env.HUB_CHROMIUM, args:['--enable-unsafe-swiftshader']})
  t.after(() => browser.close())
  for (const mobile of [false,true]) {
    const {page,context,errors} = await device(browser, mobile)
    page.setDefaultTimeout(20000)
    await page.getByRole("button", {name: "注册账号"}).waitFor()
    assert.equal(await page.locator('article[data-app]').count(), 0)
    await register(page, mobile ? '雾港乙' : '雪山甲', await invite(runtime.db))
    page.on('response', r => { if (r.status() >= 400) errors.push(new URL(r.url()).pathname + ' ' + r.status()) })
    try {
      await campaigns(page, {guest:false, mobile, shots:process.env.HUB_ARCADE_SHOTS})
      assert.deepEqual(errors, [])
    } finally {
      if (errors.length) console.error(errors)
      await context.close()
    }
  }
})
