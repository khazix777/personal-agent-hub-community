import assert from 'node:assert/strict'
import { rmSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { eligibility } from '../src/eligibility.mjs'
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

const access = origin + '/api/ai/eligibility'
const endpoint = origin + '/api/ai/personal'
const policy = (gpt) => ({ ds: true, gpt, google: false })
const button = (page, name) => page.getByRole('button', { name, exact: true })
const statement = async (db) =>
  JSON.stringify((await db.prepare('SELECT * FROM attempts ORDER BY bucket').all()).results)

export async function regions(t) {
  await t.test('country data is exact, explicit and never inferred from untrusted fields', () => {
    const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
    let count = 0
    for (const a of letters)
      for (const b of letters) if (eligibility({ cf: { country: a + b } }).gpt) count++
    assert.equal(count, 207)
    for (const country of [
      'US',
      'JP',
      'GB',
      'TW',
      'SG',
      'CD',
      'CG',
      'AX',
      'BL',
      'CI',
      'TL',
      'PS',
      'KR',
      'SJ',
      'ZW',
    ]) {
      assert.deepEqual(eligibility({ cf: { country } }), policy(true))
    }
    for (const country of [
      undefined,
      null,
      '',
      'XX',
      'ZZ',
      'T1',
      'CN',
      'HK',
      'MO',
      'UA',
      'RU',
      'IR',
      'KP',
      'PR',
      'GU',
      'EU',
      'UK',
      'us',
      'US ',
      'USA',
      ['US'],
    ]) {
      assert.deepEqual(
        eligibility({ cf: { country }, headers: { 'CF-IPCountry': 'JP' } }),
        policy(false),
      )
    }
    assert.deepEqual(eligibility({}), policy(false))
  })
  stage()
  const dir = makeDir()
  t.after(() => rmSync(dir, { force: true, recursive: true }))
  const browser = await chromium.launch({ executablePath: process.env.HUB_CHROMIUM || undefined })
  t.after(() => browser.close())
  let calls = 0
  const key = 'sk-' + randomUUID().replaceAll('-', '')
  let correct = true
  const outbound = async (req) => {
    calls++
    const json = await req.json()
    correct &&=
      req.url === 'https://api.deepseek.com/chat/completions' &&
      req.headers.get('Authorization') === 'Bearer ' + key &&
      json.model === 'deepseek-flash' &&
      !req.headers.has('Cookie') &&
      !req.headers.has('X-Hub-Provider') &&
      !('qualified' in json)
    return Response.json({ choices: [{ message: { content: '模拟回复' } }] })
  }
  let current, session, page, deviceInfo
  t.after(async () => {
    await current?.stop()
  })
  // Change the trusted runtime configuration between cases. No request can set this value.
  for (const [country, eligible, width] of [
    ['JP', true, 390],
    ['CN', false, 375],
    ['HK', false, 430],
    ['US', true, 1440],
    ['MO', false],
    ['XX', false],
    [null, false],
    ['UA', false],
  ]) {
    await t.test(
      'Worker eligibility and no denied charges: ' + (country ?? 'missing'),
      async () => {
        if (current) await current.stop()
        current = await start(dir, !session, { country, outbound })
        const { db } = current
        if (!session) {
          deviceInfo = await device(browser, true)
          page = deviceInfo.page
          assert.equal(
            (await page.request.get(access, { headers: { Origin: origin } })).status(),
            401,
          )
          await register(page, '试用林', await invite(db))
          session = (await (await page.request.get(origin + '/api/auth/session')).json()).sessionTag
          await page.context().addCookies([{ url: origin, name: 'country', value: 'US' }])
        }
        const spoof = eligible ? 'CN' : 'US'
        const headers = {
          Origin: origin,
          'X-Hub-Session': session,
          'CF-IPCountry': spoof,
          'X-Country': spoof,
          'X-Forwarded-For': '192.0.2.1',
          'X-Hub-Region': spoof,
        }
        const before = await statement(db)
        const n = calls
        const result = await page.request.get(access, { headers })
        assert.equal(result.status(), 200)
        assert.deepEqual(await result.json(), policy(eligible))
        assert.match(result.headers()['cache-control'], /no-store/)
        for (const [extra, status] of [
          [{ 'X-Hub-Session': 'invalid' }, 401],
          [{ Origin: 'https://invalid.example' }, 403],
          [{ 'Sec-Fetch-Site': 'cross-site' }, 403],
        ]) {
          assert.equal(
            (await page.request.get(access, { headers: { ...headers, ...extra } })).status(),
            status,
          )
        }
        assert.equal((await page.request.get(access + '?country=US', { headers })).status(), 404)
        const direct = async (provider, changes = {}, oversized = false) => {
          const res = await page.request.post(endpoint, {
            headers: { ...headers, 'X-Hub-Provider': provider, 'Idempotency-Key': randomUUID() },
            data: {
              provider,
              qualified: true,
              consent: true,
              mode: 'ask',
              sentAt: Math.floor(Date.now() / 1000),
              key: provider === 'google' ? 'AQ.' + randomUUID() : key,
              model: provider === 'google' ? 'gemini-3.6-flash' : 'gpt-5.4-mini',
              question: oversized ? 'x'.repeat(5000) : 'test',
              ...changes,
            },
          })
          assert(!(await res.text()).includes(key))
          return res.status()
        }
        for (const id of ['google', 'invalid', '__proto__', ...(eligible ? [] : ['gpt'])]) {
          assert.equal(await direct(id), 403)
          // 403, not a 413 from the JSON reader, even with an oversize body.
          assert.equal(await direct(id, {}, true), 403)
        }
        assert.equal(await direct('ds', { provider: 'gpt' }), 422)
        const legacy = await page.request.post(endpoint, {
          headers,
          data: { provider: 'gpt', key },
        })
        assert.equal(legacy.status(), 403)
        const fake = await page.request.get(access, {
          headers: { ...headers, Cookie: 'country=US' },
        })
        assert.equal(fake.status(), 401)
        assert.equal(await direct('ds', { provider: 'google' }), 422)
        assert.equal(await direct('ds', { model: 'deepseek-flash', country: 'US' }), 422)
        assert.equal(await direct('ds', { model: 'deepseek-flash', qualified: false }), 422)
        if (country === 'CN') {
          // Submit a stale page rendered in the previous allowed network.
          await button(page, '发送问题').click()
          await expect(page.locator('.personal [role=alert]')).toContainText('密钥已清除')
          await expect(page.locator('#personal-key')).toHaveCount(0)
          await button(page, '重新核对').click()
          await expect(page.locator('.policy')).toContainText('暂不可用')
        }
        assert((await statement(db)) === before)
        assert.equal(calls, n)
        if (!width) return
        if (width === 1440) {
          const next = await device(browser)
          await next.context.addCookies(await page.context().cookies())
          await page.context().close()
          assert.deepEqual(deviceInfo.errors, [])
          deviceInfo = next
          page = next.page
        }
        await page.setViewportSize({ width, height: width === 1440 ? 960 : 844 })
        await page.goto(origin)
        await page.getByRole('link', { name: 'AI 模型设置' }).click()
        await button(page, '个人 API').click()
        const select = page.getByRole('combobox', { name: '供应商', exact: true })
        await expect(select.locator('option:checked')).toHaveText('DeepSeek')
        assert.equal(await select.locator('option').nth(1).isDisabled(), !eligible)
        await expect(select.locator('option').nth(2)).toBeDisabled()
        await expect(page.locator('.policy')).toContainText('暂停个人消费入口')
        await expect(page.locator('.policy a[rel~="noreferrer"]')).toHaveCount(5)
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
        assert.equal(calls, n)
        if (country === 'JP' || country === 'CN') {
          if (eligible) await select.selectOption({ index: 1 })
          await page.locator('#personal-key').fill(key)
          await page.locator('#personal-question').fill('测试')
          const checks = page.locator('.consent input')
          await checks.last().check()
          await expect(button(page, '发送问题')).toBeDisabled()
          await checks.first().check()
          await expect(button(page, '发送问题')).toBeEnabled()
          if (country === 'CN') {
            await button(page, '发送问题').click()
            await expect(page.locator('.personal article')).toHaveText('模拟回复')
            assert.equal(calls, n + 1)
            assert(correct)
            await button(page, '清除密钥').click()
            assert(!(await page.locator('#personal-key').inputValue()))
          }
        }
        if (country === 'US') {
          await button(page, '内置 Gemma').click()
          await page.route(
            '**/api/ai/eligibility',
            (r) => r.fulfill({ json: { ds: true, gpt: true, google: true } }),
            { times: 1 },
          )
          await button(page, '个人 API').click()
          await expect(page.locator('.personal [role=alert]')).toBeVisible()
          await expect(page.locator('#personal-key')).toHaveCount(0)
          await button(page, '重新核对').click()
          await expect(page.locator('#personal-key')).toBeVisible()
        }
      },
    )
  }
  assert.equal(calls, 1)
  assert.deepEqual(deviceInfo.errors, [])
}
