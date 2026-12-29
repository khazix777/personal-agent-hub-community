import { test } from 'node:test'
import { createHash } from 'node:crypto'
import { stageNews } from '../stage-news.mjs'
import { stageDaily } from './dailystage.mjs'
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { Miniflare, convertV4MiniflareOptions } from 'miniflare'
import { migrate, origin, stage, makeDir } from './runtime.mjs'
import { digest, random } from '../src/common.mjs'
import worker from '../src/worker.mjs'
import { collect } from '../src/news.mjs'

const now = Date.parse('2026-02-07T23:00:00Z')
const day = 86400000
const prefixes = new Map([
  ['https://deepmind.google/blog/rss.xml', 'https://deepmind.google/blog/'],
  ['https://blog.google/rss/', 'https://blog.google/technology/ai/'],
  ['https://aws.amazon.com/blogs/machine-learning/feed/', 'https://aws.amazon.com/blogs/machine-learning/'],
])
const xml = body => new Response(body, { headers: { 'Content-Type': 'application/rss+xml; charset=utf-8', ETag: '"v1"' } })
const item = (title, url, at = now) => '<item><title>' + title + '</title><link>' + url +
  '</link><pubDate>' + new Date(at).toUTCString() + '</pubDate></item>'
const feed = body => '<?xml version="1.0"?><rss version="2.0"><channel>' + body + '</channel></rss>'
const lookup = async db => JSON.parse((await db.prepare('SELECT snapshot FROM news_cache').first()).snapshot)

async function setup(t, outboundService, bundle, binding = 'enabled', fresh = true, daily='disabled', resourcePersistencePath) {
  const runtime = new Miniflare(convertV4MiniflareOptions({
    host: '127.0.0.1', port: 0, cf: false, compatibilityDate: '2026-10-01',
    compatibilityFlags: ['nodejs_compat'],
    bindings: { ORIGIN: origin, NEWS_RSS: binding, NEWS_DAILY:daily },
    modules: bundle ? [
      { type: 'ESModule', path: 'test.mjs', contents: `
        import worker from './worker.mjs'
        export default {async scheduled(event,env) {
          // Keep the fake clock confined to the scheduled test event.
          const clock = Date.now
          Date.now = () => event.scheduledTime
          try { await worker.scheduled(event,env) } finally { Date.now = clock }
        }, async fetch(req,env) {
          const path = new URL(req.url).pathname
          if (path.startsWith('/api/')) return worker.fetch(req,env)
          const cron = path === '/wrong' ? '1 23 * * *' : '0 23 * * *'
          if (path === '/missing') delete env.NEWS_RSS
          if (path === '/typo') env.NEWS_RSS = 'true'
          await worker.scheduled({cron,scheduledTime:${now}},env)
          return new Response('ok')
        }}` },
      { type: 'ESModule', path: 'worker.mjs', contents: readFileSync(bundle + '/worker.js','utf8') },
    ] : [{ type: 'ESModule', path: 'empty.mjs', contents: 'export default {fetch(){return new Response(null)}}' }],
    d1Databases: ['DB'], resourcePersistencePath,
    outboundService: outboundService ?? (() => new Response(null, { status: 403 })),
  }))
  if (!resourcePersistencePath) t.after(() => runtime.dispose())
  const db = await runtime.getD1Database('DB')
  if (fresh === 'reuse') return { db,runtime }
  for (const file of ['0001_online', '0002_shared_invites', '0003_friends', '0004_chat']) await migrate(db, file)
  if (fresh) await migrate(db, '0005_news')
  return { db, runtime }
}

async function account(db) {
  const code = random(), id = crypto.randomUUID(), session = random(), tag = random()
  await db.prepare('INSERT INTO invitations VALUES(?,unixepoch()+600)').bind(code).run()
  await db.prepare('INSERT INTO users VALUES(?,?,?,?,0,?)').bind(id, id, random(), random(), code).run()
  await db.prepare('INSERT INTO sessions VALUES(?,?,?,unixepoch()+600)').bind(await digest(session), id, tag).run()
  return { Cookie: '__Host-hub=' + session, 'X-Hub-Session': tag, 'Sec-Fetch-Site': 'same-origin' }
}

