import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { rmSync } from 'node:fs'
import {
  stage,
  makeDir,
  start,
  device,
  invite,
  register,
  chromium,
  expect,
  origin,
} from './runtime.mjs'

const endpoint = '/api/ai/personal'
const clock = () => Math.floor(Date.now() / 1000)
const mockKey = (prefix) => prefix + randomUUID().replaceAll('-', '')
const button = (p, name) => p.getByRole('button', { name, exact: true })
const field = (p) => p.locator('#personal-key')
const question = (p) => p.locator('#personal-question')
const consent = (p) => p.locator('.personal input[type=checkbox]').last()
const qualify = (p) => p.locator('.personal input[type=checkbox]').first()
async function confirm(p) {
  await qualify(p).check()
  await consent(p).check()
}
const provider = (p) => p.getByRole('combobox', { name: '供应商', exact: true })
const tag = async (p) =>
  (await (await p.request.get(origin + '/api/auth/session')).json()).sessionTag
async function open(p) {
  await p.getByRole('link', { name: 'AI 模型设置' }).click()
  await button(p, '个人 API').click()
  await field(p).waitFor()
  await provider(p).selectOption({ index: 1 })
  assert(!(await field(p).inputValue()))
}

export async function personalApi(t) {
  const configs = [
    { provider: 'gpt', model: 'gpt-5.4-mini', key: mockKey('sk-proj-') },
    { provider: 'ds', model: 'deepseek-v4-pro', key: mockKey('sk-') },
    { provider: 'google', model: 'gemini-3.5-flash-lite', key: mockKey('AQ.') },
  ]
  const alternate = ['gpt-6-luna', 'deepseek-flash']
  const urls = [
    'https://api.openai.com/v1/chat/completions',
    'https://api.deepseek.com/chat/completions',
    'https://generativelanguage.googleapis.com/v1beta/models/' +
      configs[2].model +
      ':generateContent',
  ]
  const secret = (s) => configs.some((c) => s.includes(c.key))
  const answer = '<img src=x onerror=alert(1)> local answer'
  const query = '今天学什么？'
  const calls = []
  let mode = 'ok',
    gate,
    entered
  // No network pass-through. Record only boolean checks and the provider index.
  async function outbound(req) {
    const i = urls.findIndex(
      (url, index) =>
        req.url ===
        (index === 2 && mode === 'alternate' ? url.replace(configs[2].model, alternate[2]) : url),
    )
    const cfg = configs[i]
    const hdr = req.headers
    const item = { i }
    calls.push(item)
    if (!cfg) return new Response(null, { status: 400 })
    const body = await req.json()
    const google = i === 2
    const text = google ? body.contents[0].parts[0].text : body.messages[0].content
    const max = text === 'Reply only OK.' ? 64 : 512
    const expected = google
      ? {
          contents: [{ role: 'user', parts: [{ text }] }],
          generationConfig: { maxOutputTokens: max, thinkingConfig: { thinkingLevel: 'MINIMAL' } },
        }
      : {
          model: mode === 'alternate' ? alternate[i] : cfg.model,
          messages: [{ role: 'user', content: text }],
          stream: false,
          ...(i === 0
            ? { store: false, reasoning_effort: 'none', max_completion_tokens: max }
            : { thinking: { type: 'disabled' }, max_tokens: max }),
        }
    item.valid =
      req.method === 'POST' &&
      (text === query || text === 'Reply only OK.') &&
      JSON.stringify(body) === JSON.stringify(expected) &&
      hdr.get('Authorization') === (google ? null : 'Bearer ' + cfg.key) &&
      hdr.get('x-goog-api-key') === (google ? cfg.key : null) &&
      !hdr.has('Cookie') &&
      !hdr.has('X-Hub-Session') &&
      !hdr.has('X-Hub-Provider') &&
      !hdr.has('Idempotency-Key') &&
      !hdr.has('Referer')
    item.testing = max === 64
    if (mode === 'hold') {
      entered()
      await gate
    }
    if (mode === 'redirect') return Response.redirect('https://invalid.example/', 307)
    if (mode === 'error') return Response.json({ error: cfg.key }, { status: 429 })
    if (mode === 'invalid') return new Response(cfg.key)
    const response =
      mode === 'echo'
        ? cfg.key
        : mode === 'oversize'
          ? 'x'.repeat(70000)
          : mode === 'long'
            ? 'x'.repeat(4001)
            : answer
    return Response.json(
      google
        ? {
            candidates: [
              { content: { parts: [{ thought: true, text: 'omit' }, { text: response }] } },
            ],
          }
        : { choices: [{ message: { content: response } }] },
    )
  }
  stage()
  const dir = makeDir()
  t.after(() => rmSync(dir, { force: true, recursive: true }))
  const { db, stop } = await start(dir, true, { country: 'JP', outbound })
  t.after(stop)
  const browser = await chromium.launch({ executablePath: process.env.HUB_CHROMIUM || undefined })
  t.after(() => browser.close())
  const A = await device(browser, true),
    B = await device(browser)
  const a = A.page,
    b = B.page
  let leaked = false
  for (const p of [a, b]) {
    p.on('console', (msg) => {
      leaked ||= secret(msg.text())
    })
    p.on('request', (req) => {
      leaked ||=
        secret(req.url()) || (!req.url().endsWith(endpoint) && secret(req.postData() || ''))
    })
  }
  const reset = async () => {
    await db.prepare('DELETE FROM attempts').run()
    mode = 'ok'
  }
  const post = async (p, session, changes = {}, id = randomUUID(), headers = {}, suffix = '') => {
    const res = await p.request.post(origin + endpoint + suffix, {
      headers: {
        Origin: origin,
        'X-Hub-Provider': changes.provider === 'ds' ? 'ds' : 'gpt',
        'X-Hub-Session': session,
        'Idempotency-Key': id,
        ...headers,
      },
      data: {
        ...configs[0],
        mode: 'ask',
        question: query,
        sentAt: clock(),
        consent: true,
        qualified: true,
        ...changes,
      },
    })
    assert.match(res.headers()['cache-control'], /no-store/)
    assert(!res.headers()['access-control-allow-origin'])
    assert(!secret(await res.text()) && !secret(JSON.stringify(res.headers())))
    return res.status()
  }
  assert.equal(await post(a, 'guest'), 401)
  await register(a, '云上甲', await invite(db))
  await register(b, '云上乙', await invite(db))
  const ta = await tag(a),
    tb = await tag(b)
  const send = (...args) => post(a, ta, ...args)
  const uid = (await db.prepare('SELECT uid FROM sessions WHERE tag=?').bind(ta).first()).uid

  await t.test('reject untrusted requests before forwarding', async () => {
    assert.equal(await post(a, tb), 401)
    assert.equal(await send({}, randomUUID(), { Origin: 'https://invalid.example' }), 403)
    assert.equal(await send({}, randomUUID(), { 'Sec-Fetch-Site': 'cross-site' }), 403)
    assert((await send({}, randomUUID(), {}, '?extra=1')) >= 400)
    assert.equal(await send({}, 'invalid'), 422)
    assert.equal(await send({ question: 'x'.repeat(5000) }), 413)
    for (const changes of [
      { baseURL: 'http://127.0.0.1' },
      { provider: 'https://invalid.example' },
      { model: '../other' },
      { model: configs[1].model },
      { model: configs[1].model, provider: 'ds' },
      { key: 'short' },
      { key: configs[0].key + '\r\n' },
      { consent: false },
      { consent: 1 },
      { qualified: false },
      { qualified: 1 },
      { country: 'US' },
      { stream: true },
      { mode: 'test' },
      { mode: 'retry' },
      { sentAt: clock() - 360 },
      { sentAt: clock() + 360 },
      { question: configs[0].key },
      { question: configs[2].key },
      { question: '词'.repeat(301) },
    ]) {
      assert.equal(await send(changes), 422)
    }
    assert.equal(calls.length, 0)
  })
  await t.test(
    'explicit consent per action, provider isolation and text-only replies',
    async () => {
      await open(a)
      await open(b)
      assert.equal(await field(a).getAttribute('type'), 'password')
      assert.equal(await field(a).getAttribute('name'), null)
      await field(a).fill(configs[0].key)
      await question(a).fill(query)
      await expect(button(a, '发送问题')).toBeDisabled()
      await confirm(a)
      await question(a).fill('词'.repeat(301))
      await expect(consent(a)).not.toBeChecked()
      await question(a).fill(query)
      await confirm(a)
      await provider(b).selectOption({ index: 0 })
      await b.getByRole('combobox', { name: '模型', exact: true }).selectOption({ index: 1 })
      await field(b).fill(configs[1].key)
      await question(b).fill(query)
      await confirm(b)
      assert.equal(calls.length, 0)
      await button(a, '发送问题').click()
      await expect(a.locator('.personal article')).toHaveText(answer)
      await expect(a.locator('.personal article img')).toHaveCount(0)
      await expect(consent(a)).not.toBeChecked()
      await button(b, '测试连接').click()
      await expect(b.locator('.personal article')).toContainText('测试成功')
      assert.deepEqual(calls, [
        { i: 0, valid: true, testing: false },
        { i: 1, valid: true, testing: true },
      ])
      await reset()
      await expect(provider(b).locator('option').nth(2)).toBeDisabled()
      assert.equal(await send(configs[2], randomUUID(), { 'X-Hub-Provider': 'google' }), 403)
      await provider(b).selectOption({ index: 1 })
      assert(!(await field(b).inputValue()) && !(await question(b).inputValue()))
      await field(b).fill(configs[0].key)
      for (const p of [a, b]) {
        const state = await p.evaluate(async () =>
          JSON.stringify([
            localStorage,
            sessionStorage,
            await indexedDB.databases(),
            await caches.keys(),
            document.documentElement.outerHTML,
          ]),
        )
        assert(!secret(state))
        assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      }
      await button(b, '清除密钥').click()
      assert(!(await field(b).inputValue()))
      await button(a, '内置 Gemma').click()
      await a.locator('#question').fill(query)
      await button(a, '发送问题').click()
      await expect(a.locator('main [role=alert]')).toContainText('免费 AI 暂不可用')
      assert.equal(calls.length, 2)
      await button(a, '个人 API').click()
      await provider(a).selectOption({ index: 1 })
      assert(!(await field(a).inputValue()))
    },
  )
  await t.test('alternate models use the same fixed endpoints and authentication', async () => {
    for (const [i, model] of alternate.entries()) {
      await reset()
      mode = 'alternate'
      assert.equal(await send({ ...configs[i], model }), 200)
      assert.deepEqual(calls.at(-1), { i, valid: true, testing: false })
    }
  })
  await t.test('replay, concurrency, cooldown and quota in D1', async () => {
    await reset()
    const id = randomUUID()
    const count = calls.length
    assert.deepEqual((await Promise.all([send({}, id), send({}, id)])).sort(), [200, 429])
    assert.equal(await send(), 429)
    await db.prepare("UPDATE attempts SET n=-(unixepoch()-90) WHERE bucket GLOB 'p:*'").run()
    assert.equal(await send({}, id), 429)
    assert.equal(calls.length, count + 1)
    for (const [n, user, age] of [
      [20, uid, 120],
      [200, 'other', 120],
      [2, 'other', 20],
      [5, 'other', -1],
      [1, uid, 20],
    ]) {
      await reset()
      await db
        .prepare(
          `WITH RECURSIVE seq(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM seq WHERE i<?)
        INSERT INTO attempts SELECT 'p:'||?||':'||i,
        CASE WHEN ?=120 THEN -max(unixepoch()-120,unixepoch()/86400*86400)
        WHEN ?<0 THEN -unixepoch() ELSE unixepoch()-20 END,unixepoch()+1000 FROM seq`,
        )
        .bind(n, user, age, age)
        .run()
      assert.equal(await send(), 429)
    }
    assert.equal(calls.length, count + 1)
    await reset()
    await db.prepare('ALTER TABLE attempts RENAME TO unavailable').run()
    try {
      assert.equal(await send(), 503)
    } finally {
      await db.prepare('ALTER TABLE unavailable RENAME TO attempts').run()
    }
    assert.equal(calls.length, count + 1)
  })
  await t.test('no redirect, fallback, error disclosure or retries', async () => {
    for (const kind of ['redirect', 'error', 'invalid', 'echo', 'oversize', 'long']) {
      await reset()
      mode = kind
      const count = calls.length
      assert.equal(await send(), 502)
      assert.equal(calls.length, count + 1)
    }
    await reset()
    let attempts = 0
    const count = calls.length
    await a.route('**' + endpoint, async (route) => {
      attempts++
      await route.fetch()
      await route.abort('failed')
    })
    await field(a).fill(configs[0].key)
    await question(a).fill(query)
    await confirm(a)
    await button(a, '发送问题').click()
    await expect(a.locator('.personal [role=alert]')).toContainText('不会自动重试')
    await a.unroute('**' + endpoint)
    assert.equal(attempts, 1)
    assert.equal(calls.length, count + 1)
    await reset()
    mode = 'hold'
    let release
    gate = new Promise((r) => {
      release = r
    })
    const waiting = new Promise((r) => {
      entered = r
    })
    await confirm(a)
    await button(a, '发送问题').click()
    await waiting
    try {
      await button(a, '取消并清除').click()
      assert(!(await field(a).inputValue()))
      assert.equal(await send(), 429)
    } finally {
      release()
    }
    await expect(a.locator('.personal [role=status]')).toContainText('仍可能计费')
    assert.equal(calls.length, count + 2)
  })
  await t.test('stop at the upstream timeout without issuing another request', async () => {
    await reset()
    const count = calls.length
    let release
    mode = 'hold'
    entered = () => {}
    gate = new Promise((resolve) => {
      release = resolve
    })
    try {
      assert.equal(await send(), 502)
      assert.equal(calls.length, count + 1)
    } finally {
      release()
    }
  })
  await t.test('discard on reload, navigation, sign-out, new user and expiry', async () => {
    await field(a).fill(configs[0].key)
    await a.reload()
    await open(a)
    await field(a).fill(configs[0].key)
    await a.getByRole('link', { name: '首页' }).click()
    await open(a)
    await field(a).fill(configs[0].key)
    await button(a, '退出登录').click()
    await expect(field(a)).toHaveCount(0)
    await register(a, '云上丙', await invite(db))
    await open(a)
    await field(a).fill(configs[0].key)
    await question(a).fill(query)
    await confirm(a)
    const count = calls.length
    await db
      .prepare('UPDATE sessions SET expires=0 WHERE tag=?')
      .bind(await tag(a))
      .run()
    await button(a, '发送问题').click()
    await expect(field(a)).toHaveCount(0)
    assert.equal(calls.length, count)
    await field(b).fill(configs[0].key)
    await b.clock.install()
    await b.clock.fastForward(8 * 86400 * 1000)
    await b.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await expect.poll(async () => !(await field(b).inputValue())).toBe(true)
  })
  assert(calls.every((c) => c.valid) && !leaked)
  const tables = await db
    .prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%'")
    .all()
  for (const { name } of tables.results) {
    assert(/^[a-z_]+$/i.test(name))
    const raw = JSON.stringify(await db.prepare('SELECT * FROM ' + name).all())
    assert(!secret(raw) && !raw.includes(query) && !raw.includes(answer))
  }
  assert.deepEqual([...A.errors, ...B.errors], [])
}
