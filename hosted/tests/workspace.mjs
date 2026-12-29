// Run separately after hosted build. The test owns localhost:8793 and a disposable D1.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { stage, makeDir, start, device, invite, register, chromium, expect, origin } from './runtime.mjs'
import { collect } from '../src/news.mjs'

const workspace = '/api/atlas/workspace'
const link = (page, name) => page.getByRole('link', { name, exact: true }).click()
const button = (page, name) => page.getByRole('button', { name, exact: true })
const frame = page => page.frameLocator('.atlas-frame')
const now = Date.now()
async function mockFeed(url) {
  const aws = url.includes('aws.amazon.com')
  if (url.includes('blog.google')) return new Response(null, {status: 503})
  const root = aws ? 'https://aws.amazon.com/blogs/machine-learning/' : 'https://deepmind.google/blog/'
  const titles = aws ? ['Breaking · 新版推理工具发布（合成）', '工程实践 · 构建模型评测流程（合成）']
    : ['Research · Synthetic benchmark（合成）', 'Rumor · 测试标题（合成）']
  const items = titles.map((title, i) => '<item><title>' + title + '</title><link>' + root + 'demo-' +
    i + '/</link><pubDate>' + new Date(now - i * 60000).toUTCString() + '</pubDate></item>')
  return new Response('<rss><channel>' + items.join('') + '</channel></rss>', {
    headers: { 'Content-Type': 'application/rss+xml' },
  })
}
async function shot(locator, name) {
  if (process.env.HUB_DEMO_SHOTS === '1')
    await locator.screenshot({ path: '.cache/' + name + '.png', animations: 'disabled', timeout: 15000 })
}
function marker(text) {
  return /ATLAS_SAMPLE_47|list_cards|service(?:\/|%2f)cards\.py|尚未验证/i.test(text)
}
test('authenticated news and isolated workspace', {timeout: 240000}, async t => {
  stage()
  const dir = makeDir()
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const report = resolve(dir, 'browser.json')
  execFileSync(process.platform === 'win32' ? 'python' : 'python3',
    ['-I', '-S', '../tools/atlas/tests/browser_report.py', report])
  const { db, stop } = await start(dir)
  t.after(stop)
  const browser = await chromium.launch({ executablePath: process.env.HUB_CHROMIUM,
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] })
  t.after(() => browser.close())
  const {page, context, errors} = await device(browser)
  page.setDefaultTimeout(20000)
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.setViewportSize({width:1440, height:900})
  for (const path of ['/api/news', workspace]) assert.equal((await page.request.get(origin+path)).status(),401)
  for (const path of ['/atlas-workspace.html','/atlas/main.ts','/tools/atlas/scan.py'])
    assert.equal((await page.request.get(origin+path)).status(),404)
  // Simulate a previous edition left on disk. The default build must never expose it.
  await collect(db, now, mockFeed)
  await register(page, '晴空样例', await invite(db))
  const req = page.request
  const tag = (await (await req.get(origin+'/api/auth/session')).json()).sessionTag
  const headers = {'X-Hub-Session':tag, Origin:origin, 'Sec-Fetch-Site':'same-origin'}
  assert.equal((await req.get(origin+workspace,{headers})).status(),403)
  for (const path of [workspace, '/api/news']) {
    assert.equal((await req.post(origin+path, {headers,data:{}})).status(),404)
    assert.equal((await req.get(origin+path+'?x=1',{headers})).status(),404)
    assert.equal((await req.get(origin+path, {headers:{...headers,'Sec-Fetch-Site':'cross-site'}})).status(),403)
  }
  const requests = []
  const leaking = []
  page.on('request', r => {
    const path = new URL(r.url()).pathname
    requests.push(path)
    if (marker(JSON.stringify([r.url(),r.headers(),r.postData()]))) leaking.push('request')
    if (r.frame() !== page.mainFrame() && path !== workspace) leaking.push('frame request')
  })
  page.on('websocket', () => leaking.push('socket'))
  await link(page, '进入应用中心')
  await link(page, '阅读新闻')
  const bulletin = page.locator('.bulletin')
  await expect(bulletin).toContainText('未启用 AI 摘要')
  await expect(bulletin).toContainText('定时采集已关闭')
  await expect(bulletin).toContainText('当前没有提供真实新闻')
  await expect(bulletin).not.toContainText(/合成|每天|HUB_NEWS|08:00/)
  await expect(bulletin.locator('li,a')).toHaveCount(0)
  const refresh = page.waitForResponse(r=>r.url()===origin+'/api/news')
  await button(page,'重新读取').click()
  assert.deepEqual(await (await refresh).json(), { enabled:false, day:null, checked:null, sources:[], items:[] })
  await shot(bulletin, 'bulletin')
  await link(page, '应用中心')
  const ready = page.waitForResponse(r=>r.url()===origin+workspace)
  const begin = performance.now()
  await link(page, '打开星图')
  const response = await ready
  assert.equal(response.status(),200)
  assert.match(response.headers()['content-security-policy'],/sandbox allow-scripts;.*connect-src 'none'/)
  assert.match(response.headers()['cache-control'],/no-store/)
  const f = frame(page)
  await expect(f.getByRole('heading',{name:'Code Atlas'})).toBeVisible()
  await expect(button(f, '自由飞行')).toBeVisible()
  t.diagnostic('First flight control ready in ' + Math.round(performance.now()-begin) + ' ms')
  await shot(page.locator('.atlas-frame'), 'cosmos')
  const {verifyAtlas} = await import('./isolation.mjs')
  await verifyAtlas(page, f, readFileSync(report))
  await shot(page.locator('.atlas-frame'), 'evidence')
  assert.equal(await page.evaluate(()=>document.querySelector('iframe').contentDocument),null)
  assert.equal(await page.evaluate(async()=> (await navigator.serviceWorker.getRegistrations()).length),0)
  assert.equal(marker(JSON.stringify(await context.storageState({indexedDB:true}))),false)
  assert.equal(marker(await page.evaluate(()=>JSON.stringify([sessionStorage,history.state,location.href]))),false)
  const old = page.frames().find(f=>f.url()===origin+workspace)
  await link(page,'应用中心')
  await expect.poll(()=>old.isDetached()).toBe(true)
  await link(page,'打开星图')
  await expect(f.locator('#task')).toBeVisible()
  await expect(f.locator('#task')).not.toHaveValue(/list_cards/)
  // Hit the per-isolate read bound without affecting logout or the next account.
  let limited = false
  for (let i=0; i<61; i++) {
    const r = await req.get(origin+'/api/news',{headers})
    if (r.status()===429) { limited=true; break }
    assert.equal(r.status(),200)
  }
  assert(limited)
  const peer = await context.newPage()
  await peer.goto(origin)
  await button(peer,'退出登录').click()
  await expect(page.locator('.atlas-frame')).toHaveCount(0)
  await expect(peer.locator('.account')).toHaveCount(0)
  await peer.close()
  await page.bringToFront()
  await register(page,'蓝天样例',await invite(db))
  await expect(f.locator('#task')).toBeVisible()
  await expect(f.locator('#task')).not.toHaveValue(/list_cards/)
  await expect(f.locator('body')).not.toContainText('service/cards.py')
  await button(page,'退出登录').click()
  await expect(page.locator('.atlas-frame')).toHaveCount(0)
  assert.equal((await req.get(origin+workspace)).status(),401)
  assert.deepEqual(requests.filter(p=>p.startsWith('/api/ai/')),[])
  assert.deepEqual(leaking,[])
  assert.deepEqual(errors,[])
  await context.close()
  const mobile = await device(browser,true)
  const phone = mobile.page
  phone.setDefaultTimeout(20000)
  await phone.emulateMedia({reducedMotion:'reduce'})
  await register(phone, '飞行样例', await invite(db))
  await link(phone,'进入应用中心')
  await link(phone,'阅读新闻')
  await expect(phone.locator('.bulletin')).toContainText('当前没有提供真实新闻')
  await expect(phone.locator('.bulletin li, .bulletin a')).toHaveCount(0)
  await link(phone,'应用中心')
  await link(phone,'打开星图')
  const screen = frame(phone)
  for (const width of [390,320]) {
    await phone.setViewportSize({width,height:844})
    await expect(button(screen,'自由飞行')).toBeVisible({timeout:20000})
    await expect.poll(()=>screen.locator('body').evaluate(el=>el.scrollWidth <= innerWidth + 1)).toBe(true)
    await expect.poll(()=>phone.evaluate(()=>document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
    await button(screen,'自由飞行').tap()
    await screen.locator('[data-flight="true"]').waitFor()
    if (width === 390) await shot(phone.locator('.atlas-frame'), 'mobile')
    await button(screen,'环绕观察').tap()
    await screen.locator('[data-flight="false"]').waitFor()
  }
  assert.deepEqual(mobile.errors,[])
  await mobile.context.close()
})

test('isolated opt-in rehearsal shows synthetic titles only in the test environment', {timeout:120000}, async t => {
  stage('.cache/rss-browser', true)
  const dir = makeDir()
  t.after(() => rmSync(dir, {recursive:true,force:true}))
  const {db,stop} = await start(dir,true,{bundle:'.cache/rss-browser/worker.js'})
  t.after(stop)
  const browser = await chromium.launch({executablePath:process.env.HUB_CHROMIUM})
  t.after(()=>browser.close())
  const {page,context,errors} = await device(browser)
  await page.emulateMedia({reducedMotion:'reduce'})
  await register(page, '新闻样例',await invite(db))
  await link(page,'进入应用中心')
  await link(page,'阅读新闻')
  const panel = page.locator('.bulletin')
  await expect(panel).toContainText('暂无可读标题')
  await expect(panel).not.toContainText('定时采集已关闭')
  await collect(db, now, mockFeed)
  await button(page,'重新读取').click()
  await expect(panel.locator('li')).toHaveCount(4)
  await expect(panel).toContainText('未启用 AI 摘要')
  await expect(panel).toContainText('部分来源')
  await expect(panel).toContainText('提及传闻')
  await expect(panel).toContainText('突发')
  assert((await panel.locator('li').allInnerTexts()).every(title=>title.includes('合成')))
  await button(page,'研究').click()
  await expect(panel.locator('li')).toHaveCount(2)
  assert.deepEqual(errors,[])
  await context.close()
})
