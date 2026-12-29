import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Miniflare, convertV4MiniflareOptions } from 'miniflare'
import { migrate } from './runtime.mjs'
import { onCron, readEdition, runDaily, schedule } from '../src/daily.mjs'

const day = 86400000
const base = Date.parse('2026-12-27T23:00:00Z')
const tech = 'techxplore'
const titles = {techxplore:'Synthetic AI industry', govuk:'Synthetic AI policy', mit:'Synthetic AI study'}
const links = {techxplore:'https://techxplore.com/news/2026-12-demo.html',
  govuk:'https://www.gov.uk/government/news/demo', mit:'https://news.mit.edu/2026/demo'}
const xml = body => new Response(body,{headers:{'content-type':'application/xml'}})
function content(id, now = base, title = titles[id]) {
  const value = id === 'govuk'
    ? '<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>' + title + '</title><link href="' +
      links[id] + '"/><updated>' + new Date(now).toISOString() + '</updated></entry></feed>'
    : '<rss version="2.0"><channel><item><title>' + title + '</title><link>' + links[id] +
      '</link><pubDate>' + new Date(now).toUTCString() + '</pubDate></item></channel></rss>'
  return xml(value)
}
async function start(t) {
  const mf = new Miniflare(convertV4MiniflareOptions({
    host:'127.0.0.1',port:0,cf:false,compatibilityDate:'2026-10-01',
    modules:[{type:'ESModule',path:'empty.mjs',contents:'export default {fetch(){return new Response(null)}}'}],
    d1Databases:['DB'],outboundService:()=>new Response(null,{status:403}),
  }))
  t.after(()=>mf.dispose())
  const db = await mf.getD1Database('DB')
  await db.prepare('CREATE TABLE legacy(id INTEGER PRIMARY KEY,value TEXT)').run()
  await db.prepare("INSERT INTO legacy VALUES(1,'unchanged')").run()
  await migrate(db,'0006_daily')
  assert.equal(await db.prepare('SELECT value FROM legacy').first('value'),'unchanged')
  return db
}

test('atomic per-source claims, independent slots and no same-day retries', async t => {
  const DB = await start(t)
  let calls = 0
  const fetcher = () => { calls++; return content(tech) }
  const event = {scheduledTime:base,cron:'0 23 * * *'}
  const run = (plan='all',e=event,now=base) => onCron(e,{DB},plan,now,fetcher)
  assert.deepEqual(schedule('disabled'),[])
  assert.deepEqual(schedule(tech),['0 23 * * *'])
  await run('disabled')
  await run('all',{...event,cron:'3 23 * * *'})
  await run(tech,{cron:'3 23 * * *',scheduledTime:base+180000},base+180000)
  await run('all',event,base+16*60000)
  await run('all',event,base-1)
  await run('all',{...event,scheduledTime:base-60000})
  assert.equal(calls,0)
  const results = await Promise.all(Array.from({length:8},()=>run()))
  assert.equal(results.filter(s=>s==='ok').length,1)
  assert.equal(results.filter(s=>s==='duplicate').length,7)
  assert.equal(calls,1)
  assert.equal(await runDaily(DB,tech,base-day,fetcher),'duplicate')
  for (const [id,offset] of [['govuk',3],['mit',7]]) {
    const e = {scheduledTime:base+offset*60000,cron:offset+' 23 * * *'}
    assert.equal(await onCron(e,{DB},'all',e.scheduledTime,()=>content(id)),'ok')
  }
  const edition = await readEdition(DB,base+8*60000)
  assert.equal(edition.day,'2026-12-28')
  assert.equal(edition.items.length,3)
  assert.equal(edition.sources.filter(s=>s.status==='ok').length,3)
  assert.equal((await readEdition(DB,base+8*60000,null,tech)).items.length,1)
  assert.equal(await DB.prepare('SELECT count(*) AS n FROM news_daily').first('n'),3)
})

