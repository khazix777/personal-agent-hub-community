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
  expect,
  origin,
} from './runtime.mjs'
const id = () => crypto.randomUUID()
const ok = (r) => {
  assert.equal(r.status, 200, r.detail)
  return r
}
async function client(page) {
  const tag = (await (await page.request.get(origin + '/api/auth/session')).json()).sessionTag
  return async (body, channel, path = 'chat', key = id(), extra = {}) => {
    const r = await page.request.fetch(origin + '/api/' + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        Origin: origin,
        'X-Hub-Session': tag,
        'Idempotency-Key': key,
        ...(channel ? { 'X-Hub-Chat': channel } : {}),
        ...extra,
      },
      data: body ? { time: Date.now(), ...body } : undefined,
    })
    const val = await r.json()
    if (path !== 'table')
      assert(
        !/"(?:uid|hash|credential|pub|deck|cards|memory|game|stack|wallet|author|sessionTag|seq|reporter)"\s*:/.test(
          JSON.stringify(val),
        ),
      )
    assert.equal(r.headers()['cache-control'], 'no-store')
    return { ...val, status: r.status() }
  }
}
const inbox = async (a) => ok(await a(null, null, 'friends'))
const contacts = async (a, name, action) => {
  const stamp = (await inbox(a)).links.find((x) => x.name === name)?.stamp ?? null
  return ok(await a({ name, action, stamp }, null, 'friends'))
}
const table = async (a, action, props = {}, v) =>
  ok(
    await a(
      { action, ...props, ...(v ? { room: v.room, version: v.version } : {}) },
      null,
      'table',
    ),
  )
const write = (a, channel, text) => a({ action: 'send', channel, text })
const read = async (a, c) => ok(await a(null, c))
const poll = (a, c, page, headers = {}) =>
  a(null, c, 'chat', id(), { 'X-Hub-Snapshot': page.snapshot, ...headers })
