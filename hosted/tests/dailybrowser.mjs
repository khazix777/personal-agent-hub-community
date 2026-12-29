// From hosted/ after building the UI: node --test tests/dailybrowser.mjs
// All articles, identities and D1 rows are synthetic and confined to this run.
import test from 'node:test'
import assert from 'node:assert/strict'
import { rmSync } from 'node:fs'
import { start, makeDir, device, invite, register, chromium, expect, origin } from './runtime.mjs'
import { stageDaily } from './dailystage.mjs'
import { runDaily } from '../src/daily.mjs'

const api = origin + '/api/news'
const labels = { techxplore: 'TechXplore.com', govuk: 'GOV.UK', mit: 'MIT News' }
const fixtures = {
  techxplore: ['【合成】AI tools for engineering', 'https://techxplore.com/news/2026-03-sample-tools.html'],
  govuk: ['【合成】AI policy consultation', 'https://www.gov.uk/government/news/sample-policy'],
  mit: ['【合成】AI research on synthetic data', 'https://news.mit.edu/2026/sample-study'],
}
const iso = ms => new Date(ms).toISOString().slice(0, 19) + 'Z'
const jst = time => new Date(Date.parse(time) + 9 * 3600000).toISOString().slice(0, 16).replace('T', ' ') + ' JST'
function feed(id, time) {
  const [title, url] = fixtures[id]
  const xml = id === 'govuk'
    ? '<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>' + title + '</title><link href="' +
      url + '"/><published>2020-01-01T00:00:00Z</published><updated>' + time + '</updated></entry></feed>'
    : '<rss version="2.0"><channel><item><title>' + title + '</title><link>' + url +
      '</link><pubDate>' + time + '</pubDate></item></channel></rss>'
  return new Response(xml, { headers: { 'Content-Type': 'application/xml' } })
}

async function edition(page, action) {
  const [response] = await Promise.all([page.waitForResponse(r => r.url() === api), action()])
  assert.equal(response.status(), 200)
  assert.match(response.headers()['cache-control'], /no-store/)
  const result = await response.json()
  assert.equal(result.mode, 'daily')
  assert.equal(result.items.length, 3)
  assert.equal(result.sources.length, 3)
  return result
}

async function checkArticle(panel, row) {
  const entry = panel.locator('li').filter({ hasText: row.title })
  await expect(entry).toHaveCount(1)
  await expect(entry.locator('strong')).toHaveText(labels[row.source])
  await expect(entry.locator('a')).toHaveAttribute('href', row.url)
  await expect(entry.locator('a')).toHaveAttribute('rel', 'noopener noreferrer')
  await expect(entry.locator('time')).toHaveAttribute('datetime', row.time)
  await expect(entry.locator('time')).toHaveText((row.source === 'govuk' ? '更新 ' : '发布 ') + jst(row.time))
  return entry
}

