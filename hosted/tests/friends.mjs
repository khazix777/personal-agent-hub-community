import { nextPoll } from '../ui/cadence.ts'
import { deal, act } from '../src/poker.mjs'
import assert from 'node:assert/strict'
import { rmSync } from 'node:fs'
import {
  stage,
  makeDir,
  start,
  migrate,
  device,
  register,
  invite,
  chromium,
  origin,
  expect,
} from './runtime.mjs'

const conditional = (api, snapshot, extra = {}) =>
  api('table', null, undefined, {
    'X-Hub-Table': snapshot.room + '.' + snapshot.version,
    ...extra,
  })
const durations = { read: [], write: [] }
async function client(p) {
  const user = await (await p.request.get(origin + '/api/auth/session')).json()
  assert.equal(user.role, 'user')
  return async (path = 'table', body, id = crypto.randomUUID(), extra = {}) => {
    const start = performance.now()
    const out = await p.request.fetch(origin + '/api/' + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        Origin: origin,
        'X-Hub-Session': user.sessionTag,
        'Idempotency-Key': id,
        ...extra,
      },
      data: body ? { time: Date.now(), ...body } : undefined,
    })
    const result = await out.json()
    if (path === 'table' && out.ok())
      durations[body ? 'write' : 'read'].push(performance.now() - start)
    assert.equal(out.headers()['cache-control'], 'no-store')
    assert(
      !/"(?:uid|hash|credential|pub|deck|memory|dealtBy|writer|target|author|sessionTag|password|events|profile|mood)"\s*:/.test(
        JSON.stringify(result),
      ),
    )
    return { ...result, status: out.status() }
  }
}
function cmd(s, action, extra = {}) {
  return { action, version: s.version, room: s.room, ...extra }
}
function ok(x) {
  assert.equal(x.status, 200, x.detail)
  return x
}
function privateView(s) {
  for (const [i, p] of s.seats.entries()) {
    if (s.phase === 'play' && i !== s.me) assert.deepEqual(p.cards, [])
    if (s.phase === 'play' && i === s.me && p.state === 'player' && p.dealt)
      assert.equal(p.cards.length, 2)
  }
  assert.equal(s.seats.reduce((n, p) => n + p.stack, 0) + (s.hand?.pot ?? 0), s.seats.length * 500)
}
export async function friendTables(t) {
  await t.test('human, idle, AI and overdue polling schedules stay bounded', () => {
    const seats = Array.from({ length: 4 }, () => ({
      ai: 0,
      state: 'player',
      folded: false,
      dealt: true,
      stack: 500,
    }))
    const t = { due: 45000, host: true, me: 0, hand: { actor: 1 }, seats }
    const interval = (n) => nextPoll(t, 0, n, false)
    assert.deepEqual([0, 1, 2, 3, 20].map(interval), [2500, 4000, 4000, 5000, 5000])
    t.me = 2
    assert.deepEqual([0, 2, 5].map(interval), [2300, 3000, 3500])
    t.me = 1
    assert.equal(interval(0), 16000)
    t.me = 0
    seats[1].ai = 1
    t.due = 1500
    assert.equal(interval(0), 1530)
    t.host = false
    assert(interval(0) > 1530)
    assert(nextPoll(t, 2000, 1, true) < 700)
    t.due = null
    t.host = true
    assert.equal(interval(5), 18000)
  })
  stage()
  const root = makeDir()
  let runtime = await start(root, 'legacy')
  const browser = await chromium.launch({
    executablePath: process.env.HUB_CHROMIUM || undefined,
  })
  t.after(async () => {
    await browser.close()
    await runtime.stop()
    rmSync(root, { recursive: true, force: true })
  })
  let db = runtime.db
  const run = (q, ...params) =>
    db
      .prepare(q)
      .bind(...params)
      .run()
  const first = (q) => db.prepare(q).first()
  await migrate(db, '0002_shared_invites')
  await t.test(
    'additive upgrade retains an existing account, invitation and practice state',
    async () => {
      await run('INSERT INTO invitations VALUES(?,unixepoch()+600)', 'a'.repeat(43))
      await run("INSERT INTO users VALUES('old','旧用户','test','test',0,?)", 'a'.repeat(43))
      await run("INSERT INTO saves(uid,app,state,version) VALUES('old','poker','{\"v\":42}',17)")
      await run('INSERT INTO invitations VALUES(?,unixepoch()+600)', 'b'.repeat(43))
      await migrate(db, '0003_friends')
      await migrate(db, '0004_chat')
      assert.deepEqual(await first("SELECT state,version FROM saves WHERE uid='old'"), {
        state: '{"v":42}',
        version: 17,
      })
      assert.equal((await first('SELECT count(*) n FROM invitations')).n, 1)
    },
  )
  const a = await device(browser),
    b = await device(browser, true),
    c = await device(browser)
  const Aname = '松间月',
    Bname = '湖畔风',
    Cname = '云外客'
  for (const [d, n] of [
    [a, Aname],
    [b, Bname],
    [c, Cname],
  ])
    await register(d.page, n, await invite(db))
  const A = await client(a.page),
    B = await client(b.page),
    C = await client(c.page)
  async function relation(api, name, action) {
    const row = ok(await api('friends')).links.find((x) => x.name === name)
    return api('friends', { name, action, stamp: row?.stamp ?? null })
  }
  await t.test(
    'exact lookup, auth, request, cancel, stale acceptance, reject, block and unblock',
    async () => {
      assert.equal(
        (await fetch(origin + '/api/friends', { headers: { Origin: origin } })).status,
        401,
      )
      assert.equal((await A('friends', null, undefined, { 'X-Hub-Session': 'wrong' })).status, 401)
      assert.equal(
        (
          await A('table', { action: 'create', capacity: 4 }, undefined, {
            Origin: 'https://other.invalid',
          })
        ).status,
        403,
      )
      assert.equal((await A('friends?name=x')).status, 404)
      assert.equal((await A('friends', { name: Bname, stamp: null, action: 'remove' })).status, 409)
      assert.equal(
        (await A('friends', { name: '未知用户', stamp: null, action: 'remove' })).status,
        409,
      )
      assert.equal((await A('friends/search', { name: '湖畔假' })).status, 422)
      const search = async (name) =>
        await a.page.request.post(origin + '/api/friends/search', {
          headers: {
            Origin: origin,
            'X-Hub-Session': (await (await a.page.request.get(origin + '/api/auth/session')).json())
              .sessionTag,
          },
          data: { name },
        })
      assert.equal((await search('湖畔假')).status(), 404)
      assert.deepEqual(await (await search(Bname)).json(), {
        name: Bname,
        status: 'none',
        stamp: null,
      })
      const req = { name: Cname, action: 'request', stamp: null, time: Date.now() },
        id = crypto.randomUUID()
      ok(await A('friends', req, id))
      ok(await A('friends', req, id))
      assert.equal((await A('friends', { ...req, name: Bname }, id)).status, 409)
      const stamp = ok(await C('friends')).links[0].stamp
      assert.equal((await relation(A, Cname, 'accept')).status, 409)
      ok(await relation(A, Cname, 'cancel'))
      assert.equal((await C('friends', { name: Aname, stamp, action: 'accept' })).status, 409)
      ok(await relation(C, Bname, 'request'))
      ok(await relation(B, Cname, 'reject'))
      assert.equal((await relation(C, Bname, 'request')).status, 429)
      ok(await relation(C, Aname, 'block'))
      assert.equal((await relation(A, Cname, 'request')).status, 404)
      ok(await relation(C, Aname, 'unblock'))
    },
  )
  await t.test(
    'friendship, capacity, targeted invite, exact replay, stale revisions and access control',
    async () => {
      ok(await relation(A, Bname, 'request'))
      ok(await relation(B, Aname, 'accept'))
      for (const n of [3, 9, 4.5, '4'])
        assert.equal((await A('table', { action: 'create', capacity: n })).status, 422)
      for (const n of [4, 5, 6, 7]) {
        const x = ok(await A('table', { action: 'create', capacity: n }))
        assert.equal(x.seats.length, n)
        if (n === 4) {
          const start = ok(await A('table', cmd(x, 'start')))
          assert.equal(start.seats.filter((s) => s.ai).length, 3)
          ok(await A('table', cmd(start, 'leave')))
        } else ok(await A('table', cmd(x, 'leave')))
      }
      const create = { action: 'create', capacity: 8, time: Date.now() },
        id = crypto.randomUUID()
      let v = ok(await A('table', create, id))
      assert.equal(ok(await A('table', create, id)).room, v.room)
      assert.equal((await A('table', { ...create, capacity: 4 }, id)).status, 409)
      assert.equal((await A('table', { ...create, time: 0 })).status, 409)
      assert.equal((await C('table', cmd(v, 'start'))).status, 403)
      assert.equal(ok(await C()).room, null)
      assert.equal((await A('table', cmd(v, 'invite', { seat: 1, name: Cname }))).status, 409)
      assert.equal((await A('table', cmd(v, 'bot', { seat: 8, style: 2 }))).status, 422)
      const old = v
      const same = ok(await conditional(A, v))
      assert.deepEqual(Object.keys(same).sort(), [
        'claim',
        'clock',
        'room',
        'seen',
        'status',
        'unchanged',
        'version',
      ])
      assert.equal(same.unchanged, true)
      assert.equal(ok(await conditional(B, v)).room, null)
      assert.equal((await conditional(A, v, { 'X-Hub-Session': 'other' })).status, 401)
      assert.equal((await conditional(A, v, { 'X-Hub-Table': 'bad' })).status, 422)
      v = ok(await A('table', cmd(v, 'bot', { seat: 2, style: 2 })))
      assert.equal(ok(await conditional(A, old)).seats[2].ai, 2)
      assert.equal((await A('table', cmd(old, 'start'))).status, 409)
      v = ok(await A('table', cmd(v, 'bot', { seat: 2, style: 4 })))
      assert.equal(v.seats[2].ai, 4)
      v = ok(await A('table', cmd(v, 'clear', { seat: 2 })))
      v = ok(await A('table', cmd(v, 'invite', { seat: 6, name: Bname })))
      const ticket = ok(await B('friends')).invites[0].ticket
      assert.equal(ok(await B()).room, null)
      assert.equal((await C('table', { action: 'accept', ticket })).status, 403)
      assert.equal((await A('table', cmd(v, 'bot', { seat: 6, style: 3 }))).status, 409)
      v = ok(await A('table', cmd(v, 'clear', { seat: 6 })))
      assert.equal((await B('table', { action: 'accept', ticket })).status, 403)
      v = ok(await A('table', cmd(v, 'invite', { seat: 6, name: Bname })))
      const pending = ok(await B('friends')).invites[0]
      await run('UPDATE table_invites SET expires=0 WHERE ticket=?', pending.ticket)
      assert.equal((await B('table', { action: 'accept', ticket: pending.ticket })).status, 403)
      assert.equal(ok(await A()).seats[6].state, 'empty')
      assert.equal(ok(await conditional(A, v)).seats[6].state, 'empty')
    },
  )
  await t.test(
    'concurrent join vs start, waiting for next deal, no overfill, no takeover',
    async () => {
      let v = ok(await A())
      v = ok(await A('table', cmd(v, 'invite', { seat: 5, name: Bname })))
      const ticket = ok(await B('friends')).invites[0].ticket
      const [join, start] = await Promise.all([
        B('table', { action: 'accept', ticket }),
        A('table', cmd(v, 'start')),
      ])
      assert.equal([join, start].filter((x) => x.status === 200).length, 1)
      let room = ok(await A())
      if (join.status === 200) {
        assert.equal(room.seats[5].name, Bname)
        assert.equal((await B('table', cmd(room, 'start'))).status, 403)
        assert.equal((await A('table', cmd(room, 'clear', { seat: 5 }))).status, 409)
        room = ok(await A('table', cmd(room, 'start')))
      } else {
        assert.equal(ok(await B('friends')).invites.length, 0)
        assert.equal((await B('table', { action: 'accept', ticket })).status, 403)
      }
      assert.equal(room.seats.filter((s) => s.dealt).length, 4)
      privateView(room)
      assert.equal((await A('table', cmd(room, 'tick'))).status, 409)
      const active = room.seats[room.hand.actor]
      if (active.ai) assert.equal((await A('table', cmd(room, 'fold'))).status, 403)
      await run("UPDATE friend_tables SET game=json_set(game,'$.due',1) WHERE id=?", room.room)
      const old = room
      if (!active.ai) {
        const actor = room.hand.actor === 0 ? A : B
        assert.equal((await actor('table', cmd(room, 'fold'))).status, 409)
      }
      await Promise.all([A('table', cmd(room, 'tick')), A('table', cmd(room, 'tick'))])
      room = ok(await A())
      assert.equal(room.version, old.version + 1)
      privateView(room)
      if (join.status !== 200)
        assert.equal((await A('table', cmd(room, 'invite', { seat: 7, name: Bname }))).status, 429)
      const after = ok(await A('table', cmd(room, 'leave')))
      assert.equal(after.room, null)
      if (join.status === 200) {
        const host = ok(await B())
        assert(host.host)
        ok(await B('table', cmd(host, 'leave')))
      }
    },
  )
  await t.test(
    'pending cancellation, late arrival, exact-once settled balances, 27 transfer and host lease',
    async () => {
      let v = ok(await B('table', { action: 'create', capacity: 8 }))
      for (let seat = 1; seat < 5; seat++)
        v = ok(await B('table', cmd(v, 'bot', { seat, style: seat })))
      v = ok(await B('table', cmd(v, 'invite', { seat: 6, name: Aname })))
      const firstTicket = ok(await A('friends')).invites[0].ticket
      v = ok(await B('table', cmd(v, 'start')))
      assert.equal(v.seats.filter((x) => x.dealt).length, 5)
      assert.equal(v.seats[6].state, 'empty')
      assert.equal((await A('table', { action: 'accept', ticket: firstTicket })).status, 403)
      v = ok(await B('table', cmd(v, 'invite', { seat: 6, name: Aname })))
      const ticket = ok(await A('friends')).invites[0].ticket
      const accept = { action: 'accept', ticket, time: Date.now() },
        acceptId = crypto.randomUUID()
      const responses = await Promise.all([
        A('table', accept, acceptId),
        A('table', accept, acceptId),
      ])
      for (const x of responses) {
        ok(x)
        assert.equal(x.me, 6)
        assert.equal(x.seats[6].state, 'waiting')
        assert.deepEqual(x.seats[6].cards, [])
        assert.deepEqual(x.hand.actions, {})
        privateView(x)
      }
      v = ok(await B())
      assert.equal((await A('table', cmd(v, 'claim'))).status, 403)
      assert.equal((await A('table', cmd(v, 'fold'))).status, 403)
      assert.equal((await A('table', { action: 'create', capacity: 4 })).status, 409)
      assert.equal((await B('table', cmd(v, 'clear', { seat: 6 }))).status, 409)
      // Synthetic frozen decision immediately before the final fold. The real
      // Worker must settle a single gift despite racing POSTs and a lost reply.
      const g = JSON.parse(
        (await db.prepare('SELECT game FROM friend_tables WHERE id=?').bind(v.room).first()).game,
      )
      g.hand = deal(
        [500, 500, 500, 500, 500, 0, 0, 0],
        { button: 2, number: 0, seats: [] },
        [],
        (deck) => {
          for (const [idx, card] of [
            [49, '7♠'],
            [44, '2♥'],
          ]) {
            const j = deck.indexOf(card)
            ;[deck[j], deck[idx]] = [deck[idx], deck[j]]
          }
          return deck
        },
      )
      assert.deepEqual(g.hand.seats[1].cards, ['7♠', '2♥'])
      act(g.hand, 1, 'raise', 30)
      while (g.hand.actor !== 0) act(g.hand, g.hand.actor, 'fold')
      g.due = Date.now() + 45000
      await run('UPDATE friend_tables SET game=? WHERE id=?', JSON.stringify(g), v.room)
      const id = crypto.randomUUID(),
        body = cmd(v, 'fold', { time: Date.now() })
      for (const x of await Promise.all([B('table', body, id), B('table', body, id)])) {
        ok(x)
        assert.equal(x.version, v.version + 1)
        assert.equal(x.hand.gift.total, 352)
        assert.equal(x.seats[1].stack, 867)
        assert.equal(x.seats[0].stack, 402)
        assert.deepEqual(x.seats[1].cards, [])
        assert.equal(x.seats[6].stack, 500)
        privateView(x)
      }
      const after = ok(await B('table', body, id))
      assert.equal((await B('table', body)).status, 409)
      assert.equal((await B('table', { ...body, action: 'call' }, id)).status, 409)
      v = ok(await B('table', cmd(after, 'start')))
      assert.equal(v.seats.filter((x) => x.dealt).length, 6)
      assert.equal(ok(await A()).seats[6].cards.length, 2)
      assert.equal(v.seats[6].cards.length, 0)
      privateView(v)
      // Restart the actual Worker over the same local D1. Continue a real randomly
      // shuffled hand. Only speed up the test clock for automated turns.
      const previous = ok(await A())
      await runtime.stop()
      runtime = await start(root, false)
      db = runtime.db
      assert.deepEqual(ok(await A()).seats, previous.seats)
      let completed = false
      for (let count = 0; count < 100; count++) {
        const left = ok(await A()),
          right = ok(await B())
        privateView(left)
        privateView(right)
        assert.equal(left.version, right.version)
        assert.deepEqual(left.hand.board, right.hand.board)
        assert.equal(left.hand.actor, right.hand.actor)
        assert.deepEqual(
          left.seats.map((s) => s.stack),
          right.seats.map((s) => s.stack),
        )
        if (left.phase === 'done') {
          assert.deepEqual(left.hand.pots, right.hand.pots)
          assert(left.hand.pots.length > 0)
          completed = true
          v = right
          break
        }
        const actor = left.hand.actor
        if (left.seats[actor].ai) {
          await run("UPDATE friend_tables SET game=json_set(game,'$.due',1) WHERE id=?", left.room)
          ok(await A('table', cmd(left, 'tick')))
        } else {
          const own = left.me === actor ? left : right
          const client = left.me === actor ? A : B
          const action = own.hand.actions.check ? 'check' : 'call'
          ok(await client('table', cmd(own, action)))
        }
      }
      assert(completed)
      await run('UPDATE friend_tables SET seen=0 WHERE id=?', v.room)
      assert.equal(ok(await conditional(A, v)).claim, true)
      const claims = await Promise.all([
        A('table', cmd(v, 'claim')),
        A('table', cmd(v, 'claim')),
      ])
      assert.equal(claims.filter((x) => x.status === 200).length, 1)
      const host = ok(await A())
      assert(host.host && !ok(await B()).host)
      assert.equal((await B('table', cmd(host, 'bot', { seat: 7, style: 1 }))).status, 403)
      const transfer = ok(await A('table', cmd(host, 'leave')))
      assert.equal(transfer.room, null)
      v = ok(await B())
      assert(v.host)
      privateView(v)
      ok(await B('table', cmd(v, 'leave')))
    },
  )
  await t.test(
    'deletion and blocking invalidate outstanding tickets and prevent unsolicited messages',
    async () => {
      const v = ok(await B('table', { action: 'create', capacity: 5 }))
      const reserved = ok(await B('table', cmd(v, 'invite', { seat: 2, name: Aname })))
      const ticket = ok(await A('friends')).invites[0].ticket
      ok(await relation(A, Bname, 'remove'))
      assert.deepEqual(ok(await A('friends')).invites, [])
      assert.equal((await A('table', { action: 'accept', ticket })).status, 403)
      assert.equal(ok(await B()).seats[2].state, 'empty')
      assert.equal(
        (await B('table', cmd(reserved, 'invite', { seat: 1, name: Aname }))).status,
        409,
      )
      ok(await relation(A, Bname, 'block'))
      assert.equal((await relation(B, Aname, 'request')).status, 404)
      await run('UPDATE friend_tables SET expires=0 WHERE id=?', v.room)
      assert.equal(ok(await B()).room, null)
      assert.equal((await B('table', cmd(reserved, 'start'))).status, 403)
    },
  )
  await t.test(
    'mobile and desktop send, accept, seat, play, reconnect and leave from the actual UI',
    async () => {
      const one = await device(browser, true),
        two = await device(browser)
      const p = one.page,
        q = two.page
      const snap = async (page, name) => {
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
        if (process.env.HUB_TABLE_SHOTS)
          await page.screenshot({
            path: process.env.HUB_TABLE_SHOTS + '/' + name + '.png',
            fullPage: !['create', 'notice'].includes(name),
            animations: 'disabled',
          })
      }
      const btn = (page, name) =>
        page.getByRole('button', { name, exact: typeof name === 'string' })
      const link = (page, name) => page.getByRole('link', { name }).first().click()
      const click = (page, name) => btn(page, name).click()
      await register(p, '林见青', await invite(db))
      await register(q, '夏知远', await invite(db))
      const P = await client(p),
        Q = await client(q)
      await click(p, /好友与通知/)
      await p.getByLabel('完整用户名').fill('夏知远')
      await click(p, '查找')
      await click(p, '发送申请')
      await expect(p.getByText('已发送好友申请')).toBeVisible()
      await click(p, '关闭好友')
      await click(q, /好友与通知/)
      await click(q, '接受')
      await expect(q.getByText('已成为好友')).toBeVisible()
      await click(q, '关闭好友')
      await link(p, '进入应用中心')
      await link(p, '进入牌桌')
      await click(p, /创建房间/)
      await p.getByRole('radio', { name: '8 席' }).check()
      await snap(p, 'create')
      await click(p, '创建并入座')
      await expect(p.locator('.chair')).toHaveCount(8)
      await click(p, /2 号席/)
      await click(p, '谨慎')
      await click(p, '添加 AI')
      await expect(p.locator('[data-seat="1"]')).toContainText('谨慎')
      await click(p, /4 号席/)
      await click(p, /夏知远.*邀请/)
      await expect(p.locator('[data-seat="3"]')).toContainText('待答复')
      await snap(p, 'invite')
      await click(q, /好友与通知/)
      await expect(btn(q, '接受入座')).toBeVisible()
      await snap(q, 'notice')
      await click(q, '接受入座')
      await expect(q.locator('.title')).toContainText('你在 4 席')
      await click(p, '同步牌桌')
      await expect(p.locator('[data-seat="3"]')).toContainText('已入座')
      await click(p, '开始对局')
      await click(q, '同步牌桌')
      await expect(btn(q, /跟注/)).toBeVisible()
      const first = ok(await P()),
        second = ok(await Q())
      assert.equal(first.version, second.version)
      assert.equal(first.room, second.room)
      assert.equal(second.hand.actor, 3)
      assert.equal(first.seats.filter((s) => s.dealt).length, 4)
      privateView(first)
      privateView(second)
      assert.equal(new Set([...first.seats[0].cards, ...second.seats[3].cards]).size, 4)
      assert.deepEqual(first.hand.actions, {})
      assert.equal((await P('table', cmd(first, 'call'))).status, 403)
      assert.equal((await Q('table', cmd(second, 'raise', { amount: 999999 }))).status, 422)
      const writes = [0, 0]
      const reads = [0, 0]
      for (const [index, page] of [p, q].entries())
        page.on('request', (req) => {
          if (!req.url().endsWith('/api/table')) return
          if (req.method() === 'POST' && req.postDataJSON().action === 'tick') writes[index]++
          if (req.method() === 'GET' && req.headers()['x-hub-table']) reads[index]++
        })
      const visibility = (page, hidden) =>
        page.evaluate((flag) => {
          Object.defineProperty(document, 'hidden', { configurable: true, value: flag })
          document.dispatchEvent(new Event('visibilitychange'))
        }, hidden)
      await snap(q, 'table')
      await click(q, /跟注/)
      await expect(btn(q, /跟注/)).toHaveCount(0)
      await p.reload()
      await expect(btn(p, /跟注/)).toBeVisible()
      assert.deepEqual(ok(await P()).seats[0].cards, first.seats[0].cards)
      await snap(p, 'play')
      await click(p, /跟注/)
      await expect(p.locator('.together')).toHaveAttribute(
        'data-version',
        String(first.version + 2),
      )
      const start = Date.now()
      await expect(p.locator('.together')).not.toHaveAttribute(
        'data-version',
        String(first.version + 2),
        { timeout: 5500 },
      )
      assert(Date.now() - start > 1100)
      assert.deepEqual(writes, [1, 0])
      // Simulate the host becoming hidden. The guest must observe the overdue
      // turn before posting a fallback. Neither page may spin on a stale view.
      await visibility(p, true)
      const beforeHide = reads[0]
      await expect.poll(() => writes[1], { timeout: 8500 }).toBe(1)
      await expect(q.locator('.together')).toHaveAttribute(
        'data-version',
        String(first.version + 4),
      )
      assert.equal(reads[0], beforeHide)
      assert(reads[1] > 0)
      assert.deepEqual(writes, [1, 1])
      await visibility(p, false)
      await expect(p.locator('.together')).toHaveAttribute(
        'data-version',
        String(first.version + 4),
      )
      await click(p, '离席')
      await click(p, '确认离席')
      await expect(btn(p, /创建房间/)).toBeVisible()
      await click(q, '同步牌桌')
      await expect(q.locator('.title')).toContainText('房主')
      assert.equal(ok(await P()).room, null)
      await click(q, '离席')
      await click(q, '确认离席')
      await expect(btn(q, /创建房间/)).toBeVisible()
      assert.deepEqual([...one.errors, ...two.errors], [])
      await one.context.close()
      await two.context.close()
    },
  )
  await t.test(
    'no direct private state, search limits and failure on database errors',
    async () => {
      assert.equal((await C('table?uid=other')).status, 404)
      const isolated = ok(await C('table', { action: 'create', capacity: 6 }))
      const replayRoom = await C(
        'table',
        cmd(isolated, 'bot', { seat: 1, style: 2, time: Date.now() - 600000 }),
      )
      assert.equal(replayRoom.status, 409)
      assert.equal(
        (await C('table', cmd(isolated, 'bot', { seat: 1, style: 2, uid: 'forged' }))).status,
        422,
      )
      ok(await C('table', cmd(isolated, 'leave')))
      const tag = (await (await c.page.request.get(origin + '/api/auth/session')).json()).sessionTag
      const lookup = () =>
        c.page.request.post(origin + '/api/friends/search', {
          headers: { Origin: origin, 'X-Hub-Session': tag },
          data: { name: Aname },
        })
      for (let n = 0; n < 15; n++) assert.equal((await lookup()).status(), 200)
      assert.equal((await lookup()).status(), 429)
      await run('ALTER TABLE friend_tables RENAME TO unavailable_tables')
      assert.equal((await A()).status, 503)
      assert.equal((await A('table', { action: 'create', capacity: 5 })).status, 503)
      await run('ALTER TABLE unavailable_tables RENAME TO friend_tables')
      assert.equal((await first("SELECT version FROM saves WHERE uid='old'")).version, 17)
    },
  )
  for (const [kind, values] of Object.entries(durations)) {
    values.sort((a, b) => a - b)
    t.diagnostic(
      'Local table HTTP ' +
        kind +
        ' ms, n=' +
        values.length +
        ' p50=' +
        values[Math.floor(values.length * 0.5)].toFixed(1) +
        ' p95=' +
        values[Math.floor(values.length * 0.95)].toFixed(1),
    )
  }
  assert.deepEqual([...a.errors, ...b.errors, ...c.errors], [])
}
