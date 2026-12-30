import wind from '../../frontend/windImages.json' with { type: 'json' }
import skiCases from '../../frontend/tests/frostline/score-cases.json' with { type: 'json' }
import newCampaigns from '../../frontend/tests/arcade/campaign-saves.json' with { type: 'json' }
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { convertV4MiniflareOptions, Miniflare } from 'miniflare'
import { digest, now, random } from '../src/common.mjs'
import worker from '../src/worker.mjs'
import { identify } from '../src/auth.mjs'
import { arcade } from '../src/arcade.mjs'
import { migrate, origin } from './runtime.mjs'
import { spark, aero, dew, campaigns } from './arcadeprofiles.mjs'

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

test('session advertises seven playable routes after the existing applications', async () => {
  const { data } = await call(await account(), 'auth/session')
  const ids = ['poker', 'bridge', 'japanese', 'spark', 'aero', 'dew', 'frostline', 'ebbwatch', 'prism', 'tidebound', 'news', 'atlas']
  assert.deepEqual(data.permissions, ids)
  assert.deepEqual(
    data.applications.map((a) => a.id),
    ids,
  )
  for (const app of data.applications.slice(3, 10)) {
    assert.equal(app.status, '可玩')
    assert.equal(app.route, '/apps/' + app.id)
    const response = await worker.fetch(new Request(origin + app.route), {
      ORIGIN: origin,
      ASSETS: { fetch: (req) => new Response(new URL(req.url).pathname) },
    })
    assert.equal(await response.text(), '/index.html')
  }
})

test('only approved image names and content types are served', async () => {
  let calls = 0
  const get = (path, type = 'image/webp') => worker.fetch(new Request(origin + '/assets/' + path), {
    ORIGIN: origin,
    ASSETS: { fetch: () => {
      calls++
      return new Response('', { headers: { 'Content-Type': type } })
    } },
  })
  for (const path of ['f0-deadbeef.webp', 'f1.webp', 'f6-12345678.webp',
    'f0-95214b0a.webp?cache', 'wind/f0-95214b0a.webp', 'f0%2f..%2ff0-95214b0a.webp',
    'figure5-12345678.webp', 'faces-12345678.webp?a=1', 'figure0.webp',
    'unknown-12345678.webp', 'faces-12345678.svg', 'a%2f..%2ffaces-12345678.webp']) {
    assert.equal((await get(path)).status, 404)
  }
  assert.equal(calls, 0)
  for (const [file, item] of Object.entries(wind)) {
    const path = file.slice(0, -5) + '-' + item.sha256.slice(0, 8) + '.webp'
    assert.equal((await get(path)).status, 200)
    assert.equal((await get(path, 'text/html')).status, 404)
    const truncated = await worker.fetch(new Request(origin + '/assets/' + path), {
      ORIGIN: origin, ASSETS: { fetch: () => new Response('bad', {
        headers: { 'Content-Type': 'image/webp', 'Content-Length': '3' },
      }) },
    })
    assert.equal(truncated.status, 404)
  }
  assert.equal((await get('figure4-12345678.webp', 'text/html')).status, 404)
  assert.equal((await get('figure4-12345678.webp')).status, 200)
})

