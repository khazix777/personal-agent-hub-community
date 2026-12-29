import { mkdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { expect, test } from '@playwright/test'
import { startServer, register, root, newPassword } from './auth'

test('explicitly reviewed local bulletin stays offline', async ({page,request}, info) => {
  test.skip(!process.env.HUB_NEWS_SNAPSHOT_SHA256, 'Run separately with a reviewed public edition')
  await mkdir(info.outputDir, {recursive:true})
  const expected = JSON.parse(await readFile(path.join(root,'.cache','reviewed.json'),'utf8'))
  const server = startServer('bridge',info.outputPath('news.sqlite3'),'fresh')
  const violations:string[] = []
  try {
    await server.ready(request)
    await page.route('**/*', route => {
      const url = new URL(route.request().url())
      if (url.origin === 'http://127.0.0.1:5183' && !url.pathname.startsWith('/api/ai/')) return route.continue()
      violations.push('unexpected network request')
      return route.abort()
    })
    await page.goto('/apps/news')
    await expect(page.locator('.bulletin')).toHaveCount(0)
    expect((await page.request.get('/api/news')).status()).toBe(401)
    await register(page,'新闻试读',newPassword())
    const panel = page.locator('.bulletin')
    await expect(panel).toContainText('静态快照')
    await expect(panel).toContainText('未启用 AI 摘要')
    await expect(panel.locator('li')).toHaveCount(expected.items.length)
    for (const [index,row] of expected.items.entries()) {
      const item = panel.locator('li').nth(index)
      await expect(item.locator('a')).toHaveAttribute('href',row.url)
      await expect(item.locator('a')).toContainText(row.title)
      await expect(item.locator('time')).toHaveAttribute('datetime',row.time)
      await expect(item.locator('strong')).toHaveText(row.source)
    }
    await page.getByRole('button',{name:'退出登录'}).click()
    await expect(panel).toHaveCount(0)
    expect((await page.request.get('/api/news')).status()).toBe(401)
    expect(violations).toEqual([])
  } finally { await server.stop() }
})
