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
  // Seeding backdates the fixtures by two minutes, so do not span
  // a daily reset. Never adjust a system clock to make a run pass.
  const utc = Math.floor(Date.now() / 1000) % 86400
  assert(utc > 120 && utc < 86340, 'Run outside 23:59–00:02 UTC')
  const users = []
  for (let i = 0; i < 3; i++) {
    const tag = random(),
      key = random(),
      code = random(),
      uid = id()
    await run('INSERT INTO invitations VALUES(?,unixepoch()+600)', code)
    await run('INSERT INTO users VALUES(?,?,?,?,0,?)', uid, '测试员' + i, random(), random(), code)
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
  async function call(label, i, channel, body, sample = false, more = {}) {
    const headers = {
      ...users[i].headers,
      ...more,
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
    assert.equal(res.status, label === 'capped' ? 429 : 200, value.detail)
    if (sample) console.log(label, 'D1 read/write', ...rows)
    else (results[label] ??= []).push(elapsed)
    return value
  }
  const snapshots = []
  async function measure(n, sample = false) {
    const i = n % 3,
      viewer = (i + 1) % 3
    await call('send', i, null, { action: 'send', channel: group, text: '今日练习' }, sample)
    const p = await call(
      'group',
      viewer,
      group,
      null,
      sample,
      snapshots[viewer] ? { 'X-Hub-Snapshot': snapshots[viewer] } : {},
    )
    snapshots[viewer] = p.snapshot
    assert.equal(p.items.length, 20)
    await call(
      'ack',
      viewer,
      null,
      {
        action: 'read',
        channel: group,
        message: p.items.at(-1).id,
      },
      sample,
    )
    const idle = await call(
      'idle',
      viewer,
      group,
      null,
      sample,
      p.snapshot ? { 'X-Hub-Snapshot': p.snapshot } : {},
    )
    if (p.snapshot) assert.equal(idle.same, true)
    await call('index', i, null, null, sample)
    await call('table', i, 't.' + room, null, sample)
    await call('private', i % 2, direct, null, sample)
    assert.equal(
      (await call('older', viewer, group, null, sample, { 'X-Hub-Before': p.items[0].id })).items
        .length,
      20,
    )
    const info = await call('manage', i, group, null, sample, { 'X-Hub-Manage': '1' })
    assert.equal(info.members.length, 3)
  }
  for (let n = 0; n < 48; n++) await measure(n)
  await measure(0, true)
  // Fill the UTC counter through real inserts. Use yesterday's aged rows as
  // cleanup work only after seeding. Always use just three synthetic authors.
  const total = async () =>
    (await db.prepare('SELECT total FROM chat_days WHERE day=unixepoch()/86400').first()).total
  for (let left = 599 - (await total()); left > 0; left -= 30)
    await db.batch(
      Array.from({ length: Math.min(left, 30) }, (_, k) =>
        db
          .prepare(
            'INSERT INTO chat_messages(id,channel,author,body,sent) VALUES(?,?,?,?,unixepoch()-120)',
          )
          .bind(id(), group, users[k % 3].uid, '接近限额'),
      ),
    )
  assert.equal(await total(), 599)
  await run('UPDATE chat_messages SET sent=unixepoch()-604801 WHERE seq<=12')
  const send = { action: 'send', channel: group, text: '最后一条' }
  await call('cleanup600', 1, null, send, true)
  assert.equal(await total(), 600)
  assert.equal(
    (
      await db
        .prepare('SELECT count(*) n FROM chat_messages WHERE sent<=unixepoch()-604800')
        .first()
    ).n,
    4,
  )
  await call('capped', 2, null, send, true)
  assert.equal(await total(), 600)
  await call('index', 0, null, null, true)
  const full = await call('group', 0, group, null, true)
  await call('idle', 0, group, null, true, full.snapshot ? { 'X-Hub-Snapshot': full.snapshot } : {})
  if (process.argv.includes('--samples')) console.log('samples', JSON.stringify(results))
  for (const [name, values] of Object.entries(results)) {
    values.sort((a, b) => a - b)
    console.log(
      name,
      values.length,
      'workerd CPU ms p50/p95/max',
      ...[0.5, 0.95, 1].map((q) => values[Math.ceil(q * values.length) - 1].toFixed(3)),
    )
  }
} finally {
  await stop()
  rmSync(dir, { recursive: true, force: true })
}