test('news: scheduled workerd event, isolated D1, shared authenticated read only', async t => {
  const calls = []
  const bundle = '.cache/rss-opt-in'
  stage(bundle, true)
  const { db, runtime } = await setup(t, request => {
    calls.push([request.url, request.headers.get('Cookie'), request.headers.get('Authorization')])
    const url = prefixes.get(request.url)
    return xml(feed(item('A &amp; B', url + 'hello/?tracking=123') +
      item('A &amp; B!', url + 'other/') + item('Repeated URL', url + 'hello/') + item('<![CDATA[New research ' + calls.length + ']]>', url + 'new/')))
  }, bundle)
  const a = await account(db), b = await account(db)
  const read = (headers, method = 'GET', suffix = '') => runtime.dispatchFetch(
    origin + '/api/news' + suffix, { headers, method })
  assert.equal((await read({})).status, 401)
  assert.equal((await read({ ...a, 'X-Hub-Session': b['X-Hub-Session'] })).status, 401)
  assert.equal((await read({ ...a, 'Sec-Fetch-Site': 'cross-site' })).status, 403)
  assert.equal((await read(a, 'GET', '?refresh=1')).status, 404)
  assert.equal((await read(a, 'POST')).status, 404)
  assert.deepEqual(await (await read(a)).json(), {enabled:true, day:null, checked:null, sources:[], items:[]})
  assert.equal(await (await runtime.dispatchFetch(origin+'/wrong')).text(), 'ok')
  assert.equal(calls.length, 0)
  const run = () => runtime.dispatchFetch(origin + '/').then(r => r.text())
  assert.deepEqual(await Promise.all([run(), run()]), ['ok', 'ok'])
  assert.equal(calls.length, 3)
  assert.deepEqual(new Set(calls.map(row => row[0])), new Set(prefixes.keys()))
  assert.ok(calls.every(row => !row[1] && !row[2]))
  const result = await read(a)
  assert.match(result.headers.get('cache-control'), /no-store/)
  const snapshot = await result.json()
  assert.deepEqual(snapshot, await (await read(b)).json())
  assert.equal(snapshot.day, '2026-02-08')
  assert.equal(snapshot.items.length, 4)
  assert.equal(snapshot.items[0].title, 'A & B')
  assert.ok(!/tracking|validators|v1|audit/.test(JSON.stringify(snapshot)))
  assert.equal(calls.length, 3)
  const data = await db.prepare('SELECT snapshot FROM news_cache WHERE id=1').run()
  assert.equal(data.meta.rows_read, 1)
  assert.equal(data.meta.rows_written, 0)
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM saves').first()).n, 0)
})

test('news: malformed, oversized, future, hidden and unsafe entries, replay, failures and retention', async t => {
  const { db } = await setup(t)
  const check = []
  await collect(db, now, async (url, options) => {
    check.push(options)
    const base = prefixes.get(url)
    return xml(feed('<description><![CDATA[' + item('hidden', base + 'bad/') + ']]></description>' +
      item('Wrong host', 'https://example.org/path') + item('Traversal', base + '../else') +
      item('Tomorrow', base + 'future/', now + day) + item('Old', base + 'old/', now - day * 31) +
      item('&lt;img&gt;', base + 'img/') + item('x'.repeat(300), base + 'long/') +
      item('Valid ' + new URL(url).hostname, base + 'ok/') + 'x'.repeat(120000) + item('Out of bounds', base + 'bad/')))
  })
  assert.ok(check.every(opts => opts.redirect === 'manual' && opts.credentials === 'omit' && opts.signal))
  const first = await lookup(db)
  assert.equal(first.items.length, 3)
  assert.ok(first.items.every(row => row.title.startsWith('Valid')))
  const tags = []
  await collect(db, now + day, async (url, opts) => {
    tags.push(opts.headers['If-None-Match'])
    if (url.includes('deepmind')) return new Response(null, { status: 304 })
    if (url.includes('aws')) return new Response(null, { status: 302, headers: { location: origin } })
    return xml('<!DOCTYPE x>' + feed(item('unsafe', prefixes.get(url) + 'new/')))
  })
  assert.deepEqual(tags, ['"v1"', '"v1"', '"v1"'])
  const second = await lookup(db)
  assert.deepEqual(second.items, first.items)
  assert.deepEqual(second.sources.map(s => s.status), ['unchanged', 'failed', 'failed'])
  assert.equal(second.sources[1].success, first.checked)
  for (let i = 2; i < 32; i++) await collect(db, now + i * day, async () => { throw Error('not logged') })
  const end = await db.prepare('SELECT * FROM news_cache WHERE id=1').first()
  assert.equal(JSON.parse(end.audit).length, 14)
  assert.equal(JSON.parse(end.snapshot).items.length, 0)
  assert.ok(!JSON.stringify(end).includes('not logged'))
})

