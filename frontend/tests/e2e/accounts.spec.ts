import { mkdir, writeFile } from 'node:fs/promises'
import { test, expect, type Page } from '@playwright/test'
import { login, newPassword, register, startServer } from './auth'

async function expectNoOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
}

test('窄屏注册、退出、恢复会话和重新登录，可进入自己的德扑和桥牌', async ({ page, request }, info) => {
  await mkdir(info.outputDir, { recursive: true })
  const server = startServer('settled', info.outputPath('hub.sqlite3'), 'bot-turns')
  try {
    await server.ready(request)
    const password = newPassword()
    const updateRequests: string[] = []
    let bridgeRequested = false
    page.on('request', req => {
      const path = new URL(req.url()).pathname
      if (/^\/api\/updates\/|LocalUpdate\.vue/.test(path)) updateRequests.push(path)
      if (/^\/api\/bridge\/|Bridge\.vue/.test(path)) bridgeRequested = true
    })
    await page.setViewportSize({ width: 360, height: 800 })
    await page.goto('/')
    const loginButton = page.getByRole('button', { name: '登录', exact: true })
    await expect(loginButton).toBeVisible()
    await expectNoOverflow(page)
    expect((await page.request.get('/api/poker/table')).status()).toBe(401)
    await page.goto('/apps/bridge')
    await expect(loginButton).toBeVisible()
    await expect(page.locator('.bridge')).toHaveCount(0)
    expect(bridgeRequested).toBe(false)
    expect((await page.request.get('/api/bridge/state')).status()).toBe(401)
    await page.goto('/')
    await register(page, '牌友Alice', password)
    await expect(page.locator('.overview')).toContainText('合约桥牌')
    await expect(page.locator('body')).not.toContainText('检查更新')
    const cookie = (await page.context().cookies()).find(c => c.name === 'hub_session')
    expect(cookie?.httpOnly).toBe(true)
    expect(cookie?.sameSite).toBe('Strict')
    expect(cookie?.path).toBe('/api')
    const apps = await page.request.get('/api/apps')
    expect(apps.headers()['cache-control']).toBe('no-store')
    expect((await apps.json()).map((app: { id: string }) => app.id)).toEqual(['poker', 'bridge', 'japanese', 'spark', 'aero', 'dew', 'frostline', 'ebbwatch', 'prism', 'tidebound', 'news', 'atlas'])
    expect((await page.request.get('/api/updates/session')).status()).toBe(403)
    await expectNoOverflow(page)
    await page.getByRole('link', { name: '进入应用中心' }).click()
    await expect(page.getByRole('article')).toHaveCount(12)
    await expect(page.getByRole('article')).toContainText(['德州扑克', '合约桥牌', '日语学习馆'])
    await page.getByRole('link', { name: '进入桥牌' }).click()
    await expectNoOverflow(page)
    await page.getByRole('radio', {name:'北家 N'}).check()
    await page.getByRole('button', {name:'发第一副'}).click()
    await expect(page.locator('.bridge-seat.mine.north')).toHaveCount(1)
    await expect(page.locator('.bridge-hand button')).toHaveCount(13)
    await expectNoOverflow(page)
    await page.getByRole('link', { name: '‹ 应用中心' }).click()
    await page.getByRole('link', { name: '原五人桌', exact: true }).click()
    const [action] = await Promise.all([
      page.waitForResponse(r => r.url().endsWith('/api/poker/actions')),
      page.getByRole('button', { name: '创建五人桌' }).click()
    ])
    expect(action.status()).toBe(200)
    const [table] = await Promise.all([
      page.waitForResponse(r => r.url().endsWith('/api/poker/table')),
      page.reload()
    ])
    expect(table.status()).toBe(200)
    await expect(page.getByRole('button', { name: /弃牌/ })).toBeEnabled()
    await expect(page.locator('.update-bar')).toHaveCount(0)
    await expectNoOverflow(page)
    await page.goto('/apps/bridge')
    await expect(page.locator('.bridge-hand button')).toHaveCount(13)
    await expect(page.locator('.bridge-seat.mine.north')).toHaveCount(1)
    // A valid cookie alone does not authorize bridge reads or writes.
    for (const path of ['state', 'history/1']) {
      expect((await page.request.get('/api/bridge/' + path)).status()).toBe(403)
    }
    expect((await page.request.post('/api/bridge/ai', {
      headers: { Origin:'http://127.0.0.1:5183' }, data: { rev:0 }
    })).status()).toBe(403)
    await page.goto('/apps/unknown')
    await expect(page.locator('body')).toContainText('无权访问')
    await expect(page.locator('body')).not.toContainText(/合约桥牌|检查更新/)
    await page.getByRole('button', { name: '退出登录' }).click()
    await expect(loginButton).toBeVisible()
    expect((await page.request.get('/api/poker/table')).status()).toBe(401)
    await page.goto('/apps/poker')
    await expect(loginButton).toBeVisible()
    await expect(page.locator('.seats')).toHaveCount(0)
    await login(page, password, '牌友Alice')
    await expect(page.getByRole('button', { name: /弃牌/ })).toBeEnabled()
    expect(updateRequests).toEqual([])

    // Clear the table on the first request after session loss.
    await page.context().clearCookies()
    await page.getByRole('button', { name: /弃牌/ }).click()
    await expect(loginButton).toBeVisible()
    await expect(page.locator('.seats')).toHaveCount(0)
  } finally {
    await server.stop()
  }
})

test('管理员退出后其他标签页清除牌桌和更新栏，换号后不能恢复旧牌局', async ({ page, request }, info) => {
  await mkdir(info.outputDir, { recursive: true })
  const server = startServer('settled', info.outputPath('hub.sqlite3'), 'bot-turns')
  try {
    await server.ready(request)
    await page.goto('/apps/poker')
    const oldHeaders = await login(page, server.password)
    await expect(page.locator('nav')).toContainText('管理员')
    await expect(page.getByRole('button', { name: '检查更新' })).toBeVisible()
    await expect(page.getByRole('group', { name: '你的底牌' })).toBeVisible()
    const other = await page.context().newPage()
    await other.goto('/apps/poker')
    await expect(other.getByRole('group', { name: '你的底牌' })).toBeVisible()
    await page.getByRole('button', { name: '退出登录' }).click()
    await expect(other.locator('.seats,.update-bar')).toHaveCount(0)
    await register(page, '玩家乙', newPassword())
    expect((await page.request.get('/api/poker/table', { headers: oldHeaders })).status()).toBe(401)
    await other.goto('/apps/poker')
    await expect(other.getByRole('button', { name: '创建五人桌' })).toBeVisible()
    await expect(other.locator('.seats,.update-bar')).toHaveCount(0)
  } finally {
    await server.stop()
  }
})

test('前端服务拒绝读取工作区内的私有存档', async ({ request }, info) => {
  await mkdir(info.outputDir, { recursive: true })
  const file = info.outputPath('private.sqlite3')
  await writeFile(file, 'private fixture')
  const response = await request.get('/@fs/' + file.replaceAll('\\', '/'))
  expect([403, 404]).toContain(response.status())
  expect(await response.text()).not.toContain('private fixture')
})
