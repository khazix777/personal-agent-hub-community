// From hosted/ run: node tests/dailypilot.mjs
// No deployment path, accounts, secrets, frontend builds or real publisher traffic.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import { Miniflare, convertV4MiniflareOptions } from 'miniflare'
import pilot from '../src/daily-pilot.mjs'

assert.equal(process.argv.length, 2)
assert.equal(JSON.parse(readFileSync('../package.json')).name, 'personal-agent-hub-community')
assert.deepEqual(Object.keys(pilot), ['scheduled'])
const cron = '0 23 * * *'
const publisher = 'https://techxplore.com/rss-feed/machine-learning-ai-news/'
// The shared parser also contains two inactive source definitions and an Atom namespace.
const references = new Set([publisher, 'http://www.w3.org/2005/Atom', 'https://www.gov.uk',
  'https://news.mit.edu/topic/mitartificial-intelligence2-rss.xml',
  'https://www.gov.uk/search/news-and-communications.atom?keywords=artificial+intelligence'])
const base = {
  name: 'news-pilot-local',
  main: 'daily-pilot.mjs',
  compatibility_date: '2026-10-01',
  workers_dev: false,
  preview_urls: false,
  observability: { enabled: false },
  upload_source_maps: false,
  define: { __HUB_DAILY_PILOT__: 'false' },
}
const candidate = {
  ...base,
  define: { __HUB_DAILY_PILOT__: JSON.stringify('techxplore') },
  vars: { NEWS_DAILY_PILOT: 'techxplore' },
  d1_databases: [{ binding: 'DB', database_name: 'news-pilot-local', database_id: 'local-only' }],
  triggers: { crons: [cron] },
}
mkdirSync('.cache', {recursive:true})
assert(lstatSync('.cache').isDirectory() && realpathSync('.cache') === resolve('.cache'))
const dir = mkdtempSync(resolve('.cache/daily-pilot-'))
const path = name => resolve(dir, name)
const put = (name, text) => writeFileSync(path(name), text, {flag:'wx', mode:0o600})
const read = file => {
  const stat = lstatSync(file)
  assert(stat.isFile() && stat.nlink === 1 && stat.size < 64 * 1024 && realpathSync(file) === resolve(file))
  return readFileSync(file, 'utf8')
}