test('news: bounded scheduler D1 writes, max visible articles and snapshot size', async t => {
  const { db } = await setup(t)
  const stats = []
  const counted = { prepare: sql => ({ bind: (...args) => {
    const stmt = db.prepare(sql).bind(...args)
    const run = async () => {
      const { meta, results } = await stmt.run()
      stats.push([meta.rows_read, meta.rows_written])
      return results[0]
    }
    return { first: run, run }
  } }) }
  let calls = 0
  const fetcher = async url => {
    const base = prefixes.get(url)
    const n = ++calls
    return xml(feed(Array.from({length: 16}, (_, i) => item('研究'.repeat(105) + n + '-' + i, base + 'a'.repeat(300) + i)).join('')))
  }
  await collect(counted, now, fetcher)
  await collect(counted, now, fetcher)
  const edition = await lookup(db)
  assert.equal(edition.items.length, 18)
  assert.equal(calls, 3)
  assert.equal(stats.length, 3)
  assert.deepEqual(stats.map(s => s[1]), [1, 1, 0])
  assert.ok(Buffer.byteLength(JSON.stringify(edition)) < 40000)
  t.diagnostic(JSON.stringify({ rowsReadWritten: stats, bytes: Buffer.byteLength(JSON.stringify(edition)) }))
})

test('news: general Google RSS filters unrelated products and treats no matches as a valid check', async t => {
  const { db } = await setup(t)
  const unrelated = item('Rail and air travel in Maps', 'https://blog.google/products/maps/?topic=AI') +
    item('New mobile accessories', 'https://blog.google/innovation-and-ai/technology/airport/')
  const current = item('Field research', 'https://blog.google/innovation-and-ai/technology/ai/research/') +
    item('AI-powered tools', 'https://blog.google/products/tools/') +
    item('Machine learning for maps', 'https://blog.google/products/maps/ml/')
  for (const offset of [0, day]) {
    await collect(db, now + offset, async url => url === 'https://blog.google/rss/' ?
      xml(feed(unrelated + (offset ? current : ''))) : new Response(null, { status: 503 }))
    const edition = await lookup(db)
    assert.equal(edition.sources.find(s => s.id === 'google').status, 'ok')
    assert.deepEqual(edition.items.map(i => i.title), offset ?
      ['Field research', 'AI-powered tools', 'Machine learning for maps'] : [])
  }
})

