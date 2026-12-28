// Run after building frontend, separately from Playwright and measure.mjs.
// Supports the old production build too. No virtual clocks or game-state edits.
import { mkdir, mkdtemp } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from '@playwright/test'
import { preview } from 'vite'
import { newPassword, register, root, startServer } from '../e2e/auth.ts'

await mkdir(join(root,'.cache'), { recursive:true })
const output = await mkdtemp(join(root,'.cache/spark-run-'))
const fixture = startServer('bridge', join(output,'save.sqlite3'), 'fresh')
let browser, server
try {
  process.env.HUB_API_PORT = '8775'
  server = await preview({ root: join(root, 'frontend'), preview: { port:5183, strictPort:true } })
  browser = await chromium.launch({ executablePath: process.env.HUB_CHROMIUM })
  const page = await browser.newPage({ baseURL:'http://127.0.0.1:5183', viewport:{width:1366,height:820} })
  page.on('pageerror', error => console.error(error))
  page.on('console', msg => { if (msg.text().startsWith('wave ')) console.log(msg.text()) })
  await fixture.ready(page.request)
  await page.goto('/')
  await register(page, '节奏验收', newPassword())
  await page.getByRole('link', { name:'进入应用中心' }).click()
  await page.getByRole('link', { name:'进入荒野' }).click()
  const go = page.getByRole('button', { name:'开始探险' })
  await go.waitFor()
  await page.evaluate(() => { Math.random = () => 913 / 2 ** 32 })
  await go.click()
  const field = page.getByTestId('spark-canvas')
  await field.waitFor()
  console.log('Chromium',browser.version(), output)
  const data = await field.evaluate(async el => {
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve))
    const game = el.closest('.spark')
    const intervals = []
    const start = await frame()
    let previous = start, from = start, longest = 0, picks = 0, wave = 0
    while (previous - start < 330000) {
      const now = await frame()
      intervals.push(now - previous)
      previous = now
      if (game.dataset.state === 'picking') {
        longest = Math.max(longest, now - from)
        picks++
        game.querySelector('[data-testid=spark-pick]').click()
        from = now
      }
      if (+el.dataset.wave > wave) {
        wave = +el.dataset.wave
        console.log('wave ' + wave + ' at ' + Math.round(now - start) + ' ms, kills ' + el.dataset.kills)
      }
      if (game.dataset.state === 'lost') throw Error('Failed to clear')
      if (game.dataset.state !== 'won') continue
      longest = Math.max(longest, now - from)
      intervals.sort((a,b) => a-b)
      const seconds = (now - start) / 1000
      const round = n => +n.toFixed(2)
      return {
        seconds:round(seconds), picks, interruptionsPerMinute:round(picks*60/seconds),
        longestSeconds:round(longest/1000), fps:round(intervals.length / seconds),
        p95ms:round(intervals[Math.floor(intervals.length*.95)]),
        kills:+el.dataset.kills, killsPerMinute:round(+el.dataset.kills * 60/seconds),
        level:game.querySelector('.meters .xp').parentElement.innerText,
        spawned:el.dataset.spawned, bestCombo:el.dataset.bestCombo, bursts:el.dataset.bursts,
      }
    }
    throw Error('Did not finish')
  })
  console.log(JSON.stringify(data))
  await page.screenshot({path:join(output,'win.png')})
} finally {
  await browser?.close()
  await server?.close()
  await fixture.stop()
}
