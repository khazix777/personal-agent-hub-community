import { chatTests } from './chat.mjs'
import { friendTables } from './friends.mjs'
import { regions } from './eligibility.mjs'
import { personalApi } from './personal.mjs'
import { sharedInvites } from './shared.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { rmSync } from 'node:fs'
import { stage, makeDir, start, device, invite, register, chromium, expect, origin } from './runtime.mjs'

const button = (p, name) => p.getByRole('button', { name }).first()
const click = (p, name) => button(p, name).click()
const link = (p, name) => p.getByRole('link', { name }).first().click()
async function width(p) {
  assert(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    'horizontal page overflow at ' + p.url(),
  )
}
async function api(p) {
  const ctx = p.request
  const user = await (await ctx.get(origin + '/api/auth/session')).json()
  assert.equal(user.role, 'user')
  return async (path, data, id = randomUUID(), extra = {}) => {
    const headers = { 'X-Hub-Session': user.sessionTag, Origin: origin, 'Idempotency-Key': id, ...extra }
    const res = await ctx.fetch(origin + '/api/' + path, {
      headers,
      method: data ? 'POST' : 'GET',
      data,
    })
    assert.match(res.headers()['cache-control'], /no-store/)
    assert(!res.headers()['access-control-allow-origin'])
    return { status: res.status(), body: await res.json() }
  }
}
async function play(page) {
  await expect(page.getByRole('status')).toHaveText('服务在线')
  await expect(page.locator('main a[href^="/apps/"]')).toHaveCount(0)
  await width(page)
  await link(page, '进入应用中心')
  await expect(page.getByRole('article')).toHaveCount(12)
  await width(page)
  await link(page, '进入学习馆')
  await click(page, /学习新词/)
  await click(page, /翻卡/)
  let dropped = false
  await page.route('**/api/japanese/study', async (route) => {
    const response = await route.fetch()
    if (!dropped) {
      dropped = true
      await route.abort('failed')
    } else await route.fulfill({ response })
  })
  await click(page, '记住了')
  await expect(page.getByText(/下次复习/)).toBeVisible()
  assert(dropped)
  await width(page)
  await link(page, '应用中心')
  await link(page, '原五人桌')
  await click(page, '创建五人桌')
  await page.locator('.settlement,.moves button:enabled').first().waitFor({ timeout: 20000 })
  if (!(await page.locator('.settlement').count())) await click(page, /弃牌/)
  await page.locator('.settlement').waitFor({ timeout: 65000 })
  await width(page)
  await link(page, '应用中心')
  await link(page, '进入牌桌')
  await expect(page.locator('.room-list .model-note')).toContainText('P1.1')
  await link(page, '前往入座')
  await click(page, /买入 500/)
  await expect(page.getByText(/等待中 · 下一手入座/)).toBeVisible()
  await width(page)
  await link(page, '应用中心')
  await link(page, '进入桥牌')
  await expect(page.locator('.bridge-setup')).toContainText('B1 · 防守出牌模型')
  await page.locator('.bridge-next select').selectOption('casual')
  await expect(page.locator('.bridge-setup')).not.toContainText('B1')
  await page.locator('.bridge-next select').selectOption('club')
  await page.locator('.bridge-controls select').selectOption('650')
  await page.getByRole('radio', { name: '北家 N' }).check({ force: true })
  await click(page, '发第一副')
  await page.locator('.bridge-bidgrid button:enabled').last().click()
  await click(page, /确认叫牌/)
  await width(page)
  // 7NT guarantees a played board. The real NPC timer and UI handle each legal move.
  for (let n = 0; n < 32; n++) {
    const target = page
      .locator('.bridge-hand button:enabled,.bridge-score,.bridge-notice[role=alert]')
      .first()
    await target.waitFor({ timeout: 13000 })
    assert.equal(await page.locator('.bridge-notice[role=alert]').count(), 0)
    if (await page.locator('.bridge-score').count()) break
    const rev = await page.locator('.bridge').getAttribute('data-rev')
    await target.click()
    await expect(page.locator('.bridge')).not.toHaveAttribute('data-rev', rev)
  }
  await page.locator('.bridge-score').waitFor()
  await page.locator('.bridge-history').first().click()
  await page.locator('.bridge-review').waitFor()
  await width(page)
}

