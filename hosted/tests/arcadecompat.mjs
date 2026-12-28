// Run from hosted/ with Node 24 and a checkout containing the last four/three
// release. Exercise the old Worker and its actual profile parsers against the
// same disposable local D1 as the new Worker. No assets or remote bindings.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { digest, random } from '../src/common.mjs'
import { migrate, origin } from './runtime.mjs'
import { spark, aero, campaigns } from './arcadeprofiles.mjs'

const release = '6b456bd621fd75270683502776bc00cc90659c7c'
const root = resolve(process.env.ARCADE_TMP || '.cache')
mkdirSync(root, { recursive: true })
const dir = mkdtempSync(resolve(root, 'compat-'))
const persistTo = resolve(dir, 'd1')
const config = resolve(dir, 'wrangler.json')
const { compatibility_date, compatibility_flags } = JSON.parse(readFileSync('wrangler.json'))
assert.equal(origin, 'http://localhost:8793')
writeFileSync(
  config,
  JSON.stringify({
    name: 'arcade-local',
    compatibility_date,
    compatibility_flags,
    d1_databases: [{ binding: 'DB', database_name: 'arcade-local', database_id: 'local-only' }],
    vars: { ORIGIN: origin },
  }),
)
Object.assign(process.env, {
  WRANGLER_SEND_METRICS: 'false',
  WRANGLER_HIDE_BANNER: 'true',
  CLOUDFLARE_CF_FETCH_ENABLED: 'false',
  WRANGLER_REGISTRY_PATH: resolve(dir, 'registry'),
  XDG_CONFIG_HOME: resolve(dir, 'config'),
})
const { getPlatformProxy, unstable_dev } = await import('wrangler')

async function oldCode() {
  const git = (...args) =>
    execFileSync('git', ['--no-optional-locks', ...args], { cwd: '..', encoding: 'utf8' })
  const old = (file) => git('show', release + ':' + file)
  const src = resolve(dir, 'hosted/src')
  mkdirSync(src, { recursive: true })
  writeFileSync(resolve(dir, 'package.json'), JSON.stringify({ type: 'module' }))
  for (const file of [
    'bridge/strategy.json',
    'poker/strategy.json',
    'japanese/daily.json',
    'japanese/tech.json',
  ]) {
    const dest = 'backend/app/modules/' + file
    mkdirSync(resolve(dir, dest, '..'), { recursive: true })
    writeFileSync(resolve(dir, dest), old(dest))
  }
  symlinkSync(resolve('node_modules'), resolve(dir, 'node_modules'), 'junction')
  for (const file of git('ls-tree', '--name-only', release + ':hosted/src')
    .trim()
    .split('\n')) {
    if (file.endsWith('.mjs')) writeFileSync(resolve(src, file), old('hosted/src/' + file))
  }
  const parsers = {}
  for (const [game, name] of Object.entries({ spark: 'camp', aero: 'hangar' })) {
    const path = resolve(dir, name + '.ts')
    writeFileSync(path, old('frontend/src/modules/' + game + '/' + name + '.ts'))
    parsers[game] = (await import(pathToFileURL(path))).parseProfile
  }
  return parsers
}

async function seed() {
  const proxy = await getPlatformProxy({
    configPath: config,
    remoteBindings: false,
    envFiles: [],
    persist: { path: resolve(persistTo, 'v3') },
  })
  try {
    const db = proxy.env.DB
    for (const migration of ['0001_online', '0002_shared_invites', '0003_friends', '0004_chat'])
      await migrate(db, migration)
    const run = (query, ...args) =>
      db
        .prepare(query)
        .bind(...args)
        .run()
    async function user() {
      const uid = crypto.randomUUID(),
        code = random()
      await run('INSERT INTO invitations VALUES(?,unixepoch()+600)', code)
      await run('INSERT INTO users VALUES(?,?,?,?,0,?)', uid, uid, random(), random(), code)
      return uid
    }
    async function device(uid) {
      const cookie = random(),
        tag = random()
      await run(
        'INSERT INTO sessions VALUES(?,?,?,unixepoch()+600)',
        await digest(cookie),
        uid,
        tag,
      )
      return {
        Cookie: '__Host-hub=' + cookie,
        'X-Hub-Session': tag,
        Origin: origin,
        'Content-Type': 'application/json',
      }
    }
    const uid = await user()
    return [await device(uid), await device(uid), await device(await user())]
  } finally {
    await proxy.dispose()
  }
}

