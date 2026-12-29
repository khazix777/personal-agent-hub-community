import { mkdir } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { expect, test } from '@playwright/test'
import { startServer, register, root, newPassword } from './auth'

test('community workspace is isolated from accounts, models and news', async ({ page, request }, info) => {
  test.setTimeout(90000)
  await mkdir(info.outputDir, {recursive:true})
  const server = startServer('bridge', info.outputPath('workspace.sqlite3'), 'fresh')
  const origin = 'http://127.0.0.1:5183'
  const report = info.outputPath('browser.json')
  const python = path.join(root, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python')
  const failures:string[] = []
  try {
    execFileSync(python, ['-I', '-S', path.join(root, 'tools/atlas/tests/browser_report.py'), report])
    await server.ready(request)
    await page.route('**/*', route => {
      const r = route.request()
      if (new URL(r.url()).origin === origin &&
          !/ATLAS_SAMPLE|list_cards|service(?:\/|%2f)cards\.py|\/api\/ai\//i.test([r.url(),r.postData(),JSON.stringify(r.headers())].join()))
        return route.continue()
      failures.push('unexpected network request')
      return route.abort()
    })
    await page.goto('/apps/atlas')
    for (const path of ['/api/atlas/workspace','/api/news'])
      expect((await page.request.get(path)).status()).toBe(401)
    await expect(page.locator('iframe')).toHaveCount(0)
    const headers = await register(page, '星空用户', newPassword())
    await expect(page.locator('iframe')).toHaveAttribute('sandbox', 'allow-scripts')
    const frame = page.frameLocator('iframe')
    await expect(frame.locator('#task')).toBeVisible({timeout:15000})
    expect(await frame.locator('body').evaluate(()=>window.origin)).toBe('null')
    expect((await page.request.get('/api/atlas/workspace', {headers})).status()).toBe(403)
    for (const url of ['/api/atlas/workspace','/api/atlas/scan','/api/news'])
      expect((await page.request.post(url,{headers:{...headers,Origin:origin},data:{}})).status()).toBe(403)
    await frame.getByRole('button',{name:'导入扫描'}).click()
    await frame.getByRole('checkbox').check()
    await frame.locator('input[type=file]').setInputFiles(report)
    await expect(frame.locator('#task')).toHaveValue(/list_cards/)
    await frame.getByRole('button',{name:'工程问答'}).click()
    await expect(frame.locator('.dialogue .question')).toContainText('list_cards')
    await page.getByRole('link',{name:'应用中心',exact:true}).click()
    await expect(page.locator('iframe')).toHaveCount(0)
    await page.getByRole('link',{name:'阅读新闻'}).click()
    await expect(page.locator('.bulletin')).toContainText('未启用 AI 摘要')
    await expect(page.locator('.bulletin')).toContainText('定时采集已关闭')
    await expect(page.locator('.bulletin')).toContainText('当前没有提供真实新闻')
    await expect(page.locator('.bulletin li, .bulletin a')).toHaveCount(0)
    await page.getByRole('link',{name:'应用中心',exact:true}).click()
    await page.getByRole('link',{name:'打开星图'}).click()
    await expect(frame.locator('#task')).not.toHaveValue(/list_cards/)
    await page.getByRole('button',{name:'退出登录'}).click()
    await expect(page.locator('iframe')).toHaveCount(0)
    expect(failures).toEqual([])
  } finally { await server.stop() }
})
