import { expect, test } from '@playwright/test'
import type { Hand } from '../../src/modules/poker/table'

test.beforeEach(async ({ page }) => {
  await page.route('**/api/auth/session', route => route.fulfill({ json: {
    username: '玩家甲', role: 'user', permissions: ['poker'], sessionTag: 'layout',
    applications: [{ id: 'poker', name: '德州扑克', description: '', status: '可玩', route: '/apps/poker/rooms' }]
  } }))
})

function flop(): Hand {
  return {
    number: 8, street: '翻牌', actor: 0, board: ['T♦','Q♥','7♣'], pot: 65, price: 10,
    button: 3, small: 4, big: 0, done: false, ended: false, pots: [],
    actions: { fold: true, call: 10, raise: { min: 20, max: 480 } },
    log: ['翻牌 · T♦ Q♥ 7♣'],
    seats: ['你','松跟','稳健','紧手','进取'].map((name,i) => ({
      name, stack: 480, paid: 10, street: i === 4 ? 10 : 0, folded: i === 2,
      dealt: true, cards: i === 0 ? ['T♠','A♣'] : []
    }))
  }
}

for (const width of [390, 975, 1440]) {
  test(`翻牌与摊牌在 ${width}px 可读、无挤压`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 900 })
    const hand = flop()
    await page.route('**/api/poker/table', r => r.fulfill({ json: { version: 3, hand } }))
    await page.goto('/apps/poker')
    const board = page.getByRole('group', { name: '公共牌' })
    await expect(board.getByRole('img', { name: '10♦', exact: true })).toHaveText('10♦')
    await expect(page.getByRole('img', { name: '10♠', exact: true })).toBeVisible()
    await expect(page.getByRole('img', { name: /的头像$/ })).toHaveCount(5)
    await expect(page.getByRole('img', { name: '两张暗牌' })).toHaveCount(3)
    await expect(page.locator('.cards .crimson')).toHaveCount(2)
    const rects = await page.locator('.seat, .croupier, .center-board, fieldset').evaluateAll(nodes =>
      nodes.map(n => n.getBoundingClientRect().toJSON()))
    for (const [i,a] of rects.entries()) {
      expect(a.left).toBeGreaterThanOrEqual(0)
      expect(a.right).toBeLessThanOrEqual(width)
      for (const b of rects.slice(i + 1)) {
        expect(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top, JSON.stringify({ i,a,b })).toBe(true)
      }
    }
    const hero = await page.locator('.seat-0').boundingBox()
    expect(Math.abs(hero!.x + hero!.width / 2 - width / 2)).toBeLessThan(2)
    for (const button of await page.locator('fieldset button').all()) {
      const box = await button.boundingBox()
      expect(box!.height).toBeGreaterThanOrEqual(44)
    }
    await page.screenshot({ path: info.outputPath('flop.png'), fullPage: true })
    await page.locator('summary').focus()
    await page.keyboard.press('Enter')
    await expect(page.locator('details').getByRole('img', { name: '10♦', exact: true })).toBeVisible()

    hand.done = true
    hand.actor = null
    hand.board.push('8♦', '3♠')
    hand.seats[1].cards = ['T♥','4♠']
    await page.reload()
    await expect(page.getByRole('group', { name: '松跟的底牌' }).getByRole('img', { name: '10♥' })).toBeVisible()
    await expect(page.locator('.seat-2 .card-face')).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  })
}

for (const reducedMotion of ['reduce', 'no-preference'] as const) {
  test(`本街金额和飞筹码增量 · ${reducedMotion}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 850 })
    await page.emulateMedia({ reducedMotion })
    const hand = flop()
    let version = 3
    hand.board = []
    hand.street = '翻牌前'
    hand.button = 4
    hand.small = 0
    hand.big = 1
    hand.seats[0].street = 5
    await page.route('**/api/poker/table', r => r.fulfill({ json: { version, hand } }))
    await page.route('**/api/poker/actions', r => {
      version++
      if (version === 4) {
        hand.seats[0].street = 20
        hand.seats[1].street = 40
        hand.price = 40
        hand.actions = { call: 20, fold: true }
        hand.events = [
          { kind: 'chips', seat: 0, amount: 15, total: 20, street: 0, action: '加注至' },
          { kind: 'chips', seat: 1, amount: 30, total: 40, street: 0, action: '加注至' }
        ]
      } else {
        hand.seats.forEach(s => { s.street = 0 })
        hand.actions = { check: true, fold: true }
        hand.street = '翻牌'
        hand.price = 0
        hand.board = ['T♦','Q♥','7♣']
        hand.events!.push({ kind: 'chips', seat: 0, amount: 20, total: 40, street: 0, action: '跟注' })
        hand.board.forEach((_,index) => hand.events!.push({ kind: 'board', index }))
      }
      return r.fulfill({ headers: { 'X-Hub-Poker-Applied': '1' }, json: { version, hand } })
    })
    await page.goto('/apps/poker')
    await page.getByRole('button', { name: '加注至 20' }).click()
    await expect(page.locator('.seat-0 .wager')).toContainText('本街 20')
    if (reducedMotion === 'reduce') await expect(page.locator('.table-flight')).toHaveCount(0)
    else await expect(page.locator('.flying-bet').first()).toHaveText('+15')
    await page.getByRole('button', { name: '跟注 20' }).click()
    await expect(page.getByRole('button', { name: '自愿弃牌（本桌规则）' })).toBeEnabled()
    const boardFlights = page.locator('[data-kind="board"]')
    await expect(boardFlights).toHaveCount(reducedMotion === 'reduce' ? 0 : 3)
    await page.reload()
    await expect(page.locator('.seat-0 .wager')).toContainText('本街 0')
    await expect(page.locator('.table-flight')).toHaveCount(0)
  })
}
