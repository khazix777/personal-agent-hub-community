// Local Linux diagnostic. No real accounts, remote D1 or Cloudflare login.
// As in chatcost, the main-thread time includes the emulator and HTTP transport.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, rmSync } from 'node:fs'
import { makeDir, origin, stage, start } from './runtime.mjs'
import { random, digest } from '../src/common.mjs'
import worker from '../src/worker.mjs'
import { freshProfile as spark } from '../../frontend/src/modules/spark/camp.ts'
import { freshProfile as aero } from '../../frontend/src/modules/aero/hangar.ts'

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
  const run = (q, ...args) =>
    db
      .prepare(q)
      .bind(...args)
      .run()
  const uid = crypto.randomUUID(),
    key = random(),
    tag = random(),
    code = random()
  await run('INSERT INTO invitations VALUES(?,unixepoch()+600)', code)
  await run('INSERT INTO users VALUES(?,?,?,?,0,?)', uid, uid, random(), random(), code)
  await run('INSERT INTO sessions VALUES(?,?,?,unixepoch()+600)', await digest(key), uid, tag)
  const headers = {
    'Content-Type': 'application/json',
    'X-Hub-Session': tag,
    Cookie: '__Host-hub=' + key,
    Origin: origin,
  }
  // Probe D1 separately. The timed requests below always hit the staged Worker.
  let rows
  function count(result) {
    rows.queries++
    rows.read += result.meta.rows_read
    rows.written += result.meta.rows_written
    return result
  }
  const DB = {
    async batch(statements) {
      return (await db.batch(statements.map((s) => s.stmt))).map(count)
    },
    prepare(q) {
      return {
        bind(...args) {
          const stmt = db.prepare(q).bind(...args)
          return {
            stmt,
            async first() {
              return count(await stmt.all()).results[0] ?? null
            },
          }
        },
      }
    },
  }
  for (const [game, init] of Object.entries({ spark, aero })) {
    const url = origin + '/api/arcade/' + game
    const profile = init()
    const samples = { GET: [], PUT: [] }
    const get = { headers }
    const put = (revision) => ({
      method: 'PUT',
      headers,
      body: JSON.stringify({ revision, profile }),
    })
    async function probe(label, request, status = 200) {
      rows = { queries: 0, read: 0, written: 0 }
      const res = await worker.fetch(new Request(url, request), { DB, ORIGIN: origin })
      assert.equal(res.status, status)
      console.log(game, label, rows)
    }
    await probe('empty', get)
    await probe('create', put(0))
    await probe('load', get)
    await probe('save', put(1))
    await probe('conflict', put(1), 409)
    async function measure(request, warmup) {
      const start = cpu()
      const res = await fetch(url, request)
      const data = await res.json()
      const ms = (cpu() - start) / 1e6
      assert.equal(res.status, 200)
      if (!warmup) samples[request.method ?? 'GET'].push(ms)
      return data
    }
    for (let n = 0; n < 52; n++) {
      const revision = 2 + n
      assert.deepEqual(await measure(get, n < 4), { revision, profile })
      profile.high = !profile.high
      assert.deepEqual(await measure(put(revision), n < 4), { revision: revision + 1 })
    }
    for (const [method, times] of Object.entries(samples)) {
      times.sort((a, b) => a - b)
      const percentile = (p) => times[Math.ceil(times.length * p) - 1].toFixed(3)
      console.log(game, method, 'workerd main thread ms', {
        samples: times.length,
        median: percentile(0.5),
        p95: percentile(0.95),
        max: percentile(1),
      })
    }
  }
} finally {
  await stop()
  rmSync(dir, { recursive: true, force: true })
}
