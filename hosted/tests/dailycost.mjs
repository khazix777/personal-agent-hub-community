// Linux + Node 24, from hosted/: node tests/dailycost.mjs [--reviewed | --full-cap | --two]
// Timings are local workerd main-thread scheduled CPU, including Miniflare D1,
// RPC and synthetic Response/stream overhead. No publisher, production Worker,
// billing CPU, authentication, browser or network latency is measured.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { Miniflare, convertV4MiniflareOptions } from 'miniflare'
import { readEdition as readFile } from '../stage-news.mjs'
import { budgets, readDaily } from '../src/daily-feeds.mjs'
import { planned, schedule, runDaily, readEdition } from '../src/daily.mjs'

const two = process.argv[2] === '--two'
const plan = two ? 'gov-mit' : 'all'
const reviewed = process.argv[2] === '--reviewed'
const capped = process.argv[2] === '--full-cap'
assert(process.platform === 'linux' && process.argv.length === (reviewed || capped || two ? 3 : 2))
const day = 86400000, warm = 8, samples = 60
const names = { techxplore: 'TechXplore.com', govuk: 'GOV.UK', mit: 'MIT News' }
const urls = {
  techxplore: 'https://techxplore.com/news/2026-03-synthetic-ai-',
  govuk: 'https://www.gov.uk/government/news/synthetic-ai-',
  mit: 'https://news.mit.edu/2026/synthetic-ai-',
}
const all = planned(plan)
assert.deepEqual(all, two ? ['govuk','mit'] : Object.keys(names))
const crons = schedule(plan)
const eventTime = (base, id) => base + Number(crons[all.indexOf(id)].split(' ')[0]) * 60000
const data = reviewed ? JSON.parse(readFile()) : null
if (reviewed) assert(data?.schema === 'news/1' && data.items.length > 0 && data.items.length <= 9)
const check = reviewed ? Date.parse(data.checked) : Date.parse('2026-03-01T23:00:00Z')
const first = Math.ceil((check - 23 * 3600000) / day) * day + 23 * 3600000
const escape = s => s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
function fixture(id, stress) {
  const atom = id === 'govuk'
  const rows = reviewed ? data.items.filter(i => i.source === names[id]) :
    [1,2,3].map(i => ({ title: 'Synthetic AI & research ' + id + ' ' + i,
      url: urls[id] + i + (id === 'techxplore' ? '.html' : '') }))
  if (!rows.length) return
  assert(rows.length <= 3)
  // The padding is inside the last item so the early-exit parser has to process it.
  const pad = '<description><![CDATA[@PAD@]]></description>'
  const items = rows.map(({title,url,time}, i) => {
    const date = reviewed ? (atom ? time : new Date(time).toUTCString()) : '@DATE@'
    const fields = '<title>' + escape(title) + '</title>' + (atom ?
      '<link rel="alternate" href="' + escape(url) + '"/><updated>' + date + '</updated>' :
      '<link>' + escape(url) + '</link><pubDate>' + date + '</pubDate>')
    const item = fields + (i === rows.length - 1 ? pad : '')
    return atom ? '<entry>' + item + '</entry>' : '<item>' + item + '</item>'
  }).join('')
  const xml = atom ? '<feed xmlns="http://www.w3.org/2005/Atom">' + items + '</feed>' :
    '<rss version="2.0"><channel>' + items + '</channel></rss>'
  const size = Buffer.byteLength(xml.replace('@PAD@','')) + (reviewed ? 0 : rows.length * ((atom ? 20 : 29) - 6))
  assert(size <= budgets[id])
  const bytes = stress ? budgets[id] : size
  return { xml:xml.replace('@PAD@','x'.repeat(bytes - size)), count:rows.length, atom, reviewed, bytes,
    chunk:stress ? bytes / (capped ? 16 : 128) : 0 }
}

