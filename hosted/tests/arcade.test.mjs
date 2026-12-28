import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { convertV4MiniflareOptions, Miniflare } from 'miniflare'
import { digest, now, random } from '../src/common.mjs'
import worker from '../src/worker.mjs'
import { identify } from '../src/auth.mjs'
import { arcade } from '../src/arcade.mjs'
import { migrate, origin } from './runtime.mjs'

const spark = {
  coins: 303,
  cleared: 2,
  skin: 3,
  starter: 1,
  mode: 2,
  strategy: 1,
  forge: [1, 4, 0, 5, 0],
  best: [2341, 3102, 0, 0],
  auto: true,
  sound: true,
  high: false,
}
const aero = {
  credits: 1741,
  best: [9000, 200, 0],
  frame: 1,
  cannon: 0,
  hull: 1,
  gun: 2,
  wing: 4,
  rocket: 5,
  hard: false,
  sound: false,
  high: true,
}
const initial = { revision: 0, profile: null }
let runtime, db
before(async () => {
  // Use an ephemeral D1 binding on its own port. Exercise the real request
  // handler without sharing the browser suite's build directory or server.
  runtime = new Miniflare(
    convertV4MiniflareOptions({
      host: '127.0.0.1',
      port: 0,
      cf: false,
      script: 'export default { fetch() { return new Response(null, { status: 404 }) } }',
      modules: true,
      d1Databases: ['DB'],
      outboundService: () => new Response(null, { status: 403 }),
    }),
  )
  db = await runtime.getD1Database('DB')
  for (const name of ['0001_online', '0002_shared_invites', '0003_friends', '0004_chat']) {
    await migrate(db, name)
  }
})
after(async () => runtime?.dispose())

const sql = (query, ...args) => db.prepare(query).bind(...args)
async function account() {
  const code = random(),
    uid = crypto.randomUUID(),
    session = random(),
    tag = random()
  await sql('INSERT INTO invitations VALUES(?,unixepoch()+600)', code).run()
  await sql('INSERT INTO users VALUES(?,?,?,?,0,?)', uid, uid, random(), random(), code).run()
  await sql(
    'INSERT INTO sessions VALUES(?,?,?,unixepoch()+600)',
    await digest(session),
    uid,
    tag,
  ).run()
  return {
    uid,
    tag,
    headers: { Cookie: '__Host-hub=' + session, 'X-Hub-Session': tag, Origin: origin },
  }
}

async function call(user, path, body, extra = {}, method = body ? 'PUT' : 'GET') {
  const headers = new Headers({ 'Content-Type': 'application/json', ...user.headers })
  for (const [key, value] of Object.entries(extra)) {
    if (value === null) headers.delete(key)
    else headers.set(key, value)
  }
  const request = new Request(origin + '/api/' + path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  })
  const response = await worker.fetch(request, { DB: db, ORIGIN: origin })
  assert.equal(response.headers.get('Cache-Control'), 'no-store')
  assert.equal(response.headers.has('Access-Control-Allow-Origin'), false)
  return { status: response.status, data: await response.json() }
}

test('session advertises both playable routes after the existing applications', async () => {
  const { data } = await call(await account(), 'auth/session')
  const ids = ['poker', 'bridge', 'japanese', 'spark', 'aero']
  assert.deepEqual(data.permissions, ids)
  assert.deepEqual(
    data.applications.map((a) => a.id),
    ids,
  )
  for (const app of data.applications.slice(-2)) {
    assert.equal(app.status, '可玩')
    assert.equal(app.route, '/apps/' + app.id)
    const response = await worker.fetch(new Request(origin + app.route), {
      ORIGIN: origin,
      ASSETS: { fetch: (req) => new Response(new URL(req.url).pathname) },
    })
    assert.equal(await response.text(), '/index.html')
  }
})

