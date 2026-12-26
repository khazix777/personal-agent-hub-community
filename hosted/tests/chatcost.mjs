// Optional Linux benchmark. Synthetic data only. The clock covers the local workerd
// main thread, including Miniflare D1 and HTTP plumbing, not production billing.
import { execFileSync } from 'node:child_process'
import { readFileSync, rmSync } from 'node:fs'
import assert from 'node:assert/strict'
import { makeDir, origin, stage, start } from './runtime.mjs'
import { random, digest } from '../src/common.mjs'
import worker from '../src/worker.mjs'

assert.equal(origin, 'http://localhost:8793')
stage()
const dir = makeDir()
const { db, stop } = await start(dir)
try {
  const pid = execFileSync('pgrep', ['-P', String(process.pid), '-x', 'workerd'])
    .toString()
    .trim()
  assert.match(pid, /^\d+$/)
  const cpu = () => Number(readFileSync('/proc/' + pid + '/schedstat', 'utf8').split(' ')[0])
  const id = () => crypto.randomUUID()
  const run = (q, ...args) =>
    db
      .prepare(q)
      .bind(...args)
      .run()
  const users = []
  for (let i = 0; i < 3; i++) {
    const tag = random(),
      key = random(),
      code = random(),
      uid = id()
    await run('INSERT INTO invitations VALUES(?,unixepoch()+600)', code)
    await run(
      'INSERT INTO users VALUES(?,?,?,?,0,?)',
      uid,
      '测试员' + i,
      random(),
      random(),
      code,
    )
    await run('INSERT INTO sessions VALUES(?,?,?,unixepoch()+3600)', await digest(key), uid, tag)
    users.push({
      uid,
      headers: { Origin: origin, 'X-Hub-Session': tag, Cookie: '__Host-hub=' + key },
    })
  }
  const [a, b] = users
    .slice(0, 2)
    .map((u) => u.uid)
    .sort()
  const stamp = id(),
    group = 'g.' + id(),
    room = id(),
    direct = 'd.' + stamp
  await run(
    "INSERT INTO social_links VALUES(?,?,'pending',?,?,0,0,unixepoch()+600,0,?,?,'x')",
    a,
    b,
    a,
    id(),
    a,
    id(),
  )
  await run("UPDATE social_links SET state='friend', stamp=?,request=?", stamp, id())
  await run('INSERT INTO chat_groups VALUES(?,?,?)', group, users[0].uid, '练习组')
  await run(
    "INSERT INTO friend_tables VALUES(?,1,?,unixepoch(),unixepoch()+3600,?,?,?,?,'y')",
    room,
    users[0].uid,
    JSON.stringify([...users.map(({ uid }) => ({ uid })), null]),
    '{}',
    users[0].uid,
    id(),
  )
  for (let i = 1; i < 3; i++) {
    await run('INSERT INTO chat_roster(uid,channel) VALUES(?,?)', users[i].uid, group)
    await run('INSERT INTO table_members VALUES(?,?,?)', users[i].uid, room, i)
  }
  for (const channel of [group, direct, 't.' + room]) {
    for (let j = 0; j < (channel === group ? 8 : 1); j++)
      await db.batch(
        Array.from({ length: 30 }, (_, i) =>
          db
            .prepare(
              'INSERT INTO chat_messages(id,channel,author,body,sent) VALUES(?,?,?,?,unixepoch()-120)',
            )
            .bind(
              id(),
              channel,
              users[i % (channel === direct ? 2 : 3)].uid,
              '合成文字'.repeat(10),
            ),
        ),
      )
  }
  // Inspect actual emulator metadata separately, outside the timed HTTP requests.
  let rows
  const count = (result) => {
    rows[0] += result.meta.rows_read
    rows[1] += result.meta.rows_written
    return result
  }
  const DB = {
    prepare(q) {
      return {
        bind(...args) {
          const bound = db.prepare(q).bind(...args)
          return {
            bound,
            async first() {
              return count(await bound.all()).results[0] ?? null
            },
            async run() {
              return count(await bound.run())
            },
            async all() {
              return count(await bound.all())
            },
          }
        },
      }
    },
    async batch(list) {
      return (await db.batch(list.map((s) => s.bound))).map(count)
    },
  }
  const results = {}
  async function call(label, i, channel, body, sample = false) {
    const headers = {
      ...users[i].headers,
      ...(channel ? { 'X-Hub-Chat': channel } : {}),
      ...(body ? { 'Content-Type': 'application/json', 'Idempotency-Key': id() } : {}),
    }
    const url = origin + '/api/' + (label === 'index' ? 'friends' : 'chat')
    const init = {
      method: body ? 'POST' : 'GET',
      headers,
      body: body ? JSON.stringify({ ...body, time: Date.now() }) : undefined,
    }
    rows = [0, 0]
    const begin = cpu()
    const res = sample
      ? await worker.fetch(new Request(url, init), { DB, ORIGIN: origin })
      : await fetch(url, init)
    const value = await res.json()
    const elapsed = (cpu() - begin) / 1e6
    assert.equal(res.status, 200, value.detail)
    if (sample) console.log(label, 'D1 read/write', ...rows)
    else (results[label] ??= []).push(elapsed)
    return value
  }
  for (let n = 0; n < 48; n++) {
    const i = n % 3
    await call('send', i, null, { action: 'send', channel: group, text: '今日练习' })
    const p = await call('group', (i + 1) % 3, group)
    assert.equal(p.items.length, 20)
    await call('ack', (i + 1) % 3, null, {
      action: 'read',
      channel: group,
      message: p.items.at(-1).id,
    })
    await call('index', i)
    await call('table', i, 't.' + room)
    await call('private', i % 2, direct)
  }
  for (const [name, values] of Object.entries(results)) {
    values.sort((a, b) => a - b)
    console.log(
      name,
      values.length,
      'workerd CPU ms p50/p95/max',
      ...[0.5, 0.95, 1].map((q) => values[Math.ceil(q * values.length) - 1].toFixed(3)),
    )
  }
  await call('send', 0, null, { action: 'send', channel: group, text: '练习' }, true)
  const p = await call('group', 1, group, null, true)
  await call('ack', 1, null, { action: 'read', channel: group, message: p.items.at(-1).id }, true)
  await call('private', 0, direct, null, true)
  await call('table', 0, 't.' + room, null, true)
  await call('index', 0, null, null, true)
} finally {
  await stop()
  rmSync(dir, { recursive: true, force: true })
}
