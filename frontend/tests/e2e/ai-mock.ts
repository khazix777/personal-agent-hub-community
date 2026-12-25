import { expect, type Page } from '@playwright/test'

// No navigation can leave this isolated context, including the popup's first request.
export async function interceptLogin(page: Page) {
  let count = 0
  const context = page.context()
  await context.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (url.protocol === 'http:' && url.hostname === '127.0.0.1') return route.continue()
    if (url.origin !== 'https://auth.openai.com' || url.pathname !== '/api/accounts/authorize') {
      return route.abort()
    }
    const client = url.searchParams.get('client_id')
    const callback = new URL(url.searchParams.get('redirect_uri')!)
    expect(callback.hostname).toBe('127.0.0.1')
    expect(callback.pathname).toBe('/auth/callback')
    callback.searchParams.set('state', url.searchParams.get('state')!)
    callback.searchParams.set('code', 'mock')
    if (client === 'dynamic_agent_client') {
      callback.searchParams.set('client_id', ++count === 1 ? 'oaiapp_demo' : 'oaiapp_second')
    }
    return route.fulfill({ status: 302, headers: { location: callback.href } })
  })
  context.on('page', async popup => {
    await popup.waitForURL(/^http:\/\/127\.0\.0\.1:\d+\/auth\/callback/, { waitUntil: 'load' })
    await expect(popup.locator('body')).toContainText('已收到返回')
    await expect.poll(() => new URL(popup.url()).search).toBe('')
    await popup.close()
  })
}