test('all seven games require live session, matching tag, allowed methods and same-origin access', async () => {
  const a = await account(),
    b = await account()
  for (const game of [...Object.keys(campaigns), ...Object.keys(newCampaigns)]) {
    const path = 'arcade/' + game
    const save = { revision: 0, profile: campaigns[game] ?? newCampaigns[game].profile }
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
    sql(
      "SELECT * FROM saves WHERE uid=? AND app NOT IN ('spark','aero','dew') ORDER BY app",
      a.uid,
    ).all()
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
    [a, 'dew', dew],
    [b, 'spark', { ...spark, coins: 10 }],
  ]) {
    assert.deepEqual((await call(user, 'arcade/' + game, { revision: 0, profile })).data, {
      revision: 1,
    })
  }
  assert.deepEqual((await call(a, 'arcade/spark')).data, { revision: 1, profile: spark })
  assert.deepEqual((await call(a, 'arcade/aero')).data, { revision: 1, profile: aero })
  assert.deepEqual((await call(a, 'arcade/dew')).data, { revision: 1, profile: dew })
  assert.deepEqual((await call(b, 'arcade/dew')).data, initial)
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
    [
      'dew',
      dew,
      [
        spark,
        { amber: 1_000_000 },
        { rank: 6 },
        { cleared: 26 },
        { stars: [1, 2] },
        { stars: Array(26).fill(4) },
        { deck: [16] },
        { deck: [false] },
        { deck: Array(7).fill(1) },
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

async function secondDevice(uid) {
  const session = random()
  const tag = random()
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

function row(uid, game) {
  return sql('SELECT * FROM saves WHERE uid=? AND app=?', uid, game).first()
}

test('legacy and extended profiles round-trip without rewriting the old schema or losing new scores', async () => {
  const a = await account()
  const b = await secondDevice(a.uid)
  for (const [game, original] of Object.entries({ spark, aero })) {
    const path = 'arcade/' + game
    const profile = campaigns[game]
    const count = original.best.length
    assert.equal((await call(a, path, { revision: 0, profile: original })).status, 200)
    const before = await row(a.uid, game)
    assert.equal(before.result, null)
    assert.deepEqual((await call(b, path)).data, { revision: 1, profile: original })
    assert.deepEqual(await row(a.uid, game), before)

    assert.equal((await call(b, path, { revision: 1, profile })).status, 200)
    const saved = await row(a.uid, game)
    const short = { ...profile, best: profile.best.slice(0, count) }
    const extra = { version: 1, game, best: profile.best.slice(count) }
    if (game === 'spark') short.cleared = extra.cleared = 4
    assert.deepEqual(JSON.parse(saved.state), short)
    assert.deepEqual(JSON.parse(saved.result), extra)
    assert.equal(saved.request, null)
    assert.equal(saved.digest, null)
    assert.deepEqual((await call(a, path)).data, { revision: 2, profile })
    const improved = {
      ...original,
      best: [15000, ...original.best.slice(1)],
      sound: !original.sound,
    }
    if (game === 'spark') delete improved.strategy
    assert.equal((await call(a, path, { revision: 2, profile: improved })).status, 200)
    assert.equal((await row(a.uid, game)).result, saved.result)
    assert.deepEqual((await call(b, path)).data, {
      revision: 3,
      profile: { ...profile, sound: improved.sound, best: [15000, ...profile.best.slice(1)] },
    })
  }
  assert.equal(await sql('SELECT 1 FROM receipts WHERE uid=?', a.uid).first(), null)
})

test('saved first attempts, full campaigns and gardens at either boundary round-trip exactly', async () => {
  const a = await account()
  for (const [game, values] of Object.entries({
    spark: [
      { ...campaigns.spark, cleared: 0, best: [7, 0, 0, 0, 0, 0, 0, 0] },
      { ...campaigns.spark, cleared: 4, best: [1, 2, 3, 4, 50, 0, 0, 0] },
      campaigns.spark,
    ],
    aero: [{ ...campaigns.aero, best: Array(7).fill(0) }, campaigns.aero],
    dew: [
      { ...dew, deck: [], cleared: 0, stars: Array(26).fill(0) },
      {
        amber: 999999,
        rank: 5,
        cleared: 25,
        stars: Array(26).fill(3),
        deck: [0, 1, 2, 3, 4, 15],
        sound: true,
      },
    ],
  })) {
    for (const [revision, profile] of values.entries()) {
      const path = 'arcade/' + game
      assert.equal((await call(a, path, { revision, profile })).status, 200)
      assert.deepEqual((await call(a, path)).data, { revision: revision + 1, profile })
    }
  }
})

test('partial expansions and out-of-range scores cannot replace an extended save', async () => {
  const a = await account()
  for (const [game, lengths, bad] of [
    ['spark', [3, 5, 6, 7, 9], 10_000_000],
    ['aero', [2, 4, 5, 6, 8], 100_000_000],
  ]) {
    const path = 'arcade/' + game
    const profile = campaigns[game]
    assert.equal((await call(a, path, { revision: 0, profile })).status, 200)
    const original = await row(a.uid, game)
    const invalid = lengths.map((n) => ({ ...profile, best: Array(n).fill(0) }))
    if (game === 'spark') invalid.push({ ...profile, cleared: 9 }, { ...spark, cleared: 5 })
    for (const score of [bad, false, -1, 2.5, '9'])
      invalid.push({ ...profile, best: [...profile.best.slice(0, -1), score] })
    for (const other of Object.keys(campaigns)) if (other !== game) invalid.push(campaigns[other])
    for (const value of invalid)
      assert.equal((await call(a, path, { revision: 1, profile: value })).status, 422)
    assert.deepEqual(await row(a.uid, game), original)
  }
})

test('malformed, unknown or mismatched stored campaigns are never overwritten', async () => {
  const a = await account()
  for (const [game, profile] of Object.entries(campaigns)) {
    const path = 'arcade/' + game
    assert.equal((await call(a, path, { revision: 0, profile })).status, 200)
    const saved = await row(a.uid, game)
    const extra = JSON.parse(saved.result)
    const invalid = ['broken', 'null', '{}', '{"game":"future"}']
    if (extra) {
      for (const patch of [
        { future: true },
        { version: 2 },
        { game: 'dew' },
        { best: [1, 2, 3] },
        { best: [0, 0, 0, false] },
        { cleared: 5 },
      ]) {
        invalid.push(JSON.stringify({ ...extra, ...patch }))
      }
    }
    for (const result of invalid) {
      await sql('UPDATE saves SET result=? WHERE uid=? AND app=?', result, a.uid, game).run()
      assert.equal((await call(a, path)).status, 409)
      assert.equal((await call(a, path, { revision: 1, profile })).status, 409)
      assert.deepEqual(await row(a.uid, game), { ...saved, result })
    }
    if (extra) {
      // A long state in the legacy column is not a recognised storage format.
      await sql(
        'UPDATE saves SET result=NULL,state=? WHERE uid=? AND app=?',
        JSON.stringify(profile),
        a.uid,
        game,
      ).run()
      assert.equal((await call(a, path)).status, 409)
      assert.equal((await call(a, path, { revision: 1, profile })).status, 409)
    }
  }
})

test('two sessions racing on one account never mix a base and another device’s extension', async () => {
  const a = await account()
  const b = await secondDevice(a.uid)
  const other = await account()
  for (const [game, profile] of Object.entries(campaigns)) {
    const path = 'arcade/' + game
    for (const revision of [0, 1]) {
      const choices = [0, 1].map((i) =>
        game === 'dew'
          ? { ...profile, amber: 20 * revision + i, rank: i }
          : { ...profile, sound: !!i, best: profile.best.map((n) => n + 20 * revision + i) },
      )
      const results = await Promise.all(
        [a, b].map((client, i) => call(client, path, { revision, profile: choices[i] })),
      )
      assert.deepEqual(results.map((r) => r.status).sort(), [200, 409])
      const saved = {
        revision: revision + 1,
        profile: choices[results.findIndex((r) => r.status === 200)],
      }
      for (const client of [a, b]) assert.deepEqual((await call(client, path)).data, saved)
      assert.deepEqual((await call(other, path)).data, initial)
    }
  }
  assert.equal((await sql('SELECT COUNT(*) n FROM saves WHERE uid=?', a.uid).first()).n, 3)
})

test('a changed extension without a version bump is not overwritten by a pending save', async () => {
  const a = await account()
  const game = 'spark'
  const path = 'arcade/' + game
  const req = new Request(origin + '/api/' + path, { headers: a.headers })
  const profile = campaigns.spark
  assert.equal((await call(a, path, { revision: 0, profile })).status, 200)
  const snapshot = await identify(req, db, true, game)
  await sql("UPDATE saves SET result='broken' WHERE uid=? AND app=?", a.uid, game).run()
  await assert.rejects(arcade(db, snapshot, game, { revision: 1, profile }), { status: 409 })
  const stored = await row(a.uid, game)
  assert.equal(stored.result, 'broken')
  assert.equal(stored.state, snapshot.state)
  assert.equal(stored.version, 1)
})

test('an interrupted D1 batch rolls back the limit, base and extension together', async () => {
  const a = await account()
  const path = 'arcade/spark'
  const profile = campaigns.spark
  assert.equal((await call(a, path, { revision: 0, profile })).status, 200)
  const before = await row(a.uid, 'spark')
  const attempts = async () => (await sql('SELECT * FROM attempts ORDER BY bucket').all()).results
  const budget = await attempts()
  await db
    .prepare(
      "CREATE TRIGGER stop_save BEFORE UPDATE ON saves BEGIN SELECT RAISE(ABORT,'test interruption'); END",
    )
    .run()
  try {
    const next = { ...profile, coins: 11, best: Array(8).fill(0) }
    assert.equal((await call(a, path, { revision: 1, profile: next })).status, 503)
    assert.deepEqual(await row(a.uid, 'spark'), before)
    assert.deepEqual(await attempts(), budget)
  } finally {
    await db.prepare('DROP TRIGGER stop_save').run()
  }
})

for (const [game, { profile, invalid }] of Object.entries(newCampaigns)) {
  test(game + ' profile validation, session boundary and competing first save', async () => {
    const a = await account(), b = await account()
    const path = 'arcade/' + game, body = { profile, revision: 0 }
    assert.equal((await call(a, path, body, { 'X-Hub-Session': null })).status, 401)
    assert.equal((await call(a, path, body, { Origin: 'https://example.invalid' })).status, 403)
    for (const change of [...invalid, { other: 1 }]) {
      const result = await call(a, path, { ...body, profile: { ...profile, ...change } })
      assert.equal(result.status, 422)
    }
    const writes = await Promise.all([call(a, path, body), call(a, path, body)])
    assert.deepEqual(writes.map(r => r.status).sort(), [200, 409])
    assert.deepEqual((await call(a, path)).data, { revision: 1, profile })
    assert.deepEqual((await call(b, path)).data, initial)
    await sql("UPDATE saves SET state='{}' WHERE uid=? AND app=?", a.uid, game).run()
    assert.equal((await call(a, path)).status, 409)
    assert.equal((await call(a, path, { ...body, revision:1 })).status, 409)
  })
}

test('frostline accepts only complete score blocks and protects them from stale and classic clients', async () => {
  const a = await account(), b = await account(), path = 'arcade/frostline'
  const classic = newCampaigns.frostline.profile
  const extended = { ...classic, scores: skiCases.valid }
  assert.deepEqual((await call(a, path, { revision: 0, profile: classic })).data, { revision: 1 })
  assert.deepEqual((await call(a, path)).data, { revision: 1, profile: classic })
  assert.deepEqual((await call(a, path, { revision: 1, profile: extended })).data, { revision: 2 })
  const body = { revision: 2, profile: classic }
  assert.equal((await call(b, path, body, { 'X-Hub-Session': a.tag })).status, 401)
  assert.equal((await call(b, path, body)).status, 409)
  assert.deepEqual((await call(b, path)).data, initial)
  assert.equal((await call(a, path, { ...body, revision: 1 })).status, 409)
  const lengths = [...Array.from({ length: 35 }, (_, i) => i + 7), 43, 84]
  for (const scores of [
    ...lengths.map(n => Array(n).fill(0)),
    ...skiCases.invalidCells.map(([i, n]) => skiCases.valid.with(i, n)),
  ]) {
    assert.equal((await call(a, path, { ...body, profile: { ...classic, scores } })).status, 422)
  }
  assert.deepEqual((await call(a, path)).data, { revision: 2, profile: extended })
  assert.deepEqual((await call(a, path, { ...body, profile: { ...classic, sound: false } })).data, { revision: 3 })
  assert.deepEqual((await call(a, path)).data, { revision: 3, profile: { ...extended, sound: false } })
})
