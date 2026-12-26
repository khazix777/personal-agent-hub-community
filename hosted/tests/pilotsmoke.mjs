// Operator-run only. No Cloudflare credentials. One isolated HTTPS origin,
// three disposable WebAuthn contexts, no redirects or external subresources.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createInterface } from 'node:readline/promises'
import { createHash, randomBytes } from 'node:crypto'
const names = ['验收甲', '验收乙', '验收丙']
export function setup(subdomain, dbid) {
  assert(/^[a-z0-9][a-z0-9-]{0,61}[a-z0-9]$/.test(subdomain) && typeof subdomain === 'string')
  assert(/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(dbid))
  const origin = 'https://hub-chat-pilot.' + subdomain + '.workers.dev'
  const code = randomBytes(32).toString('base64url')
  const hash = createHash('sha256').update(code).digest('base64url')
  const arm = `INSERT INTO hub_chat_pilot SELECT 'hub-chat-pilot','${dbid}','${origin}',unixepoch()+1800
WHERE NOT EXISTS(SELECT 1 FROM users) AND NOT EXISTS(SELECT 1 FROM invitations)
AND NOT EXISTS(SELECT 1 FROM shared_invitations) AND EXISTS(SELECT 1 FROM sqlite_master WHERE type='trigger' AND name='synthetic_names');`
  const invite = `INSERT INTO shared_invitations(hash,expires,remaining)
SELECT '${hash}',unixepoch()+600,3 FROM hub_chat_pilot WHERE name='hub-chat-pilot'
AND origin='${origin}' AND dbid='${dbid}' AND expires>unixepoch()
AND NOT EXISTS(SELECT 1 FROM shared_invitations) AND NOT EXISTS(SELECT 1 FROM users);`
  return { origin, code, arm, invite }
}
export async function smoke({ origin, code }, local) {
  const { chromium } = createRequire(resolve('../frontend/package.json'))('playwright')
  const browser = await chromium.launch({ executablePath: process.env.HUB_CHROMIUM || undefined })
  const cap = 120
  let requests = 0,
    fail = false,
    mode
  const started = performance.now()
  const samples = {}
  const clients = []
  try {
    for (const name of names) {
      const context = await browser.newContext({
        serviceWorkers: 'block',
        viewport: { width: clients.length === 1 ? 375 : 1366, height: 812 },
      })
      const page = await context.newPage()
      page.setDefaultTimeout(12000)
      const cdp = await context.newCDPSession(page)
      await cdp.send('WebAuthn.enable')
      await cdp.send('WebAuthn.addVirtualAuthenticator', {
        options: {
          protocol: 'ctap2',
          transport: 'internal',
          hasResidentKey: true,
          hasUserVerification: true,
          isUserVerified: true,
          automaticPresenceSimulation: true,
        },
      })
      await context.route('**/*', async (route) => {
        const req = route.request(),
          target = new URL(req.url())
        if (
          target.origin !== origin ||
          target.search ||
          req.redirectedFrom() ||
          ++requests > cap ||
          performance.now() - started > 120000 ||
          target.pathname.startsWith('/api/ai')
        ) {
          fail = true
          return route.abort()
        }
        if (local) return local(route)
        // Use the real browser transport and Fetch Metadata on API requests.
        if (!req.isNavigationRequest()) return route.continue()
        // Prevent automatic redirect following on the initial navigation.
        const response = await route.fetch({ maxRedirects: 0, maxRetries: 0, timeout: 12000 })
        if (response.status() >= 300 && response.status() < 400) {
          fail = true
          return route.abort()
        }
        await route.fulfill({ response })
      })
      const main = await page.goto(origin)
      mode = main.headers()['x-hub-pilot']
      assert(main.ok() && ['ui', 'api'].includes(mode))
      if (mode === 'ui') {
        await page.getByRole('button', { name: '注册账号' }).click()
        await page.locator('#username').fill(name)
        await page.locator('#invite').fill(code)
        await page.getByRole('button', { name: '创建通行密钥' }).click()
        await page.locator('.account strong').waitFor()
        assert.equal(await page.locator('.account strong').innerText(), name)
      } else {
        await page.evaluate(
          async ({ username, invite }) => {
            const post = async (op, body) => {
              const res = await fetch('/api/auth/' + op, {
                method: 'POST',
                redirect: 'error',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
              })
              if (!res.ok) throw Error('enrollment ' + res.status)
              return res.json()
            }
            const json = await post('begin', { username, invite })
            const publicKey = PublicKeyCredential.parseCreationOptionsFromJSON(json)
            const cred = await navigator.credentials.create({ publicKey })
            await post('finish', { proof: cred.toJSON() })
          },
          { username: name, invite: code },
        )
      }
      const tag = await page.evaluate(async () => {
        const r = await fetch('/api/auth/session', { redirect: 'error' })
        if (!r.ok) throw Error('session')
        return (await r.json()).sessionTag
      })
      clients.push(
        async (path, body, channel, extra = {}, expected = 200, key = crypto.randomUUID()) => {
          const label = body?.action || (extra['X-Hub-Snapshot'] ? 'poll' : path)
          const begin = performance.now()
          const data = await page.evaluate(
            async ({ path, tag, body, channel, extra, key }) => {
              const r = await fetch('/api/' + path, {
                method: body ? 'POST' : 'GET',
                redirect: 'error',
                headers: {
                  'X-Hub-Session': tag,
                  ...(channel ? { 'X-Hub-Chat': channel } : {}),
                  ...(body ? { 'Content-Type': 'application/json', 'Idempotency-Key': key } : {}),
                  ...extra,
                },
                body: body ? JSON.stringify(body) : undefined,
              })
              return { status: r.status, value: await r.json() }
            },
            {
              path,
              tag,
              body: body && !path.startsWith('auth/') ? { time: Date.now(), ...body } : body,
              channel,
              extra,
              key,
            },
          )
          assert.equal(data.status, expected, label + ' HTTP ' + data.status)
          ;(samples[label] ??= []).push(Math.round(performance.now() - begin))
          return data.value
        },
      )
    }
    const [a, b, c] = clients
    for (const i of [1, 2]) {
      await a('friends', { action: 'request', name: names[i], stamp: null })
      const stamp = (await clients[i]('friends')).links.find((x) => x.name === names[0]).stamp
      await clients[i]('friends', { action: 'accept', name: names[0], stamp })
    }
    const directory = await a('friends')
    const link = (i) => directory.links.find((x) => x.name === names[i]).stamp
    const dm = 'd.' + link(1)
    const send = (u, channel, text) => u('chat', { action: 'send', channel, text })
    const message = { time: Date.now(), action: 'send', channel: dm, text: '双向验收' }
    const key = crypto.randomUUID()
    await a('chat', message, null, {}, 200, key)
    await a('chat', message, null, {}, 200, key)
    assert.equal((await b('friends')).channels.find((x) => x.channel === dm).unread, 1)
    assert.equal((await b('chat', null, dm)).items[0].body, '双向验收')
    await send(b, dm, '收到')
    assert.equal((await a('chat', null, dm)).items.length, 2)
    await c('chat', null, dm, {}, 403)
    const { channel } = await a('chat', { action: 'create', title: '合成验收群' })
    for (const i of [1, 2]) {
      await a('chat', { action: 'invite', channel, stamp: link(i) })
      const ticket = (await clients[i]('friends')).groups[0].ticket
      await clients[i]('chat', { action: 'accept', ticket })
    }
    const management = await a('chat', null, channel, { 'X-Hub-Manage': '1' })
    assert.equal(management.members.length, 3)
    let previous
    for (let i = 0; i < 6; i++) {
      await send(i % 2 ? a : b, channel, '合成消息' + i)
      previous = await c(
        'chat',
        null,
        channel,
        previous ? { 'X-Hub-Snapshot': previous.snapshot } : {},
      )
      assert.equal(previous.items.at(-1).body, '合成消息' + i)
      await c('chat', { action: 'read', channel, message: previous.items.at(-1).id })
      assert.equal(
        (await c('chat', null, channel, { 'X-Hub-Snapshot': previous.snapshot })).same,
        true,
      )
    }
    assert.equal((await c('friends')).channels.find((x) => x.channel === channel).unread, 0)
    await c('chat', { action: 'leave', channel })
    await c('chat', null, channel, { 'X-Hub-Snapshot': previous.snapshot }, 403)
    const room = await a('table', { action: 'create', capacity: 4 })
    const table = 't.' + room.room
    await a('table', {
      action: 'invite',
      seat: 2,
      name: names[1],
      room: room.room,
      version: room.version,
    })
    await b('chat', null, table, {}, 403)
    const joined = await b('table', {
      action: 'accept',
      ticket: (await b('friends')).invites[0].ticket,
    })
    await send(b, table, '真人席位')
    const state = await a('chat', null, table)
    assert.equal(state.items.at(-1).body, '真人席位')
    await b('table', { action: 'leave', room: joined.room, version: joined.version })
    await b('chat', null, table, { 'X-Hub-Snapshot': state.snapshot }, 403)
    await a('friends', { action: 'block', name: names[1], stamp: link(1) })
    await b('chat', null, dm, {}, 403)
    assert((await a('chat', null, channel)).items.every((m) => m.name === names[0]))
    for (const client of clients) await client('auth/logout', {})
    assert(!fail && requests <= cap)
    console.log(
      mode,
      'pilot HTTP requests',
      requests,
      'elapsed ms',
      Math.round(performance.now() - started),
      'round-trip ms',
      JSON.stringify(samples),
    )
  } finally {
    await browser.close()
  }
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [subdomain, id, confirm] = process.argv.slice(2)
  assert.equal(confirm, '--isolated-free-pilot')
  const data = setup(subdomain, id)
  console.log(
    '仅在刚创建的 hub-chat-pilot 空库中执行完 empty-pilot.sql 后，核实新库 UUID、Free 与绑定，再依次执行以下两句。',
  )
  console.log('ORIGIN', data.origin, 'PILOT_D1_ID', id)
  console.log(data.arm + '\n' + data.invite)
  const io = createInterface({ input: process.stdin, output: process.stdout })
  const confirmation = await io.question(
    '确认仅向该独立测试站发送至多 120 个请求，输入 hub-chat-pilot 继续。',
  )
  io.close()
  assert.equal(confirmation, 'hub-chat-pilot')
  try {
    await smoke(data)
  } catch {
    console.error('验收停止，未通过。请检查独立站绑定、响应状态和免费额度。')
    process.exitCode = 1
  }
}
