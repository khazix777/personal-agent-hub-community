import { mkdir } from 'node:fs/promises'
import { test, expect, type Page } from '@playwright/test'
import { newPassword, register, startServer } from './auth'

const url = '/api/arcade/spark'
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

for (const queued of [false, true]) {
  test(queued ? '存档核对 · 不把排队中的变更算成已保存' : '存档核对 · 读取重试与真实超时，同版本不同进度不可解冻',
    async ({ page, request, baseURL }, info) => {
      test.setTimeout(60000)
      await mkdir(info.outputDir, { recursive: true })
      const fixture = startServer('bridge', info.outputPath('save.sqlite3'), 'fresh')
      let release!: () => void
      const hold = new Promise<void>(resolve => { release = resolve })
      try {
        await fixture.ready(request)
        await page.goto('/')
        const headers = await register(page, '营地核对', newPassword())
        const read = async () => (await page.request.get(url, { headers })).json()
        const calls: string[] = []
        await page.route('**' + url, async route => {
          const method = route.request().method()
          calls.push(method)
          if (calls.length === 1) return route.fulfill({ status: 503 })
          if (method === 'GET') return route.continue()
          if (queued) {
            const written = await route.fetch()
            expect(written.status()).toBe(200)
          }
          // The browser receives no acknowledgement. One case holds the
          // response past the native five second timeout with no clock mocks.
          await hold
          await route.abort('connectionreset').catch(() => {})
        })
        await page.getByRole('link', { name: '进入应用中心' }).click()
        await page.getByRole('link', { name: '进入荒野' }).click()
        await expect(page.getByText('无法读取存档', { exact: true })).toBeVisible()
        await expect(button(page, '开始探险')).toHaveCount(0)
        await button(page, '重新读取').click()
        await button(page, '音效').click()
        await expect.poll(() => calls).toEqual(['GET', 'GET', 'PUT'])
        if (queued) {
          await expect.poll(async () => (await read()).revision).toBe(1)
          await button(page, '高清画质').click()
          release()
        }
        await expect(page.getByText('未确认保存', { exact: true })).toBeVisible({ timeout: 10000 })
        release()
        if (!queued) {
          expect(await read()).toEqual({ revision: 0, profile: null })
          // Another client advances to the expected version but changes a
          // different preference. Checking only the version would lose it.
          const profile = { coins: 40, cleared: 0, skin: 0, starter: 0, forge: [0,0,0,0,0],
            best: Array(8).fill(0), auto: true, mode: 0, strategy: 0, sound: true, high: false }
          const reply = await page.request.put(url, {
            headers: { ...headers, Origin: baseURL! }, data: { revision: 0, profile },
          })
          expect(reply.status()).toBe(200)
        }
        await button(page, '核对存档').click()
        await expect(page.getByText(/未能核对一致/)).toBeVisible()
        await expect(button(page, '开始探险')).toHaveCount(0)
        expect(calls).toEqual(['GET', 'GET', 'PUT', 'GET'])
        await page.reload()
        await expect(button(page, '高清画质')).toHaveAttribute('aria-pressed', String(queued))
        await expect(button(page, '音效')).toHaveAttribute('aria-pressed', String(!queued))
        expect(calls).toEqual(['GET', 'GET', 'PUT', 'GET', 'GET'])
        expect((await read()).revision).toBe(1)
      } finally {
        release()
        await fixture.stop()
      }
    })
}
