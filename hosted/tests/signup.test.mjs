import test from 'node:test'
import assert from 'node:assert/strict'
import { rmSync } from 'node:fs'
import { random, digest } from '../src/common.mjs'
import { enroll, verifyWidget } from '../src/registration.mjs'
import {
  stage,
  makeDir,
  start,
  migrate,
  device,
  register,
  chromium,
  expect,
  origin,
} from './runtime.mjs'

const owner = 'khazix777'
const btn = (p, name) => p.getByRole('button', { name, exact: true })
async function run(t, fresh = true) {
  stage()
  const dir = makeDir()
  const runtime = await start(dir, fresh)
  t.after(async () => {
    await runtime.stop()
    rmSync(dir, { recursive: true, force: true })
  })
  return runtime.db
}
async function call(path, data, cookie) {
  const headers = { Origin: origin, 'Content-Type': 'application/json' }
  if (cookie) headers.Cookie = '__Host-hub=' + cookie
  return fetch(origin + '/api/auth/' + path, {
    headers,
    method: data ? 'POST' : 'GET',
    body: JSON.stringify(data),
  })
}
const begin = (data) => call('begin', data)
async function api(page) {
  const me = await (await page.request.get(origin + '/api/auth/session')).json()
  return async (path, data, tag = me.sessionTag) => {
    const res = await page.request.post(origin + '/api/community/' + path, {
      data,
      headers: { Origin: origin, 'X-Hub-Session': tag },
    })
    return { status: res.status(), body: await res.json() }
  }
}
test('upgrade populated 0001 without renaming, promoting, resetting sessions or losing data', async (t) => {
  const db = await run(t, 'legacy')
  const cookie = random()
  await db.batch([
    db.prepare("INSERT INTO invitations VALUES('used',unixepoch()+300),('unused',unixepoch()+300)"),
    db.prepare("INSERT INTO users VALUES('old','KhAzIx777','passkey','public-data',14,'used')"),
    db
      .prepare("INSERT INTO sessions VALUES(?,'old','tag',unixepoch()+300)")
      .bind(await digest(cookie)),
    db.prepare("INSERT INTO challenges VALUES('old','old','test','unused',unixepoch()+300)"),
    db.prepare(
      `INSERT INTO saves(uid,app,version,state) VALUES('old','rooms',12,'{"chips":4000}'),('old','japanese',7,'{}')`,
    ),
    db.prepare(`INSERT INTO boards VALUES('old',1,'{"phase":"done"}')`),
    db.prepare("INSERT INTO receipts VALUES('old','op','digest','japanese',7,NULL)"),
  ])
  const snapshot = async () =>
    Promise.all(
      ['users', 'saves', 'boards', 'receipts', 'sessions'].map(
        async (table) =>
          (
            await db
              .prepare(
                'SELECT ' +
                  (table === 'users' ? 'id,name,credential,pub,counter,invited_by' : '*') +
                  ' FROM ' +
                  table,
              )
              .all()
          ).results,
      ),
    )
  const original = await snapshot()
  await migrate(db, '0002_registration')
  assert.deepEqual(await snapshot(), original)
  assert.equal((await call('session', undefined, cookie).then((r) => r.json())).role, 'user')
  for (const table of ['invitations', 'challenges'])
    assert.equal(await db.prepare('SELECT 1 FROM ' + table).first(), null)
  const claim = random()
  await db
    .prepare('UPDATE registration SET claim_hash=?,expires=unixepoch()+600')
    .bind(await digest(claim))
    .run()
  const res = await begin({ username: owner, claim })
  assert.equal(res.status, 409)
  assert.match((await res.json()).detail, /不会自动升级/)
  assert.equal((await db.prepare('SELECT role FROM users').first()).role, 'user')
  assert.deepEqual(await snapshot(), original)
  await db.prepare("UPDATE users SET name='ＫＨＡＺＩＸ７７７'").run()
  assert.equal((await begin({ username: owner, claim })).status, 409)
})