const manage = (a, c) => a(null, c, 'chat', id(), { 'X-Hub-Manage': '1' })
const index = async (a, c) => (await inbox(a)).channels.find((x) => x.channel === c)
const stamp = async (a, name) => (await inbox(a)).links.find((x) => x.name === name).stamp
export async function chatTests(t) {
  stage()
  const root = makeDir()
  let runtime = await start(root, 'social')
  const browser = await chromium.launch({ executablePath: process.env.HUB_CHROMIUM || undefined })
  t.after(async () => {
    await browser.close()
    await runtime.stop()
    rmSync(root, { recursive: true, force: true })
  })
  const run = (query, ...args) =>
    runtime.db
      .prepare(query)
      .bind(...args)
      .run()
  const first = (q, ...args) =>
    runtime.db
      .prepare(q)
      .bind(...args)
      .first()
  await t.test(
    '0004 only backfills live channels without modifying an existing save, friendship or table',
    async () => {
      const code = 'n'.repeat(42)
      for (const user of ['a', 'b']) {
        await run('INSERT INTO invitations VALUES(?,unixepoch()+600)', user + code)
        await run(
          'INSERT INTO users VALUES(?,?,?,?,0,?)',
          user,
          '旧用户' + user,
          user,
          user,
          user + code,
        )
      }
      await run("INSERT INTO saves VALUES('a','rooms',42,'{}',NULL,NULL,NULL)")
      await run(
        "INSERT INTO social_links VALUES('a','b','friend','a',?,0,0,0,0,'a',?,'x')",
        id(),
        id(),
      )
      await run(
        "INSERT INTO friend_tables VALUES(?,17,'a',1,unixepoch()+3600,?,?,'a',?,'y')",
        id(),
        JSON.stringify([{ uid: 'a' }, null, null, null]),
        '{}',
        id(),
      )
      const snapshot = () =>
        Promise.all(
          ['users', 'saves', 'social_links', 'friend_tables', 'table_members'].map((n) =>
            runtime.db
              .prepare('SELECT * FROM ' + n)
              .all()
              .then((x) => x.results),
          ),
        )
      const prev = await snapshot()
      await migrate(runtime.db, '0004_chat')
      assert.deepEqual(await snapshot(), prev)
      assert.equal((await first('SELECT count(*) n FROM chat_roster')).n, 3)
    },
  )
  const users = [await device(browser), await device(browser, true), await device(browser)]
  const names = ['林见青', '夏知远', '周晴川']
  for (const [i, x] of users.entries()) await register(x.page, names[i], await invite(runtime.db))
  const [A, B, C] = await Promise.all(users.map((x) => client(x.page)))
  for (const i of [1, 2]) {
    await contacts(A, names[i], 'request')
    await contacts(i === 1 ? B : C, names[0], 'accept')
  }
  const dm = 'd.' + (await stamp(A, names[1]))
  const html = '<img src=x onerror="window.evil=1"> 晚上好'
  await t.test(
    'private replies, concurrent delivery, exact replay, unread, escaped text and rejected cross-user access',
    async () => {
      assert.equal((await fetch(origin + '/api/chat')).status, 401)
      assert.equal(
        (await A(null, dm, 'chat', id(), { Origin: 'https://other.invalid' })).status,
        403,
      )
      assert.equal((await A(null, dm, 'chat', id(), { 'X-Hub-Session': 'wrong' })).status, 401)
      assert.equal((await C(null, dm)).status, 403)
      assert.equal((await write(C, dm, '旁观')).status, 403)
      assert.equal(
        (await A({ action: 'send', channel: dm, text: '冒充', author: names[1] })).status,
        422,
      )
      assert.equal((await write(A, dm, '七'.repeat(401))).status, 422)
      assert.equal((await write(A, dm, '  ')).status, 422)
      const msg = { time: Date.now(), action: 'send', channel: dm, text: html },
        key = id()
      const twice = await Promise.all([A(msg, null, 'chat', key), A(msg, null, 'chat', key)])
      twice.forEach(ok)
      assert.equal((await A({ ...msg, text: 'changed' }, null, 'chat', key)).status, 409)
      const pending = await inbox(B)
      assert(!JSON.stringify(pending).includes(html))
      assert.equal(pending.channels.find((x) => x.channel === dm).unread, 1)
      const items = (await read(B, dm)).items
      assert.equal(items.length, 1)
      assert.equal(items[0].body, html)
      const message = items[0].id
      assert.equal((await C({ action: 'report', channel: dm, message })).status, 409)
      ok(await B({ action: 'report', channel: dm, message }))
      assert.equal((await first('SELECT count(*) n FROM chat_reports')).n, 1)
      ok(await B({ action: 'read', channel: dm, message }))
      ok(await B({ action: 'read', channel: dm, message }))
      assert.equal((await index(B, dm)).unread, 0)
      ok(await write(B, dm, '晚上好，稍后见。'))
      assert.equal((await index(A, dm)).unread, 1)
      const parallel = await Promise.all([write(A, dm, '一'), write(B, dm, '二')])
      parallel.forEach(ok)
      assert.deepEqual(
        (await read(A, dm)).items.map((x) => x.id),
        (await read(B, dm)).items.map((x) => x.id),
      )
    },
  )
  let g
  const inviteTo = async (name) =>
    ok(await A({ action: 'invite', channel: g, stamp: await stamp(A, name) }))
  await t.test(
    'invite-only group, ownership, history boundary, pagination and no history on rejoin',
    async () => {
      g = ok(await A({ action: 'create', title: '周末小组' })).channel
      ok(await write(A, g, '旧记录'))
      await inviteTo(names[1])
      let ticket = (await inbox(B)).groups[0].ticket
      assert.equal((await C({ action: 'accept', ticket })).status, 403)
      assert.equal((await B(null, g)).status, 403)
      assert.equal((await manage(B, g)).status, 403)
      assert.equal(ok(await manage(A, g)).pending[0].ticket, ticket)
      ok(await A({ action: 'cancel', ticket }))
      assert.equal((await B({ action: 'accept', ticket })).status, 403)
      for (const [user, name] of [
        [B, names[1]],
        [C, names[2]],
      ]) {
        await inviteTo(name)
        ticket = (await inbox(user)).groups[0].ticket
        ok(await user({ action: 'accept', ticket }))
        assert.equal((await read(user, g)).items.length, 0)
        assert.equal((await user({ action: 'accept', ticket })).status, 403)
      }
      assert.equal((await B({ action: 'rename', channel: g, title: '篡改' })).status, 403)
      assert.equal((await C({ action: 'kick', channel: g, name: names[1] })).status, 403)
      ok(await A({ action: 'rename', channel: g, title: '好友牌友' }))
      for (let i = 0; i < 22; i++) ok(await write([A, B, C][i % 3], g, '群聊 ' + i))
      const list = await read(B, g)
      assert(list.more)
      assert.equal(list.members, undefined)
      assert.equal(list.pending, undefined)
      assert.equal(list.size, 3)
      const quiet = ok(await poll(B, g, list))
      assert.deepEqual(Object.keys(quiet).sort(), ['clock', 'same', 'status'])
      assert.equal(quiet.same, true)
      assert.equal(ok(await poll(C, g, list)).items.length, 20)
      assert.equal(ok(await manage(B, g)).items, undefined)
      assert.equal(ok(await manage(B, g)).members.length, 3)
      assert.equal((await poll(B, g, { snapshot: 'bad' })).status, 422)
      assert.equal(
        ok(await poll(B, g, { snapshot: '1000000000' + list.snapshot.slice(10) })).items.length,
        20,
      )
      assert.equal(
        ok(await poll(B, g, { snapshot: '9999999999' + list.snapshot.slice(10) })).items.length,
        20,
      )
      assert.equal(list.items.length, 20)
      const older = ok(await B(null, g, 'chat', id(), { 'X-Hub-Before': list.items[0].id }))
      assert.deepEqual(
        older.items.map((m) => m.body),
        ['群聊 0', '群聊 1'],
      )
      assert.equal(ok(await poll(B, g, older, { 'X-Hub-Before': list.items[0].id })).same, true)
      assert.equal(ok(await poll(B, g, older)).items.length, 20)
      assert.equal((await index(C, g)).unread, 15)
      const prior = await read(C, g)
      ok(await C({ action: 'leave', channel: g }))
      assert.equal((await C(null, g)).status, 403)
      assert.equal((await write(C, g, '已退出')).status, 403)
      assert.equal((await poll(C, g, prior)).status, 403)
      assert.equal((await manage(C, g)).status, 403)
      await inviteTo(names[2])
      ok(await C({ action: 'accept', ticket: (await inbox(C)).groups[0].ticket }))
      assert.equal((await read(C, g)).items.length, 0)
      assert.deepEqual(ok(await poll(C, g, prior)).items, [])
      ok(await A({ action: 'kick', channel: g, name: names[2] }))
      assert.equal((await C(null, g)).status, 403)
    },
  )
  await t.test(
    'table chat follows real memberships through layout changes, restart, departure and reentry',
    async () => {
      let v = await table(A, 'create', { capacity: 6 })
      const c = 't.' + v.room
      ok(await write(A, c, '入座之前'))
      v = await table(A, 'invite', { seat: 2, name: names[1] }, v)
      assert.equal((await B(null, c)).status, 403)
      v = await table(B, 'accept', { ticket: (await inbox(B)).invites[0].ticket })
      assert.equal((await read(B, c)).items.length, 0)
      ok(await write(B, c, '先来一手吧'))
      v = await table(A, 'bot', { seat: 4, style: 2 }, v)
      assert.equal((await read(B, c)).items[0].body, '先来一手吧')
      assert.equal((await C(null, c)).status, 403)
      await runtime.stop()
      runtime = await start(root, false)
      assert.equal((await read(A, c)).items.at(-1).body, '先来一手吧')
      const previous = await read(B, c)
      assert.equal(ok(await poll(B, c, previous)).same, true)
      await table(B, 'leave', {}, v)
      assert.equal((await poll(B, c, previous)).status, 403)
      assert.equal((await B(null, c)).status, 403)
      assert.equal((await write(B, c, '已离席')).status, 403)
      v = ok(await A(null, null, 'table'))
      v = await table(A, 'invite', { seat: 2, name: names[1] }, v)
      v = await table(B, 'accept', { ticket: (await inbox(B)).invites[0].ticket })
      assert.equal((await read(B, c)).items.length, 0)
      assert.deepEqual(ok(await poll(B, c, previous)).items, [])
      v = await table(A, 'start', {}, v)
      ok(await write(B, c, '开局啦'))
      assert.equal((await read(A, c)).items.at(-1).body, '开局啦')
      assert.equal(ok(await B(null, null, 'table')).version, v.version)
    },
  )
  await run('DELETE FROM attempts')
  await browserFlow(t, users, names, dm, A, B, C)
  await t.test(
    'delete, block, two-way shared space filtering, retention, quota and disabled sessions',
    async () => {
      const prior = 'd.' + (await stamp(C, names[0]))
      await contacts(C, names[0], 'remove')
      assert.equal((await write(A, prior, '删除后')).status, 403)
      assert.equal((await C(null, prior)).status, 403)
      const absent = (await inbox(A)).links.find((x) => x.name === names[2])
      assert(!absent)
      // The newest message belongs to A. Blocking B must invalidate older
      // messages even though the most recent visible ID is unchanged.
      ok(await write(A, g, '仍在群内'))
      const [ag, bg, direct] = await Promise.all([read(A, g), read(B, g), read(B, dm)])
      assert(ag.items.some((x) => x.name === names[1]))
      await contacts(A, names[1], 'block')
      assert.equal((await poll(B, dm, direct)).status, 403)
      const visible = ok(await poll(A, g, ag))
      assert.equal(visible.items.at(-1).id, ag.items.at(-1).id)
      assert(!visible.items.some((x) => x.name === names[1]))
      assert(!ok(await poll(B, g, bg)).items.some((x) => x.name === names[0]))
      assert.equal((await index(B, g)).unread, 7)
      assert.equal((await A(null, dm)).status, 403)
      assert.equal((await write(B, dm, '不再是好友')).status, 403)
      ok(await write(B, g, '屏蔽后'))
      assert(!(await read(A, g)).items.some((x) => x.name === names[1]))
      assert(!(await read(B, g)).items.some((x) => x.name === names[0]))
      ok(await A({ action: 'close', channel: g }))
      assert.equal((await B(null, g)).status, 403)
      assert.equal((await manage(B, g)).status, 403)
      const c = 't.' + ok(await B(null, null, 'table')).room
      await run('UPDATE chat_messages SET sent=unixepoch()-604801')
      assert.equal((await read(B, c)).items.length, 0)
      await run('UPDATE chat_days SET total=599 WHERE day=unixepoch()/86400')
      const final = await Promise.all([write(A, c, '最后一条甲'), write(B, c, '最后一条乙')])
      assert.equal(final.filter((x) => x.status === 200).length, 1)
      assert.equal(
        (await first('SELECT total FROM chat_days WHERE day=unixepoch()/86400')).total,
        600,
      )
      assert.equal((await write(B, c, '超限')).status, 429)
      await run('UPDATE chat_days SET total=1')
      await run(
        'UPDATE chat_sender_day SET total=240 WHERE author=(SELECT id FROM users WHERE name=?)',
        names[0],
      )
      assert.equal((await write(A, c, '到达每日上限')).status, 429)
      const count = async () =>
        (await first('SELECT count(*) AS n FROM chat_messages WHERE sent>unixepoch()-604800')).n
      const before = await count()
      await run(
        'UPDATE chat_sender_day SET day=day-1 WHERE author=(SELECT id FROM users WHERE name=?)',
        names[0],
      )
      const hit = await write(A, c, '次日首次')
      ok(hit)
      await run('UPDATE attempts SET n=120 WHERE expires>=unixepoch()')
      assert.equal((await write(A, c, '写预算不足')).status, 429)
      assert.equal(await count(), before + 1)
      await run('DELETE FROM attempts')
      ok(await write(A, c, '次日'))
      assert.equal(
        (
          await first(
            'SELECT total FROM chat_sender_day WHERE author=(SELECT id FROM users WHERE name=?)',
            names[0],
          )
        ).total,
        2,
      )
      for (let i = 0; i < 19; i++) ok(await write(B, c, '限速 ' + i))
      if (final[1].status !== 200) ok(await write(B, c, '最后一条'))
      assert.equal((await write(B, c, '超过每分钟上限')).status, 429)
      await run('DELETE FROM sessions WHERE uid=(SELECT id FROM users WHERE name=?)', names[1])
      assert.equal((await B(null, c)).status, 401)
      assert.equal((await write(B, c, '过期')).status, 401)
    },
  )
}