test('both games require live session, matching tag, allowed methods and same-origin access', async () => {
  const a = await account(),
    b = await account()
  for (const game of ['spark', 'aero']) {
    const path = 'arcade/' + game
    const save = { revision: 0, profile: game === 'spark' ? spark : aero }
    for (const body of [undefined, save]) {
      assert.equal((await call({}, path, body, { Origin: origin })).status, 401)
      assert.equal((await call(a, path, body, { 'X-Hub-Session': b.tag })).status, 401)
      assert.equal((await call(a, path, body, { 'Sec-Fetch-Site': 'cross-site' })).status, 403)
      assert.equal((await call(a, path, body, { Origin: 'https://other.invalid' })).status, 403)
      assert.equal((await call(a, path + '?user=' + b.uid, body)).status, 404)
    }
    const fromPage = { Origin: null, 'Sec-Fetch-Site': 'same-origin' }
    assert.equal((await call(a, path, undefined, fromPage)).status, 200)
    assert.equal((await call(a, path, save, fromPage)).status, 403)
    assert.equal((await call(a, path, save, {}, 'POST')).status, 405)
  }
  assert.equal((await call(a, 'arcade/other')).status, 404)
  assert.equal((await call(a, 'bridge/state', {})).status, 405)
  await sql('UPDATE sessions SET expires=0 WHERE uid=?', a.uid).run()
  assert.equal((await call(a, 'arcade/spark')).status, 401)
  assert.equal(await sql('SELECT 1 FROM saves WHERE uid=?', a.uid).first(), null)
})

test('initial reads create no rows, and saves stay scoped to account and game', async () => {
  const a = await account(),
    b = await account()
  const prior = ['poker', 'rooms', 'bridge', 'japanese']
  for (const app of prior) {
    await sql(
      'INSERT INTO saves(uid,app,version,state) VALUES(?,?,7,?)',
      a.uid,
      app,
      JSON.stringify({ app }),
    ).run()
  }
  const legacy = () =>
    sql("SELECT * FROM saves WHERE uid=? AND app NOT IN ('spark','aero') ORDER BY app", a.uid).all()
  const before = (await legacy()).results
  assert.deepEqual((await call(a, 'arcade/spark')).data, initial)
  assert.deepEqual((await call(a, 'arcade/aero')).data, initial)
  assert.equal(
    (await sql('SELECT COUNT(*) n FROM saves WHERE uid=?', a.uid).first()).n,
    prior.length,
  )
  for (const [user, game, profile] of [
    [a, 'spark', spark],
    [a, 'aero', aero],
    [b, 'spark', { ...spark, coins: 10 }],
  ]) {
    assert.deepEqual((await call(user, 'arcade/' + game, { revision: 0, profile })).data, {
      revision: 1,
    })
  }
  assert.deepEqual((await call(a, 'arcade/spark')).data, { revision: 1, profile: spark })
  assert.deepEqual((await call(a, 'arcade/aero')).data, { revision: 1, profile: aero })
  assert.equal((await call(b, 'arcade/spark')).data.profile.coins, 10)
  assert.deepEqual((await call(b, 'arcade/aero')).data, initial)
  assert.deepEqual((await legacy()).results, before)
  assert.equal(await sql('SELECT 1 FROM receipts WHERE uid=?', a.uid).first(), null)
})

test('racing first and subsequent saves commit once per revision without creating receipts', async () => {
  const a = await account()
  for (const revision of [0, 1]) {
    const contenders = [1, 2].map((n) => ({ ...aero, credits: 100 * revision + n }))
    const results = await Promise.all(
      contenders.map((profile) => call(a, 'arcade/aero', { revision, profile })),
    )
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409])
    const profile = contenders[results.findIndex((r) => r.status === 200)]
    assert.equal((await call(a, 'arcade/aero', { revision, profile })).status, 409)
    assert.deepEqual((await call(a, 'arcade/aero')).data, { profile, revision: revision + 1 })
  }
  assert.equal(await sql('SELECT 1 FROM receipts WHERE uid=?', a.uid).first(), null)
  assert.equal(await sql('SELECT 1 FROM boards WHERE uid=?', a.uid).first(), null)
})