test('publisher failure, empty, interruption, delayed commit and expiry preserve provenance', async t => {
  const db = await start(t)
  await runDaily(db,tech,base,()=>content(tech))
  const previous = await readEdition(db,base)
  const fail = () => new Response(null,{status:503})
  assert.equal(await runDaily(db,tech,base+day,fail),'failed')
  assert.equal(await runDaily(db,tech,base+day,()=>assert.fail()),'duplicate')
  const old = await readEdition(db,base+day)
  assert.deepEqual(old.items,previous.items)
  assert.equal(old.sources[0].success,previous.sources[0].success)
  assert.equal(old.sources[0].status,'failed')
  assert.equal(await runDaily(db,tech,base+2*day,()=>content(tech,base+2*day,'No relevant updates')),'empty')
  assert.deepEqual((await readEdition(db,base+2*day)).items,previous.items)
  const {promise, resolve} = Promise.withResolvers()
  const ready = Promise.withResolvers()
  const pending = runDaily(db,tech,base+3*day,()=>{ready.resolve(); return promise})
  await ready.promise
  assert.equal((await readEdition(db,base+3*day)).sources[0].status,'pending')
  assert.equal((await readEdition(db,base+3*day+16*60000)).sources[0].status,'failed')
  await runDaily(db,tech,base+4*day,()=>content(tech,base+4*day,'Latest AI news'))
  resolve(content(tech))
  await pending
  assert.equal((await readEdition(db,base+4*day)).items[0].title,'Latest AI news')
  const expired = await readEdition(db,base+35*day)
  assert.equal(expired.sources[0].stale,true)
  assert.deepEqual(expired.items,[])
})

test('daily reads project a closed schema, dedupe across sources and mark reviewed fallback', async t => {
  const db = await start(t)
  await runDaily(db,tech,base,()=>content(tech))
  await runDaily(db,'mit',base,()=>content('mit',base,'Synthetic AI industry!'))
  const copy = await readEdition(db,base)
  assert.equal(copy.items.length,1)
  const fallback = {items:copy.items,checked:copy.checked}
  const forged = {...copy.items[0],url:'https://example.org/track',body:'PRIVATE_SYNTHETIC_SENTINEL'}
  for (const corrupt of ['{', JSON.stringify([forged]),JSON.stringify([copy.items[0],copy.items[0],copy.items[0],copy.items[0]])]) {
    await db.prepare('UPDATE news_daily SET items=?').bind(corrupt).run()
    const result = await readEdition(db,base,fallback,tech)
    assert.equal(result.sources[0].origin,'snapshot')
    assert.equal(result.sources[0].status,'failed')
    assert.equal(result.fallbackChecked,copy.checked)
    assert.deepEqual(result.items,copy.items)
    assert(!JSON.stringify(result).includes('SENTINEL'))
    assert.deepEqual((await readEdition(db,base+31*day,fallback)).items,[])
  }
})

test('migration only adds isolated publisher state', () => {
  const ddl = readFileSync('migrations/0006_daily.sql','utf8')
  assert.equal(ddl.split(';').filter(s=>s.trim()).length,1)
  assert(!/DROP|ALTER|users|invitations|sessions|saves|messages/i.test(ddl))
})

test('two fixed source slots, replay guard against the release, expiry and refusal latch', async t => {
  const DB = await start(t)
  const calls = []
  const plan = 'gov-mit'
  assert.deepEqual(schedule(plan), ['3 23 * * *','7 23 * * *'])
  assert.deepEqual(schedule('hold'), [])
  const prior = {source:'govuk',title:titles.govuk,url:links.govuk,time:new Date(base).toISOString().replace('.000','')}
  const fallback = {items:[prior],checked:new Date(base).toISOString()}
  const run = (date,minute,response,policy=plan) => {
    const scheduledTime = base + date*day + minute*60000
    return onCron({scheduledTime,cron:minute+' 23 * * *'},{DB},policy,scheduledTime,
      url=>{calls.push(url);return response()},fallback)
  }
  await run(0,0,()=>assert.fail())
  await run(0,3,()=>assert.fail(),'hold')
  assert.equal(calls.length,0)
  assert.equal(await run(0,3,()=>content('govuk')),'empty')
  const latest = () => DB.prepare("SELECT * FROM news_daily WHERE id='govuk'").first()
  assert.equal((await latest()).success,null)
  assert.equal((await latest()).items,'[]')
  assert.equal(await run(1,3,()=>content('govuk',base+day,'AI policy update')),'ok')
  const saved = await latest()
  assert.equal(await run(2,3,()=>content('govuk')),'empty')
  assert.equal(await run(3,3,()=>new Response(null,{status:400})),'failed')
  assert.equal(await run(4,3,()=>assert.fail()),'duplicate')
  assert.equal(calls.length,4)
  assert(calls.every(url=>url.startsWith('https://www.gov.uk/')))
  assert.equal((await latest()).success,saved.success)
  assert.equal((await latest()).items,saved.items)
  assert.equal(await run(4,7,()=>content('mit',base+4*day)),'ok')
  assert(calls.at(-1).startsWith('https://news.mit.edu/'))
  const data = await readEdition(DB,base+5*day,fallback,plan)
  assert.equal(data.sources[0].status,'blocked')
  assert.equal(data.sources[0].scheduled,null)
  assert.equal(data.items.find(row=>row.source==='govuk').title,'AI policy update')
  assert.deepEqual((await readEdition(DB,base+36*day,fallback,'hold')).items,[])
})
