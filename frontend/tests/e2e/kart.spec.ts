import { mkdir } from 'node:fs/promises'
import { test, expect } from '@playwright/test'
import { register, newPassword, startServer } from './auth'
import { driveDesktop, driveMobile } from '../kart/driving.ts'

test.use({ launchOptions: { executablePath: process.env.HUB_CHROMIUM, args: ['--enable-unsafe-swiftshader'] } })

test('普通账号从应用中心实驾，训练场连喷、暂停、复位与五车完赛', async ({ page, request }, info) => {
  test.setTimeout(240000)
  await mkdir(info.outputDir, { recursive: true })
  const server = startServer('bridge', info.outputPath('kart.sqlite3'), 'fresh')
  const issues: string[] = []
  page.on('pageerror', error => issues.push(error.message))
  page.on('console', message => {
    if (/WebGL: INVALID|THREE.WebGLProgram/.test(message.text())) issues.push(message.text())
  })
  const gameRequests: string[] = []
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const capture = (name: string) => page.screenshot({ path: info.outputPath(name + '.png') })
  try {
    await server.ready(request)
    await page.setViewportSize({ width: 1200, height: 720 })
    const now = Date.now()
    await page.clock.install({ time: now })
    await page.clock.pauseAt(new Date(now + 600000))
    await page.goto('/apps/kart')
    await expect(button('注册账号')).toBeVisible()
    await expect(page.locator('.kart')).toHaveCount(0)
    await page.goto('/')
    await register(page, '海风车手', newPassword())
    await page.getByRole('link', { name: '进入应用中心' }).click()
    page.on('request', request => {
      const url = new URL(request.url())
      if (url.origin !== new URL(page.url()).origin ||
          (url.pathname.startsWith('/api/') && url.pathname !== '/api/auth/session')) {
        gameRequests.push(url.pathname)
      }
    })
    await driveDesktop(page, capture)
    expect(issues).toEqual([])
    expect(gameRequests).toEqual([])
  } finally { await server.stop() }
})

test.describe('移动端', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } })
  test('横竖屏车库与多指起漂', async ({ page, request }, info) => {
    test.setTimeout(90000)
    await mkdir(info.outputDir, { recursive: true })
    const server = startServer('bridge', info.outputPath('touch.sqlite3'), 'fresh')
    try {
      await server.ready(request)
      const now = Date.now()
      await page.clock.install({ time: now })
      await page.clock.pauseAt(new Date(now + 600000))
      await page.goto('/')
      await register(page, '晴湾车手', newPassword())
      await page.getByRole('link', { name: '进入应用中心' }).tap()
      await driveMobile(page, name => page.screenshot({ path: info.outputPath(name + '.png') }))
    } finally { await server.stop() }
  })
})
