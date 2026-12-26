import { finishBotTurns } from './bot-clock'
import { login, newPassword, register, startServer } from './auth'
import { mkdir } from 'node:fs/promises'
import { test, expect } from '@playwright/test'

test('服务恢复后普通用户离线注册、开桌、重启续局并完成摊牌和下一手', async ({ context, page, request }, info) => {
  await page.clock.install()
  const external: string[] = []
  await context.routeWebSocket(/.*/, socket => {
    if (new URL(socket.url()).origin === 'ws://127.0.0.1:5183') {
      socket.connectToServer()
    } else {
      external.push(socket.url())
      socket.close()
    }
  })
  await context.route('**/*', async route => {
    if (new URL(route.request().url()).origin === 'http://127.0.0.1:5183') {
      await route.continue()
    } else {
      external.push(route.request().url())
      await route.abort()
    }
  })
  await page.goto('/')
  await expect(page.getByRole('status')).toHaveText('服务不可用')
  await expect(page.getByRole('link', { name: '进入应用中心' })).toHaveCount(0)

  await mkdir(info.outputDir, { recursive: true })
  let server = startServer('settled', info.outputPath('hub.sqlite3'), 'fresh')
  try {
    await server.ready(request)
    await page.getByRole('button', { name: '重试' }).click()
    await register(page, '离线牌友', newPassword())
    await expect(page.getByRole('status')).toHaveText('服务在线')
    await expect(page.getByRole('button', { name: '重试' })).toHaveCount(0)
    await page.getByRole('link', { name: '进入应用中心' }).click()
    await expect(page.getByRole('article')).toHaveCount(4)
    await expect(page.getByRole('article')).toContainText(['德州扑克', '合约桥牌', '日语学习馆', '逐风卡丁车'])
    await page.getByRole('link', { name: '原五人桌', exact: true }).click()
    await expect(page).toHaveURL('/apps/poker')
    await page.reload()
    await expect(page.getByRole('heading', { name: '德州扑克' })).toBeVisible()
    await expect(page.getByText(/标准无限注 · 仅虚拟筹码/)).toBeVisible()
    await page.goBack()
    await expect(page).toHaveURL('/apps')
    await page.goto('/apps/poker')
    await page.getByRole('link', { name: '返回应用中心' }).click()
    await page.getByRole('link', { name: '首页' }).click()
    await page.getByRole('link', { name: '进入应用中心' }).click()
    await page.getByRole('link', { name: '原五人桌', exact: true }).click()
    // Capture short-lived animation nodes even when a busy runner polls after removal.
    const openingFlights = page.evaluate(() => new Promise<string[]>(resolve => {
      const seen = new Set<string>()
      const observer = new MutationObserver(records => {
        for (const record of records) for (const node of Array.from(record.addedNodes)) {
          if (!(node instanceof HTMLElement)) continue
          if (node.matches('.table-flight[data-kind="hole"]')) seen.add('hole')
          if (node.matches('.flying-bet') && node.textContent === '+5') seen.add('small blind')
        }
        if (seen.size === 2) { observer.disconnect(); resolve([...seen].sort()) }
      })
      observer.observe(document.body, {childList:true, subtree:true})
    }))
    await page.getByRole('button', { name: '创建五人桌' }).click()
    await expect(page.getByRole('heading', { name: '第 1 手 · 翻牌前' })).toBeVisible()
    expect(await openingFlights).toEqual(['hole', 'small blind'])
    await finishBotTurns(page)
    const beforeRestart = await page.locator('.seats').innerText()
    await server.stop()
    server = startServer('settled', info.outputPath('hub.sqlite3'), 'restart')
    await server.ready(request)
    await page.reload()
    expect(await page.locator('.seats').innerText()).toBe(beforeRestart)
    await expect(page.getByRole('heading', { name: '第 1 手 · 翻牌前' })).toBeVisible()
    await expect(page.locator('.table-flight')).toHaveCount(0)
    // The server commits the call. Drop only its response, then retry from the page.
    let firstId = ''
    let committedVersion = 0
    await page.route('**/api/poker/actions', async route => {
      firstId = route.request().postDataJSON().id
      const result = await route.fetch()
      committedVersion = (await result.json()).version
      await route.abort()
    }, { times: 1 })
    await page.getByRole('button', { name: /^跟注/ }).click()
    await expect(page.getByRole('alert')).toBeVisible()
    const [retry] = await Promise.all([
      page.waitForResponse(r => r.url().endsWith('/api/poker/actions')),
      page.getByRole('button', { name: '重试' }).click()
    ])
    expect(retry.request().postDataJSON().id).toBe(firstId)
    expect(committedVersion).toBe(2)
    expect((await retry.json()).version).toBe(committedVersion)
    await expect(page.getByRole('alert')).toHaveCount(0)
    await expect(page.locator('.table-flight')).toHaveCount(0)
    for (let step = 0; step < 32; step++) {
      if (await page.getByRole('heading', { name: '本手结算' }).isVisible()) break
      const passive = page.getByRole('button', { name: /^(过牌|跟注)/ })
      await Promise.all([
        page.waitForResponse(r => r.url().endsWith('/api/poker/actions') && r.status() === 200),
        passive.click()
      ])
      await finishBotTurns(page)
    }
    await expect(page.getByRole('heading', { name: '本手结算' })).toBeVisible()
    await expect(page.getByRole('group', { name: '公共牌' }).getByRole('img')).toHaveCount(5)
    await expect(page.locator('.settlement')).toContainText('主池')
    await page.getByText('本手行动记录').click()
    for (const street of ['翻牌 ·', '转牌 ·', '河牌 ·']) {
      await expect(page.getByRole('listitem').filter({ hasText: street })).toHaveCount(1)
    }
    await page.getByRole('button', { name: '下一手' }).click()
    await expect(page.getByRole('heading', { name: '第 2 手 · 翻牌前' })).toBeVisible()
    expect(external).toEqual([])
  } finally {
    await server.stop()
  }
})