function dryRun(label, config) {
  put(label + '.json', JSON.stringify(config))
  // Both the launcher and CLI run with a clean HOME and no inherited cloud credentials.
  execFileSync(process.execPath, ['--require', path('offline.cjs'), resolve('node_modules/wrangler/bin/wrangler.js'),
    'deploy', '--dry-run', '--minify', '--config', label + '.json', '--env-file', 'empty.env', '--outdir', label], {
    cwd: dir, timeout: 30000,
    env: {
      PATH: process.env.PATH, SystemRoot: process.env.SystemRoot,
      HOME: dir, XDG_CONFIG_HOME: dir, APPDATA: dir, USERPROFILE: dir, TMPDIR: dir, TEMP: dir, TMP: dir,
      CI:'true', WRANGLER_HIDE_BANNER:'true', WRANGLER_SEND_METRICS:'false', CLOUDFLARE_CF_FETCH_ENABLED:'false',
    },
    stdio: ['ignore','pipe','pipe'],
  })
  assert(!existsSync(path('blocked')), 'Unexpected external call during bundling')
  const code = read(path(label + '/daily-pilot.js'))
  assert(!/sourceMappingURL|hub-friends|\/api\/|[.]workers[.]dev|\.sqlite|\b(?:sessions|invitations|auth|ASSETS|AI|[\w_]+TOKEN|[\w_]+SECRET)\b|\bimport\s*[("'{}*]|[a-f\d]{32,}/.test(code))
  assert(!code.includes(dir) && !code.includes(process.cwd()))
  assert((code.match(/https?:\/\/[^"'`\s]+/g) ?? []).every(url => references.has(url)))
  assert(code.includes('scheduled'))
  if (config === candidate) assert(code.includes(publisher) && code.includes('news_daily'))
  console.log(label, 'bytes', Buffer.byteLength(code), 'gzip', gzipSync(code).length,
    'sha256', createHash('sha256').update(code).digest('hex'))
  return code
}

// Test-only clock shim around the exact dry-run module. The configuration itself has
// no test hooks. Change bindings for negative cases before delivering the synthetic event.
const harness = `
import pilot from './built.mjs'
export default {
  async scheduled(event, bindings) {
    if (Object.keys(pilot).join() !== 'scheduled') throw Error('Unexpected handler')
    const env = {...bindings}
    const mode = new Date(event.scheduledTime).getUTCSeconds()
    if (mode === 1) delete env.NEWS_DAILY_PILOT
    if (mode === 2) env.NEWS_DAILY_PILOT = 'all'
    if (mode === 3) delete env.DB
    const real = Date.now
    Date.now = () => event.scheduledTime + (mode === 4 ? 16 * 60000 : 100)
    try { await pilot.scheduled(event, env) } finally { Date.now = real }
  }
}`
async function exercise(code, active) {
  const requests = []
  const link = 'https://techxplore.com/news/2026-03-synthetic-ai.html'
  const xml = '<rss version="2.0"><channel><item><title>Synthetic AI sample</title>' +
    '<link>' + link + '</link><pubDate>Mon, 30 Mar 2026 22:00:00 GMT</pubDate></item></channel></rss>'
  const mf = new Miniflare(convertV4MiniflareOptions({
    host:'127.0.0.1', port:0, cf:false, verbose:false, logRequests:false,
    compatibilityDate:base.compatibility_date,
    modules:[{type:'ESModule', path:'shim.mjs', contents:harness}, {type:'ESModule', path:'built.mjs', contents:code}],
    // Deliberately inject the enabled binding even into the disabled build.
    bindings: { ...candidate.vars, NEWS_DAILY:'all' }, d1Databases:['DB'],
    outboundService(request) {
      requests.push(request.url === publisher && request.method === 'GET' && !request.body &&
        !request.headers.has('Cookie') && !request.headers.has('Authorization'))
      return requests.length === 1 ? new Response(xml, {headers:{'Content-Type':'application/rss+xml'}})
        : new Response(null,{status:503})
    },
  }))
  try {
    const worker = await mf.getWorker()
    const db = await mf.getD1Database('DB')
    const start = Date.parse('2026-03-30T23:00:00Z')
    async function fire(seconds, expression = cron) {
      const result = await worker.scheduled({cron:expression, scheduledTime:new Date(start + seconds * 1000)})
      assert.equal(result.outcome,'ok')
      assert.equal(result.noRetry,true)
    }
    // With no schema even a stray D1 claim would fail these cases.
    for (const mode of [1,2,3,4]) await fire(mode)
    await fire(180,'3 23 * * *')
    await fire(420,'7 23 * * *')
    if (!active) await fire(0)
    assert.deepEqual(requests,[])
    if (!active) return
    await db.prepare(read('migrations/0006_daily.sql')).run()
    await fire(0)
    await fire(0)
    assert.deepEqual(requests,[true])
    const row = () => db.prepare('SELECT * FROM news_daily').first()
    const initial = await row()
    assert.equal(initial.status,'ok')
    assert.equal(initial.id,'techxplore')
    assert.equal(initial.day,'2026-03-31')
    assert.deepEqual(JSON.parse(initial.items), [{source:'techxplore',title:'Synthetic AI sample',
      url:link,time:'2026-03-30T22:00:00Z'}])
    await fire(86400)
    await fire(86400)
    assert.deepEqual(requests,[true,true])
    const next = await row()
    assert.equal(next.status,'failed')
    assert.equal(next.day,'2026-04-01')
    assert.equal(next.success,initial.success)
    assert.equal(next.items,initial.items)
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM news_daily').first()).n,1)
  } finally {
    await mf.dispose()
  }
}

try {
  for (const name of ['daily-pilot.mjs','daily.mjs','daily-feeds.mjs','advance.mjs']) put(name,read('src/' + name))
  put('empty.env','')
  put('offline.cjs', `
    const deny = () => {
      require('node:fs').writeFileSync(__dirname + '/blocked','1')
      throw Error('Offline preflight')
    }
    globalThis.fetch = deny
    require('node:net').Socket.prototype.connect = deny
    require('node:dgram').Socket.prototype.send = deny
    require('node:dns').lookup = deny
    require('node:dns').promises.lookup = deny
  `)
  const disabled = dryRun('disabled',base)
  const enabled = dryRun('candidate',candidate)
  await exercise(disabled,false)
  await exercise(enabled,true)
  console.log('PASS local scheduled-only builds, dual gates, mock GET, duplicate suppression and 503 fallback')
} finally {
  rmSync(dir, {recursive:true, force:true})
}
