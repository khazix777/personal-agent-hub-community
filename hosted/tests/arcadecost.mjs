// Local Linux diagnostic. No real accounts, remote D1 or Cloudflare login.
// As in chatcost, the main-thread time includes the emulator and HTTP transport.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { origin, stage, start } from './runtime.mjs'
import { random, digest } from '../src/common.mjs'
import worker from '../src/worker.mjs'
import { freshProfile as spark } from '../../frontend/src/modules/spark/camp.ts'
import { freshProfile as aero } from '../../frontend/src/modules/aero/hangar.ts'
import { fresh as dew } from '../../frontend/src/modules/dew/progress.ts'

assert.equal(origin, 'http://localhost:8793')
const root = resolve(process.env.ARCADE_TMP || '.cache')
mkdirSync(root, { recursive: true })
const dir = mkdtempSync(resolve(root, 'arcade-cost-'))
const outdir = resolve(dir, 'bundle')
let workerRuntime
try {
  stage(outdir)
  workerRuntime = await start(dir, true, {
    bundle: resolve(outdir, 'worker.js'),
    port: 8814,
  })
  const { db, dispatchFetch } = workerRuntime
  const pid = execFileSync('pgrep', ['-P', String(process.pid), '-x', 'workerd'])
    .toString()
    .trim()
  assert.match(pid, /^\d+$/)
  const cpu = () => Number(readFileSync('/proc/' + pid + '/schedstat', 'utf8').split(' ')[0])
  const stmt = (q, ...args) => db.prepare(q).bind(...args)
  async function account() {
    const uid = crypto.randomUUID(),
      key = random(),
      tag = random(),
      code = random()
    await db.batch([
      stmt('INSERT INTO invitations VALUES(?,unixepoch()+600)', code),
      stmt('INSERT INTO users VALUES(?,?,?,?,0,?)', uid, uid, random(), random(), code),
      stmt('INSERT INTO sessions VALUES(?,?,?,unixepoch()+600)', await digest(key), uid, tag),
    ])
    return {
      'Content-Type': 'application/json',
      'X-Hub-Session': tag,
      Cookie: '__Host-hub=' + key,
      Origin: origin,
    }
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
  for (const [game, init] of Object.entries({ spark, aero, dew })) {
    const url = origin + '/api/arcade/' + game
    const profile = init()
    function requests(headers) {
      const get = { headers }
      const put = (revision, data) => ({
        method: 'PUT',
        headers,
        body: JSON.stringify({ revision, profile: data }),
      })
      return [
        ['empty', get, 200, { revision: 0, profile: null }],
        ['create', put(0, profile), 200, { revision: 1 }],
        ['load', get, 200, { revision: 1, profile }],
        ['save', put(1, { ...profile, sound: !profile.sound }), 200, { revision: 2 }],
        ['conflict', put(1, profile), 409],
      ]
    }
    const samples = {}
    for (const [label, request, status] of requests(await account())) {
      samples[label] = []
      rows = { queries: 0, read: 0, written: 0 }
      const res = await worker.fetch(new Request(url, request), { DB, ORIGIN: origin })
      assert.equal(res.status, status)
      const requestBytes = Buffer.byteLength(request.body ?? '')
      const responseBytes = (await res.arrayBuffer()).byteLength
      console.log(game, label, { ...rows, requestBytes, responseBytes })
    }

    // One independent account for each five-request sequence. Prepare all
    // sessions before measuring so no setup SQL or rate-limit reset is timed.
    const sequences = []
    for (let i = 0; i < 52; i++) sequences.push(requests(await account()))
    for (const [index, sequence] of sequences.entries()) {
      for (const [label, request, status, expected] of sequence) {
        const start = cpu()
        const then = performance.now()
        const res = await dispatchFetch(url, request)
        const body = await res.text()
        const elapsedMs = performance.now() - then
        const cpuMs = (cpu() - start) / 1e6
        assert.equal(res.status, status)
        if (expected) assert.deepEqual(JSON.parse(body), expected)
        if (index >= 4) samples[label].push({ cpuMs, elapsedMs })
      }
    }
    if (process.argv.includes('--samples')) console.log(JSON.stringify({ game, samples }))
    for (const [label, batch] of Object.entries(samples)) {
      for (const metric of ['cpuMs', 'elapsedMs']) {
        const times = batch.map((s) => s[metric]).sort((a, b) => a - b)
        const percentile = (p) => times[Math.ceil(times.length * p) - 1].toFixed(3)
        console.log(game, label, metric, {
          samples: times.length,
          p50: percentile(0.5),
          p95: percentile(0.95),
          max: percentile(1),
        })
      }
    }
  }
} finally {
  await workerRuntime?.stop()
  rmSync(dir, { recursive: true, force: true })
}
