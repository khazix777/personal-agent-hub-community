import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { digest } from '../src/common.mjs'
import { stage, makeDir, start, migrate, device, register, chromium, origin } from './runtime.mjs'

// Capture only synthetic codes in memory. Never write command output to the test log.
async function issue(db, shared = true) {
  const [label, insert, revoke] = execFileSync(
    process.execPath,
    ['invite.mjs', ...(shared ? ['--shared'] : [])],
    { encoding: 'utf8' },
  )
    .trim()
    .split('\n')
  const code = label.split(' ').at(-1)
  const hash = await digest(code)
  assert(insert.includes(hash) && !insert.includes(code))
  await db.prepare(insert).run()
  return { code, hash, revoke }
}
function begin(code, username) {
  return fetch(origin + '/api/auth/begin', {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ invite: code, username }),
  })
}
export async function sharedInvites(t) {
  stage()
  const dir = makeDir()
  const { db, stop } = await start(dir, 'legacy')
  t.after(async () => {
    await stop()
    rmSync(dir, { recursive: true, force: true })
  })
  const browser = await chromium.launch({ executablePath: process.env.HUB_CHROMIUM || undefined })
  t.after(() => browser.close())
  const remaining = async (ticket) =>
    (
      await db
        .prepare('SELECT remaining FROM shared_invitations WHERE hash=?')
        .bind(ticket.hash)
        .first()
    ).remaining
  const session = async (p) => p.request.get(origin + '/api/auth/session')
  await t.test(
    'upgrade keeps old saves and unused one-time invitations usable exactly once',
    async () => {
      const old = await issue(db, false)
      const unused = await issue(db, false)
      await db
        .prepare("INSERT INTO users VALUES('old','旧账号','fixture','fixture',3,?)")
        .bind(old.hash)
        .run()
      await db
        .prepare(
          `INSERT INTO saves(uid,app,version,state) VALUES('old','rooms',4,'{"chips":4321}')`,
        )
        .run()
      await migrate(db, '0002_shared_invites')
      await migrate(db, '0003_friends')
      await migrate(db, '0004_chat')
      assert.deepEqual(
        await db.prepare('SELECT counter,version,state FROM users JOIN saves ON id=uid').first(),
        { counter: 3, version: 4, state: '{"chips":4321}' },
      )
      const { page } = await device(browser)
      await register(page, '个人邀请', unused.code)
      assert.equal((await (await session(page)).json()).role, 'user')
      assert.equal((await begin(unused.code, '不能重用')).status, 403)
      assert.equal((await db.prepare('SELECT count(*) n FROM invitations').first()).n, 0)
    },
  )
  const shared = await issue(db)
  await t.test(
    'one shared code registers independent ordinary accounts on desktop and mobile',
    async () => {
      assert.equal(await remaining(shared), 20)
      assert.equal(
        (await db.prepare('SELECT expires-unixepoch() ttl FROM shared_invitations').first()).ttl >
          604700,
        true,
      )
      const first = await device(browser),
        second = await device(browser, true)
      await Promise.all([
        register(first.page, '朋友甲', shared.code),
        register(second.page, '朋友乙', shared.code),
      ])
      for (const { page, errors } of [first, second]) {
        assert.equal((await (await session(page)).json()).role, 'user')
        assert.deepEqual(errors, [])
      }
      assert.equal((await begin(shared.code, '朋友甲')).status, 409)
      assert.equal(await remaining(shared), 18)
      await db.prepare(shared.revoke).run()
      assert.equal((await begin(shared.code, '拒绝新注册')).status, 403)
      const fresh = await device(browser, true, await first.credentials())
      await fresh.page.getByRole('button', { name: '使用通行密钥登录' }).click()
      await fresh.page.locator('.account strong').waitFor()
      assert.equal((await (await session(fresh.page)).json()).username, '朋友甲')
    },
  )

  // Hold actual WebAuthn finishes until every contender has a verified browser response.
  async function finish(ticket, names, before = async () => {}) {
    const gate = Promise.withResolvers()
    let seen = 0
    return Promise.all(
      names.map(async (name) => {
        const { page, context } = await device(browser)
        await page.route('**/api/auth/finish', async (route) => {
          if (++seen === names.length) {
            await before()
            gate.resolve()
          }
          await gate.promise
          await route.continue()
        })
        await page.getByRole('button', { name: '注册账号' }).click()
        await page.locator('#username').fill(name)
        await page.locator('#invite').fill(ticket.code)
        const response = page.waitForResponse('**/api/auth/finish')
        await page.getByRole('button', { name: '创建通行密钥' }).click()
        const status = (await response).status()
        assert.equal((await session(page)).status(), status === 200 ? 200 : 401)
        await context.close()
        return status
      }),
    )
  }
  await t.test('racing duplicate username and last shared slot cannot debit twice', async () => {
    const ticket = await issue(db)
    assert.deepEqual((await finish(ticket, ['重复名', '重复名'])).sort(), [200, 409])
    assert.equal(await remaining(ticket), 19)
    await db
      .prepare('UPDATE shared_invitations SET remaining=1 WHERE hash=?')
      .bind(ticket.hash)
      .run()
    assert.deepEqual((await finish(ticket, ['末位甲', '末位乙'])).sort(), [200, 409])
    assert.equal(await remaining(ticket), 0)
    assert.equal((await begin(ticket.code, '超额名')).status, 403)
    assert.equal(
      (await db.prepare("SELECT count(*) n FROM users WHERE name LIKE '末位%'").first()).n,
      1,
    )
  })
  await t.test('mid-flight expiry, revocation and failed session writes do not debit', async () => {
    await db.prepare('DELETE FROM attempts').run()
    const expired = await issue(db),
      revoked = await issue(db),
      fail = await issue(db)
    assert.deepEqual(
      await finish(expired, ['过期用户'], () =>
        db.prepare('UPDATE shared_invitations SET expires=0 WHERE hash=?').bind(expired.hash).run(),
      ),
      [409],
    )
    assert.deepEqual(
      await finish(revoked, ['撤回用户'], () => db.prepare(revoked.revoke).run()),
      [409],
    )
    assert.equal((await begin(expired.code, '已过期')).status, 403)
    await db
      .prepare(
        "CREATE TRIGGER offline BEFORE INSERT ON sessions BEGIN SELECT RAISE(ABORT,'unavailable'); END",
      )
      .run()
    try {
      assert.deepEqual(await finish(fail, ['回滚用户']), [503])
    } finally {
      await db.prepare('DROP TRIGGER offline').run()
    }
    assert.equal(await db.prepare("SELECT 1 FROM users WHERE name LIKE '%用户'").first(), null)
    for (const ticket of [expired, revoked, fail]) assert.equal(await remaining(ticket), 20)
  })
  await t.test(
    'shared invitation and site registration budgets fail closed without occupying slots',
    async () => {
      const ticket = await issue(db)
      await db.prepare('DELETE FROM attempts').run()
      for (let i = 0; i < 30; i++) assert.equal((await begin(ticket.code, '频率' + i)).status, 200)
      assert.equal((await begin(ticket.code, '受限会员')).status, 429)
      await db.prepare('DELETE FROM attempts').run()
      const end = (Math.floor(Date.now() / 600000) + 1) * 600
      await db
        .prepare('INSERT INTO attempts VALUES(?,100,?)')
        .bind(await digest('signup-site|all|' + end), end)
        .run()
      assert.equal((await begin(ticket.code, '全站限制')).status, 429)
      assert.equal(await remaining(ticket), 20)
    },
  )
}