async function browserFlow(t, users, names, dm, A, B, C) {
  await t.test(
    'actual phone and desktop entry, opt-in group, XSS-safe messages, private replies, visible polling and table chat',
    async () => {
      const [p, q, r] = users.map((x) => x.page)
      const button = (page, name) =>
        page.getByRole('button', { name, exact: typeof name === 'string' })
      const click = (page, name) => button(page, name).click()
      const screen = async (page, name) => {
        const ok = await page.evaluate(() =>
          [
            document.documentElement,
            ...document.querySelectorAll('dialog[open],.thread,.feed'),
          ].every((el) => el.scrollWidth <= el.clientWidth + 1),
        )
        assert(ok, 'unexpected horizontal scroll on ' + name)
        if (process.env.HUB_CHAT_SHOTS)
          await page.screenshot({
            path: process.env.HUB_CHAT_SHOTS + '/' + name + '.png',
            animations: 'disabled',
          })
      }
      const say = async (page, text) => {
        await page.getByLabel('输入消息').fill(text)
        await click(page, '发送')
        await expect(page.locator('.mine .bubble p').filter({ hasText: text }).last()).toBeVisible()
      }
      const open = (pg) => click(pg, /聊天中心/)
      const enter = async (pg, title) => {
        await pg.locator('button.conversation').filter({ hasText: title }).first().click()
        await expect(pg.getByLabel('输入消息')).toBeVisible()
      }
      let aiCalls = 0
      for (const pg of [p, q, r])
        pg.on('request', (req) => {
          if (req.url().includes('/api/ai/')) aiCalls++
        })
      await open(q)
      await enter(q, names[0])
      await expect(q.locator('.feed')).toContainText('onerror=')
      assert.equal(await q.locator('.feed img').count(), 0)
      assert.equal(await q.evaluate(() => window.evil), undefined)
      await say(q, '这周六想一起打牌吗？')
      await click(p, /好友与通知/)
      await p
        .locator('.row')
        .filter({ hasText: names[1] })
        .getByRole('button', { name: '私聊' })
        .click()
      await expect(p.locator('.feed')).toContainText('这周六想一起打牌吗？')
      await say(p, '好呀，晚上八点见！')
      await expect(q.locator('.feed')).toContainText('晚上八点见', { timeout: 8500 })
      await expect.poll(async () => (await index(B, dm)).unread).toBe(0)
      await say(q, '我来叫上大家，建个群吧。')
      await say(p, '好，我去建群。')
      await click(q, '刷新聊天')
      await expect(q.locator('.feed')).toContainText('好，我去建群。')
      await screen(q, 'private')
      await q.evaluate(() => {
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: {
            async writeText(value) {
              window.selectedText = value
            },
          },
        })
      })
      await button(q, '消息操作').last().click()
      await click(q, '复制单条供 AI 使用')
      assert.equal(await q.evaluate(() => window.selectedText), '好，我去建群。')
      assert.equal(aiCalls, 0)
      await click(p, '＋ 新建群')
      await p.getByLabel('群名称', { exact: true }).fill('周六夜话')
      await click(p, '创建群聊')
      for (const guest of [1, 2]) {
        await click(p, '邀请 ' + names[guest])
        await expect(p.locator('.settings .row').filter({ hasText: names[guest] })).toContainText(
          '撤回邀请',
        )
      }
      await screen(p, 'manage')
      await click(p, '返回对话')
      await say(p, '欢迎加入周六夜话。')
      await click(q, '关闭聊天')
      for (const pg of [q, r]) {
        await open(pg)
        await click(pg, '接受入群')
        await enter(pg, '周六夜话')
        await expect(pg.locator('.feed')).not.toContainText('欢迎加入')
      }
      await say(q, '大家好！周六见。')
      await say(r, '我也来，牌桌上见！')
      await say(p, '好，等大家到齐就开桌。')
      await click(p, '刷新聊天')
      await expect(p.locator('.feed')).toContainText('我也来')
      await screen(p, 'group')
      await click(q, '刷新聊天')
      await expect(q.locator('.feed')).toContainText('等大家')
      await screen(q, 'mobile')
      let polls = 0
      q.on('request', (req) => {
        if (req.url() === origin + '/api/chat' && req.method() === 'GET') polls++
      })
      const hide = (hidden) =>
        q.evaluate((flag) => {
          Object.defineProperty(document, 'hidden', { configurable: true, value: flag })
          document.dispatchEvent(new Event('visibilitychange'))
        }, hidden)
      await hide(true)
      await expect(q.locator('.feed')).toHaveCount(0)
      await say(r, '还有谁要来？')
      await new Promise((resolve) => setTimeout(resolve, 4000))
      assert.equal(polls, 0)
      await hide(false)
      await expect(q.locator('.feed')).toContainText('还有谁要来？')
      assert(polls >= 1)
      for (const width of [390, 430, 375]) {
        await q.setViewportSize({ width, height: 812 })
        assert(await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
      }
      await click(q, '返回聊天列表')
      await screen(q, 'list')
      await click(q, '关闭聊天')
      await click(q, /好友与通知/)
      await click(q, /返回我的好友桌/)
      await click(q, '桌聊')
      await expect(q.locator('.feed')).toContainText('开局啦')
      const room = 't.' + ok(await A(null, null, 'table')).room
      ok(await write(A, room, '很高兴一起玩，慢慢来。'))
      await say(q, '下一手继续吗？')
      await screen(q, 'table')
      await click(q, '关闭聊天')
      await q.reload()
      await click(q, '桌聊')
      await expect(q.locator('.feed')).toContainText('下一手继续吗？')
      await click(q, '关闭聊天')
      const g = (await inbox(A)).channels.find((x) => x.title === '周六夜话').channel
      ok(await A({ action: 'kick', channel: g, name: '周晴川' }))
      await expect(r.locator('.feed')).toHaveCount(0, { timeout: 17000 })
      await expect(r.locator('.messenger')).not.toContainText('还有谁要来')
      await click(p, '关闭聊天')
      await click(r, '关闭聊天')
      for (const x of users) assert.deepEqual(x.errors, [])
    },
  )
}
