import test from 'node:test'
import assert from 'node:assert/strict'
import { readDaily, budgets, validItem } from '../src/daily-feeds.mjs'

const now = Date.parse('2026-03-30T09:30:00Z')
const time = '2026-03-30T06:15:00Z'
const endpoint = {
  techxplore: 'https://techxplore.com/rss-feed/machine-learning-ai-news/',
  govuk: 'https://www.gov.uk/search/news-and-communications.atom?keywords=artificial+intelligence',
  mit: 'https://news.mit.edu/topic/mitartificial-intelligence2-rss.xml',
}
const tech = 'https://techxplore.com/news/2026-03-fixture.html'
const mit = 'https://news.mit.edu/2026/test-only'
const gov = '/government/news/test-only'
const rssStart = '<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel>'
const rss = data => rssStart + data + '</channel></rss>'
const atom = data => '<feed xmlns="http://www.w3.org/2005/Atom">' + data + '</feed>'
function item(url = tech, title = 'AI &amp; data', date = 'Mon, 30 Mar 2026 02:15:00 EDT') {
  return '<item><title>' + title + '</title><link>' + url + '</link><pubDate>' + date + '</pubDate></item>'
}
function entry(url = gov, title = 'AI research') {
  return '<entry><title type="html">' + title + '</title>' +
    '<link rel="self" href="/discard"/><link href="' + url + '" rel="alternate" type="text/html"/>' +
    '<published>2025-01-01T00:00:00Z</published><updated>2026-03-30T07:15:00.000+01:00</updated></entry>'
}
const xml = (content, type = 'application/xml; charset=UTF-8') => new Response(content, { headers: { 'Content-Type': type } })
const read = (content, id = 'techxplore') => readDaily(id, now, () => xml(content))
const bad = (content, id) => assert.rejects(read(content, id))
const expected = { source: 'techxplore', title: 'AI & data', url: tech, time }

test('publisher allowlist, one fixed GET each, no credentials or following redirects', async () => {
  assert.deepEqual(budgets, { techxplore: 8192, govuk: 16384, mit: 65536 })
  const calls = []
  for (const id of Object.keys(endpoint)) {
    const fetcher = async (url, init) => {
      calls.push([id, url, init])
      if (id === 'govuk') return xml(atom(entry()), 'application/atom+xml')
      if (id === 'mit') return xml(rss(item(mit, '<![CDATA[LLMs — fixture]]>', time)
        .replaceAll('pubDate', 'dc:date')), 'application/rss+xml')
      return xml(rss(item()), 'text/xml')
    }
    const rows = await readDaily(id, now, fetcher)
    assert.equal(rows.length, 1)
    assert.equal(rows[0].time, time)
    assert.equal(rows[0].source, id)
    assert.equal(rows[0].url, id === 'mit' ? mit : id === 'govuk' ? 'https://www.gov.uk' + gov : tech)
    assert.equal(rows[0].title, id === 'mit' ? 'LLMs — fixture' : id === 'govuk' ? 'AI research' : expected.title)
    assert.equal(validItem(rows[0], id, now), true)
  }
  for (const id of ['unknown', 'constructor', '__proto__', 'https://example.org', ['mit']])
    await assert.rejects(readDaily(id, now, () => calls.push(id)))
  assert.equal(calls.length, 3)
  for (const [id, url, options] of calls) {
    assert.equal(url, endpoint[id])
    assert.equal(options.method, 'GET')
    assert.equal(options.redirect, 'manual')
    assert.equal(options.credentials, 'omit')
    assert.ok(options.signal instanceof AbortSignal)
    assert.deepEqual(Object.keys(options.headers).sort(), ['Accept', 'Accept-Encoding'])
  }
})

test('date, topic, exact schema and links rechecked after storage', () => {
  assert.equal(validItem(expected, 'techxplore', now), true)
  assert.equal(validItem(expected, 'techxplore', Date.parse(time) + 30 * 86400000), true)
  assert.equal(validItem(expected, 'techxplore', Date.parse(time) + 30 * 86400000 + 1), false)
  assert.equal(validItem(expected, 'mit', now), false)
  for (const invalid of [
    null, [], {}, { ...expected, body: 'not allowed' }, { ...expected, source: 'mit' },
    { ...expected, time: '2026-03-30T07:15:00+01:00' }, { ...expected, time: '2026-02-30T00:00:00Z' },
    { ...expected, time: '2026-03-30T11:00:00Z' }, { ...expected, time: null },
    { ...expected, title: 'Rail' }, { ...expected, title: 'AI\nstatus' }, { ...expected, title: ['AI'] },
    { ...expected, title: 'AI\u202egap' }, { ...expected, title: 'AI'.repeat(200) }, { ...expected, url: tech + '\n' },
  ]) assert.equal(validItem(invalid, 'techxplore', now), false)
})