test(
  'ordinary signup, single owner competition, role enforcement and session revocation',
  { timeout: 80000 },
  async (t) => {
    const db = await run(t)
    const browser = await chromium.launch({ executablePath: process.env.HUB_CHROMIUM || undefined })
    t.after(() => browser.close())
    const normal = await device(browser, true)
    const visitor = normal.page
    await register(visitor, '试用会员')
    await expect(visitor.getByRole('link', { name: '社区管理' })).toHaveCount(0)
    await visitor.goto(origin + '/settings/community')
    await expect(visitor.getByRole('heading', { name: '无权访问' })).toBeVisible()
    const ordinary = await api(visitor)
    const reset = () => db.prepare('DELETE FROM attempts').run()
    await t.test('spoofed roles, owner variants, invalid and expired claims', async () => {
      for (const path of ['accounts', 'status', 'registration'])
        assert.equal((await ordinary(path, { page: 0 })).status, 403)
      assert.equal((await begin({ username: '普通会员', role: 'admin' })).status, 422)
      assert.equal((await begin({ username: '普通会员', claim: random() })).status, 422)
      assert.equal((await call('finish', { proof: {}, role: 'admin' })).status, 422)
      for (const name of [owner, 'KhAzIx777', 'ＫＨＡＺＩＸ７７７', ' khazix777 '])
        assert.equal((await begin({ username: name })).status, 403)
      const claim = random()
      await db
        .prepare('UPDATE registration SET claim_hash=?,expires=0')
        .bind(await digest(claim))
        .run()
      assert.equal((await begin({ username: owner, claim })).status, 403)
      assert.equal((await begin({ username: owner, claim: random() })).status, 403)
      assert.equal(await db.prepare("SELECT id FROM users WHERE role='admin'").first(), null)
      await reset()
    })
    const devices = [await device(browser), await device(browser, true)]
    let admin, manage, winner
    await t.test(
      'two verified passkeys race the same one-use claim and only one session wins',
      async () => {
        for (const { page } of devices) {
          await btn(page, '注册账号').click()
          await page.locator('#username').fill('KHAZIX777')
          await expect(page.locator('textarea')).toBeVisible()
          assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
        }
        const statement = await devices[0].page.locator('textarea').inputValue()
        assert.match(
          statement,
          /^UPDATE registration SET claim_hash='[\w-]{43}',expires=unixepoch\(\)\+600 WHERE id=1 AND NOT EXISTS/,
        )
        await db.prepare(statement).run()
        let claim
        const ready = Promise.withResolvers()
        const barrier = Promise.withResolvers()
        let finished = 0
        for (const [i, { page }] of devices.entries()) {
          await page.route('**/api/auth/begin', async (route) => {
            const body = route.request().postDataJSON()
            if (i === 0) {
              claim = body.claim
              ready.resolve()
            } else {
              await ready.promise
              body.claim = claim
            }
            await route.continue({ postData: JSON.stringify(body) })
          })
          await page.route('**/api/auth/finish', async (route) => {
            if (++finished === 2) barrier.resolve()
            await barrier.promise
            await route.continue()
          })
        }
        const answers = await Promise.all(
          devices.map(async ({ page }) => {
            const answer = page.waitForResponse('**/api/auth/finish')
            await btn(page, '创建通行密钥').click()
            return (await answer).status()
          }),
        )
        assert.deepEqual([...answers].sort(), [200, 409])
        winner = devices[answers.indexOf(200)]
        admin = winner.page
        manage = await api(admin)
        assert.equal(
          (await db.prepare('SELECT claim_hash FROM registration').first()).claim_hash,
          null,
        )
        assert.equal(
          (
            await db
              .prepare(
                "SELECT count(*) n FROM sessions JOIN users ON users.id=uid WHERE role='admin'",
              )
              .first()
          ).n,
          1,
        )
        assert.equal((await begin({ username: owner, claim })).status, 409)
        assert.equal((await db.prepare(statement).run()).meta.changes, 0)
        await expect(admin.locator('.account strong')).toHaveText(owner)
        await expect(admin.locator('.account span')).toHaveText('管理员')
      },
    )
    let target
    await t.test(
      'minimal directory, pause, mutating requests require admin and current revision',
      async () => {
        await admin.getByRole('link', { name: '社区管理' }).click()
        await expect(admin.getByText('共 2 个账号')).toBeVisible()
        admin.on('dialog', (dialog) => dialog.accept())
        assert.equal((await manage('accounts', { page: 0 }, 'wrong')).status, 401)
        const { body } = await manage('accounts', { page: 0 })
        assert.deepEqual(Object.keys(body).sort(), ['accounts', 'paused', 'revision', 'total'])
        for (const record of body.accounts)
          assert.deepEqual(Object.keys(record).sort(), [
            'disabled',
            'id',
            'name',
            'revision',
            'role',
          ])
        target = body.accounts.find((x) => x.role === 'user')
        const me = body.accounts.find((x) => x.role === 'admin')
        assert.equal(
          (await manage('status', { id: me.id, disabled: true, revision: 0 })).status,
          422,
        )
        assert.equal(
          (await manage('status', { id: target.id, role: 'admin', revision: 0, disabled: false }))
            .status,
          422,
        )
        assert.equal((await manage('accounts', { page: 0, include: 'saves' })).status, 422)
        assert.equal(
          (await ordinary('status', { id: target.id, revision: 0, disabled: true })).status,
          403,
        )
        await btn(admin, '暂停注册').click()
        await expect(btn(admin, '恢复注册')).toBeVisible()
        assert.equal((await begin({ username: '新的会员' })).status, 403)
        assert.equal((await begin({})).status, 200)
        await btn(admin, '恢复注册').click()
        await expect(btn(admin, '暂停注册')).toBeVisible()
        assert.equal((await manage('registration', { paused: true, revision: 0 })).status, 409)
      },
    )
    await t.test(
      'disabling revokes every session and blocks a passkey until re-enabled',
      async () => {
        const second = await device(browser, false, await normal.credentials())
        await btn(second.page, '使用通行密钥登录').click()
        await expect(second.page.locator('.account strong')).toHaveText(target.name)
        await btn(admin, '停用账号').click()
        await expect(btn(admin, '恢复账号')).toBeVisible()
        assert.equal(
          (await manage('status', { id: target.id, disabled: false, revision: 0 })).status,
          409,
        )
        for (const p of [visitor, second.page]) {
          assert.equal((await p.request.get(origin + '/api/auth/session')).status(), 401)
          assert.equal((await p.request.get(origin + '/api/poker/table')).status(), 401)
        }
        assert.equal((await ordinary('accounts', { page: 0 })).status, 401)
        await second.page.reload()
        await btn(second.page, '使用通行密钥登录').click()
        await expect(second.page.getByRole('alert')).toContainText('未通过')
        await btn(admin, '恢复账号').click()
        await expect(btn(admin, '停用账号')).toBeVisible()
        assert.equal((await visitor.request.get(origin + '/api/auth/session')).status(), 401)
        await btn(second.page, '使用通行密钥登录').click()
        await expect(second.page.locator('.account strong')).toHaveText(target.name)
        const synced = await device(browser, true, await winner.credentials())
        await btn(synced.page, '使用通行密钥登录').click()
        await synced.page.getByRole('link', { name: '社区管理' }).click()
        await expect(synced.page.getByText('共 2 个账号')).toBeVisible()
        assert(
          await synced.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        )
        assert.deepEqual(
          [...winner.errors, ...normal.errors, ...synced.errors, ...second.errors],
          [],
        )
      },
    )
  },
)