test('workerd + D1 + Chromium', { timeout: 230000 }, async (t) => {
  stage()
  const dir = makeDir()
  let runtime = await start(dir)
  const browser = await chromium.launch({ executablePath: process.env.HUB_CHROMIUM || undefined })
  t.after(async () => {
    await browser.close()
    await runtime.stop()
    rmSync(dir, { recursive: true, force: true })
  })
  const first = await device(browser),
    second = await device(browser, true)
  const a = first.page,
    b = second.page
  await t.test('accessible workspace entry on desktop and mobile', async () => {
    for (const page of [a, b]) {
      await page.emulateMedia({ reducedMotion: 'reduce' })
      const login = button(page, '使用通行密钥登录')
      await expect(login).toBeVisible()
      await expect(page.locator('main')).toContainText('Personal Agent Hub')
      await expect(page.locator('main')).not.toContainText(/扑克|桥牌|[♠♥♦♣]/)
      await width(page)
      await page.keyboard.press('Tab')
      await expect(login).toBeFocused()
      assert.notEqual(await login.evaluate((el) => getComputedStyle(el).outlineStyle), 'none')
      await click(page, '注册账号')
      await expect(page.getByLabel('邀请码')).toBeVisible()
      await width(page)
      assert.equal(await page.evaluate(() => document.getAnimations().length), 0)
      await click(page, '返回登录')
      await page.emulateMedia({ reducedMotion: 'no-preference' })
    }
  })
  const code = await invite(runtime.db)
  await register(a, '练习甲', code)
  await register(b, '练习乙', await invite(runtime.db))
  const A = await api(a),
    B = await api(b)
  await t.test('HTTPS cookie attributes, enrollment, origin and route controls', async () => {
    const cookies = await first.context.cookies()
    const ck = cookies.find((c) => c.name === '__Host-hub')
    assert(ck.httpOnly && ck.secure && ck.sameSite === 'Strict')
    assert.equal(await a.evaluate(() => document.cookie), '')
    assert.equal((await A('auth/begin', { username: '练习丙', invite: code })).status, 403)
    assert.equal((await A('auth/finish', { proof: {} })).status, 401)
    assert.equal(
      (await A('bridge/next', { rev: 0, value: 'club' }, undefined, { Origin: 'https://other.invalid' }))
        .status,
      403,
    )
    assert.equal(
      (await A('bridge/state', undefined, undefined, { 'X-Hub-Session': 'stale' })).status,
      401,
    )
    for (const path of [
      'admin',
      'ai/settings',
      'ai/oauth',
      'updates',
      'debug',
      'shell',
      'git',
      'auth/register',
      'auth/login',
      'local',
      'poker/rooms/test',
    ]) {
      assert.equal((await A(path)).status, 404, path)
    }
    for (const path of [
      '/admin',
      '/.git/config',
      '/.env',
      '/assets/app.js.map',
      '/src/worker.mjs',
      '/docs',
      '/api-docs',
    ]) {
      assert.equal((await a.request.get(origin + path)).status(), 404, path)
    }
    assert.equal((await A('bridge/state?viewer=2')).status, 422)
    assert.equal((await A('japanese/state?uid=2')).status, 422)
    assert.equal((await A('japanese/study', { rev: 0, uid: 1, id: 'test' })).status, 404)
  })
  await t.test('desktop and mobile play, settlement, board archive and study', async () => {
    await Promise.all([play(a), play(b)])
    for (const send of [A, B]) {
      const bridge = (await send('bridge/history/1')).body
      assert.equal(bridge.tricks.length, 13)
      assert.equal(bridge.review.flat().length, 52)
      assert.equal((await send('poker/rooms/pine')).body.room.wallet.reserved, 500)
      assert.equal((await send('poker/table')).body.hand.done, true)
      assert.equal((await send('japanese/state')).body.rev, 1)
    }
  })
  await t.test(
    'CAS, duplicate IDs, dropped responses, account isolation and no hidden cards',
    async () => {
      const before = (await A('japanese/state')).body,
        word = before.items[0].id
      const arg = { id: word, rev: before.rev, favorite: true },
        id = randomUUID()
      const both = await Promise.all([A('japanese/favorite', arg, id), A('japanese/favorite', arg, id)])
      assert.deepEqual(
        both.map((r) => r.status),
        [200, 200],
      )
      assert.equal((await A('japanese/favorite', { ...arg, favorite: false }, id)).status, 409)
      assert.equal((await A('japanese/favorite', arg)).status, 409)
      const quiz = { id: word, rev: before.rev + 1, choice: word, mode: 'meaning' }
      const race = await Promise.all([A('japanese/quiz', quiz), A('japanese/quiz', quiz)])
      assert.deepEqual(race.map((r) => r.status).sort(), [200, 409])
      assert.equal((await A('japanese/state')).body.progress[word].attempts, 1)
      assert.equal((await B('japanese/state')).body.rev, 1)
      assert.equal((await A('japanese/favorite', { ...arg, rev: 3, user: '练习乙' })).status, 422)
      const poker = (await A('poker/rooms/pine')).body
      assert(!('deck' in poker.hand) && poker.hand.seats.every((s) => !s.cards.length))
      assert.equal((await A('poker/rooms/pine/review?version=' + poker.version)).status, 422)
      const leave = { id: randomUUID(), action: 'leave', version: poker.version }
      for (let n = 0; n < 2; n++)
        assert.equal((await A('poker/rooms/pine/actions', leave)).body.room.wallet.available, 5000)
      assert.equal((await B('poker/rooms/pine')).body.room.wallet.available, 4500)
      const join = { id: randomUUID(), action: 'buy_in', version: poker.version + 1 }
      const seats = await Promise.all([
        A('poker/rooms/lake/actions', join),
        A('poker/rooms/hill/actions', { ...join, id: randomUUID() }),
      ])
      assert.deepEqual(seats.map((r) => r.status).sort(), [200, 409])
      const rev = (await A('bridge/state')).body.rev
      const next = (await A('bridge/next', { rev, seat: 1, value: 'casual' })).body
      assert.equal(next.hand.length, 13)
      assert(!('hands' in next) && !('review' in next) && !next.dummy_hand.length)
      assert.equal((await A('bridge/history/2')).status, 404)
      assert.equal((await A('bridge/next', { rev, seat: 0, value: 'club' })).status, 409)
      assert.equal((await B('bridge/state')).body.phase, 'done')
    },
  )
  await t.test('database refuses writes without resetting existing records', async () => {
    const before = (await B('japanese/state')).body
    const db = runtime.db
    await db
      .prepare("CREATE TRIGGER refuse BEFORE UPDATE ON saves BEGIN SELECT RAISE(ABORT,'offline'); END")
      .run()
    try {
      const reply = await B('japanese/study', {
        id: before.items[0].id,
        remembered: false,
        rev: before.rev,
      })
      assert.equal(reply.status, 503)
      assert.match(reply.body.detail, /额度/)
      assert.deepEqual((await B('japanese/state')).body, before)
    } finally {
      await db.prepare('DROP TRIGGER refuse').run()
    }
  })
  await t.test('unavailable D1 queries fail closed for login, health, reads and writes', async () => {
    const before = (await B('japanese/state')).body
    const db = runtime.db
    // Remove tables from the namespace of this disposable D1 database only.
    await db.prepare('ALTER TABLE saves RENAME TO unavailable_saves').run()
    try {
      for (const path of ['bridge/state', 'japanese/state', 'poker/table', 'poker/rooms']) {
        const { status, body } = await B(path)
        assert.equal(status, 503)
        assert.deepEqual(Object.keys(body), ['detail'])
      }
      await b.goto(origin + '/apps/japanese')
      await expect(b.locator('.jp [role=alert]')).toContainText('额度')
      await expect(b.locator('.daily-goal')).toHaveCount(0)
    } finally {
      await db.prepare('ALTER TABLE unavailable_saves RENAME TO saves').run()
    }
    await db.prepare('ALTER TABLE sessions RENAME TO unavailable_sessions').run()
    await db.prepare('ALTER TABLE attempts RENAME TO unavailable_attempts').run()
    try {
      assert.equal((await B('auth/session')).status, 503)
      assert.equal((await B('health')).status, 503)
      assert.equal((await B('auth/begin', {})).status, 503)
      assert.equal(
        (await B('japanese/study', { id: before.items[0].id, rev: before.rev, remembered: true }))
          .status,
        503,
      )
      await b.reload()
      await expect(b.getByText('暂时无法连接')).toBeVisible()
      await expect(b.locator('form,.overview,.daily-goal')).toHaveCount(0)
    } finally {
      await db.prepare('ALTER TABLE unavailable_sessions RENAME TO sessions').run()
      await db.prepare('ALTER TABLE unavailable_attempts RENAME TO attempts').run()
    }
    await click(b, '重试')
    await expect(b.locator('.daily-goal')).toBeVisible()
    assert.deepEqual((await B('japanese/state')).body, before)
  })
  await t.test('AI mock text, XSS escaping, stop on rate, upstream and global limits', async () => {
    for (const page of [a, b]) {
      await link(page, 'AI 模型设置')
      await expect(page.locator('main [role=status]')).toContainText('回答会显示在这里')
      await width(page)
      await page.locator('#question').fill('长'.repeat(301))
      await expect(button(page, '发送问题')).toBeDisabled()
      await expect(page.locator('#question')).toHaveAttribute('aria-invalid', 'true')
      await width(page)
    }
    await a.locator('#question').fill('<img src=x onerror=alert(1)>')
    await click(a, '发送问题')
    await expect(a.locator('article')).toContainText('模拟回答 <img')
    assert.equal(await a.locator('article img').count(), 0)
    await click(a, '发送问题')
    await expect(a.getByRole('alert')).toContainText('请求过于频繁')
    await link(a, '应用中心')
    await expect(a.getByRole('article')).toHaveCount(12)
    await expect(a.getByRole('alert')).toHaveCount(0)
    assert.equal((await A('ai/personal', {})).status, 503) // No forwarding in manual HTTP preview
    assert.equal((await A('ai/ask', { question: 'again' })).status, 429)
    assert.equal((await B('ai/ask', { question: 'quota' })).status, 503)
    assert.equal((await B('ai/ask', { question: '长'.repeat(301) })).status, 422)
    assert.equal((await B('ai/ask', { question: 'test', model: 'alternate' })).status, 422)
    const db = runtime.db
    await db.prepare('DELETE FROM inference').run()
    const seed = (uid, active) =>
      db
        .prepare('INSERT INTO inference VALUES(?,?,unixepoch()/86400*86400,?)')
        .bind(randomUUID(), uid, active)
    await db.batch([seed('one', 1), seed('two', 1)])
    assert.equal((await A('ai/ask', { question: 'busy' })).status, 429)
    const uid = (await db.prepare('SELECT id FROM users WHERE name=?').bind('练习甲').first()).id
    await db.prepare('DELETE FROM inference').run()
    await db.batch(Array.from({ length: 10 }, () => seed(uid, 0)))
    assert.equal((await A('ai/ask', { question: 'individual' })).status, 429)
    await db.batch(Array.from({ length: 90 }, () => seed('other', 0)))
    assert.equal((await B('ai/ask', { question: 'day' })).status, 429)
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM inference').first()).n, 100)
  })
  await t.test('logout, restart, new mobile context, synced passkey, expiry', async () => {
    const paths = ['bridge/state', 'bridge/history/1', 'poker/table', 'poker/rooms', 'japanese/state']
    const saved = await Promise.all(paths.map(async (path) => (await A(path)).body))
    const credential = await first.credentials()
    await click(a, '退出登录')
    await button(a, '注册账号').waitFor()
    assert.equal((await A('auth/session')).status, 401)
    assert.deepEqual([...first.errors, ...second.errors], [])
    await first.context.close()
    await second.context.close()
    await runtime.stop()
    runtime = await start(dir, false)
    const fresh = await device(browser, true, credential)
    const p = fresh.page
    await click(p, '使用通行密钥登录')
    await expect(p.locator('.account strong')).toHaveText('练习甲')
    const send = await api(p)
    for (const [i, path] of paths.entries()) assert.deepEqual((await send(path)).body, saved[i], path)
    await runtime.db.prepare('UPDATE sessions SET expires=0').run()
    assert.equal((await send('poker/table')).status, 401)
    await p.reload()
    await button(p, '注册账号').waitFor()
    assert.deepEqual(fresh.errors, [])
    await runtime.db.prepare('DELETE FROM attempts').run()
    const code = await invite(runtime.db)
    const payload = { username: '测试人员', invite: code }
    for (let i = 0; i < 5; i++) assert.equal((await send('auth/begin', payload)).status, 200)
    assert.equal((await send('auth/begin', payload)).status, 429)
    // Exhaust the current IP bucket using rejected requests.
    for (let i = 0; i < 45; i++) await send('auth/begin', { username: 'xx' })
    assert.equal((await send('auth/begin', {})).status, 429)
  })
})

test('limited shared invites', { timeout: 90000 }, sharedInvites)

test('personal API', { timeout: 120000 }, personalApi)

test('provider eligibility', { timeout: 120000 }, regions)

test('friends and shared poker tables', { timeout: 150000 }, friendTables)
test('online chat', { timeout: 150000 }, chatTests)
