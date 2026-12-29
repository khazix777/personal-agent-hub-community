// Offline browser rehearsal of one owner-reviewed edition in a temporary local Worker.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, rmSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { start, makeDir, device, invite, register, chromium, expect, origin } from './runtime.mjs'
import { readEdition, stageNews } from '../stage-news.mjs'

test('authenticated readers receive exactly the reviewed titles in the static build', {timeout:120000}, async t => {
  const panelFile = '/src/modules/bulletin/News.vue'
  if (!readFileSync('.cache/web' + panelFile).equals(readFileSync('../frontend' + panelFile))) {
    execFileSync(process.execPath,['build.mjs'])
  }
  const raw = readEdition()
  const bundle = stageNews(raw,process.env.HUB_NEWS_SNAPSHOT_SHA256)
  const rows = JSON.parse(raw).items
  const dir = makeDir()
  t.after(() => {
    rmSync(dir,{recursive:true,force:true})
    rmSync(bundle,{recursive:true,force:true})
  })
  let outbound = 0
  const {db,stop} = await start(dir,true,{bundle:bundle + '/worker.js',outbound:() => {
    outbound++
    return new Response(null,{status:403})
  }})
  t.after(stop)
  const browser = await chromium.launch({executablePath:process.env.HUB_CHROMIUM})
  t.after(() => browser.close())
  for (const [width,height] of [[1440,900],[390,844],[320,720]]) {
    const {page,context,errors} = await device(browser,width<500)
    await page.setViewportSize({width,height})
    assert.equal((await page.request.get(origin + '/api/news')).status(),401)
    assert.equal((await page.request.get(origin + '/reviewed.json')).status(),404)
    await register(page,'试读账号'+width, await invite(db))
    const link = name => page.getByRole('link',{name,exact:true}).click()
    await link('进入应用中心')
    const start = performance.now()
    await link('阅读新闻')
    const panel = page.locator('.bulletin')
    const list = panel.locator('li')
    await expect(list).toHaveCount(rows.length)
    t.diagnostic(JSON.stringify({width,entries:rows.length,openMs:Math.round(performance.now()-start)}))
    await expect(panel).toContainText('静态快照')
    await expect(panel).toContainText('未启用 AI 摘要')
    await expect(panel).not.toContainText('08:00')
    for (const [i,row] of rows.entries()) {
      const item = list.nth(i)
      await expect(item.locator('a')).toHaveAttribute('href',row.url)
      await expect(item.locator('a')).toHaveAttribute('rel','noopener noreferrer')
      await expect(item.locator('a')).toContainText(row.title)
      await expect(item.locator('strong')).toHaveText(row.source)
      await expect(item.locator('time')).toHaveAttribute('datetime',row.time)
      await expect(item.locator('time')).toContainText(row.source==='GOV.UK'?'更新':'发布')
      await expect(item.locator('time')).toContainText('JST')
    }
    if (rows.some(i => i.source==='GOV.UK')) await expect(panel.locator('.credit')).toContainText('Licence v3.0')
    const ok = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth+1)
    assert.equal(ok,true)
    if (process.env.HUB_DEMO_SHOTS==='1') {
      await panel.screenshot({path:'.cache/news-'+width+'.png',animations:'disabled'})
    }
    const selected = rows[0].source
    await panel.locator('aside button').filter({hasText:selected}).click()
    const count = rows.filter(i=>i.source===selected).length
    await expect(list).toHaveCount(count)
    await Promise.all([page.waitForResponse(r=>r.url().endsWith('/api/news')),panel.getByRole('button',{name:'重新读取'}).click()])
    await expect(list).toHaveCount(count)
    let requests = 0
    page.on('request',r => { if (r.url().endsWith('/api/news')) requests++ })
    await page.evaluate(() => {
      const now = Date.now()
      Date.now = () => now + 31 * 86400000
      document.dispatchEvent(new Event('visibilitychange'))
      Date.now = () => new Date().getTime()
    })
    await expect(panel).toContainText('快照已超过 24 小时')
    await expect(list).toHaveCount(0)
    assert.equal(requests,0)
    await page.getByRole('button',{name:'退出登录'}).click()
    await expect(panel).toHaveCount(0)
    assert.equal((await page.request.get(origin+'/api/news')).status(),401)
    assert.deepEqual(errors,[])
    await context.close()
  }
  assert.equal(outbound,0)
  assert.equal(await db.prepare('SELECT count(*) FROM news_cache').first('count(*)'),0)
})
