// Run after building frontend, separately from Playwright and measure.mjs.
// Supports the old production build too. No virtual clocks or game-state edits.
import assert from 'node:assert/strict'
import { freshProfile, regions } from '../../src/modules/spark/camp.ts'
import { mkdir, mkdtemp } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from '@playwright/test'
import { preview } from 'vite'
import { newPassword, register, root, startServer } from '../e2e/auth.ts'

const chapter = Number(process.argv.find(arg => arg.startsWith('--chapter='))?.slice(10) ?? 1)
assert.ok(Number.isInteger(chapter) && chapter >= 1 && chapter <= regions.length)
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
  const headers = await register(page, '节奏验收', newPassword())
  if (chapter > 1) {
    // Only seed prior unlocks in this disposable account. Equipment and all
    // combat state start at their real defaults, including the first wave.
    const profile = { ...freshProfile(), cleared: chapter - 1 }
    const saved = await page.request.put('/api/arcade/spark', {
      headers: { ...headers, Origin: new URL(page.url()).origin },
      data: { revision: 0, profile },
    })
    assert.equal(saved.status(), 200)
  }
  await page.getByRole('link', { name:'进入应用中心' }).click()
  await page.getByRole('link', { name:'进入荒野' }).click()
  const go = page.getByRole('button', { name:'开始探险' })
  await go.waitFor()
  if (chapter > 1) await page.getByRole('button', { name: regions[chapter - 1].name, exact: true }).click()
  await page.evaluate(() => { Math.random = () => 913 / 2 ** 32 })
  await go.click()
  const field = page.getByTestId('spark-canvas')
  await field.waitFor()
  console.log('Chromium',browser.version(), output)
  const data = await field.evaluate(async el => {
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve))
    const game = el.closest('.spark')
    const intervals = []
    const phases = new Set()
    const bossFrames = []
    const start = await frame()
    let previous = start, from = start, longest = 0, picks = 0, wave = 0
    while (previous - start < 375000) {
      const now = await frame()
      intervals.push(now - previous)
      const phase = Number(el.dataset.phase)
      if (phase) {
        phases.add(phase)
        bossFrames.push(now - previous)
      }
      previous = now
      if (game.dataset.state === 'picking' || game.querySelector('[data-testid=spark-pick]')) {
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
      bossFrames.sort((a,b) => a-b)
      const bossSeconds = bossFrames.reduce((a,b) => a+b, 0) / 1000
      const seconds = (now - start) / 1000
      const round = n => +n.toFixed(2)
      return {
        phases:[...phases], bossSeconds:round(bossSeconds),
        bossFps:round(bossFrames.length / bossSeconds),
        bossP95:round(bossFrames[Math.floor(bossFrames.length*.95)]),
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
  console.log(JSON.stringify({ chapter, ...data }))
  if (chapter > 1 || data.phases.length) assert.deepEqual(data.phases, [1,2,3])
  if (data.phases.length) assert.equal(data.picks, 0)
  await page.screenshot({path:join(output,'win.png')})
} finally {
  await browser?.close()
  await server?.close()
  await fixture.stop()
}
