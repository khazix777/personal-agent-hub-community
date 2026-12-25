import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import path from 'node:path'
import { expect, type APIRequestContext, type Page } from '@playwright/test'

export const root = path.resolve(import.meta.dirname, '../../..')
const python = path.join(root, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python')

export function newPassword() {
  return randomBytes(24).toString('base64url') + 'Aa1!'
}

// A private pipe keeps disposable test credentials out of command lines and logs.
export function startServer(name: 'room' | 'settled' | 'ai' | 'update' | 'bridge', ...args: string[]) {
  const password = newPassword()
  const child = spawn(python, ['-m', 'backend.tests.' + name + '_server', ...args],
    { cwd: root, stdio: ['pipe', 'inherit', 'inherit'] })
  const closed = once(child, 'close')
  child.stdin.end(password + '\n')
  const port = name === 'update' ? 8776 : 8775
  return {
    password,
    async ready(request: APIRequestContext) {
      await expect.poll(async () => {
        if (child.exitCode !== null) throw new Error('测试服务启动失败')
        try { return (await request.get(`http://127.0.0.1:${port}/api/health`)).status() } catch { return 0 }
      }, { timeout: 10000 }).toBe(200)
    },
    stop: async () => { child.kill(); await closed }
  }
}

export async function login(page: Page, password: string, username = 'khazix777') {
  await page.getByLabel('用户名', { exact: true }).fill(username)
  await page.getByLabel('密码', { exact: true }).fill(password)
  const [response] = await Promise.all([
    page.waitForResponse(r => r.url().endsWith('/api/auth/login')),
    page.getByRole('button', { name: '登录', exact: true }).click()
  ])
  expect(response.status()).toBe(200)
  await expect(page.locator('nav')).toContainText(username)
  const { sessionTag } = await response.json()
  return { 'X-Hub-Session': sessionTag }
}

export async function register(page: Page, username: string, password: string) {
  await page.getByRole('button', { name: '注册账号', exact: true }).click()
  await page.getByLabel('用户名', { exact: true }).fill(username)
  await page.getByLabel('密码', { exact: true }).fill(password)
  await page.getByLabel('确认密码', { exact: true }).fill(password)
  const [response] = await Promise.all([
    page.waitForResponse(r => r.url().endsWith('/api/auth/register')),
    page.getByRole('button', { name: '注册', exact: true }).click()
  ])
  expect(response.status()).toBe(200)
  await expect(page.locator('nav')).toContainText(username)
  await expect(page.locator('nav')).toContainText('普通用户')
  return { 'X-Hub-Session': (await response.json()).sessionTag }
}