test('signup budgets, last-slot CAS, pause during proof, missing configuration and D1 errors', async (t) => {
  const db = await run(t)
  const submit = async (name, claim = null) => {
    const result = await enroll(
      db,
      { name, invite: claim },
      crypto.randomUUID(),
      { id: random(), counter: 0 },
      'fixture',
    ).run()
    return result.meta.changes
  }
  const reset = () => db.prepare('DELETE FROM attempts').run()
  for (let i = 0; i < 10; i++) assert.equal((await begin({ username: '申请人' + i })).status, 200)
  assert.equal((await begin({ username: '超出频率' })).status, 429)
  await reset()
  await db.prepare("UPDATE registration SET sitekey='synthetic-site'").run()
  assert.equal((await begin({ username: '普通会员' })).status, 503)
  await db.prepare('UPDATE registration SET sitekey=NULL,paused=1').run()
  assert.equal(await submit('暂停期间'), 0)
  await db.prepare('UPDATE registration SET paused=0').run()
  for (let i = 0; i < 5; i++) assert.equal(await submit('会员' + i), 1)
  const race = await Promise.all([submit('末位甲'), submit('末位乙')])
  assert.deepEqual(race.sort(), [0, 1])
  assert.equal((await begin({ username: '第七人' })).status, 429)
  await db.prepare('UPDATE users SET registered=unixepoch()/86400*86400').run()
  // Synthetic rows fill the daily index even if the test runs near midnight UTC.
  await db.batch(
    Array.from({ length: 14 }, (_, i) =>
      db
        .prepare(
          "INSERT INTO users(id,name,credential,pub,counter,invited_by,registered) VALUES(?,?,?,'fixture',0,?,unixepoch())",
        )
        .bind(crypto.randomUUID(), '合成' + i, random(), random()),
    ),
  )
  assert.equal(await submit('超出日限'), 0)
  assert.equal((await begin({ username: '第二十一位' })).status, 429)
  await db.prepare('ALTER TABLE registration RENAME TO unavailable_policy').run()
  const offline = await begin({ username: '普通会员' })
  assert.equal(offline.status, 503)
  assert.deepEqual(Object.keys(await offline.json()), ['detail'])
  assert.equal((await db.prepare('SELECT count(*) n FROM users').first()).n, 20)
})

