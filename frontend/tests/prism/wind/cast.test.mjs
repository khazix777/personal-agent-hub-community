import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Cast } from '../../../src/modules/prism/wind/cast.ts'

function stage(t) {
  const requests=[],closed=[]
  const saved=[globalThis.Image,globalThis.createImageBitmap]
  t.after(()=>{
    globalThis.Image=saved[0]
    globalThis.createImageBitmap=saved[1]
  })
  globalThis.Image=class {
    set src(url){this.url=url;requests.push(this)}
    async decode(){this.decoded=true}
  }
  globalThis.createImageBitmap=async pic=>({pic,close(){closed.push(pic)}})
  const cast=new Cast(['a','b','c','d','e','f'])
  return {requests,closed,cast}
}

test('only announced fighters decode, a survivor and pending work are reused, retired sheets close once', async t=>{
  const {requests,closed,cast}=stage(t)
  const start=cast.load([0,3])
  assert.deepEqual(requests.map(i=>i.url),['a','d'])
  requests.forEach(i=>i.onload())
  const initial=await start
  const warming=cast.load([0,1])
  const ready=cast.load([0,1])
  assert.deepEqual(requests.map(i=>i.url),['a','d','b'])
  requests[2].onload()
  assert.equal((await warming)[1],(await ready)[1])
  assert.equal((await ready)[0],initial[0])
  assert.deepEqual(closed,[requests[1]])
  const mirror=await cast.load([1,1])
  assert.equal(mirror[1],(await ready)[1])
  cast.clear()
  cast.clear()
  await Promise.resolve()
  assert.deepEqual(closed,[requests[1],requests[0],requests[2]])
})

test('late success is released on exit, stale failure cannot evict a replacement, retries reload only errors',async t=>{
  const {requests,closed,cast}=stage(t)
  const first=cast.load([0,1])
  cast.clear()
  const next=cast.load([0,1])
  requests[0].onerror(Error('retired'))
  requests[1].onload()
  await assert.rejects(first,/retired/)
  requests[2].onload()
  requests[3].onerror(Error('network'))
  await assert.rejects(next,/network/)
  assert.deepEqual(closed,[requests[1]])
  const retry=cast.load([0,1])
  assert.deepEqual(requests.map(i=>i.url),['a','b','a','b','b'])
  requests[4].onload()
  assert.equal((await retry)[0].pic,requests[2])
})

test('unavailable or rejected bitmaps fall back to the full decoded image',async t=>{
  const {cast,requests}=stage(t)
  for (const [i,api] of [undefined,async()=>{throw Error('unsupported')}].entries()){
    globalThis.createImageBitmap=api
    const result=cast.load([i,i])
    requests[i].onload()
    const pic=(await result)[i]
    assert.equal(pic,requests[i])
    assert.equal(pic.decoded,true)
  }
  cast.clear()
})
