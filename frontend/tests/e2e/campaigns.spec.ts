import { mkdir } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { newPassword, register, startServer } from './auth'
// @ts-expect-error The shared browser scenarios also run directly under Node.
import { campaigns } from '../arcade/campaigns.mjs'

test('普通账号从应用中心进入四款游戏，公开登录页不发起游戏请求', async ({ page, request }, info) => {
  test.setTimeout(150000)
  await mkdir(info.outputDir, { recursive: true })
  const server = startServer('settled', info.outputPath('hub.sqlite3'), 'bot-turns')
  try {
    await server.ready(request)
    const requests: string[] = []
    page.on('request', req => {
      const path = new URL(req.url()).pathname
      if (/^\/api\/arcade|\/(Frostline|Tidebound|Prism|Ebbwatch)\.vue/.test(path)) requests.push(path)
    })
    for (const id of ['frostline', 'ebbwatch', 'prism', 'tidebound']) {
      await page.goto('/apps/' + id)
      await expect(page.getByRole('button', { name: '登录', exact: true })).toBeVisible()
    }
    expect(requests).toEqual([])
    await page.goto('/')
    await register(page, '闯关玩家', newPassword())
    await campaigns(page, { guest: false, mobile: false })
  } finally {
    await server.stop()
  }
})