test('invalid, transient, oversized and cross-game payloads cannot mutate progress', async () => {
  const a = await account()
  for (const [game, profile, invalid] of [
    [
      'spark',
      spark,
      [
        aero,
        { coins: -1 },
        { cleared: 5 },
        { mode: 3 },
        { strategy: 4 },
        { auto: 1 },
        { best: [1, 2, 3] },
        { forge: [1, 2, 3, 4, 6] },
        { skin: 4 },
        { starter: 4 },
      ],
    ],
    [
      'aero',
      aero,
      [
        spark,
        { credits: 100_000_000 },
        { cannon: 2 },
        { frame: 2 },
        { hard: 'false' },
        { best: [1, 2, -1] },
        { hull: 0 },
        { gun: 6 },
        { rocket: 1.5 },
        { wing: undefined },
      ],
    ],
  ]) {
    const path = 'arcade/' + game
    const save = { revision: 0, profile }
    const values = [...invalid.slice(1), { high: null }, { sound: 'true' }, { enemies: [] }]
    for (const body of [
      {},
      { ...save, uid: a.uid },
      { ...save, revision: 1.5 },
      { ...save, revision: 2 ** 53 },
      { ...save, profile: invalid[0] },
      ...values.map((patch) => ({ ...save, profile: { ...profile, ...patch } })),
    ])
      assert.equal((await call(a, path, body)).status, 422)
    assert.equal((await call(a, path, { padding: '0'.repeat(2049) })).status, 413)
    assert.equal((await call(a, path, save, { 'Content-Type': 'text/plain' })).status, 415)
    assert.deepEqual((await call(a, path)).data, initial)
  }
})

test('a client that omits strategy can save without resetting the configured preference', async () => {
  const a = await account()
  const { strategy, ...profile } = spark
  const path = 'arcade/spark'
  assert.equal((await call(a, path, { revision: 0, profile })).status, 200)
  assert.deepEqual((await call(a, path)).data, { revision: 1, profile })
  assert.equal((await call(a, path, { revision: 1, profile: spark })).status, 200)
  assert.equal((await call(a, path, { revision: 2, profile })).status, 200)
  assert.equal((await call(a, path)).data.profile.strategy, strategy)
})

test('revocation between authentication and commit prevents inserts and updates', async () => {
  const a = await account()
  const req = new Request(origin + '/api/arcade/spark', { headers: a.headers })
  assert.equal((await call(a, 'arcade/spark', { revision: 0, profile: spark })).status, 200)
  const loaded = await identify(req, db, true, 'spark')
  const empty = await identify(req, db, true, 'aero')
  await sql('DELETE FROM sessions WHERE uid=?', a.uid).run()
  await assert.rejects(arcade(db, loaded, 'spark', { revision: 1, profile: spark }), {
    status: 409,
  })
  await assert.rejects(arcade(db, empty, 'aero', { revision: 0, profile: aero }), { status: 409 })
  assert.deepEqual((await sql('SELECT app,version FROM saves WHERE uid=?', a.uid).all()).results, [
    { app: 'spark', version: 1 },
  ])
})

test('an incompatible stored format is preserved on read and write', async () => {
  const a = await account()
  const state = JSON.stringify({ ...spark, futureSetting: true })
  await sql("INSERT INTO saves(uid,app,version,state) VALUES(?,'spark',1,?)", a.uid, state).run()
  assert.equal((await call(a, 'arcade/spark')).status, 409)
  assert.equal((await call(a, 'arcade/spark', { revision: 1, profile: spark })).status, 409)
  assert.deepEqual(await sql('SELECT version,state FROM saves WHERE uid=?', a.uid).first(), {
    version: 1,
    state,
  })
})

test('the shared write limit blocks arcade saves and leaves existing data intact', async () => {
  const a = await account()
  await sql(
    "INSERT INTO saves(uid,app,version,state) VALUES(?,'aero',1,?)",
    a.uid,
    JSON.stringify(aero),
  ).run()
  const end = (Math.floor(now() / 60) + 1) * 60
  for (const expiry of [end, end + 60]) {
    await sql(
      'INSERT INTO attempts VALUES(?,120,?)',
      await digest('write|' + a.uid + '|' + expiry),
      expiry,
    ).run()
  }
  assert.equal((await call(a, 'arcade/spark', { revision: 0, profile: spark })).status, 429)
  assert.deepEqual((await call(a, 'arcade/spark')).data, initial)
  const update = { revision: 1, profile: { ...aero, credits: 0 } }
  assert.equal((await call(a, 'arcade/aero', update)).status, 429)
  assert.deepEqual((await call(a, 'arcade/aero')).data, { revision: 1, profile: aero })
})
