import test from 'node:test'
import assert from 'node:assert/strict'
import { advance } from '../src/advance.mjs'

const day = 86400000
const now = Date.parse('2026-12-29T07:00:00Z')
const row = (slug, age) => ({source:'govuk',title:'AI policy ' + slug,
  url:'https://www.gov.uk/government/news/' + slug,
  time:new Date(now - age * day).toISOString().replace('.000','')})
const prior = [row('a',3),row('b',4),row('c',5)]
const next = (items,previous=prior) => advance('govuk',now,items,previous)

test('no edition for replay, truncated prefix, duplicates, stale response or merely a later check',()=>{
  for (const data of [[], [...prior].reverse(),[prior[0]],[row('d',6)],[row('b',5)],
    [{...row('other',1),title:'AI Policy A!'}],[{...prior[0],url:prior[0].url+'/'}]])
    assert.equal(next(data),null)
  assert.deepEqual(next([row('d',1)]),[row('d',1),prior[0],prior[1]])
  assert.deepEqual(next([row('b',2)]),[row('b',2),prior[0],prior[2]])
  assert.deepEqual(next([row('d',1)],[row('old',31)]),[row('d',1)])
  assert.deepEqual(prior,[row('a',3),row('b',4),row('c',5)])
})

test('reject ambiguous corrections, foreign domains, extra data, future dates and title injection',()=>{
  for (const patch of [{title:'AI conflict'},{source:'mit'},{url:'https://example.org/a'},
    {time:row('d',-1).time},{body:'untrusted'},{title:'AI <iframe>'},{title:'AI ::notice'}])
    assert.throws(()=>next([{...prior[0],...patch}]))
})
