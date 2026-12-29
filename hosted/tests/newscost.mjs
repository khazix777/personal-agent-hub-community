// Local CPU proxy only. No network, D1 or browser timing is included.
import assert from 'node:assert/strict'
import { collect } from '../src/news.mjs'

const now = Date.parse('2026-02-07T23:00:00Z')
const docs = new Map()
for (const [url, base] of [
  ['https://deepmind.google/blog/rss.xml', 'https://deepmind.google/blog/'],
  ['https://blog.google/rss/', 'https://blog.google/'],
  ['https://aws.amazon.com/blogs/machine-learning/feed/', 'https://aws.amazon.com/blogs/machine-learning/'],
]) {
  const items = Array.from({ length: 12 }, (_, i) => '<item><title>AI Research ' + docs.size + '-' + i +
    '</title><link>' + base + i + '/</link><pubDate>Sat, 07 Feb 2026 15:30:00 GMT</pubDate>' +
    '<description><![CDATA[' + 'x'.repeat(7970) + ']]></description></item>').join('')
  docs.set(url, Buffer.from('<rss><channel>' + items + '</channel></rss>'))
}
const mock = async url => new Response(docs.get(url), { headers: { 'Content-Type': 'application/rss+xml' } })
let previous = { snapshot: null, validators: null, audit: null }
const db = { prepare: () => ({ bind: (snapshot, validators, audit) => ({
  first: async () => previous,
  run: async () => { previous = { snapshot, validators, audit } },
}) }) }
const sample = []
for (let i = 0; i < 220; i++) {
  const before = process.cpuUsage()
  await collect(db, now, mock)
  const { user, system } = process.cpuUsage(before)
  if (i >= 20) sample.push((user + system) / 1000)
}
assert.equal(JSON.parse(previous.snapshot).items.length, 18)
sample.sort((a, b) => a - b)
console.log({ version: process.version, runs: sample.length, bytes: [...docs.values()].reduce((n, v) => n + v.length, 0),
  medianCpuMs: sample[100], p95CpuMs: sample[189], maxCpuMs: sample.at(-1) })