async function run(legacy, test) {
  const app = await unstable_dev(
    legacy ? resolve(dir, 'hosted/src/worker.mjs') : resolve('src/worker.mjs'),
    {
      config,
      local: true,
      ip: '127.0.0.1',
      port: 8811,
      inspectorPort: 8812,
      persistTo,
      envFiles: [],
      logLevel: 'error',
      experimental: {
        forceLocal: true,
        disableDevRegistry: true,
        disableExperimentalWarning: true,
        watch: false,
      },
    },
  )
  try {
    assert.equal(app.address, '127.0.0.1')
    assert.equal(app.port, 8811)
    await test(async (headers, game, save, status = 200) => {
      const res = await app.fetch(origin + '/api/arcade/' + game, {
        headers,
        method: save ? 'PUT' : 'GET',
        body: save ? JSON.stringify(save) : undefined,
        redirect: 'error',
      })
      if (status === null) {
        await res.json()
        return res
      }
      assert.equal(res.status, status, game + ' ' + res.status)
      return res.json()
    })
  } finally {
    await app.stop()
  }
}

try {
  const parse = await oldCode()
  const [a, b, other] = await seed()
  const original = { spark, aero }
  const empty = { revision: 0, profile: null }
  await run(true, async (call) => {
    for (const [game, profile] of Object.entries(original)) {
      assert.deepEqual(await call(a, game), empty)
      assert.deepEqual(await call(a, game, { revision: 0, profile }), { revision: 1 })
      await call(b, game, { revision: 1, profile: campaigns[game] }, 422)
    }
    await call(a, 'dew', undefined, 404)
  })
  console.log('1/4 old Worker created short saves and rejected longer profiles')
  const expected = structuredClone(campaigns)
  await run(false, async (call) => {
    for (const [game, profile] of Object.entries(campaigns)) {
      const revision = game === 'dew' ? 0 : 1
      assert.deepEqual(
        await call(b, game),
        revision ? { revision, profile: original[game] } : empty,
      )
      assert.deepEqual(await call(b, game, { revision, profile }), { revision: revision + 1 })
      await call(a, game, { revision, profile }, 409)
      assert.deepEqual(await call(other, game), empty)
      if (!revision) continue
      const old = parse[game]((await call(a, game)).profile)
      old.sound = !old.sound
      expected[game].sound = old.sound
      // Old Spark may reset the selected skin when cleared exceeds four.
      if (game === 'spark') assert.equal(old.skin, 0)
      assert.deepEqual(await call(a, game, { revision: 2, profile: old }), { revision: 3 })
      assert.deepEqual(await call(b, game), { revision: 3, profile: expected[game] })
    }
  })
  console.log(
    '2/4 new Worker upgraded both saves, accepted old parser writes and stored Dew separately',
  )
  await run(true, async (call) => {
    for (const game of Object.keys(original)) {
      const short = {
        ...expected[game],
        best: expected[game].best.slice(0, original[game].best.length),
      }
      if (game === 'spark') short.cleared = 4
      assert.deepEqual(await call(b, game), { revision: 3, profile: short })
      const profile = parse[game](short)
      const key = game === 'spark' ? 'coins' : 'credits'
      expected[game][key] = ++profile[key]
      assert.deepEqual(await call(a, game, { revision: 3, profile }), { revision: 4 })
    }
    await call(a, 'dew', undefined, 404)
  })
  console.log('3/4 rolled-back Worker read and updated original schemas')
  await run(false, async (call) => {
    for (const [game, profile] of Object.entries(expected)) {
      const revision = game === 'dew' ? 1 : 4
      assert.deepEqual(await call(b, game), { revision, profile })
      assert.deepEqual(await call(other, game), empty)
      const choices = [a, b].map((headers, i) =>
        call(headers, game, { revision, profile: { ...profile, sound: !!i } }, null),
      )
      const results = await Promise.all(choices)
      assert.deepEqual(results.map((r) => r.status).sort(), [200, 409])
      const sound = results[1].status === 200
      assert.deepEqual(await call(a, game), {
        revision: revision + 1,
        profile: { ...profile, sound },
      })
    }
  })
  console.log(
    '4/4 re-upgrade kept all scores and rewards, distinct devices conflicted, second account clean',
  )
} finally {
  rmSync(dir, { recursive: true, force: true })
}