test('news: generated deployment config defaults off even with AI or ambient flags', t => {
  const dir = makeDir()
  t.after(() => rmSync(dir,{recursive:true,force:true}))
  const cwd = resolve(dir,'hosted')
  mkdirSync(cwd)
  writeFileSync(resolve(dir,'package.json'),JSON.stringify({name:'personal-agent-hub-community'}))
  const cfg = JSON.parse(readFileSync('wrangler.json'))
  assert.equal(cfg.triggers, undefined)
  assert.equal(cfg.define.__HUB_RSS_BUILD__, 'false')
  assert.equal(cfg.vars.NEWS_RSS, 'disabled')
  const generate = (...flags) => {
    writeFileSync(resolve(cwd,'wrangler.json'),JSON.stringify(cfg))
    execFileSync(process.execPath,[resolve('configure.mjs'),'0'.repeat(32),'00000000-0000-0000-0000-000000000000',
      'example','--workers-free',...flags],{cwd,stdio:'pipe',env:{NEWS_RSS:'enabled',HUB_NEWS:'1'}})
    return JSON.parse(readFileSync(resolve(cwd,'wrangler.live.json')))
  }
  assert.throws(()=>generate('--enable-news-rss'))
  assert.throws(()=>generate('--daily-news=unknown'))
  assert.throws(()=>generate('--daily-news=techxplore','--daily-news=all'))
  assert.throws(()=>generate('--news-fallback=invalid'))
  for (const flag of ['techxplore','pair','all','gov-mit','hold'])
    assert.throws(()=>generate('--daily-news='+flag))
  for (const output of [generate(),generate('--free-ai')]) {
    assert.equal(output.triggers, undefined)
    assert.equal(output.define.__HUB_RSS_BUILD__, 'false')
    assert.equal(output.vars.NEWS_RSS,'disabled')
    assert.equal(output.vars.NEWS_DAILY,'disabled')
    const release = JSON.parse(Buffer.from(JSON.parse(output.define.__HUB_REVIEWED_NEWS__),'base64').toString('ascii'))
    assert.equal(release.mode,'snapshot')
    assert.equal(release.checked,JSON.parse(readFileSync('../tools/news_research/edition.json')).checked)
    assert(release.items.length <= 9 && release.items.every(row => Object.keys(row).sort().join() === 'source,time,title,url'))
    assert.equal(output.define.__HUB_DAILY_BUILD__,'false')
  }
  assert.throws(()=>generate('--enable-rss'))
  assert.throws(()=>generate('--enable-news-rss','--enable-news-rss'))
  cfg.triggers = {crons:['0 23 * * *']}
  assert.throws(()=>generate())
})

test('news: stale timers, unexpected bindings and old editions fail closed before news SQL or egress', async t => {
  const empty = {enabled:false, day:null, checked:null, sources:[], items:[]}
  const release = '.cache/rss-default'
  const rehearsal = '.cache/rss-guard'
  stage(release)
  stage(rehearsal,true)
  let requests = 0
  for (const [bundle,binding] of [[release,'enabled'],[rehearsal,'disabled']]) {
    const {db,runtime} = await setup(t,()=>{requests++;return new Response(null,{status:503})},bundle,binding,false)
    const headers = await account(db)
    const read = async () => {
      const result = await runtime.dispatchFetch(origin+'/api/news',{headers})
      assert.equal(result.status,200)
      assert.match(result.headers.get('cache-control'), /no-store/)
      assert.deepEqual(await result.json(),empty)
    }
    // Old schema has accounts and sessions but no news table.
    await read()
    for (const path of ['/','/typo','/missing']) {
      assert.equal(await (await runtime.dispatchFetch(origin+path)).text(),'ok')
    }
    const accountRows = async () => (await db.prepare('SELECT * FROM users').all()).results
    const before = await accountRows()
    const schema = async () => (await db.prepare('SELECT name FROM sqlite_master WHERE type=\'table\' ORDER BY name').all()).results.map(r=>r.name)
    const prior = await schema()
    await migrate(db,'0005_news')
    assert.deepEqual(await schema(),[...prior,'news_cache'].sort())
    assert.deepEqual(await accountRows(),before)
    const old = JSON.stringify({enabled:true,day:'2026-02-07',items:[{title:'synthetic only'}]})
    await db.prepare('INSERT INTO news_cache(id,day,snapshot) VALUES(1,?,?)').bind('2026-02-07',old).run()
    await read()
    assert.equal(await (await runtime.dispatchFetch(origin+'/')).text(),'ok')
    assert.deepEqual(await db.prepare('SELECT day,snapshot FROM news_cache').first(),{day:'2026-02-07',snapshot:old})
  }
  assert.equal(requests,0)
  // Raw code defaults off when build substitution is missing.
  const db = {prepare(){assert.fail('unexpected SQL')}}
  await worker.scheduled({cron:'0 23 * * *',scheduledTime:now},{DB:db,NEWS_RSS:'enabled'})
})