test('optional Turnstile checks hostname, action, success and errors without external requests', async () => {
  const mock = (result) => async (url, init) => {
    assert.equal(url, 'https://challenges.cloudflare.com/turnstile/v0/siteverify')
    assert.equal(init.method, 'POST')
    assert.equal(init.redirect, 'manual')
    return Response.json(result)
  }
  const ok = { hostname: 'synthetic.invalid', success: true, action: 'signup' }
  const run = (send) => verifyWidget('fixture', 'fixture', ok.hostname, send)
  await run(mock(ok))
  for (const patch of [{ hostname: 'other.invalid' }, { action: 'login' }, { success: false }])
    await assert.rejects(run(mock({ ...ok, ...patch })), { status: 403 })
  await assert.rejects(
    run(async () => {
      throw Error('unreachable')
    }),
    { status: 503 },
  )
})

test('configured registration runs the mocked managed widget without manual input', async (t) => {
  const db = await run(t, 'widget')
  assert.equal((await begin({ username: '测试助手' })).status, 503)
  await db.prepare("UPDATE registration SET sitekey='synthetic-site'").run()
  assert.equal((await begin({ username: '测试助手' })).status, 428)
  assert.equal((await begin({ username: '测试助手', turnstile: 'bad' })).status, 403)
  const browser = await chromium.launch({ executablePath: process.env.HUB_CHROMIUM || undefined })
  t.after(() => browser.close())
  const { page, errors } = await device(browser, true)
  let requests = 0
  await page.route('https://challenges.cloudflare.com/turnstile/v0/api.js*', (route) => {
    requests++
    return route.fulfill({
      contentType: 'application/javascript',
      body: `
      window.turnstile={render(el,o){
        if(o.action!=='signup'||o.appearance!=='interaction-only') throw Error()
        o.callback('test-only')
        return 'fixture'
      },remove(){}}
    `,
    })
  })
  await register(page, '普通账号')
  assert.equal(requests, 1)
  assert.deepEqual(errors, [])
})
