// Explicit read-only compatibility test. No deployment, status writes or response bodies in logs.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { readDaily } from '../src/daily-feeds.mjs'
import { advance } from '../src/advance.mjs'

assert.deepEqual(process.argv.slice(2), ['--verify-publishers'])
const release = JSON.parse(readFileSync(new URL('../../tools/news_research/edition.json',import.meta.url)))
const publishers = {
  govuk: ['GOV.UK','https://www.gov.uk/search/news-and-communications.atom?keywords=artificial+intelligence'],
  mit: ['MIT News','https://news.mit.edu/topic/mitartificial-intelligence2-rss.xml'],
}
for (const [id,[name,endpoint]] of Object.entries(publishers)) {
  const previous = release.items.filter(i => i.source === name).map(({title,time,url}) => ({source:id,title,time,url}))
  const now = Date.now()
  let calls = 0, http = null
  const report = { id, checked:new Date(now).toISOString() }
  try {
    const rows = await readDaily(id,now,async (url,options) => {
      assert.equal(url,endpoint)
      assert.equal(++calls,1)
      assert.equal(options.method,'GET')
      assert.equal(options.redirect,'manual')
      assert.equal(options.credentials,'omit')
      assert.deepEqual(Object.keys(options.headers).sort(),['Accept','Accept-Encoding'])
      const response = await fetch(url,options)
      http = response.status
      return response
    })
    const change = advance(id,now,rows,previous)
    report.count = rows.length
    report.latest = rows.map(row => row.time).sort().at(-1) ?? null
    report.sha256 = createHash('sha256').update(JSON.stringify(rows)).digest('hex')
    report.decision = change ? 'candidate' : rows.length ? 'unchanged' : 'empty'
  } catch {
    report.decision = 'rejected'
    process.exitCode = 1
  }
  console.log(JSON.stringify({...report,http,calls,ms:Date.now()-now}))
}