// Runs inside workerd. Strings from --reviewed enter only as data bindings.
// Each event gets its own Response; the harness never uses global fetch.
function mock(doc, now) {
  const date = new Date(now - 3600000)
  const xml = doc.reviewed ? doc.xml : doc.xml.replaceAll('@DATE@',
    doc.atom ? date.toISOString().replace('.000Z','Z') : date.toUTCString())
  const bytes = new TextEncoder().encode(xml)
  if (bytes.length !== doc.bytes) throw Error('Unexpected mock size')
  let offset = 0
  const body = doc.chunk ? new ReadableStream({pull(controller) {
    if (offset >= bytes.length) return controller.close()
    controller.enqueue(bytes.subarray(offset, offset + doc.chunk))
    offset += doc.chunk
  }}) : bytes
  return new Response(body, {headers:{'Content-Type':doc.atom ? 'application/atom+xml' : 'application/rss+xml'}})
}
const wrapper = `
import { onCron, readEdition, planned, schedule } from './daily.mjs'
${mock.toString()}
export default {
  async scheduled(event, env) {
    const plan = ${JSON.stringify(plan)}
    const id = planned(plan)[schedule(plan).indexOf(event.cron)]
    const now = event.scheduledTime
    const duplicate = new Date(now).getUTCSeconds() === 1
    let calls = 0
    const status = await onCron(event, env, plan, now, async () => {
      calls++
      return mock(env[id], now)
    })
    if (status !== (duplicate ? 'duplicate' : 'ok') || calls !== (duplicate ? 0 : 1))
      throw Error('Unexpected job result for ' + id + ': ' + status)
  },
  async fetch(request, env) {
    const now = Number(new URL(request.url).pathname.slice(1))
    return Response.json(await readEdition(env.DB, now, null, ${JSON.stringify(plan)}))
  }
}`

// D1.first() discards row metadata. Replay the same statements outside timed
// events, substituting all().results[0] on the RETURNING claim only.
async function rows(db, docs) {
  const reports = {}
  let counts
  const record = ({meta,results}) => {
    counts.read += meta.rows_read
    counts.written += meta.rows_written
    assert(Number.isSafeInteger(counts.read) && Number.isSafeInteger(counts.written))
    return {results}
  }
  function wrap(s) {
    return {
      bind: (...args) => wrap(s.bind(...args)),
      first: async () => record(await s.all()).results[0] ?? null,
      run: async () => record(await s.run()),
      all: async () => record(await s.all()),
    }
  }
  const meter = {prepare: sql => wrap(db.prepare(sql))}
  async function measure(name, fn) {
    counts = {read:0, written:0}
    const result = await fn()
    reports[name] = counts
    return result
  }
  await db.prepare('DELETE FROM news_daily').run()
  for (const [phase,base] of [['insert',first],['rollover',first + day]]) {
    for (const [id,doc] of Object.entries(docs)) {
      const now = eventTime(base,id)
      const run = () => runDaily(meter,id,now,async () => mock(doc, now))
      assert.equal(await measure(phase + '/' + id, run), phase === 'rollover' && reviewed ? 'empty' : 'ok')
      assert.equal(await measure('duplicate/' + id, run), 'duplicate')
      assert.equal(counts.written,0)
    }
  }
  await measure('readEdition', () => readEdition(meter,first + day + 8 * 60000))
  assert.equal(counts.written,0)
  return reports
}

function summary(values) {
  const sorted = values.slice().sort((a,b) => a-b)
  const pct = p => +sorted[Math.ceil(p * sorted.length) - 1].toFixed(3)
  return {n:values.length, p50:pct(.5), p95:pct(.95), max:pct(1), over10:values.filter(ms => ms > 10).length}
}

