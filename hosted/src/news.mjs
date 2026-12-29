import { onCron, readEdition } from './daily.mjs'

// Optional offline build input only. A stale RSS binding must never start a refresh.
const snapshot = typeof __HUB_REVIEWED_NEWS__ === 'string' ? JSON.parse(atob(__HUB_REVIEWED_NEWS__)) : null

// Only the scheduler contacts publishers. Readers receive the shared, prebuilt edition.
const feeds = [
  { id: 'deepmind', url: 'https://deepmind.google/blog/rss.xml', prefix: 'https://deepmind.google/blog/' },
  { id: 'google', url: 'https://blog.google/rss/', prefix: 'https://blog.google/' },
  { id: 'aws', url: 'https://aws.amazon.com/blogs/machine-learning/feed/', prefix: 'https://aws.amazon.com/blogs/machine-learning/' },
]
const cap = 96 * 1024
const dayMs = 86400000

// Read only a bounded prefix. Some feeds embed entire articles in CDATA.
async function prefix(response) {
  const reader = response.body.getReader()
  const buffer = new Uint8Array(cap)
  let size = 0
  try {
    for (let i = 0; i < 128 && size < cap; i++) {
      const { done, value } = await reader.read()
      if (done) break
      const bytes = value.subarray(0, cap - size)
      buffer.set(bytes, size)
      size += bytes.length
    }
  } finally {
    reader.cancel().catch(() => {})
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, size), { stream: true })
}

const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
function unescapeXml(value) {
  return value.replace(/&(amp|lt|gt|quot|apos|#\d{1,7}|#x[\da-fA-F]{1,6});/g, (_, key) => {
    if (key[0] !== '#') return entities[key]
    const n = Number(key.slice(1).replace(/^x/, '0x'))
    return n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : ''
  })
}

// Small RSS 2 reader, no DTD, expansion, HTML interpretation or network resolution.
// Accept direct children only. A partial last item at the prefix cutoff is discarded.
function entries(xml) {
  const stack = [], found = []
  let cursor = 0, item, key = ''
  for (let i = 0; i < 4096 && found.length < 12; i++) {
    const start = xml.indexOf('<', cursor)
    if (start === -1) break
    if (key) item[key] += unescapeXml(xml.slice(cursor, start))
    const cdata = xml.startsWith('<![CDATA[', start)
    if (cdata || xml.startsWith('<!--', start)) {
      const content = start + (cdata ? 9 : 4)
      const stop = xml.indexOf(cdata ? ']]>' : '-->', content)
      if (stop === -1) break
      if (key && cdata) item[key] += xml.slice(content, stop)
      cursor = stop + 3
      continue
    }
    const end = xml.indexOf('>', start)
    if (end === -1) break
    const tag = xml.slice(start + 1, end)
    cursor = end + 1
    if (!stack.length && tag.startsWith('?xml ')) continue
    if (tag[0] === '/') {
      if (stack.pop() !== tag.slice(1).trim()) throw Error()
      if (stack.length === 3) key = ''
      if (item && stack.length === 2) {
        found.push(item)
        item = undefined
      }
      continue
    }
    const name = /^[\w:-]+/.exec(tag)?.[0]
    if (!name || stack.length > 24 || (!stack.length && name !== 'rss')) throw Error()
    if (tag.endsWith('/')) continue
    if (stack.length === 2 && stack[1] === 'channel' && name === 'item') item = {}
    if (item && stack.length === 3 && ['title', 'link', 'pubDate'].includes(name)) {
      if (Object.hasOwn(item, name)) throw Error()
      key = name
      item[key] = ''
    }
    stack.push(name)
  }
  return found
}