for (const heroWon of [false, true]) {
  test(heroWon ? '真人收池后四名新对手补位' : '真人出局可离桌，只有确认才重新买入', async ({ page, request }, info) => {
    await mkdir(info.outputDir, { recursive: true })
    const server = startServer('settled', info.outputPath('hub.sqlite3'), heroWon ? '1' : '0')
    try {
      await server.ready(request)
      await page.goto('/')
      const headers = await login(page, server.password)
      await page.getByRole('link', { name: '进入应用中心' }).click()
      await page.getByRole('link', { name: '原五人桌', exact: true }).click()
      await expect(page.getByRole('heading', { name: '本手结算' })).toBeVisible()
      await expect(page.locator('.seat-note').filter({ hasText: '已出局' })).toHaveCount(4)
      await expect(page.locator('.arrivals')).toHaveCount(0)
      if (heroWon) {
        await page.getByRole('button', { name: '下一手' }).click()
      } else {
        const buy = page.getByRole('button', { name: '重新买入 500' })
        page.once('dialog', d => d.dismiss())
        await buy.click()
        await page.getByRole('link', { name: '暂不买入，离桌' }).click()
        await page.getByRole('link', { name: '原五人桌', exact: true }).click()
        await expect(buy).toBeVisible()
        page.once('dialog', d => d.accept())
        await buy.click()
      }
      await expect(page.getByRole('heading', { name: '第 2 手 · 翻牌前' })).toBeVisible()
      await expect(page.locator('.arrivals')).toContainText('青禾 · 买入 500')
      await expect(page.locator('.seat-1 .nameplate')).toContainText('青禾')
      const { version, hand } = await (await page.request.get('/api/poker/table', { headers })).json()
      expect(version).toBe(2)
      expect(hand.pot + hand.seats.reduce((sum: number, s: { stack: number }) => sum + s.stack, 0)).toBe(4500)
    } finally {
      await server.stop()
    }
  })
}