async function bench(stress) {
  const docs = Object.fromEntries(all.map(id => [id, fixture(id, stress)]).filter(([,v]) => v))
  const ids = Object.keys(docs)
  assert(ids.length)
  let titles = 0
  for (const id of ids) {
    const dbItem = await readDaily(id, first, () => mock(docs[id],first))
    if (!stress || capped) assert.equal(docs[id].count,dbItem.length)
    else assert.equal(dbItem.length,2) // The 24-read safety limit stops before the padded third entry.
    titles += dbItem.length
  }
  if (reviewed) assert.equal(titles,data.items.length)
  const begun = performance.now()
  let blocked = 0
  const mf = new Miniflare(convertV4MiniflareOptions({
    host:'127.0.0.1', port:0, cf:false, verbose:false, logRequests:false,
    compatibilityDate:'2026-10-01', compatibilityFlags:['nodejs_compat'],
    d1Databases:['DB'], bindings:docs,
    outboundService:() => { blocked++; return new Response(null,{status:403}) },
    modules:[{type:'ESModule',path:'cost.mjs',contents:wrapper},
      ...['daily.mjs','daily-feeds.mjs','advance.mjs'].map(path => ({
        type:'ESModule', path, contents:readFileSync('src/' + path,'utf8')
      }))],
  }))
  try {
    const worker = await mf.getWorker()
    const db = await mf.getD1Database('DB')
    await db.prepare(readFileSync('migrations/0006_daily.sql','utf8')).run()
    const setupWallMs = +(performance.now() - begun).toFixed(1)
    const pid = execFileSync('pgrep',['-P',String(process.pid),'-x','workerd']).toString().trim()
    assert.match(pid,/^\d+$/)
    const cpu = () => BigInt(readFileSync('/proc/' + pid + '/schedstat','utf8').split(' ')[0])
    const firstCpuMs = {}, warming = {}, steady = {}
    let readBytes
    for (let i = 0; i <= warm + samples; i++) {
      // Replay unmodified reviewed dates on a clean table each round. Synthetic
      // rounds advance by a day, exercising the regular update after first insert.
      if (reviewed && i) await db.prepare('DELETE FROM news_daily').run()
      const base = reviewed ? first : first + i * day
      async function measure(key, fn) {
        const start = cpu()
        const result = await fn()
        const ms = Number(cpu() - start) / 1e6
        if (i === 0) firstCpuMs[key] = +ms.toFixed(3)
        else ((i <= warm ? warming : steady)[key] ??= []).push(ms)
        return result
      }
      for (const id of ids) {
        const cron = crons[all.indexOf(id)]
        for (const duplicate of [false,true]) {
          const scheduledTime = new Date(eventTime(base,id) + (duplicate ? 1000 : 0))
          const result = await measure((duplicate ? 'duplicate/' : 'collect/') + id,
            () => worker.scheduled({cron,scheduledTime}))
          assert.equal(result.outcome,'ok')
        }
      }
      const raw = await measure('readEdition', async () => {
        const response = await mf.dispatchFetch('http://localhost/' + (base + 8 * 60000))
        assert.equal(response.status,200)
        return response.text()
      })
      const edition = JSON.parse(raw)
      readBytes = Buffer.byteLength(raw)
      assert.equal(edition.mode,'daily')
      assert.equal(edition.items.length,titles)
      for (const id of ids) assert.equal(edition.sources.find(s => s.id === id)?.status,'ok')
      if (reviewed) for (const {title,time,url,source} of data.items)
        assert(edition.items.some(item => item.title === title && item.time === time &&
          item.url === url && names[item.source] === source))
    }
    const d1Rows = await rows(db,docs)
    assert.equal(blocked,0)
    const summaries = map => Object.fromEntries(Object.entries(map).map(([key,values]) => [key,summary(values)]))
    console.log(JSON.stringify({plan,profile:reviewed ? 'reviewed metadata, rebuilt XML, fresh table' :
      capped ? 'synthetic cap, 16 chunks' : stress ? '128 fragments, bounded prefix' : 'synthetic compact, one chunk',
      node:process.version, titles, readBytes, inputBytes:Object.fromEntries(ids.map(id => [id,docs[id].bytes])),
      setupWallMs, firstCpuMs, warmCpuMs:summaries(warming), steadyCpuMs:summaries(steady), d1Rows,blocked}))
  } finally {
    await mf.dispose()
  }
}
console.log('Local workerd main-thread CPU ms with RPC, mock streams and D1. No auth or production billing data.')
if (!capped) await bench(false)
if (!reviewed) await bench(true)