function normalize({ title, link, pubDate }, feed, now) {
  title = title?.replace(/\s+/g, ' ').trim()
  if (!title || title.length > 240 || /[<>\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/.test(title)) return
  const url = link?.trim().split(/[?#]/, 1)[0]
  if (!url?.startsWith(feed.prefix) || url.length > 400 ||
      !/^[A-Za-z0-9_/-]+$/.test(url.slice(feed.prefix.length)) || url.includes('//', 8)) return
  const date = pubDate?.trim()
  if (!date || date.length > 72 || !/(?:GMT|UTC|Z|[+-]\d\d:?\d\d)$/.test(date)) return
  const time = Date.parse(date)
  if (!Number.isFinite(time) || time > now) return
  return { source: feed.id, title, url, published: new Date(time).toISOString() }
}

// Google publishes a general feed. A parseable edition with no AI titles is still a successful check.
function matchesTopic(item) {
  return item.source !== 'google' ||
    item.url.startsWith('https://blog.google/innovation-and-ai/technology/ai/') ||
    item.url.startsWith('https://blog.google/technology/ai/') ||
    /\b(?:ai|genai|artificial intelligence|machine learning|deepmind|large language models?|llms?|neural networks?)\b/i.test(item.title)
}

async function update(feed, previous, now, fetcher) {
  const last = previous.snapshot?.sources.find(s => s.id === feed.id)?.success ?? null
  const validator = previous.validators[feed.id]
  const headers = { Accept: 'application/rss+xml, application/xml, text/xml' }
  if (validator && last) headers['If-None-Match'] = validator
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 5000)
  try {
    const result = await fetcher(feed.url, {
      headers, redirect: 'manual', credentials: 'omit', signal: controller.signal,
    })
    const success = new Date(now).toISOString()
    if (result.status === 304 && validator && last) {
      return { status: 'unchanged', success, validator, items: [] }
    }
    if (result.status !== 200 || !/^(?:application\/(?:rss\+)?xml|text\/xml)(?:;|$)/i.test(result.headers.get('content-type'))) {
      result.body?.cancel().catch(() => {})
      throw Error()
    }
    const items = entries(await prefix(result)).map(item => normalize(item, feed, now)).filter(Boolean)
    if (!items.length) throw Error()
    const tag = result.headers.get('etag') ?? ''
    return { status: 'ok', success, items: items.filter(matchesTopic), validator: /^(?:W\/)?"[!-~]{1,128}"$/.test(tag) ? tag : null }
  } catch {
    return { status: 'failed', success: last, validator, items: [] }
  } finally {
    clearTimeout(timeout)
  }
}

function merge(items, now) {
  const titles = new Set(), urls = new Set(), counts = {}
  return items.sort((a, b) => a.published === b.published ? 0 : a.published < b.published ? 1 : -1).filter(item => {
    const key = item.title.normalize('NFKC').toLowerCase().replace(/[\s.,:!?'"“”‘’–—-]+/g, '')
    if (!key || Date.parse(item.published) < now - 30 * dayMs || urls.has(item.url)) return false
    urls.add(item.url)
    if (titles.has(key) || counts[item.source] >= 6) return false
    titles.add(key)
    counts[item.source] = (counts[item.source] || 0) + 1
    return true
  })
}

export async function collect(db, now, fetcher) {
  const day = new Date(now + 3600000).toISOString().slice(0, 10) // edition rolls at 23:00 UTC
  const old = await db.prepare(
    'INSERT INTO news_cache(id,day) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET day=excluded.day ' +
    'WHERE excluded.day>news_cache.day RETURNING snapshot,validators,audit',
  ).bind(day).first()
  if (!old) return
  const previous = { snapshot: JSON.parse(old.snapshot), validators: JSON.parse(old.validators) ?? {} }
  const updates = await Promise.all(feeds.map(feed => update(feed, previous, now, fetcher)))
  const sources = updates.map(({ status, success }, i) => ({ id: feeds[i].id, status, success }))
  const items = merge([...updates.flatMap(result => result.items), ...(previous.snapshot?.items ?? [])], now)
  const snapshot = { day, checked: new Date(now).toISOString(), sources, items }
  const validators = Object.fromEntries(updates.map((result, i) => [feeds[i].id, result.validator]))
  const audit = (JSON.parse(old.audit) ?? []).slice(-13)
  audit.push({ day, sources, count: items.length })
  await db.prepare('UPDATE news_cache SET snapshot=?,validators=?,audit=? WHERE id=1 AND day=?')
    .bind(JSON.stringify(snapshot), JSON.stringify(validators), JSON.stringify(audit), day).run()
}

// Wrangler substitutes a literal boolean. A stale cron, binding or cached
// snapshot cannot enable the default bundle. Unbundled source is off as well.
function enabled(env) {
  return typeof __HUB_RSS_BUILD__ !== 'undefined' && __HUB_RSS_BUILD__ === true && !snapshot && env.NEWS_RSS === 'enabled'
}

function dailyPlan(env) {
  return typeof __HUB_DAILY_BUILD__ !== 'undefined' && __HUB_DAILY_BUILD__ &&
    env.NEWS_DAILY === __HUB_DAILY_BUILD__ && __HUB_DAILY_BUILD__
}

export async function scheduled(event, env) {
  const plan = dailyPlan(env)
  if (plan) {
    event.noRetry?.()
    await onCron(event, env, plan, Date.now(), fetch, snapshot)
    return
  }
  if (!enabled(env) || event.cron !== '0 23 * * *') return
  await collect(env.DB, event.scheduledTime, fetch)
}

// Only reached after the same-origin and account checks in the router.
export async function getNews(request, env) {
  if (request.method !== 'GET' || new URL(request.url).search) return new Response(null, { status: 405 })
  // Keep a previously authorized index readable if the runtime switch is removed.
  const canRead = typeof __HUB_DAILY_BUILD__ === 'string' &&
    ['gov-mit','hold'].includes(__HUB_DAILY_BUILD__)
  const plan = dailyPlan(env) || (canRead ? 'hold' : false)
  if (plan) {
    try {
      return Response.json(await readEdition(env.DB, Date.now(), snapshot, plan),
        { headers: { 'Cache-Control': 'no-store' } })
    } catch {
      if (!snapshot) return new Response(null, {status:503,headers:{'Cache-Control':'no-store'}})
    }
  }
  if (snapshot) {
    const cutoff = Date.now() - 30 * dayMs
    return Response.json({ ...snapshot, ...(plan ? {dailyUnavailable:true} : {}), items: snapshot.items.filter(i => Date.parse(i.time) >= cutoff) },
      { headers: { 'Cache-Control': 'no-store' } })
  }
  const active = enabled(env)
  const cache = active ? await env.DB.prepare('SELECT snapshot FROM news_cache WHERE id=1').first() : null
  const data = cache?.snapshot ? JSON.parse(cache.snapshot) : { day: null, checked: null, sources: [], items: [] }
  return Response.json({ ...data, enabled: active }, { headers: { 'Cache-Control': 'no-store' } })
}