test('news: reviewed snapshot requires authentication and uses neither the news table nor publishers', async t => {
  const fixture = execFileSync(process.platform === 'win32' ? 'python' : 'python3',
    ['-I','-B','-S','../tools/news_research/test_snapshot.py','--fixture'])
  const digest = createHash('sha256').update(fixture).digest('hex')
  assert.throws(() => stageNews(fixture,'0'.repeat(64)))
  const bundle = stageNews(fixture,digest)
  t.after(() => rmSync(bundle,{recursive:true,force:true}))
  let calls = 0
  const {db,runtime} = await setup(t, () => { calls++; return new Response(null,{status:503}) }, bundle,'enabled',false)
  const a = await account(db), b = await account(db)
  const read = (headers, method = 'GET', suffix = '') => runtime.dispatchFetch(
    origin + '/api/news' + suffix, {headers, method})
  assert.equal((await read({})).status,401)
  assert.equal((await read({...a,'X-Hub-Session':b['X-Hub-Session']})).status,401)
  assert.equal((await read({...a,'Sec-Fetch-Site':'cross-site'})).status,403)
  assert.equal((await read(a,'POST')).status,404)
  assert.equal((await read(a,'GET','?url=example')).status,404)
  assert.equal(await (await runtime.dispatchFetch(origin+'/')).text(),'ok')
  const response = await read(a)
  assert.equal(response.headers.get('cache-control'),'no-store')
  const snapshot = await response.json()
  assert.deepEqual(snapshot, await (await read(b)).json())
  const definition = JSON.parse(readFileSync(bundle + '/news-define.json','utf8'))
  assert.deepEqual(Object.keys(definition),['__HUB_REVIEWED_NEWS__'])
  const value = JSON.parse(definition.__HUB_REVIEWED_NEWS__)
  assert.deepEqual(JSON.parse(Buffer.from(value,'base64').toString('ascii')),snapshot)
  assert.equal(snapshot.mode,'snapshot')
  assert.equal(snapshot.items.length,3)
  assert.deepEqual(snapshot.items.map(i => i.title),['AI demo 0','AI demo 1','AI demo 2'])
  assert.equal(calls,0)
})

test('news: packaged one-source scheduled event, static fallback, mismatch and database outage', async t => {
  const bundle = stageDaily(t,'techxplore',true)
  const urls = []
  const scheduledTime = new Date()
  scheduledTime.setUTCHours(23,0,0,0)
  if (scheduledTime > new Date()) scheduledTime.setUTCDate(scheduledTime.getUTCDate()-1)
  const fetcher = req => {
    urls.push(req.url)
    assert.equal(req.headers.get('Cookie'),null)
    assert.equal(req.headers.get('Authorization'),null)
    return xml(feed(item('AI synthetic latest','https://techxplore.com/news/2026-03-sample.html',scheduledTime.getTime())))
  }
  for (const daily of ['all','techxplore']) {
    const {db,runtime} = await setup(t,fetcher,bundle,'disabled',true,daily)
    const a = await account(db)
    const read = async () => {
      const response = await runtime.dispatchFetch(origin+'/api/news',{headers:a})
      assert.equal(response.status,200)
      assert.equal(response.headers.get('cache-control'),'no-store')
      return response.json()
    }
    const missing = await read()
    assert.equal(missing.mode,'snapshot')
    assert.equal(Boolean(missing.dailyUnavailable),daily==='techxplore')
    await migrate(db,'0006_daily')
    const initial = await read()
    if (daily==='techxplore') {
      assert.equal(initial.sources[0].origin,'snapshot')
      assert.equal(initial.sources[0].status,'waiting')
      assert.equal(initial.items.length,1)
    }
    assert.equal(urls.length,0)
    const scheduled = async cron => {
      const result = await (await runtime.getWorker()).scheduled({cron,scheduledTime})
      assert.equal(result.outcome,'ok')
    }
    await scheduled('3 23 * * *')
    assert.equal(urls.length,0)
    await scheduled('0 23 * * *')
    await scheduled('0 23 * * *')
    const result = await read()
    if (daily==='all') {
      assert.equal(result.mode,'snapshot')
      assert.equal(urls.length,0)
    } else {
      assert.deepEqual(urls,['https://techxplore.com/rss-feed/machine-learning-ai-news/'])
      assert.equal(result.mode,'daily')
      assert.equal(result.sources[0].status,'ok')
      assert.equal(result.items[0].title,'AI synthetic latest')
      assert.equal(result.fallbackChecked,null)
    }
  }
})

