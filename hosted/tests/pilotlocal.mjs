// Explicit local-only harness. No outbound dispatch, real account, network
// login or shared browser. All HTTPS requests go to the bundled test Worker.
import { Miniflare, convertV4MiniflareOptions } from 'miniflare'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { setup, smoke } from './pilotsmoke.mjs'
import { gate } from './pilotgate.mjs'

const dir = '.cache/pilot/'
const read = (name) => readFileSync(dir + name, 'utf8')
const config = JSON.parse(read('dry.json'))
assert.equal(config.name, 'hub-chat-pilot')
assert(!config.ai && !config.vars && !config.d1_databases && !config.workers_dev)
const dbid = crypto.randomUUID()
const fake = setup('isolated-unit', dbid)
const bad = gate(
  {
    fetch() {
      throw Error('accessed handler')
    },
  },
  {},
  'api',
)
for (const extra of [
  { DB: {} },
  { AI: {} },
  { FREE_AI: 'enabled' },
  { PILOT_D1_ID: 'invalid' },
  { ORIGIN: 'https://example.invalid' },
]) {
  const env = {
    ORIGIN: fake.origin,
    PILOT_D1_ID: dbid,
    PILOT_DB: {
      prepare() {
        throw Error('unexpected read')
      },
    },
    ...extra,
  }
  assert.equal((await bad.fetch(new Request(fake.origin), env)).status, 403)
}
for (const mode of ['api', 'ui']) {
  const { origin, arm, invite, code } = setup('isolated-unit', dbid)
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      host: '127.0.0.1',
      port: 0,
      cf: false,
      verbose: false,
      logRequests: false,
      outboundService: () => new Response(null, { status: 403 }),
      compatibilityDate: config.compatibility_date,
      compatibilityFlags: config.compatibility_flags,
      modules: [{ type: 'ESModule', path: 'pilot.mjs', contents: read(mode + '.mjs') }],
      bindings: { ORIGIN: origin, PILOT_D1_ID: dbid },
      d1Databases: ['PILOT_DB'],
    }),
  )
  try {
    await mf.ready
    const db = await mf.getD1Database('PILOT_DB')
    const status = async (url = origin) => (await mf.dispatchFetch(url)).status
    assert.equal(await status(), 403)
    const schema = read('empty-pilot.sql')
      .replace(/^--.*$/gm, '')
      .trim()
      .split(/;\s*(?=CREATE |DROP |$)|;[\r\n]+(?=INSERT INTO )/)
      .filter(Boolean)
    await db.batch(schema.map((s) => db.prepare(s)))
    assert.equal(await status(), 403)
    await db.batch([db.prepare(arm), db.prepare(invite)])
    assert.equal(await status(), 200)
    assert.equal(await status('https://example.invalid/'), 403)
    assert.equal(await status(origin + '/api/ai/personal'), 403)
    assert.equal(await status(origin + '/api/ai/ask'), 403)
    assert.equal(await status(origin + '/api/chat'), 401)
    await db.prepare('UPDATE hub_chat_pilot SET dbid=?').bind(crypto.randomUUID()).run()
    assert.equal(await status(), 403)
    await db.prepare('UPDATE hub_chat_pilot SET dbid=?').bind(dbid).run()
    await smoke({ origin, code }, async (route) => {
      const r = route.request()
      const headers = await r.allHeaders()
      // CDP intercepts before Chromium adds Fetch Metadata. Only inside
      // this sealed emulator, reconstruct it after checking both origins.
      if (new URL(r.url()).pathname.startsWith('/api/')) {
        assert.equal(new URL(r.frame().url()).origin, origin)
        assert.equal(new URL(r.url()).origin, origin)
        headers['sec-fetch-site'] = 'same-origin'
      }
      const res = await mf.dispatchFetch(r.url(), {
        method: r.method(),
        headers,
        body: r.postDataBuffer() ?? undefined,
        redirect: 'manual',
      })
      const reply = Object.fromEntries(res.headers)
      const cookies = res.headers.getSetCookie()
      if (cookies.length) reply['set-cookie'] = cookies.join('\n')
      await route.fulfill({
        status: res.status,
        headers: reply,
        body: Buffer.from(await res.arrayBuffer()),
      })
    })
    for (const [table, n] of [
      ['users', 3],
      ['sessions', 0],
      ['chat_messages', 9],
    ])
      assert.equal((await db.prepare('SELECT count(*) n FROM ' + table).first()).n, n)
    await db.prepare('UPDATE hub_chat_pilot SET expires=0').run()
    assert.equal(await status(), 403)
  } finally {
    await mf.dispose()
  }
}
