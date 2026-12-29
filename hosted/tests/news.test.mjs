import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Miniflare, convertV4MiniflareOptions } from 'miniflare'
import { migrate, origin } from './runtime.mjs'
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

async function setup(t, outboundService) {
  const runtime = new Miniflare(convertV4MiniflareOptions({
    host: '127.0.0.1', port: 0, cf: false, compatibilityDate: '2026-10-01',
    modules: [
      { type: 'ESModule', path: 'test.mjs', contents: `
        import {scheduled} from './news.mjs'
        export default {async fetch(req,env) {
          await scheduled({cron:'0 23 * * *',scheduledTime:${now}},env)
          return new Response('ok')
        }}` },
      { type: 'ESModule', path: 'news.mjs', contents: readFileSync('src/news.mjs', 'utf8') },
    ],
    d1Databases: ['DB'],
    outboundService: outboundService ?? (() => new Response(null, { status: 403 })),
  }))
  t.after(() => runtime.dispose())
  const db = await runtime.getD1Database('DB')
  for (const file of ['0001_online', '0002_shared_invites', '0003_friends', '0004_chat', '0005_news']) await migrate(db, file)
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
  const { db, runtime } = await setup(t, request => {
    calls.push([request.url, request.headers.get('Cookie'), request.headers.get('Authorization')])
    const url = prefixes.get(request.url)
    return xml(feed(item('A &amp; B', url + 'hello/?tracking=123') +
      item('A &amp; B!', url + 'other/') + item('Repeated URL', url + 'hello/') + item('<![CDATA[New research ' + calls.length + ']]>', url + 'new/')))
  })
  const a = await account(db), b = await account(db)
  const read = (headers, method = 'GET', suffix = '') => worker.fetch(
    new Request(origin + '/api/news' + suffix, { headers, method }), { DB: db, ORIGIN: origin })
  assert.equal((await read({})).status, 401)
  assert.equal((await read({ ...a, 'X-Hub-Session': b['X-Hub-Session'] })).status, 401)
  assert.equal((await read({ ...a, 'Sec-Fetch-Site': 'cross-site' })).status, 403)
  assert.equal((await read(a, 'GET', '?refresh=1')).status, 404)
  assert.equal((await read(a, 'POST')).status, 404)
  assert.deepEqual((await (await read(a)).json()).items, [])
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
