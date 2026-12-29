import { finishBotTurns } from './bot-clock'
import { spawn, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, symlink, writeFile, rm } from 'node:fs/promises'
import path from 'node:path'
import { expect, test } from '@playwright/test'
import { login, root, startServer } from './auth'

const url = 'http://127.0.0.1:5184'

test('从牌桌确认更新后载入新界面并保留结算，未批准时旧版可玩', async ({ page, request }, info) => {
  // The isolated workspace is compiled before the fixture server starts accepting requests.
  test.setTimeout(90000)
  const workspace = info.outputPath('update-fixture')
  await mkdir(workspace, { recursive: true })
  const children: Array<() => Promise<void>> = []
  function track(child: ChildProcess) {
    const closed = once(child, 'close')
    children.push(async () => { child.kill(); await closed })
  }
  async function waitFor(address: string) {
    await expect.poll(async () => {
      try { return (await request.get(address)).status() } catch { return 0 }
    }, { timeout: 30000 }).toBe(200)
  }
  try {
    const server = startServer('update', workspace)
    children.push(server.stop)
    await server.ready(request)
    const checkout = path.join(workspace, 'checkout/frontend')
    await symlink(path.join(root, 'frontend/node_modules'), path.join(checkout, 'node_modules'), 'junction')
    track(spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--port', '5184'], {
      cwd: checkout, env: { ...process.env, HUB_API_PORT: '8776' }, stdio: 'inherit'
    }))
    await waitFor(url)
    await page.clock.install()
    await page.goto(url)
    const headers = await login(page, server.password)
    await page.getByRole('button', { name: '检查更新' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByText('有新版本')).toBeVisible()
    const badge = page.locator('.update-bar code')
    const old = (await badge.innerText()).split('/')
    // A local edit made after the offer must survive a rejected update.
    const localNote = path.join(checkout, 'personal-note.txt')
    await writeFile(localNote, 'keep me')
    await dialog.getByRole('button', { name: '更新', exact: true }).click()
    await expect(dialog.getByRole('alert')).toContainText('本地改动')
    expect((await badge.innerText()).split('/')).toEqual(old)
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--fixture-theme').trim())).toBe('')
    await rm(localNote)
    await dialog.getByRole('button', { name: '重新检查' }).click()
    await expect(dialog.getByRole('button', { name: '更新', exact: true })).toBeEnabled()
    await dialog.getByRole('button', { name: '稍后' }).click()
    await page.getByRole('link', { name: '进入应用中心' }).click()
    await page.getByRole('link', { name: '原五人桌', exact: true }).click()
    await page.getByRole('button', { name: '创建五人桌' }).click()
    await expect(page.getByRole('heading', { name: /第 1 手/ })).toBeVisible()
    await page.getByRole('button', { name: '检查更新' }).click()
    await expect(dialog.getByRole('button', { name: '更新', exact: true })).toBeDisabled()
    await dialog.getByRole('button', { name: '稍后' }).click()
    await finishBotTurns(page)
    await page.getByRole('button', { name: '弃牌' }).click()
    await finishBotTurns(page)
    await expect(page.getByRole('heading', { name: '本手结算' })).toBeVisible()
    const snapshot = async () => (await page.request.get(url + '/api/poker/table', { headers })).json()
    const saved = await snapshot()
    await page.getByRole('button', { name: '检查更新' }).click()
    await expect(dialog.getByRole('button', { name: '更新', exact: true })).toBeEnabled()
    const candidate = await dialog.locator('p').filter({ hasText: '远端提交' }).locator('code').innerText()
    expect((await badge.innerText()).split('/')).toEqual(old)
    await dialog.getByRole('button', { name: '更新', exact: true }).click()
    await expect(page.getByText('新版界面已载入')).toBeVisible()
    const next = (await badge.innerText()).split('/')
    expect(next[0]).toBe(candidate)
    expect(next[1]).not.toBe(old[1])
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--fixture-theme').trim())).toBe('updated')
    expect(await snapshot()).toEqual(saved)
    await expect(page.getByRole('heading', { name: '本手结算' })).toBeVisible()
  } finally {
    for (const stop of children.reverse()) await stop()
  }
})