test('malformed links, metadata, custom entities, wrong roots, HTML and duplicates cannot replace old data', async () => {
  for (const url of [tech.replace('https:', 'http:'), tech.replace('.com/', '.com.example/'), tech + '?x=1',
    tech + '#image', tech.replace('/news/', '/news/../'), tech.replace('03-', '13-'), mit]) await bad(rss(item(url)))
  for (const url of ['/' + gov, gov + '?mt=1', 'https://example.org' + gov]) await bad(atom(entry(url)), 'govuk')
  for (const title of ['<b>AI</b>', 'AI &lt;script&gt;', 'AI &custom;', 'AI &#0;', 'AI &amp;#39;', 'AI ::x',
    'AI ##[log]', 'AI \u202dhidden', '© AI', 'AI' + 'x'.repeat(220)]) await bad(rss(item(tech, title)))
  for (const stamp of ['now', '', time + 'x', '2026-03-30T06:15:00', '2026-03-27T06:15:00+25:00',
    '2026-02-30T00:00:00Z', '2026-03-30T09:30:00.111Z', '2025-12-01T03:30:00Z',
    'Mon, 30 Mar 2026 10:00:00 UTC', 'Tue, 30 Mar 2026 09:00:00 GMT']) await bad(rss(item(tech, 'AI', stamp)))
  for (const content of [
    rss(item()).replace('UTF-8', 'utf-16'), '<!DOCTYPE rss>' + rss(item()),
    rss('<!ENTITY x "AI">' + item()), rss(item()).replace('version="2.0"', 'version="1.0"'),
    rss(item()).replace('<item>', '<item><title>AI</title>'), rss(item()).replace('<title>', '<title x="a" x="b">'),
    rss('<script>AI</script>' + item()), '<html>' + rss(item()) + '</html>', rss(item()) + rss(item()),
    rss(item()).replace('</channel>', ''), rss(item()).replace('</item>', '</wrong>'),
    rss('<nested>'.repeat(21) + item()), rss('<s/>'.repeat(3000) + item()), rss(item()).slice(0, -1),
    '<rss version="2.0"/>', rss(''), new Uint8Array([255, 254, 0, 1]),
  ]) await bad(content)
  await bad(atom(entry()).replace('2005/Atom', 'other'), 'govuk')
  await bad(atom(entry()).replace('rel="self"', 'rel="alternate"'), 'govuk')
  await bad(atom(entry()).replaceAll('updated', 'id'), 'govuk')
})

test('only complete valid non-AI checks may be empty, ignore markup in bodies and comments', async () => {
  const nested = '<!-- ' + item() + ' --><description><![CDATA[' + item() + ']]></description>'
  assert.deepEqual(await read(rss(nested + item(tech, 'Rail and air'))), [])
  assert.deepEqual(await read(atom(entry(gov, 'Rail and air')), 'govuk'), [])
  assert.deepEqual(await read(rss(nested + item() + item() + item(tech, 'AI other'))), [expected])
  await bad(rssStart + item(tech, 'No match'))
  await bad(rssStart + item(tech, 'No match') + 'x'.repeat(budgets.techxplore))
})

test('streamed UTF-8, XML and CDATA boundaries, cap, early stop after 3 unique titles', async () => {
  const data = new TextEncoder().encode(rss(item(tech, '<![CDATA[人工智能 AI ✓]]>')))
  const stream = new ReadableStream({ start(writer) {
    const split = data.indexOf(0xe2) + 1
    writer.enqueue(data.slice(0, split))
    for (let i = split; i < data.length; i += 11) writer.enqueue(data.slice(i, i + 11))
    writer.close()
  } })
  assert.equal((await read(stream))[0].title, '人工智能 AI ✓')
  let pulls = 0
  await bad(new ReadableStream({pull(writer) {
    pulls++
    writer.enqueue(new Uint8Array([32]))
  }}))
  assert(pulls <= 25)
  const source = rssStart + item() + item(tech.replace('fixture', 'demo'), 'AI model') +
    item(tech.replace('fixture', 'third'), 'Machine learning demo')
  let cancelled = false
  const early = new ReadableStream({
    start(writer) { writer.enqueue(new TextEncoder().encode(source)) },
    cancel() { cancelled = true },
  })
  assert.equal((await read(early)).length, 3)
  assert.ok(cancelled)
  const prefix = rssStart + item() + '<item><description><![CDATA['
  assert.deepEqual(await read(prefix + 'x'.repeat(100000)), [expected])
  await bad(rss('<description><![CDATA[' + 'x'.repeat(budgets.techxplore) + ']]></description>' + item()))
})

test('response restrictions and non-200 do not fetch again', async () => {
  for (const response of [
    new Response('', { status: 302, headers: { location: 'https://example.org/' } }),
    new Response('', { status: 403 }), xml(rss(item()), 'text/html'), xml(rss(item()), 'application/atom+xml'),
    xml(rss(item()), 'text/xml;charset=latin1'), new Response(rss(item()), {
      headers: { 'Content-Type': 'application/xml', 'Content-Encoding': 'gzip' },
    }),
  ]) {
    let calls = 0
    await assert.rejects(readDaily('techxplore', now, async () => { calls++; return response }))
    assert.equal(calls, 1)
  }
})

test('UTF-8 BOM, mixed-case time zones, byte-stream caps and deadline cancellation', async () => {
  assert.deepEqual(await read('\ufeff' + rss(item(tech, 'AI &amp; data', 'Mon, 30 Mar 2026 06:15:00 gmt'))), [expected])
  let maximum = 0
  const stream = new ReadableStream({
    type: 'bytes',
    pull(controller) {
      const request = controller.byobRequest
      maximum += request.view.byteLength
      request.view.fill(32)
      request.respond(request.view.byteLength)
    },
  })
  await bad(stream)
  assert.equal(maximum, budgets.techxplore)
  let cancelled = false
  const stalled = new ReadableStream({ cancel() { cancelled = true } })
  await assert.rejects(read(stalled), /deadline/)
  assert.ok(cancelled)
})