for (const spectate of [false, true]) {
  test(spectate ? '弃牌后观战到河牌摊牌结算' : '每席思考满一点五秒才展示真实行动，刷新只读已保存的牌桌', async ({ page, request }, info) => {
    await mkdir(info.outputDir, { recursive: true })
    const server = startServer('settled', info.outputPath('hub.sqlite3'), 'bot-turns')
    try {
      await server.ready(request)
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.clock.install({ time: new Date('2026-01-01T10:00:00Z') })
      await page.clock.pauseAt(new Date('2026-01-01T10:00:01Z'))
      await page.goto('/')
      await login(page, server.password)
      await page.getByRole('link', { name: '进入应用中心' }).click()
      await page.getByRole('link', { name: '原五人桌', exact: true }).click()
      const peer = await page.context().newPage()
      await peer.goto('/apps/poker')
      await expect(peer.getByRole('spinbutton')).toBeVisible()
      await page.bringToFront()
      if (!spectate) await page.getByRole('spinbutton').fill('30')
      const [reply] = await Promise.all([
        page.waitForResponse(r => r.url().endsWith('/api/poker/actions')),
        page.getByRole('button', { name: spectate ? '弃牌' : '加注至 30', exact: true }).click()
      ])
      const { turns, hand } = await reply.json()
      if (spectate) {
        expect(hand.done).toBe(true)
        expect([...new Set(turns.map((t: { street: string }) => t.street))]).toEqual(['翻牌前','翻牌','转牌','河牌'])
        await expect(page.locator('.turn-notice strong')).toContainText('观战')
      } else expect(turns.map((t: { actor: number }) => t.actor)).toEqual([1, 2, 3, 4, 2, 3, 4])
      await expect(peer.locator('.pot strong')).toHaveText(String(hand.pot))
      await expect(peer.locator('.turn-notice')).toHaveCount(0)
      const log = page.locator('.poker details li')
      if (!spectate) await expect(page.locator('.seat-0 .wager')).toContainText('本街 30')
      for (const [i, current] of turns.entries()) {
        const acting = page.locator('.acting .nameplate strong')
        const name = current.seats[current.actor].name
        await expect(acting).toHaveText(name)
        await expect(page.locator('.acting .seat-note')).toContainText('思考中')
        await expect(page.locator('.poker fieldset')).toHaveCount(0)
        await expect(page.locator('.pot strong')).toHaveText(String(current.pot))
        await expect(page.locator('.center-board [data-slot]')).toHaveCount(current.board.length)
        await expect(page.locator('.seat:not(.seat-0) .pocket[role="group"]')).toHaveCount(0)
        await page.clock.runFor(1499)
        await expect(acting).toHaveText(name)
        await expect(log).toHaveCount(current.log.length)
        await page.clock.runFor(1)
        const next = turns[i + 1] ?? hand
        await expect(page.locator('.turn-notice span')).toHaveText(next.log[current.log.length])
        await expect(log).toHaveCount(next.log.length)
      }
      if (spectate) {
        await expect(page.getByRole('heading', { name: '本手结算' })).toBeVisible()
        await expect(page.locator('.settlement')).toContainText('紧手 +297')
        await expect(page.locator('.seat:not(.seat-0) .pocket[role="group"]')).toHaveCount(2)
        return
      }
      await expect(page.locator('.poker fieldset')).toBeEnabled()
      await page.getByRole('button', { name: /^跟注/ }).click()
      await expect(page.locator('.turn-notice strong')).toBeVisible()
      await page.reload()
      await expect(page.locator('.seat-0')).toBeVisible()
      await expect(page.locator('.turn-notice')).toHaveCount(0)
      await expect(page.locator('.table-flight')).toHaveCount(0)
    } finally {
      await server.stop()
    }
  })
}