test('daily build: snapshot, shared refresh, failure history and logout at three widths', { timeout: 120000 }, async t => {
  const bundle = stageDaily(t, 'all', true) + '/worker.js'
  const dir = makeDir()
  let outbound = 0
  const { db, stop } = await start(dir, true, { bundle, dailyPlan: 'all', outbound: () => {
    outbound++
    return new Response(null, { status: 403 })
  } })
  t.after(async () => {
    await stop()
    rmSync(dir, { recursive: true, force: true })
  })
  const browser = await chromium.launch({ executablePath: process.env.HUB_CHROMIUM, args: ['--disable-background-networking'] })
  t.after(() => browser.close())
  const readers = []
  for (const [width, height] of [[1440, 900], [390, 844], [320, 720]]) {
    const { page, context, errors } = await device(browser, width < 500)
    await page.setViewportSize({ width, height })
    assert.equal((await page.request.get(api)).status(), 401)
    assert.equal((await page.request.get(origin + '/reviewed.json')).status(), 404)
    await register(page, '试读账号' + width, await invite(db))
    assert.equal((await page.request.get(api)).status(), 401) // no session tag
    assert.equal((await page.request.get(api + '?refresh=1')).status(), 404)
    assert.equal((await page.request.post(api)).status(), 404)
    const reads = []
    page.on('request', r => { if (r.url().startsWith(api)) reads.push([r.method(), r.url()]) })
    await page.getByRole('link', { name: '进入应用中心', exact: true }).click()
    const before = performance.now()
    const snapshot = await edition(page, () => page.getByRole('link', { name: '阅读新闻', exact: true }).click())
    const panel = page.locator('.bulletin')
    await expect(panel.locator('li')).toHaveCount(3)
    t.diagnostic(JSON.stringify({ width, openMs: Math.round(performance.now() - before) }))
    await expect(panel).toContainText('每日分源检查')
    await expect(panel).toContainText('未启用 AI 摘要')
    await expect(panel.locator('.credit')).toContainText('Open Government Licence v3.0')
    assert.ok(snapshot.fallbackChecked)
    for (const source of snapshot.sources) {
      assert.equal(source.status, 'waiting')
      assert.equal(source.origin, 'snapshot')
      const control = panel.locator('aside button').filter({ hasText: labels[source.id] })
      await expect(control).toContainText('等待首次检查')
      await expect(control).toContainText('计划 08:' + ({ techxplore: '00', govuk: '03', mit: '07' })[source.id] + ' JST')
    }
    for (const row of snapshot.items) {
      assert.match(row.title, /^AI demo [012]$/)
      await expect(await checkArticle(panel, row)).toContainText('静态回退')
    }
    const reload = () => edition(page, () => panel.getByRole('button', { name: '重新读取' }).click())
    readers.push({ page, context, width, panel, reads, errors, reload })
  }
  assert.equal(await db.prepare('SELECT count(*) FROM news_daily').first('count(*)'), 0)

  const today = Date.now() - 1000
  const prior = today - 86400000
  const times = { techxplore: iso(today - 10000), govuk: iso(today - 20000), mit: iso(prior - 30000) }
  assert.equal(await runDaily(db, 'techxplore', today, async () => feed('techxplore', times.techxplore)), 'ok')
  for (const { panel, reload } of readers) {
    const mixed = await reload()
    assert.equal(mixed.sources.filter(s => s.origin === 'snapshot').length, 2)
    const fresh = await checkArticle(panel, { source: 'techxplore', title: fixtures.techxplore[0],
      url: fixtures.techxplore[1], time: times.techxplore })
    await expect(fresh).not.toContainText('静态回退')
    await expect(panel.locator('li').filter({ hasText: '静态回退' })).toHaveCount(2)
  }

  // Simulate a real day boundary without changing the browser or Worker clock.
  assert.equal(await runDaily(db, 'mit', prior, async () => feed('mit', times.mit)), 'ok')
  assert.equal(await runDaily(db, 'mit', today, async () => new Response(null, { status: 503 })), 'failed')
  assert.equal(await runDaily(db, 'govuk', today, async () => feed('govuk', times.govuk)), 'ok')
  for (const { page, context, width, panel, reads, errors, reload } of readers) {
    const updated = await reload()
    assert.equal(updated.fallbackChecked, null)
    assert.ok(updated.sources.every(s => s.origin === 'daily'))
    await expect(panel).toContainText('部分来源未能更新')
    await expect(panel).not.toContainText('静态回退')
    await expect(panel).not.toContainText('AI demo')
    for (const row of updated.items) {
      assert.deepEqual([row.title, row.url, row.time], [...fixtures[row.source], times[row.source]])
      const entry = await checkArticle(panel, row)
      if (row.source === 'mit') await expect(entry).toContainText('历史标题')
      else await expect(entry).not.toContainText('历史标题')
    }
    const status = panel.locator('aside button').filter({ hasText: labels.mit })
    await expect(status).toContainText('更新失败')
    await expect(status).toContainText('上次成功 ' + jst(iso(prior)))
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
    await panel.getByRole('button', { name: '政策', exact: true }).click()
    await expect(panel.locator('li')).toHaveCount(1)
    await expect(panel.locator('li strong')).toHaveText(labels.govuk)
    await panel.getByRole('button', { name: '全部', exact: true }).click()
    if (width < 500) await panel.getByRole('combobox', { name: '来源' }).selectOption('mit')
    else await status.click()
    await expect(panel.locator('li')).toHaveCount(1)
    await expect(panel.locator('li strong')).toHaveText(labels.mit)
    await page.getByRole('button', { name: '退出登录' }).click()
    await expect(panel).toHaveCount(0)
    assert.equal((await page.request.get(api)).status(), 401)
    assert.deepEqual(reads, [['GET', api], ['GET', api], ['GET', api]])
    assert.deepEqual(errors, [])
    await context.close()
  }
  assert.equal(outbound, 0)
  assert.equal(await db.prepare('SELECT count(*) FROM news_daily').first('count(*)'), 3)
  assert.equal(await db.prepare('SELECT count(*) FROM news_cache').first('count(*)'), 0)
})

test('reviewed two-source release distinguishes no new stories, refusal and a paused reader', { timeout: 90000 }, async t => {
  const browser = await chromium.launch({ executablePath: process.env.HUB_CHROMIUM, args: ['--disable-background-networking'] })
  t.after(()=>browser.close())
  const dir = makeDir()
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  let outbound = 0
  for (const plan of ['gov-mit','hold']) {
    const bundle = stageDaily(t,plan,true) + '/worker.js'
    const { db,stop } = await start(dir,plan==='gov-mit',{bundle,dailyPlan:plan,outbound:()=>{
      outbound++
      return new Response(null,{status:403})
    }})
    try {
      const { page,context,errors } = await device(browser,true)
      await page.setViewportSize({width:320,height:720})
      if (plan==='gov-mit') {
        const today = Date.now()-2000
        const stamp = iso(today-86400000)
        assert.equal(await runDaily(db,'mit',today-86400000,()=>feed('mit',stamp)),'ok')
        assert.equal(await runDaily(db,'mit',today,()=>feed('mit',stamp)),'empty')
        assert.equal(await runDaily(db,'govuk',today,()=>new Response(null,{status:403})),'failed')
      }
      await register(page,'本地读者'+(plan==='hold'?'乙':'甲'),await invite(db))
      await page.getByRole('link',{name:'进入应用中心',exact:true}).click()
      await page.getByRole('link',{name:'阅读新闻',exact:true}).click()
      const panel = page.locator('.bulletin')
      await expect(panel).toContainText(plan==='hold'?'自动检查已暂停':'每日分源检查')
      await expect(panel).toContainText('来源拒绝访问，已暂停')
      await expect(panel).toContainText('无新增标题')
      await expect(panel).toContainText(fixtures.mit[0])
      await expect(panel).not.toContainText('计划 08:00')
      if (plan==='hold') await expect(panel).not.toContainText('计划 08:')
      else await expect(panel).toContainText('计划 08:07 JST')
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
      await page.getByRole('button',{name:'退出登录'}).click()
      await expect(panel).toHaveCount(0)
      assert.deepEqual(errors,[])
      await context.close()
    } finally {
      await stop()
    }
  }
  assert.equal(outbound,0)
})
