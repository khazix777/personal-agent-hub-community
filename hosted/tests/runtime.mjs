import { Miniflare, convertV4MiniflareOptions } from 'miniflare'
import { readFileSync, mkdtempSync } from 'node:fs'
import { resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { random, digest } from '../src/common.mjs'
const req = createRequire(resolve('../frontend/package.json'))
export const { chromium } = req('playwright')
export const { expect } = req('@playwright/test')
export const origin = 'http://localhost:8793'
export const makeDir = () => mkdtempSync(resolve('.cache/test-'))
export function stage(outdir = '.cache/staged', rssTest = false) {
  if (rssTest && !/^\.cache\/rss-[\w-]+$/.test(outdir)) throw Error('Use an isolated rehearsal directory')
  execFileSync(
    process.execPath,
    ['node_modules/wrangler/bin/wrangler.js', 'deploy', '--dry-run', '--outdir', outdir,
      ...(rssTest ? ['--define', '__HUB_RSS_BUILD__:true'] : [])],
    {
      env: {
        ...process.env,
        WRANGLER_SEND_METRICS: 'false',
        WRANGLER_HIDE_BANNER: 'true',
        XDG_CONFIG_HOME: resolve('.cache'),
      },
    },
  )
}
const testWorker = `
import worker from './worker.mjs'
export default {
 fetch(request, env) {
   env.FREE_AI='enabled'
   env.AI={async run(model,arg){
     if(model!=='@cf/google/gemma-4-26b-a4b-it'||arg.max_completion_tokens!==512||arg.tools)throw Error()
     const q=arg.messages.at(-1).content
     if(q==='quota')throw Error('upstream unavailable')
     return {choices:[{message:{content:'模拟回答 '+q}}]}
   }}
   return worker.fetch(request,env)
 }
}`
// Only the local test wrapper simulates TLS between Chromium and the Worker.
// Geography comes from Miniflare's trusted cf configuration, never the browser.
const mockTransport = `
import worker from './worker.mjs'
export default {
 fetch(request, env) {
   if (!new URL(request.url).pathname.startsWith('/api/ai/')) return worker.fetch(request, env)
   const secure = env.ORIGIN.replace('http:', 'https:')
   const headers = new Headers(request.headers)
   if (headers.get('origin')===env.ORIGIN) headers.set('origin', secure)
   const forwarded = new Request(request.url.replace(env.ORIGIN,secure),request)
   return worker.fetch(new Request(forwarded,{headers,cf:request.cf}),{...env,ORIGIN:secure})
 }
}`
export async function start(dir, fresh = true, options = {}) {
  const cfg = JSON.parse(readFileSync('wrangler.json'))
  if (options.dailyPlan) cfg.vars.NEWS_DAILY = options.dailyPlan
  if (options.bundle === '.cache/rss-browser/worker.js') cfg.vars.NEWS_RSS = 'enabled'
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      host: '127.0.0.1',
      port: options.tlsPort ?? options.port ?? 8793,
      https: Boolean(options.tlsPort),
      cf: options.outbound ? { country: options.country ?? null } : false,
      verbose: false,
      outboundService: options.outbound ?? (() => new Response(null, { status: 403 })),
      compatibilityDate: cfg.compatibility_date,
      compatibilityFlags: cfg.compatibility_flags,
      modules: [
        {
          type: 'ESModule',
          path: 'test.mjs',
          contents: options.outbound ? mockTransport : testWorker,
        },
        {
          type: 'ESModule',
          path: 'worker.mjs',
          contents: readFileSync(options.bundle ?? '.cache/staged/worker.js', 'utf8'),
        },
      ],
      assets: {
        directory: resolve('dist'),
        binding: 'ASSETS',
        run_worker_first: true,
        routerConfig: { has_user_worker: true },
        assetConfig: { html_handling: 'none' },
      },
      bindings: options.tlsPort
        ? { ...cfg.vars, ORIGIN: 'https://localhost:' + options.tlsPort }
        : cfg.vars,
      d1Databases: ['DB'],
      resourcePersistencePath: dir,
      logRequests: false,
    }),
  )
  try {
    await mf.ready
    const db = await mf.getD1Database('DB')
    if (fresh) {
      await migrate(db, '0001_online')
      if (fresh !== 'legacy') await migrate(db, '0002_shared_invites')
      if (fresh === true || fresh === 'social') await migrate(db,'0003_friends')
      if (fresh === true) {
        await migrate(db,'0004_chat')
        await migrate(db,'0005_news')
        if (options.dailyPlan) await migrate(db,'0006_daily')
      }
    }
    return { db, stop: () => mf.dispose(), dispatchFetch: (...args) => mf.dispatchFetch(...args) }
  } catch (e) {
    await mf.dispose()
    throw e
  }
}
export async function migrate(db, name) {
  const statements = readFileSync('migrations/' + name + '.sql', 'utf8')
    .replace(/^--.*$/gm, '')
    .trim()
    .split(/;\s*(?=CREATE |DROP |$)|;[\r\n]+(?=INSERT INTO )/)
    .filter(Boolean)
  await db.batch(statements.map((s) => db.prepare(s)))
}
export async function invite(db) {
  const code = random()
  await db
    .prepare('INSERT INTO invitations VALUES(?,unixepoch()+300)')
    .bind(await digest(code))
    .run()
  return code
}
export async function device(browser, mobile = false, credential) {
  const context = await browser.newContext({
    viewport: mobile ? { width: 375, height: 812 } : { width: 1366, height: 860 },
    isMobile: mobile,
    hasTouch: mobile,
  })
  const page = await context.newPage()
  page.setDefaultTimeout(6500)
  const cdp = await context.newCDPSession(page)
  await cdp.send('WebAuthn.enable')
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  })
  if (credential) await cdp.send('WebAuthn.addCredential', { authenticatorId, credential })
  const credentials = async () =>
    (await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials[0]
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/*', (route) => {
    if (new URL(route.request().url()).origin === origin) return route.continue()
    errors.push('external request')
    return route.abort()
  })
  await page.goto(origin)
  return { page, credentials, context, errors }
}
export async function register(page, name, code) {
  await page.getByRole('button', { name: '注册账号' }).click()
  await page.locator('#username').fill(name)
  await page.locator('#invite').fill(code)
  await page.getByRole('button', { name: '创建通行密钥' }).click()
  await expect(page.locator('.account strong')).toHaveText(name)
}