test('two-source release survives ordinary rebuild and pause with the same private test DB', async t => {
  const store = makeDir()
  t.after(() => rmSync(store,{recursive:true,force:true}))
  const previous = new Date()
  previous.setUTCHours(23,0,0,0)
  if (previous.getTime()+8*60000 > Date.now()) previous.setUTCDate(previous.getUTCDate()-1)
  const start = previous.getTime() - 2*day
  const calls = []
  const fetcher = req => {
    const url = new URL(req.url)
    assert.equal(req.headers.get('authorization'),null)
    assert.equal(req.headers.get('cookie'),null)
    calls.push(url.host)
    if (url.host === 'www.gov.uk') {
      if (calls.length > 2) return new Response(null,{status:403})
      return new Response('<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>AI synthetic policy</title>' +
        '<link href="/government/news/synthetic-update"/><updated>'+new Date(start).toISOString()+'</updated></entry></feed>',{headers:{'Content-Type':'application/atom+xml'}})
    }
    assert.equal(url.host,'news.mit.edu')
    return xml(feed(item('AI synthetic research','https://news.mit.edu/2026/engineering-sample',start)))
  }
  let headers, first, state
  for (const [index,plan] of ['gov-mit','gov-mit','hold'].entries()) {
    const bundle = stageDaily(t,plan,true)
    const {db,runtime} = await setup(t,fetcher,bundle,'disabled',index ? 'reuse' : true,plan,store)
    try {
      if (!index) {
        await migrate(db,'0006_daily')
        headers = await account(db)
      }
      const news = async () => {
        const r = await runtime.dispatchFetch(origin+'/api/news',{headers})
        assert.equal(r.status,200)
        return r.json()
      }
      const fire = async (d,m) => {
        const result = await (await runtime.getWorker()).scheduled({
          cron:m+' 23 * * *',scheduledTime:new Date(start+d*day+m*60000),
        })
        assert.equal(result.outcome,'ok')
        assert.equal(result.noRetry,true)
      }
      const contents = async () => (await db.prepare('SELECT id,success,items FROM news_daily ORDER BY id').all()).results
      if (index) {
        assert.deepEqual((await news()).items,first)
        assert.deepEqual(await contents(),state)
      }
      await fire(index,0)
      for (const minute of [3,7,3,7]) await fire(index,minute)
      const result = await news()
      assert.equal(result.paused,plan==='hold')
      if (!index) {
        assert.deepEqual(calls,['www.gov.uk','news.mit.edu'])
        first = result.items
        assert.equal(first.filter(row=>row.title.startsWith('AI synthetic')).length,2)
        state = await contents()
        assert.equal(state.length,2)
      } else {
        assert.deepEqual(calls,['www.gov.uk','news.mit.edu','www.gov.uk','news.mit.edu'])
        assert.equal(result.sources.find(row=>row.id==='govuk').status,'blocked')
        assert.equal(result.sources.find(row=>row.id==='mit').status,'empty')
        assert.deepEqual(result.items,first)
        assert.deepEqual(await contents(),state)
        if (plan === 'hold') assert(result.sources.every(s=>!s.scheduled))
      }
    } finally {
      await runtime.dispose()
    }
  }
})
